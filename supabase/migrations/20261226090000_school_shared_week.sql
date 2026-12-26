-- 주간업무 함께 쓰기: 학교 일정 표에 칸 여섯 개를 더합니다. 있던 일정과 칸은 바꾸거나 지우지 않습니다.
-- 이전 설치판은 새 칸을 보내지 않으므로 모두 기본값을 둡니다.
alter table public.wd_events
  add column section text not null default '업무' check (section in ('업무','출장','참고')),
  add column time_text text not null default '' check (length(time_text)<=40),
  add column target text not null default '' check (length(target)<=100),
  add column owner text not null default '' check (length(owner)<=100),
  add column note text not null default '' check (length(note)<=300),
  add column deadline boolean not null default false;
grant insert(section,time_text,target,owner,note,deadline),
  update(section,time_text,target,owner,note,deadline) on public.wd_events to authenticated;

-- 고치기는 넣은 사람만 합니다. 지우기는 넣은 사람과 같은 학교 관리자가 합니다.
-- wd_members는 본인의 승인된 한 줄만 보이므로, 관리자 여부도 본인 줄에서만 확인됩니다.
alter policy wd_events_remove on public.wd_events
 using (school_id in (select school_id from public.wd_members)
   and (author_id=(select auth.uid())
     or school_id in (select school_id from public.wd_members where staff_role='admin')));
notify pgrst, 'reload schema';
