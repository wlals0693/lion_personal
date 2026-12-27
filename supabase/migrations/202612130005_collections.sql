-- BATCH39 LOCAL DRAFT ONLY. Apply after 001..004; never applied by the app.
-- Collection membership is a bounded ordered ID array (2..4), separate from likes/wear.
begin;
create table public.wardrobe_collection_versions (
 user_id uuid primary key references auth.users(id) on delete cascade,
 revision integer not null default 0 check(revision>=0)
);
create table public.wardrobe_collections (
 user_id uuid not null references auth.users(id) on delete cascade,
 key text not null check(length(key)<=1100),
 title text not null check(length(title)<=100),
 occasion text not null check(length(occasion)<=60),
 item_ids text[] not null check(cardinality(item_ids) between 2 and 4),
 created_on text not null check(length(created_on)<=40),
 unassessed boolean not null,
 position integer not null check(position between 0 and 199),
 primary key(user_id,key)
);
create unique index wardrobe_collection_identity on public.wardrobe_collections(user_id,(key::jsonb));
-- No garment FK: a deleted item must leave the saved collection visibly unavailable,
-- rather than silently deleting collection history. New memberships are checked below.
alter table public.wardrobe_collections enable row level security;
alter table public.wardrobe_collection_versions enable row level security;
create policy collection_select on public.wardrobe_collections for select to authenticated using(user_id=auth.uid());
create policy collection_insert on public.wardrobe_collections for insert to authenticated with check(user_id=auth.uid());
create policy collection_update on public.wardrobe_collections for update to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
create policy collection_delete on public.wardrobe_collections for delete to authenticated using(user_id=auth.uid());
create policy collection_version_owner on public.wardrobe_collection_versions for all to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
-- All writes go through the revision-locked RPC, including deletes. Direct writes denied.
revoke all on public.wardrobe_collections,public.wardrobe_collection_versions from public,anon,authenticated;
grant select on public.wardrobe_collections,public.wardrobe_collection_versions to authenticated;
create function public.wardrobe_load_collections(p_user_id uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if auth.uid() is null or p_user_id is distinct from auth.uid() then raise exception 'COLLECTION_OWNER'; end if;
 return (select jsonb_build_object('revision',coalesce((select revision from public.wardrobe_collection_versions where user_id=p_user_id),0),'rows',coalesce((select jsonb_agg(jsonb_build_object('key',key,'title',title,'occasion',occasion,'itemIds',item_ids,'createdAt',created_on,'unassessed',unassessed) order by position) from public.wardrobe_collections where user_id=p_user_id),'[]'::jsonb)));
end $$;
create function public.wardrobe_save_collections(p_user_id uuid,p_expected_revision integer,p_rows jsonb) returns integer
language plpgsql security definer set search_path=public,pg_temp as $$
declare rev integer; r jsonb; ids text[]; categories text[]; n integer:=0; old public.wardrobe_collections%rowtype;
begin
 if auth.uid() is null or p_user_id is distinct from auth.uid() then raise exception 'COLLECTION_OWNER'; end if;
 if p_rows is null or jsonb_typeof(p_rows)<>'array' or jsonb_array_length(p_rows)>200 or octet_length(p_rows::text)>1000000 then raise exception 'COLLECTION_INVALID'; end if;
 insert into public.wardrobe_collection_versions(user_id) values(p_user_id) on conflict do nothing;
 select revision into rev from public.wardrobe_collection_versions where user_id=p_user_id for update;
 -- Lost acknowledgement retry: identical state succeeds without another revision.
 if (public.wardrobe_load_collections(p_user_id)->'rows')=p_rows then return rev; end if;
 if p_expected_revision is distinct from rev then raise exception 'COLLECTION_CONFLICT'; end if;
 if (select count(distinct (value->>'key')::jsonb) from jsonb_array_elements(p_rows))<>jsonb_array_length(p_rows) then raise exception 'COLLECTION_INVALID'; end if;
 for r in select value from jsonb_array_elements(p_rows) loop
  if jsonb_typeof(r)<>'object' or jsonb_typeof(r->'itemIds')<>'array' or jsonb_typeof(r->'unassessed')<>'boolean' or jsonb_typeof(r->'title')<>'string' or jsonb_typeof(r->'occasion')<>'string' or jsonb_typeof(r->'createdAt')<>'string' or jsonb_typeof(r->'key')<>'string' then raise exception 'COLLECTION_INVALID'; end if;
  if exists(select 1 from jsonb_array_elements(r->'itemIds') v where jsonb_typeof(v)<>'string' or length(v#>>'{}') not between 1 and 240) then raise exception 'COLLECTION_INVALID'; end if;
  select array_agg(value) into ids from jsonb_array_elements_text(r->'itemIds');
  if cardinality(ids) not between 2 and 4 or (select count(distinct x) from unnest(ids) x)<>cardinality(ids) or (r->>'key')::jsonb<>jsonb_build_array(r->>'occasion',(select jsonb_agg(x order by x collate "C") from unnest(ids) x)) then raise exception 'COLLECTION_INVALID'; end if;
  select * into old from public.wardrobe_collections where user_id=p_user_id and key=r->>'key';
  if not found or old.item_ids is distinct from ids then
   select array_agg(category) into categories from public.wardrobe_garments where user_id=p_user_id and id=any(ids) and not excluded;
   if coalesce(cardinality(categories),0)<>cardinality(ids) or (select count(distinct x) from unnest(categories) x)<>cardinality(ids) or not ('신발'=any(categories)) or not (('원피스'=any(categories) and not ('상의'=any(categories)) and not ('하의'=any(categories))) or ('상의'=any(categories) and '하의'=any(categories) and not ('원피스'=any(categories)))) then raise exception 'COLLECTION_ITEMS'; end if;
  end if;
  insert into public.wardrobe_collections values(p_user_id,r->>'key',r->>'title',r->>'occasion',ids,r->>'createdAt',(r->>'unassessed')::boolean,n)
  on conflict(user_id,key) do update set title=excluded.title,occasion=excluded.occasion,item_ids=excluded.item_ids,created_on=excluded.created_on,unassessed=excluded.unassessed,position=excluded.position;
  n:=n+1;
 end loop;
 delete from public.wardrobe_collections c where user_id=p_user_id and not exists(select 1 from jsonb_array_elements(p_rows) element where element->>'key'=c.key);
 update public.wardrobe_collection_versions set revision=revision+1 where user_id=p_user_id returning revision into rev;
 return rev;
end $$;
revoke all on function public.wardrobe_load_collections(uuid),public.wardrobe_save_collections(uuid,integer,jsonb) from public,anon;
grant execute on function public.wardrobe_load_collections(uuid),public.wardrobe_save_collections(uuid,integer,jsonb) to authenticated;
commit;
