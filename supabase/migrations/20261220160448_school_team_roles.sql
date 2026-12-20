-- 최초 관리자는 서버 소유자가 검증한 계정으로 별도 등록합니다.
alter table public.wd_members add column staff_role text not null default 'teacher'
 check (staff_role in ('teacher','admin'));
alter table public.wd_members add constraint wd_admin_active check (active or staff_role='teacher');

-- 이메일은 인증 서비스와 대조하고 업무 표에 복사하지 않습니다.
create function wd_private.people() returns table(member_id uuid, mail text, member_role text)
language sql stable security definer set search_path='' as $$
 select m.user_id,u.email::text,m.staff_role
 from public.wd_members me
 join public.wd_members m on m.school_id=me.school_id and m.active
 join auth.users u on u.id=m.user_id
 where me.user_id=(select auth.uid()) and me.active
 and ((select auth.jwt())->'app_metadata'->>'provider')='google'
 and ((select auth.jwt())->>'is_anonymous') is distinct from 'true'
$$;
create function public.wd_people() returns table(member_id uuid, mail text, member_role text)
language sql stable security invoker set search_path='' as $$ select * from wd_private.people() $$;

create function wd_private.manage_staff(operation text, target_mail text, expected text)
returns void language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  sid uuid;
  recipient uuid;
  prev text;
  actor_mail text;
begin
  select school_id into strict sid from public.wd_members where user_id=actor;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(sid::text,0));
  select mail into strict actor_mail from wd_private.people() where member_id=actor and member_role='admin';
  if split_part(lower(target_mail),'@',2)<>split_part(lower(actor_mail),'@',2) then raise exception 'domain';end if;
  select u.id into strict recipient from auth.users u where lower(u.email)=lower(target_mail)
    and u.email_confirmed_at is not null
    and exists(select 1 from auth.identities i where i.user_id=u.id and i.provider='google');
  if actor=recipient then raise exception 'self';end if;
  select staff_role into prev from public.wd_members
   where user_id=recipient and school_id=sid and active for update;
  if coalesce(prev,'pending') is distinct from expected then raise exception 'stale';end if;
  if operation='approve' and prev is null then
    insert into public.wd_members(user_id,school_id,active) values(recipient,sid,true)
    on conflict(user_id) do update set active=true
      where wd_members.school_id=sid and not wd_members.active;
    if not found then raise exception 'membership';end if;
  elsif operation='suspend' and prev='teacher' then
    update public.wd_members set active=false where user_id=recipient;
  elsif (operation='grant' and prev='teacher') or (operation='transfer' and prev is not null) then
    update public.wd_members set staff_role='admin' where user_id=recipient;
    if operation='transfer' then update public.wd_members set staff_role='teacher' where user_id=actor;end if;
  elsif operation='revoke' and prev='admin' then
    update public.wd_members set staff_role='teacher' where user_id=recipient;
  else raise exception 'role';end if;
end;
$$;
create function public.wd_manage_staff(operation text,target_mail text,expected text)
returns void language sql security invoker set search_path='' as $$
 select wd_private.manage_staff(operation,target_mail,expected)
$$;
revoke all on function wd_private.people(),wd_private.manage_staff(text,text,text),
 public.wd_people(),public.wd_manage_staff(text,text,text) from public,anon,authenticated;
grant usage on schema wd_private to authenticated;
grant execute on function wd_private.people(),wd_private.manage_staff(text,text,text),
 public.wd_people(),public.wd_manage_staff(text,text,text) to authenticated;

-- 요청과 대상자 저장은 한 트랜잭션으로 처리합니다.
create function public.wd_new_request(item uuid,group_id uuid,category text,heading text,deadline date,targets uuid[])
returns void language plpgsql security invoker set search_path='' as $$
begin
 if coalesce(cardinality(targets),0) not between 1 and 200 or
   (select count(*) from public.wd_people() p where p.member_id=any(targets))<>cardinality(targets)
   then raise exception 'targets';end if;
 insert into public.wd_requests(id,school_id,kind,title,due) values(item,group_id,category,heading,deadline);
 insert into public.wd_answers(request_id,school_id,kind,respondent_id)
 select item,group_id,category,x from unnest(targets) as x;
end;
$$;
revoke all on function public.wd_new_request(uuid,uuid,text,text,date,uuid[]) from public,anon,authenticated;
grant execute on function public.wd_new_request(uuid,uuid,text,text,date,uuid[]) to authenticated;

-- 변경 알림에는 업무 내용과 사람 정보가 없습니다. 수신자는 자기 권한으로 다시 조회합니다.
create table public.wd_signal(school_id uuid primary key, change_id uuid not null default gen_random_uuid());
alter table public.wd_signal enable row level security;
revoke all on public.wd_signal from public,anon,authenticated;
grant select on public.wd_signal to authenticated;
create policy wd_signal_read on public.wd_signal for select to authenticated
 using (school_id in (select school_id from public.wd_members));
create function wd_private.notify_team() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 insert into public.wd_signal(school_id) values(coalesce(new.school_id,old.school_id))
 on conflict(school_id) do update set change_id=gen_random_uuid();
 return null;
end;
$$;
revoke all on function wd_private.notify_team() from public,anon,authenticated;
create trigger wd_signal_members after insert or update or delete on public.wd_members for each row execute function wd_private.notify_team();
create trigger wd_signal_events after insert or update or delete on public.wd_events for each row execute function wd_private.notify_team();
create trigger wd_signal_requests after insert or update or delete on public.wd_requests for each row execute function wd_private.notify_team();
create trigger wd_signal_answers after insert or update or delete on public.wd_answers for each row execute function wd_private.notify_team();
do $realtime$
begin
 if exists(select from pg_publication where pubname='supabase_realtime') then
   alter publication supabase_realtime add table public.wd_signal;
 end if;
end;
$realtime$;
