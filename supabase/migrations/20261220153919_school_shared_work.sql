-- 학교당 한 프로젝트를 사용합니다. 이 파일에 실제 계정이나 학교 값을 넣지 않습니다.
-- 소유자가 검증한 Google 계정만 명단에 추가합니다. 대시보드 사용자에게는 명단 쓰기 권한이 없습니다.
create table public.wd_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  school_id uuid not null,
  active boolean not null default true,
  unique (school_id, user_id)
);
create table public.wd_events (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  author_id uuid not null default auth.uid(),
  title text not null check (length(btrim(title)) between 1 and 150),
  event_date date not null,
  event_time time,
  place text not null default '' check (length(place)<=100),
  revision integer not null default 1 check (revision>0),
  updated_at timestamptz not null default now(),
  foreign key (school_id, author_id) references public.wd_members(school_id, user_id)
);
create table public.wd_requests (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null,
  author_id uuid not null default auth.uid(),
  kind text not null check (kind in ('check','poll')),
  title text not null check (length(btrim(title)) between 1 and 150),
  due date not null,
  revision integer not null default 1 check (revision>0),
  updated_at timestamptz not null default now(),
  foreign key (school_id, author_id) references public.wd_members(school_id, user_id),
  unique (id,school_id,author_id,kind)
);
-- 제출 파일과 자유 입력 원문은 저장하지 않습니다. 담당자가 만든 대상 행에 본인만 응답합니다.
create table public.wd_answers (
  request_id uuid not null,
  school_id uuid not null,
  author_id uuid not null default auth.uid(),
  kind text not null,
  respondent_id uuid not null,
  answer text,
  revision integer not null default 1 check (revision>0),
  updated_at timestamptz not null default now(),
  primary key (request_id,respondent_id),
  foreign key (school_id,respondent_id) references public.wd_members(school_id,user_id),
  foreign key (request_id,school_id,author_id,kind)
    references public.wd_requests(id,school_id,author_id,kind) on delete cascade,
  check (answer is null or (kind='check' and answer in ('done','pending'))
    or (kind='poll' and answer in ('yes','no','maybe')))
);
create index wd_events_school_date on public.wd_events(school_id,event_date);
create index wd_events_author on public.wd_events(school_id,author_id);
create index wd_requests_author on public.wd_requests(school_id,author_id);
create index wd_answers_respondent on public.wd_answers(school_id,respondent_id);
create index wd_answers_author on public.wd_answers(school_id,author_id);

alter table public.wd_members enable row level security;
alter table public.wd_events enable row level security;
alter table public.wd_requests enable row level security;
alter table public.wd_answers enable row level security;
revoke all on table public.wd_members,public.wd_events,public.wd_requests,public.wd_answers
  from public, anon, authenticated;
grant select on table public.wd_members,public.wd_events,public.wd_requests,public.wd_answers to authenticated;
grant insert(id,school_id,title,event_date,event_time,place),update(title,event_date,event_time,place),delete on public.wd_events to authenticated;
grant insert(id,school_id,kind,title,due),update(title,due),delete on public.wd_requests to authenticated;
grant insert(request_id,school_id,kind,respondent_id),update(answer) on public.wd_answers to authenticated;

-- app_metadata.provider는 인증 서비스가 설정합니다. 직접 바꿀 수 있는 user_metadata는 사용하지 않습니다.
create policy wd_my_membership on public.wd_members for select to authenticated
 using (active and user_id=(select auth.uid())
   and (select auth.jwt()->'app_metadata'->>'provider')='google'
   and (select auth.jwt()->>'is_anonymous') is distinct from 'true');

create policy wd_events_read on public.wd_events for select to authenticated
 using (school_id in (select school_id from public.wd_members));
create policy wd_events_create on public.wd_events for insert to authenticated
 with check (school_id in (select school_id from public.wd_members) and author_id=(select auth.uid()));
create policy wd_events_change on public.wd_events for update to authenticated
 using (school_id in (select school_id from public.wd_members) and author_id=(select auth.uid()))
 with check (school_id in (select school_id from public.wd_members) and author_id=(select auth.uid()));
create policy wd_events_remove on public.wd_events for delete to authenticated
 using (school_id in (select school_id from public.wd_members) and author_id=(select auth.uid()));

create policy wd_answers_read on public.wd_answers for select to authenticated
 using (school_id in (select school_id from public.wd_members)
   and (author_id=(select auth.uid()) or respondent_id=(select auth.uid())));
create policy wd_answers_assign on public.wd_answers for insert to authenticated
 with check (school_id in (select school_id from public.wd_members)
   and author_id=(select auth.uid()) and answer is null);
create policy wd_answers_respond on public.wd_answers for update to authenticated
 using (school_id in (select school_id from public.wd_members) and respondent_id=(select auth.uid()))
 with check (school_id in (select school_id from public.wd_members) and respondent_id=(select auth.uid()));

create policy wd_requests_read on public.wd_requests for select to authenticated
 using (school_id in (select school_id from public.wd_members) and
   (author_id=(select auth.uid()) or id in (select request_id from public.wd_answers where respondent_id=(select auth.uid()))));
create policy wd_requests_create on public.wd_requests for insert to authenticated
 with check (school_id in (select school_id from public.wd_members) and author_id=(select auth.uid()));
create policy wd_requests_change on public.wd_requests for update to authenticated
 using (school_id in (select school_id from public.wd_members) and author_id=(select auth.uid()))
 with check (school_id in (select school_id from public.wd_members) and author_id=(select auth.uid()));
create policy wd_requests_remove on public.wd_requests for delete to authenticated
 using (school_id in (select school_id from public.wd_members) and author_id=(select auth.uid()));

-- 갱신된 버전은 서버만 정합니다. 앱은 마지막으로 읽은 revision과 같은 행만 변경합니다.
create schema if not exists wd_private;
revoke all on schema wd_private from public, anon, authenticated;
create function wd_private.next_revision() returns trigger
 language plpgsql security invoker set search_path = '' as $$
begin
  new.revision := old.revision + 1;
  new.updated_at := now();
  return new;
end;
$$;
revoke execute on function wd_private.next_revision() from public,anon,authenticated;
create trigger wd_events_revision before update on public.wd_events
 for each row execute function wd_private.next_revision();
create trigger wd_requests_revision before update on public.wd_requests
 for each row execute function wd_private.next_revision();
create trigger wd_answers_revision before update on public.wd_answers
 for each row execute function wd_private.next_revision();
