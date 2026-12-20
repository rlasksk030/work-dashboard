-- 로그인 검사는 쿼리당 한 번씩 평가합니다. 사용자 편집 프로필은 사용하지 않습니다.
alter policy wd_my_membership on public.wd_members
 using (active and user_id=(select auth.uid())
   and ((select auth.jwt())->'app_metadata'->>'provider')='google'
   and ((select auth.jwt())->>'is_anonymous') is distinct from 'true');

-- 요청과 지정된 응답을 연결하는 복합 외래 키를 지원합니다.
create index wd_answers_request on public.wd_answers(request_id,school_id,author_id,kind);

-- 새 표 RLS 자동 설정은 유지하고, 적용 중인 이벤트 전용 함수의 일반 호출 권한만 회수합니다.
do $check_trigger$
begin
  if exists (
    select 1 from pg_catalog.pg_event_trigger t
    join pg_catalog.pg_proc p on t.evtfoid=p.oid
    where p.oid=to_regprocedure('public.rls_auto_enable()')
      and p.prorettype='event_trigger'::regtype
      and t.evtenabled in ('O','A')
  ) then
    revoke execute on function public.rls_auto_enable() from public,anon,authenticated;
  end if;
end;
$check_trigger$;
