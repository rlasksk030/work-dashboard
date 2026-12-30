-- supabase/migrations/20261229023000_school_progress.sql과 같은 내용. 이미 넣은 서버에 다시 넣어도 되게 앞의 것을 지우고 만든다.
-- 앱이 한 묶음(begin … commit) 안에서 부른다.
-- 이전 판에는 진행 상황을 일반 제출로 보여 주지 않는다. 버전 표시는 권한이 아니다.
-- 기존 학교·작성자·받는 사람 정책을 그대로 두고 두 제한을 추가한다.
drop policy if exists wd_progress_client on public.wd_requests;
create policy wd_progress_client on public.wd_requests as restrictive for select to authenticated
 using (kind <> 'check' or title not like '[일정진행] %' or
  (select coalesce(nullif(current_setting('request.headers',true),'')::jsonb->>'x-wd-progress','')) = '1');

-- 진행 상태는 작성자만 바꾼다. 수신자의 답변은 일반 요청에만 허용한다.
-- 양쪽 표의 RLS가 서로를 참조하면 재귀가 생기므로, 응답 권한 검사 뒤 일반 요청인지 확인한다.
create or replace function wd_private.allow_regular_answer() returns trigger
 language plpgsql security invoker set search_path='' as $$
begin
 if not exists (select 1 from public.wd_requests r
   where r.id=old.request_id and r.school_id=old.school_id
    and (r.kind <> 'check' or r.title not like '[일정진행] %')) then
  return null;
 end if;
 return new;
end;
$$;
revoke execute on function wd_private.allow_regular_answer() from public,anon,authenticated;
drop trigger if exists wd_progress_readonly on public.wd_answers;
create trigger wd_progress_readonly before update of answer on public.wd_answers
 for each row execute function wd_private.allow_regular_answer();
