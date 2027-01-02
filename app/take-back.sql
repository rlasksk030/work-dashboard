-- supabase/migrations/20270102120000_school_take_back.sql과 같은 내용. 이미 넣은 서버에 다시 넣어도 되게 앞의 것을 지우고 만든다.
-- 앱이 한 묶음(begin … commit) 안에서 부른다.
-- 보낸 요청을 거두는 순간 받은 사람이 답하면, 누가 먼저였는지를 서버가 가린다.
-- 요청을 지우면 답도 함께 지워진다(on delete cascade). 그래서 답이 온 요청은 지우지 않고 돌려보낸다.
-- ‘[취소] ’로 바꿔 답을 본 뒤의 영구 삭제, 진행 상황 공유의 중단, 서버 주인이 직접 하는 정리는 막지 않는다.
create or replace function wd_private.keep_answered() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or old.title like '[취소] %' or (old.kind='check' and old.title like '[일정진행] %') then
  return old;
 end if;
 -- 지금 저장하고 있는 답이 있으면 끝날 때까지 기다린 다음 본다. 기다리지 않으면 바로 그 답이 함께 지워진다.
 perform 1 from public.wd_answers where request_id=old.id for update;
 if exists (select 1 from public.wd_answers where request_id=old.id and answer is not null and answer<>'pending') then
  raise exception 'answered' using errcode='WD001';
 end if;
 return old;
end;
$$;
revoke execute on function wd_private.keep_answered() from public,anon,authenticated;
drop trigger if exists wd_requests_keep on public.wd_requests;
create trigger wd_requests_keep before delete on public.wd_requests
 for each row execute function wd_private.keep_answered();

-- 이미 보낸 요청에 받는 사람을 더하는 순간, 그 요청을 잠그고 아직 살아 있는지 본다.
-- 앱이 제목을 확인한 뒤 사람이 들어가기까지의 사이에 다른 PC에서 취소하면, 잠그지 않는 한 취소된 요청에 새 사람이 붙는다.
-- 취소가 먼저면 더하지 않고, 더하기가 먼저면 취소가 기다렸다가 더한 사람에게도 취소로 보인다. 여러 PC가 함께 더하는 것은 막지 않는다.
create or replace function wd_private.keep_open() returns trigger
 language plpgsql security definer set search_path='' as $$
declare heading text;
begin
 select title into heading from public.wd_requests
  where id=new.request_id and author_id=(select auth.uid()) for share;
 if heading like '[취소] %' then raise exception 'canceled' using errcode='WD002';end if;
 return new;
end;
$$;
revoke execute on function wd_private.keep_open() from public,anon,authenticated;
drop trigger if exists wd_answers_open on public.wd_answers;
create trigger wd_answers_open before insert on public.wd_answers
 for each row execute function wd_private.keep_open();

-- 거두기: 지웠으면 gone, 답이 있어 남겼으면 answered, 그사이 고쳐졌으면 changed, 이미 없으면 none.
-- 이 함수가 있으면 위 규칙도 있는 서버다. 없는 서버에서는 앱이 지우지 않고 취소로만 바꾼다.
create or replace function public.wd_take_back(item uuid,seen integer) returns text
 language plpgsql security invoker set search_path='' as $$
begin
 delete from public.wd_requests where id=item and author_id=(select auth.uid()) and revision=seen;
 if found then return 'gone';end if;
 if exists (select 1 from public.wd_requests where id=item) then return 'changed';end if;
 return 'none';
exception when sqlstate 'WD001' then return 'answered';
end;
$$;
revoke all on function public.wd_take_back(uuid,integer) from public,anon,authenticated;
grant execute on function public.wd_take_back(uuid,integer) to authenticated;
