-- Run once in Supabase SQL Editor. No embedding table is needed for this MVP.
begin;

create table public.wardrobe_profiles (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  nickname text not null default '' check (length(nickname) <= 80),
  styles text[] not null default '{}',
  colors text[] not null default '{}',
  region text not null default '',
  onboarded boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.wardrobe_garments (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null default gen_random_uuid()::text,
  name text not null check (length(name) between 1 and 100),
  category text not null check (category in ('상의','하의','신발','아우터','원피스')),
  type text not null default 'unknown',
  sleeve text check (sleeve in ('short','long','none','unknown')),
  color text not null default '잘 모르겠어요',
  style text not null default '잘 모르겠어요',
  pattern text not null default '',
  neckline text not null default '',
  material_guess text not null default '',
  uncertain_fields text[] not null default '{}',
  reviewed boolean not null default false,
  excluded boolean not null default false,
  source text not null default 'upload' check (source in ('sample','upload')),
  revision integer not null default 1 check (revision > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id,id)
);

create table public.wardrobe_images (
  user_id uuid not null default auth.uid(),
  id uuid not null default gen_random_uuid(),
  garment_id text not null,
  storage_path text not null,
  sha256 text check (sha256 ~ '^[a-f0-9]{64}$'),
  mime_type text not null check (mime_type in ('image/jpeg','image/png','image/webp')),
  byte_size integer not null check (byte_size between 1 and 12582912),
  is_primary boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (user_id,id),
  unique (storage_path),
  check (split_part(storage_path,'/',1) = user_id::text),
  foreign key (user_id,garment_id) references public.wardrobe_garments(user_id,id) on delete cascade
);
create unique index wardrobe_one_primary_image on public.wardrobe_images(user_id,garment_id) where is_primary;

create table public.wardrobe_analyses (
  user_id uuid not null default auth.uid(),
  id uuid not null default gen_random_uuid(),
  garment_id text not null,
  image_id uuid,
  model text not null,
  prompt_version text not null,
  result jsonb not null check (jsonb_typeof(result) = 'object'),
  input_tokens integer check (input_tokens >= 0),
  output_tokens integer check (output_tokens >= 0),
  inference_ms integer check (inference_ms >= 0),
  created_at timestamptz not null default now(),
  primary key (user_id,id),
  foreign key (user_id,garment_id) references public.wardrobe_garments(user_id,id) on delete cascade,
  foreign key (user_id,image_id) references public.wardrobe_images(user_id,id) on delete no action deferrable initially deferred
);

create table public.wardrobe_outfits (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null default gen_random_uuid()::text,
  combination_key text not null,
  title text not null default '',
  occasion text not null check (occasion in ('일상·산책','출근·등교','약속·데이트','여행·나들이')),
  evaluation jsonb check (evaluation is null or jsonb_typeof(evaluation) = 'object'),
  model text,
  prompt_version text,
  knowledge_version text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id,id),
  unique (user_id,combination_key,occasion)
);

create table public.wardrobe_outfit_items (
  user_id uuid not null default auth.uid(),
  outfit_id text not null,
  garment_id text not null,
  garment_revision integer not null check (garment_revision > 0),
  position integer not null check (position between 0 and 3),
  primary key (user_id,outfit_id,garment_id),
  unique (user_id,outfit_id,position),
  foreign key (user_id,outfit_id) references public.wardrobe_outfits(user_id,id) on delete cascade,
  foreign key (user_id,garment_id) references public.wardrobe_garments(user_id,id) on delete cascade
);

create table public.wardrobe_feedback (
  user_id uuid not null default auth.uid(),
  outfit_id text not null,
  rating text not null check (rating in ('like','dislike')),
  reason text check (reason in ('color','shape','occasion','preference')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id,outfit_id),
  foreign key (user_id,outfit_id) references public.wardrobe_outfits(user_id,id) on delete cascade
);

create table public.wardrobe_wear_records (
  user_id uuid not null default auth.uid(),
  id text not null default gen_random_uuid()::text,
  outfit_id text not null,
  wear_date date not null,
  status text not null check (status in ('planned','recorded')),
  note text not null default '' check (length(note) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id,id),
  unique (user_id,outfit_id,wear_date),
  foreign key (user_id,outfit_id) references public.wardrobe_outfits(user_id,id) on delete cascade
);

create table public.wardrobe_recommendation_runs (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  status text not null check (status in ('pending','completed','failed')),
  request_snapshot jsonb not null default '{}' check (jsonb_typeof(request_snapshot) = 'object'),
  result_snapshot jsonb check (result_snapshot is null or jsonb_typeof(result_snapshot) = 'object'),
  model text,
  prompt_version text,
  knowledge_version text,
  elapsed_ms integer check (elapsed_ms >= 0),
  input_tokens integer check (input_tokens >= 0),
  output_tokens integer check (output_tokens >= 0),
  error_code text,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  primary key (user_id,id)
);

create function public.wardrobe_touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
revoke all on function public.wardrobe_touch_updated_at() from public;

-- Explicit operation policies: anonymous API keys do not grant user data access.
do $$
declare t text;
begin
  foreach t in array array['wardrobe_profiles','wardrobe_garments','wardrobe_images','wardrobe_analyses','wardrobe_outfits','wardrobe_outfit_items','wardrobe_feedback','wardrobe_wear_records','wardrobe_recommendation_runs'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on table public.%I from anon, authenticated',t);
    execute format('grant select, insert, update, delete on table public.%I to authenticated',t);
    execute format('create policy owner_select on public.%I for select to authenticated using ((select auth.uid()) = user_id)',t);
    execute format('create policy owner_insert on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)',t);
    execute format('create policy owner_update on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)',t);
    execute format('create policy owner_delete on public.%I for delete to authenticated using ((select auth.uid()) = user_id)',t);
  end loop;
  foreach t in array array['wardrobe_profiles','wardrobe_garments','wardrobe_outfits','wardrobe_feedback','wardrobe_wear_records'] loop
    execute format('create trigger touch_updated_at before update on public.%I for each row execute function public.wardrobe_touch_updated_at()',t);
  end loop;
end;
$$;

create index wardrobe_garments_recent on public.wardrobe_garments(user_id,created_at desc);
create index wardrobe_images_garment on public.wardrobe_images(user_id,garment_id);
create index wardrobe_analyses_recent on public.wardrobe_analyses(user_id,garment_id,created_at desc);
create index wardrobe_outfit_items_garment on public.wardrobe_outfit_items(user_id,garment_id);
create index wardrobe_records_date on public.wardrobe_wear_records(user_id,wear_date desc);
create index wardrobe_runs_recent on public.wardrobe_recommendation_runs(user_id,created_at desc);

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('stylai-garments','stylai-garments',false,12582912,array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
do $$ begin
  if exists (select 1 from storage.buckets where id='stylai-garments' and public) then
    raise exception 'stylai-garments must be private; review its existing configuration first';
  end if;
end; $$;

create policy stylai_photo_select on storage.objects for select to authenticated
using (bucket_id='stylai-garments' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy stylai_photo_insert on storage.objects for insert to authenticated
with check (bucket_id='stylai-garments' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy stylai_photo_update on storage.objects for update to authenticated
using (bucket_id='stylai-garments' and (storage.foldername(name))[1]=(select auth.uid())::text)
with check (bucket_id='stylai-garments' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy stylai_photo_delete on storage.objects for delete to authenticated
using (bucket_id='stylai-garments' and (storage.foldername(name))[1]=(select auth.uid())::text);

commit;
