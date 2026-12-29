-- 한 학교 서버의 첫 로그인. 수신 이메일은 로그인 요청에서 받지 않는다.
create table if not exists wd_private.enrollment (
 school_id uuid primary key, domain text not null, drive_mail text, seeded boolean not null default false
);
create table if not exists wd_private.intake (
 school_id uuid references wd_private.enrollment, mail text not null,
 applicant uuid references auth.users on delete cascade,
 state text not null check (state in ('allow','pending','denied')),
 ticket uuid not null unique default gen_random_uuid(),
 primary key(school_id,mail), unique(applicant),
 check ((state='allow')=(applicant is null))
);
revoke all on wd_private.enrollment,wd_private.intake from public,anon,authenticated;
create or replace function wd_private.admit(sid uuid, op text, items text[], drive text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid(); email text; school wd_private.enrollment;
 row_item wd_private.intake; entry text; result jsonb;
begin
 if actor is null or (auth.jwt()->'app_metadata'->>'provider') is distinct from 'google'
 or (auth.jwt()->>'is_anonymous')='true' then raise exception 'identity'; end if;
 perform pg_advisory_xact_lock(hashtextextended(sid::text,0));
 select lower(u.email) into strict email from auth.users u join auth.identities i on i.user_id=u.id
 where u.id=actor and u.email_confirmed_at is not null and i.provider='google'
 and lower(i.identity_data->>'email')=lower(u.email) and i.identity_data->>'email_verified'='true'
 and lower(auth.jwt()->>'email')=lower(u.email);
 if op is distinct from 'ask' and not exists(select from public.wd_members
   where user_id=actor and school_id=sid and active and staff_role='admin') then raise exception 'admin'; end if;
 if op='seed' then
  if drive is not null and (split_part(drive,'@',2)<>split_part(email,'@',2) or drive=email) then raise exception 'drive'; end if;
  insert into wd_private.enrollment(school_id,domain,drive_mail) values(sid,split_part(email,'@',2),lower(drive))
   on conflict do nothing;
 end if;
 select * into school from wd_private.enrollment where school_id=sid for update;
 if not found then
  if op='list' then return '"setup"'; end if;
  raise exception 'school';
 end if;
 if split_part(email,'@',2)<>school.domain or email=school.drive_mail then raise exception 'domain'; end if;
 if op='ask' then
  if exists(select from public.wd_members where user_id=actor) then
   if exists(select from public.wd_members where user_id=actor and school_id=sid and active and staff_role='teacher')
    then return '"active"'; end if;
   return '"blocked"';
  end if;
  select * into row_item from wd_private.intake where school_id=sid and mail=email;
  if not found then
   insert into wd_private.intake values(sid,email,actor,'pending',gen_random_uuid());
   return '"pending"';
  elsif row_item.state='allow' then
   insert into public.wd_members(user_id,school_id,active,staff_role) values(actor,sid,true,'teacher');
   delete from wd_private.intake where ticket=row_item.ticket;
   return '"active"';
  elsif row_item.applicant=actor and row_item.state='pending' then return '"pending"';
  else return '"blocked"'; end if;
 end if;
 if items is null or cardinality(items)>2000 then raise exception 'limit'; end if;
 if op in ('allow','seed') then
  if op='seed' and school.seeded then return '"ready"'; end if;
  foreach entry in array items loop
   entry:=lower(btrim(entry));
   if entry is null or length(entry)>254 or entry!~'^[a-z0-9._%+-]+@[a-z0-9.-]+$'
    or split_part(entry,'@',2)<>school.domain or entry=school.drive_mail or entry=email then raise exception 'mail'; end if;
   if not exists(select from auth.users u join public.wd_members m on m.user_id=u.id where lower(u.email)=entry) then
    insert into wd_private.intake(school_id,mail,state) values(sid,entry,'allow') on conflict do nothing;
   end if;
  end loop;
  if op='seed' then
   update wd_private.enrollment set seeded=true where school_id=sid;
   return '"ready"';
  end if;
 elsif op in ('approve','reject','remove') then
  if cardinality(items)=0 then raise exception 'empty'; end if;
  foreach entry in array items loop
   select * into strict row_item from wd_private.intake where school_id=sid and ticket=entry::uuid for update;
   if op='remove' and row_item.state='allow' then
    delete from wd_private.intake where ticket=row_item.ticket;
   elsif row_item.state='pending' and op='reject' then
    update wd_private.intake set state='denied',ticket=gen_random_uuid() where ticket=row_item.ticket;
   elsif op='approve' and row_item.state in ('pending','denied') then
    perform u.id from auth.users u join auth.identities i on i.user_id=u.id
     where u.id=row_item.applicant and u.email_confirmed_at is not null and lower(u.email)=row_item.mail
     and i.provider='google' and lower(i.identity_data->>'email')=row_item.mail
     and i.identity_data->>'email_verified'='true' for update of u;
    if not found or row_item.mail=school.drive_mail then raise exception 'changed'; end if;
    insert into public.wd_members(user_id,school_id,active,staff_role) values(row_item.applicant,sid,true,'teacher');
    delete from wd_private.intake where ticket=row_item.ticket;
   else raise exception 'stale'; end if;
  end loop;
 elsif op is distinct from 'list' then raise exception 'operation'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('email',q.mail,'id',q.ticket,'state',q.state)
  order by q.mail),'[]') into result from wd_private.intake q
  where q.school_id=sid and not exists(select from public.wd_members m where m.user_id=q.applicant);
 return result;
end $$;
create or replace function public.wd_admit(sid uuid,op text,items text[],drive text)
returns jsonb language sql security invoker set search_path='' as $$
 select wd_private.admit(sid,op,items,drive)
$$;
revoke all on function wd_private.admit(uuid,text,text[],text),public.wd_admit(uuid,text,text[],text) from public,anon,authenticated;
grant execute on function wd_private.admit(uuid,text,text[],text),public.wd_admit(uuid,text,text[],text) to authenticated;
notify pgrst,'reload schema';
