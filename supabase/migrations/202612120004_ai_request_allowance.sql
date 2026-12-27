begin;
-- Disabled until the operator explicitly configures one shared policy.
create table public.wardrobe_ai_policy (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false,
  per_user_daily_cap integer not null default 0 check (per_user_daily_cap between 0 and 1000000),
  total_daily_cap integer not null default 0 check (total_daily_cap between 0 and 1000000)
);
insert into public.wardrobe_ai_policy(singleton) values (true);
create table public.wardrobe_ai_daily_total (
  utc_day date primary key,
  reserved bigint not null default 0 check (reserved >= 0)
);
create table public.wardrobe_ai_daily_user (
  utc_day date not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  reserved bigint not null default 0 check (reserved >= 0),
  primary key (utc_day,user_id)
);
alter table public.wardrobe_ai_policy enable row level security;
alter table public.wardrobe_ai_daily_total enable row level security;
alter table public.wardrobe_ai_daily_user enable row level security;
revoke all on public.wardrobe_ai_policy, public.wardrobe_ai_daily_total, public.wardrobe_ai_daily_user from public,anon,authenticated,service_role;

create function public.wardrobe_reserve_ai_request(p_user_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  policy public.wardrobe_ai_policy%rowtype;
  d date; total_count bigint; user_count bigint;
begin
  -- This lock serializes ALL reservations and policy edits across sessions.
  select * into policy from public.wardrobe_ai_policy where singleton=true for update;
  if not found or not policy.enabled or policy.per_user_daily_cap<=0 or policy.total_daily_cap<=0 or p_user_id is null then
    return jsonb_build_object('allowed',false,'reason','unavailable');
  end if;
  d := (clock_timestamp() at time zone 'UTC')::date;
  insert into public.wardrobe_ai_daily_total(utc_day) values(d) on conflict do nothing;
  select reserved into total_count from public.wardrobe_ai_daily_total where utc_day=d for update;
  if total_count>=policy.total_daily_cap then
    return jsonb_build_object('allowed',false,'reason','total_limit');
  end if;
  insert into public.wardrobe_ai_daily_user(utc_day,user_id) values(d,p_user_id) on conflict do nothing;
  select reserved into user_count from public.wardrobe_ai_daily_user where utc_day=d and user_id=p_user_id for update;
  if user_count>=policy.per_user_daily_cap then
    return jsonb_build_object('allowed',false,'reason','user_limit');
  end if;
  update public.wardrobe_ai_daily_total set reserved=reserved+1 where utc_day=d;
  update public.wardrobe_ai_daily_user set reserved=reserved+1 where utc_day=d and user_id=p_user_id;
  return jsonb_build_object('allowed',true,'reason','reserved');
end;
$$;
revoke all on function public.wardrobe_reserve_ai_request(uuid) from public,anon,authenticated;
grant execute on function public.wardrobe_reserve_ai_request(uuid) to service_role;
commit;
