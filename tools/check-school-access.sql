-- 설치 직후 또는 변경 후 확인합니다. 실제 행의 내용은 출력하지 않습니다.
begin read only;
do $verify$
declare
  t regclass;
begin
  foreach t in array array['public.wd_members'::regclass, 'public.wd_events'::regclass,
      'public.wd_requests'::regclass, 'public.wd_answers'::regclass]
  loop
    if not (select relrowsecurity from pg_class where oid=t)
      or has_any_column_privilege('anon',t,'SELECT,INSERT,UPDATE,REFERENCES')
      or has_table_privilege('anon',t,'DELETE,TRUNCATE,TRIGGER')
      or has_table_privilege('authenticated',t,'TRUNCATE,TRIGGER,REFERENCES')
    then raise exception 'Unexpected table privileges on %', t; end if;
  end loop;
  if (select count(*) from pg_policies where schemaname='public'
        and tablename in ('wd_members','wd_events','wd_requests','wd_answers')
        and roles=array['authenticated']::name[]
        and not (permissive='RESTRICTIVE' and tablename='wd_requests'
          and policyname='wd_progress_client' and cmd='SELECT'))<>12
    or has_any_column_privilege('authenticated','public.wd_members','INSERT,UPDATE')
    or has_table_privilege('authenticated','public.wd_members','DELETE')
    or has_column_privilege('authenticated','public.wd_answers','respondent_id','UPDATE')
    or has_column_privilege('authenticated','public.wd_events','author_id','INSERT,UPDATE')
    or has_column_privilege('authenticated','public.wd_events','school_id','UPDATE')
    or has_column_privilege('authenticated','public.wd_events','revision','INSERT,UPDATE')
  then raise exception 'Check policies and column privileges'; end if;
  if to_regclass('public.wd_signal') is not null then
    if not (select relrowsecurity from pg_class where oid='public.wd_signal'::regclass)
      or has_any_column_privilege('anon','public.wd_signal','SELECT,INSERT,UPDATE,REFERENCES')
      or has_table_privilege('authenticated','public.wd_signal','INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER')
      or has_function_privilege('anon','public.wd_people()','EXECUTE')
      or has_function_privilege('anon','public.wd_manage_staff(text,text,text)','EXECUTE')
      or has_function_privilege('anon','public.wd_new_request(uuid,uuid,text,text,date,uuid[])','EXECUTE')
      or has_function_privilege('authenticated','wd_private.notify_team()','EXECUTE')
    then raise exception 'Check school RPC and realtime grants';end if;
  end if;
  -- 업무 시트의 개인별 시작 위치: 본인 줄만 읽고, 화면에서는 고치거나 지우지 못해야 합니다.
  if to_regclass('public.wd_sheet_links') is not null then
    if not (select relrowsecurity from pg_class where oid='public.wd_sheet_links'::regclass)
      or has_any_column_privilege('anon','public.wd_sheet_links','SELECT,INSERT,UPDATE,REFERENCES')
      or has_table_privilege('anon','public.wd_sheet_links','DELETE,TRUNCATE,TRIGGER')
      or has_any_column_privilege('authenticated','public.wd_sheet_links','INSERT,UPDATE,REFERENCES')
      or has_table_privilege('authenticated','public.wd_sheet_links','DELETE,TRUNCATE,TRIGGER')
      or (select count(*) from pg_policies where schemaname='public' and tablename='wd_sheet_links'
            and cmd='SELECT' and roles=array['authenticated']::name[])<>1
      or (select count(*) from pg_policies where schemaname='public' and tablename='wd_sheet_links')<>1
    then raise exception 'Check sheet link privileges'; end if;
  end if;
  if (select count(*) from pg_trigger where tgfoid='wd_private.next_revision()'::regprocedure
      and tgenabled='O') <> 3 then raise exception 'Check revision triggers'; end if;
end;
$verify$;
set local role authenticated;
do $verify$
begin
  if auth.uid() is not null then raise exception 'Run without a signed-in user'; end if;
  if exists(select from public.wd_members) or exists(select from public.wd_answers)
    or exists(select from public.wd_events) or exists(select from public.wd_requests)
  then raise exception 'Unapproved access'; end if;
  if to_regclass('public.wd_sheet_links') is not null then
    if exists(select from public.wd_sheet_links) then raise exception 'Unapproved access'; end if;
  end if;
end;
$verify$;
commit;
select 'PASS' as school_permissions;
