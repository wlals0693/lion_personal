begin;
-- Atomic account snapshot write. Invoker rights keep all existing RLS active.
create function public.wardrobe_save_feedback(p_expected_revision bigint, p_data jsonb)
returns bigint language plpgsql security invoker set search_path = '' as $$
declare
  u uuid := auth.uid(); r bigint; g jsonb; img jsonb; o jsonb; item jsonb; rec jsonb;
begin
  if u is null then raise exception 'AUTH_REQUIRED'; end if;
  if jsonb_typeof(p_data) is distinct from 'object' or jsonb_typeof(p_data->'garments') is distinct from 'array'
     or jsonb_typeof(p_data->'outfits') is distinct from 'array' or jsonb_typeof(p_data->'records') is distinct from 'array'
     or jsonb_typeof(p_data->'likedOutfitIds') is distinct from 'array' then
    raise exception 'INVALID_SNAPSHOT';
  end if;
  insert into public.wardrobe_profiles(user_id) values(u) on conflict do nothing;
  select sync_revision into r from public.wardrobe_profiles where user_id=u for update;
  if r is distinct from p_expected_revision then raise exception 'WARDROBE_CONFLICT'; end if;
  update public.wardrobe_profiles set nickname=coalesce(p_data#>>'{profile,nickname}','나'),
    styles=array(select jsonb_array_elements_text(p_data#>'{profile,styles}')),
    colors=array(select jsonb_array_elements_text(p_data#>'{profile,colors}')),
    region=coalesce(p_data#>>'{profile,region}',''), onboarded=coalesce((p_data->>'onboarded')::boolean,false),
    sync_revision=r+1 where user_id=u;

  -- Remove stale compositions before garments; no partially composed outfit is exposed.
  delete from public.wardrobe_outfit_items where user_id=u;
  delete from public.wardrobe_outfits where user_id=u and id not in
    (select value->>'id' from jsonb_array_elements(p_data->'outfits'));
  delete from public.wardrobe_garments where user_id=u and id not in
    (select value->>'id' from jsonb_array_elements(p_data->'garments'));

  for g in select value from jsonb_array_elements(p_data->'garments') loop
    insert into public.wardrobe_garments(user_id,id,name,category,type,sleeve,color,style,pattern,neckline,material_guess,uncertain_fields,reviewed,excluded,source,created_at)
    values(u,g->>'id',g->>'name',g->>'category',coalesce(g->>'type','unknown'),coalesce(g->>'sleeve','unknown'),g->>'color',g->>'style',
      coalesce(g->>'pattern',''),coalesce(g->>'neckline',''),coalesce(g->>'materialGuess',''),
      array(select jsonb_array_elements_text(coalesce(g->'uncertainFields','[]'))),coalesce((g->>'reviewed')::boolean,false),
      coalesce((g->>'excluded')::boolean,false),coalesce(g->>'source','upload'),coalesce((g->>'createdAt')::timestamptz,now()))
    on conflict(user_id,id) do update set name=excluded.name,category=excluded.category,type=excluded.type,sleeve=excluded.sleeve,
      color=excluded.color,style=excluded.style,pattern=excluded.pattern,neckline=excluded.neckline,material_guess=excluded.material_guess,
      uncertain_fields=excluded.uncertain_fields,reviewed=excluded.reviewed,excluded=excluded.excluded,revision=public.wardrobe_garments.revision+1;
    img:=g->'cloudImage';
    if img is null or jsonb_typeof(img) is distinct from 'object' or split_part(img->>'path','/',1) is distinct from u::text then raise exception 'INVALID_IMAGE_PATH'; end if;
    if exists(select 1 from public.wardrobe_images where user_id=u and id=(img->>'id')::uuid and (garment_id is distinct from g->>'id' or storage_path is distinct from img->>'path')) then raise exception 'IMAGE_ID_MISMATCH'; end if;
    update public.wardrobe_images set is_primary=false where user_id=u and garment_id=g->>'id';
    insert into public.wardrobe_images(user_id,id,garment_id,storage_path,mime_type,byte_size,is_primary)
    values(u,(img->>'id')::uuid,g->>'id',img->>'path',img->>'mime',(img->>'size')::integer,true)
    on conflict(user_id,id) do update set is_primary=true;
  end loop;

  for o in select value from jsonb_array_elements(p_data->'outfits') loop
    if jsonb_array_length(o->'itemIds') not between 2 and 4 then raise exception 'INVALID_OUTFIT'; end if;
    if o->'sortedItemIds' is distinct from (select jsonb_agg(value order by value) from jsonb_array_elements(o->'itemIds')) then raise exception 'INVALID_OUTFIT_KEY'; end if;
    insert into public.wardrobe_outfits(user_id,id,combination_key,client_id,title,occasion,evaluation)
    values(u,o->>'id',(o->'sortedItemIds')::text,o->>'clientId',coalesce(o->>'title',''),o->>'occasion',nullif(o->'evaluation','null'))
    on conflict(user_id,id) do update set client_id=excluded.client_id,title=excluded.title,evaluation=excluded.evaluation;
    for item in select value from jsonb_array_elements(o->'itemIds') with ordinality as items(value,position) loop
      insert into public.wardrobe_outfit_items(user_id,outfit_id,garment_id,garment_revision,position)
      select u,o->>'id',item#>>'{}',revision,
        (select ordinality-1 from jsonb_array_elements(o->'itemIds') with ordinality where value=item)
      from public.wardrobe_garments where user_id=u and id=item#>>'{}';
      if not found then raise exception 'UNKNOWN_GARMENT'; end if;
    end loop;
  end loop;
  if jsonb_typeof(p_data->'dislikedOutfitIds') is distinct from 'array' then raise exception 'INVALID_DISLIKE_SNAPSHOT'; end if;
  delete from public.wardrobe_feedback where user_id=u and rating='dislike' and outfit_id not in
    (select value#>>'{}' from jsonb_array_elements(p_data->'dislikedOutfitIds'));
  -- A dislike takes priority when stale clients supply conflicting feedback.
  delete from public.wardrobe_feedback where user_id=u and rating='like' and outfit_id not in
    (select value#>>'{}' from jsonb_array_elements(p_data->'likedOutfitIds'));
  insert into public.wardrobe_feedback(user_id,outfit_id,rating)
    select u,value#>>'{}','like' from jsonb_array_elements(p_data->'likedOutfitIds')
    on conflict(user_id,outfit_id) do update set rating='like',reason=null;

  insert into public.wardrobe_feedback(user_id,outfit_id,rating)
    select u,value#>>'{}','dislike' from jsonb_array_elements(p_data->'dislikedOutfitIds')
    on conflict(user_id,outfit_id) do update set rating='dislike',reason=null;

  delete from public.wardrobe_wear_records where user_id=u and id not in
    (select value->>'id' from jsonb_array_elements(p_data->'records'));
  for rec in select value from jsonb_array_elements(p_data->'records') loop
    insert into public.wardrobe_wear_records(user_id,id,outfit_id,wear_date,status,note,item_ids_snapshot)
    values(u,rec->>'id',rec->>'outfitId',(rec->>'date')::date,rec->>'status',coalesce(rec->>'note',''),array(select jsonb_array_elements_text(rec->'itemIds')))
    on conflict(user_id,id) do update set outfit_id=excluded.outfit_id,wear_date=excluded.wear_date,status=excluded.status,note=excluded.note,item_ids_snapshot=excluded.item_ids_snapshot;
  end loop;
  return r+1;
end;
$$;
revoke all on function public.wardrobe_save_feedback(bigint,jsonb) from public,anon;
grant execute on function public.wardrobe_save_feedback(bigint,jsonb) to authenticated;
commit;
