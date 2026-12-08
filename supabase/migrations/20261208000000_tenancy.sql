-- Slotonce: tenants (shops), memberships and the public catalogue.
--
-- Tenancy model: one shared schema, every tenant-owned row carries shop_id,
-- and Row Level Security decides who may touch it. See docs/decisions/0002.
--
-- Catalogue tables (shops, staff, services, opening_hours) are readable by
-- anyone because the public booking page shows them. Only a shop's owners
-- may change them. Memberships are private to the shop's members.

create extension if not exists btree_gist with schema extensions; -- used by bookings (day 2)

create type public.membership_role as enum ('owner', 'staff');

-- ---------------------------------------------------------------- tables

create table public.shops (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique
              check (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$'),
  name        text not null check (length(btrim(name)) between 1 and 80),
  timezone    text not null default 'Asia/Kuala_Lumpur',
  created_at  timestamptz not null default now()
);

create table public.memberships (
  shop_id     uuid not null references public.shops (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  role        public.membership_role not null,
  created_at  timestamptz not null default now(),
  primary key (shop_id, user_id)
);
create index memberships_user_id_idx on public.memberships (user_id);

create table public.staff (
  id            uuid primary key default gen_random_uuid(),
  shop_id       uuid not null references public.shops (id) on delete cascade,
  user_id       uuid references auth.users (id) on delete set null,
  display_name  text not null check (length(btrim(display_name)) between 1 and 60),
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  unique (shop_id, id)  -- lets child rows prove they belong to the same shop
);
create index staff_shop_id_idx on public.staff (shop_id);

create table public.services (
  id                uuid primary key default gen_random_uuid(),
  shop_id           uuid not null references public.shops (id) on delete cascade,
  name              text not null check (length(btrim(name)) between 1 and 80),
  duration_minutes  integer not null check (duration_minutes between 5 and 480),
  price_cents       integer not null check (price_cents >= 0),
  deposit_cents     integer not null default 0 check (deposit_cents >= 0),
  active            boolean not null default true,
  created_at        timestamptz not null default now(),
  constraint deposit_not_above_price check (deposit_cents <= price_cents),
  unique (shop_id, id)
);
create index services_shop_id_idx on public.services (shop_id);

-- weekday follows Postgres extract(dow): 0 = Sunday ... 6 = Saturday.
-- A day may have several ranges (for example a lunch break).
create table public.opening_hours (
  id        uuid primary key default gen_random_uuid(),
  shop_id   uuid not null references public.shops (id) on delete cascade,
  weekday   smallint not null check (weekday between 0 and 6),
  opens_at  time not null,
  closes_at time not null,
  constraint closes_after_opens check (closes_at > opens_at),
  -- no overlapping ranges for the same shop and weekday
  constraint opening_hours_no_overlap exclude using gist (
    shop_id with =,
    weekday with =,
    tsrange('2000-01-01'::date + opens_at, '2000-01-01'::date + closes_at) with &&
  )
);
create index opening_hours_shop_id_idx on public.opening_hours (shop_id);

-- -------------------------------------------------------- helper functions
-- SECURITY DEFINER so policies on other tables can ask about memberships
-- without recursing into the memberships policy. Empty search_path so a
-- caller cannot shadow the objects they reference.

create function public.is_shop_member(p_shop_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.shop_id = p_shop_id and m.user_id = (select auth.uid())
  );
$$;

create function public.is_shop_owner(p_shop_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.shop_id = p_shop_id
      and m.user_id = (select auth.uid())
      and m.role = 'owner'
  );
$$;

-- anon needs EXECUTE because public-read policies call is_shop_member();
-- with no auth.uid() both functions simply return false.
revoke all on function public.is_shop_member(uuid), public.is_shop_owner(uuid) from public;
grant execute on function public.is_shop_member(uuid), public.is_shop_owner(uuid) to anon, authenticated;

-- Creates a shop and makes the caller its owner in one transaction, so a
-- shop can never exist without an owner.
create function public.create_shop(p_name text, p_slug text, p_timezone text default 'Asia/Kuala_Lumpur')
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_shop_id uuid;
begin
  if v_user_id is null then
    raise exception 'must be signed in to create a shop' using errcode = '42501';
  end if;

  if not exists (select 1 from pg_catalog.pg_timezone_names where name = p_timezone) then
    raise exception 'unknown time zone: %', p_timezone using errcode = '22023';
  end if;

  insert into public.shops (name, slug, timezone)
  values (btrim(p_name), lower(btrim(p_slug)), p_timezone)
  returning id into v_shop_id;

  insert into public.memberships (shop_id, user_id, role)
  values (v_shop_id, v_user_id, 'owner');

  return v_shop_id;
end;
$$;

revoke all on function public.create_shop(text, text, text) from public, anon;
grant execute on function public.create_shop(text, text, text) to authenticated;

-- ------------------------------------------------------------------- RLS

alter table public.shops         enable row level security;
alter table public.memberships   enable row level security;
alter table public.staff         enable row level security;
alter table public.services      enable row level security;
alter table public.opening_hours enable row level security;

-- shops: public read, owners update. Inserts only through create_shop().
create policy "shops are public" on public.shops
  for select to anon, authenticated using (true);
create policy "owners update their shop" on public.shops
  for update to authenticated
  using ((select public.is_shop_owner(id)))
  with check ((select public.is_shop_owner(id)));
create policy "owners delete their shop" on public.shops
  for delete to authenticated
  using ((select public.is_shop_owner(id)));

-- memberships: visible to members of the same shop, managed by owners.
create policy "members see their shop's memberships" on public.memberships
  for select to authenticated using ((select public.is_shop_member(shop_id)));
create policy "owners add members" on public.memberships
  for insert to authenticated with check ((select public.is_shop_owner(shop_id)));
create policy "owners change members" on public.memberships
  for update to authenticated
  using ((select public.is_shop_owner(shop_id)))
  with check ((select public.is_shop_owner(shop_id)));
create policy "owners remove members" on public.memberships
  for delete to authenticated using ((select public.is_shop_owner(shop_id)));

-- catalogue tables: public read of active rows, members read all, owners write.
create policy "active staff are public" on public.staff
  for select to anon, authenticated using (active or (select public.is_shop_member(shop_id)));
create policy "owners manage staff" on public.staff
  for all to authenticated
  using ((select public.is_shop_owner(shop_id)))
  with check ((select public.is_shop_owner(shop_id)));

create policy "active services are public" on public.services
  for select to anon, authenticated using (active or (select public.is_shop_member(shop_id)));
create policy "owners manage services" on public.services
  for all to authenticated
  using ((select public.is_shop_owner(shop_id)))
  with check ((select public.is_shop_owner(shop_id)));

create policy "opening hours are public" on public.opening_hours
  for select to anon, authenticated using (true);
create policy "owners manage opening hours" on public.opening_hours
  for all to authenticated
  using ((select public.is_shop_owner(shop_id)))
  with check ((select public.is_shop_owner(shop_id)));

-- Table privileges: anon may only read. Writes need a signed-in user AND a
-- passing policy.
revoke insert, update, delete, truncate on
  public.shops, public.memberships, public.staff, public.services, public.opening_hours
  from anon;
revoke insert on public.shops from authenticated; -- create_shop() only
