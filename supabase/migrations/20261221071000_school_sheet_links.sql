-- 업무 시트의 개인별 시작 위치만 보관합니다. 제목, 셀, 권한, 인증 정보는 받지 않습니다.
create table public.wd_sheet_links (
  school_id uuid not null,
  user_id uuid not null,
  document_id text not null check(document_id ~ '^[a-zA-Z0-9_-]{10,180}$'),
  tab_id integer not null check(tab_id >= 0),
  primary key (school_id,user_id,document_id),
  foreign key (school_id,user_id) references public.wd_members(school_id,user_id) on delete cascade
);
alter table public.wd_sheet_links enable row level security;
revoke all on public.wd_sheet_links from public,anon,authenticated;
grant select on public.wd_sheet_links to authenticated;
create policy wd_own_sheet_links on public.wd_sheet_links for select to authenticated
using (
  user_id=(select auth.uid()) and exists (
    select 1 from public.wd_members m
    where m.user_id=wd_sheet_links.user_id and m.school_id=wd_sheet_links.school_id and m.active
  )
);
