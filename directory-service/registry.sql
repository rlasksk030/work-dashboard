-- Developer routing project ONLY. Safe to rerun on the original registry.
begin;
create schema if not exists wd_lookup;
revoke all on schema wd_lookup from public,anon,authenticated;
select vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'wd-directory-v1')
 where not exists (select from vault.decrypted_secrets where name='wd-directory-v1');
create table if not exists wd_lookup.schools (
 slot bytea primary key, packet bytea not null, changed timestamptz not null default now()
);
create table if not exists wd_lookup.links (
 slot bytea references wd_lookup.schools on delete cascade, address bytea not null, primary key(address,slot)
);
create index if not exists by_school on wd_lookup.links(slot);
create table if not exists wd_lookup.used (proof bytea primary key, seen timestamptz not null default now());
-- Only keyed address hashes and random edit IDs. Keep withdrawals even after the last link is gone.
create table if not exists wd_lookup.withdrawn (slot bytea, address bytea, primary key(slot,address));
create table if not exists wd_lookup.applied (slot bytea, edit uuid, primary key(slot,edit));
alter table wd_lookup.schools enable row level security;
alter table wd_lookup.links enable row level security;
alter table wd_lookup.used enable row level security;
alter table wd_lookup.withdrawn enable row level security;
alter table wd_lookup.applied enable row level security;

create or replace function public.wd_lookup_v2(actor text, proof_id text, site text, mailboxes text[], bundle jsonb, edits jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare k text; s bytea; matches bytea[]; wanted bytea[]; change record; a bytea; total int; matched int;
begin
 select decrypted_secret into strict k from vault.decrypted_secrets where name='wd-directory-v1';
 delete from wd_lookup.used where seen<now()-interval '15 minutes';
 insert into wd_lookup.used(proof) values(extensions.digest(proof_id,'sha256'));
 if site is null then
  select array_agg(packet) into matches from (select x.packet from wd_lookup.links l join wd_lookup.schools x using(slot)
   where l.address=extensions.hmac('addr:'||actor,k,'sha256') limit 2) as rows;
  if matches is null then return '{"error":"unlisted"}'; end if;
  if cardinality(matches)<>1 then return '{"error":"multiple"}'; end if;
  return jsonb_build_object('school',extensions.pgp_sym_decrypt(matches[1],k)::jsonb);
 end if;
 if cardinality(mailboxes)>2000 or mailboxes is null or jsonb_array_length(edits)>4000 then raise exception 'limit';end if;
 s:=extensions.hmac('site:'||site,k,'sha256');
 perform pg_advisory_xact_lock(hashtextextended(site,0));
 wanted:=array(select extensions.hmac('addr:'||m,k,'sha256') from unnest(mailboxes) as m);
 -- A legacy writer cannot distinguish omissions from deliberate removals. Never let it replace a live roster.
 if edits is null and (exists(select from wd_lookup.links where slot=s and not(address=any(wanted)))
    or exists(select from wd_lookup.withdrawn where slot=s and address=any(wanted))) then
  return '{"error":"changed"}';
 end if;
 for change in select * from jsonb_to_recordset(edits) as r(id uuid, mail text, adding boolean) loop
  a:=extensions.hmac('addr:'||change.mail,k,'sha256');
  if change.adding is distinct from (a=any(wanted)) then raise exception 'edit'; end if;
  insert into wd_lookup.applied values(s,change.id) on conflict do nothing;
  if not found then continue; end if;
  if change.adding then
   delete from wd_lookup.withdrawn where slot=s and address=a;
  else
   delete from wd_lookup.links where slot=s and address=a;
   insert into wd_lookup.withdrawn values(s,a) on conflict do nothing;
  end if;
 end loop;
 -- Bootstrap previously saved lists. An unchanged stale address cannot undo a withdrawal.
 -- A roster-only save from an old PC must not roll back another PC's folder or school settings.
 insert into wd_lookup.schools(slot,packet) values(s,extensions.pgp_sym_encrypt((bundle-'keepSettings')::text,k,'cipher-algo=aes256'))
 on conflict(slot) do update set packet=excluded.packet,changed=now()
  where edits is not null and (bundle->>'keepSettings') is distinct from 'true';
 insert into wd_lookup.links(slot,address)
  select s,h from unnest(wanted) h where not exists(select from wd_lookup.withdrawn where slot=s and address=h)
  on conflict do nothing;
 select count(*),count(*) filter(where address=any(wanted)) into total,matched from wd_lookup.links where slot=s;
 if total>2000 then raise exception 'limit';end if;
 if total=0 then delete from wd_lookup.schools where slot=s;end if;
 if edits is null then return jsonb_build_object('registered',matched);end if;
 return jsonb_build_object('registered',matched,'total',total,'withdrawn',cardinality(wanted)-matched);
end $$;
revoke all on function public.wd_lookup_v2(text,text,text,text[],jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.wd_lookup_v2(text,text,text,text[],jsonb,jsonb) to service_role;
create or replace function public.wd_lookup_v1(actor text, proof_id text, site text default null, mailboxes text[] default null, bundle jsonb default null)
returns jsonb language sql security definer set search_path='' as $$
 select public.wd_lookup_v2(actor,proof_id,site,mailboxes,bundle,null);
$$;
revoke all on function public.wd_lookup_v1(text,text,text,text[],jsonb) from public,anon,authenticated;
grant execute on function public.wd_lookup_v1(text,text,text,text[],jsonb) to service_role;
commit;
