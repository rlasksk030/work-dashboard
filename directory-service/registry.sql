-- Developer routing project only. Never run this migration on a school project.
create schema wd_lookup;
revoke all on schema wd_lookup from public,anon,authenticated;
select vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'wd-directory-v1');
create table wd_lookup.schools (
 slot bytea primary key, packet bytea not null, changed timestamptz not null default now()
);
create table wd_lookup.links (
 slot bytea references wd_lookup.schools on delete cascade, address bytea not null, primary key(address,slot)
);
create index by_school on wd_lookup.links(slot);
create table wd_lookup.used (proof bytea primary key, seen timestamptz not null default now());
alter table wd_lookup.schools enable row level security;
alter table wd_lookup.links enable row level security;
alter table wd_lookup.used enable row level security;
create function public.wd_lookup_v1(actor text, proof_id text, site text default null, mailboxes text[] default null, bundle jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare k text; s bytea; matches bytea[];
begin
 select decrypted_secret into strict k from vault.decrypted_secrets where name='wd-directory-v1';
 delete from wd_lookup.used where seen<now()-interval '15 minutes';
 insert into wd_lookup.used(proof) values(extensions.digest(proof_id,'sha256'));
 if site is null then
  select array_agg(packet) into matches from (select a.packet from wd_lookup.links l join wd_lookup.schools a using(slot)
   where l.address=extensions.hmac('addr:'||actor,k,'sha256') limit 2) as rows;
  if matches is null then return '{"error":"unlisted"}'; end if;
  if cardinality(matches)<>1 then return '{"error":"multiple"}'; end if;
  return jsonb_build_object('school',extensions.pgp_sym_decrypt(matches[1],k)::jsonb);
 end if;
 if cardinality(mailboxes)>2000 or mailboxes is null then raise exception 'limit';end if;
 s:=extensions.hmac('site:'||site,k,'sha256');
 perform pg_advisory_xact_lock(hashtextextended(site,0));
 delete from wd_lookup.schools where slot=s;
 if cardinality(mailboxes)>0 then
  insert into wd_lookup.schools(slot,packet) values(s,extensions.pgp_sym_encrypt(bundle::text,k,'cipher-algo=aes256'));
  insert into wd_lookup.links(slot,address) select s,extensions.hmac('addr:'||m,k,'sha256') from unnest(mailboxes) as m;
 end if;
 return jsonb_build_object('registered',cardinality(mailboxes));
end $$;
revoke all on function public.wd_lookup_v1(text,text,text,text[],jsonb) from public,anon,authenticated;
grant execute on function public.wd_lookup_v1(text,text,text,text[],jsonb) to service_role;