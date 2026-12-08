-- Day 2: bookings, and the guarantee that a staff member is never booked twice.

create type public.booking_status as enum
  ('pending', 'confirmed', 'completed', 'cancelled', 'expired', 'no_show');

create table public.bookings (
  id              uuid primary key default gen_random_uuid(),
  shop_id         uuid not null references public.shops (id) on delete cascade,
  staff_id        uuid not null,
  service_id      uuid not null,
  customer_name   text not null check (length(btrim(customer_name)) between 1 and 80),
  customer_email  text not null check (customer_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  starts_at       timestamptz not null,
  ends_at         timestamptz not null,
  status          public.booking_status not null default 'pending',
  hold_expires_at timestamptz,
  created_at      timestamptz not null default now(),
  during          tstzrange generated always as (tstzrange(starts_at, ends_at, '[)')) stored,

  constraint ends_after_starts check (ends_at > starts_at),
  -- composite FKs: the staff member and service must belong to THIS shop
  constraint bookings_staff_fk foreign key (shop_id, staff_id)
    references public.staff (shop_id, id) on delete restrict,
  constraint bookings_service_fk foreign key (shop_id, service_id)
    references public.services (shop_id, id) on delete restrict,

  -- THE guarantee: no two active bookings for one staff member overlap.
  -- '[)' ranges mean 10:00-10:30 and 10:30-11:00 do not overlap.
  constraint bookings_no_double_booking exclude using gist (
    staff_id with =,
    during   with &&
  ) where (status in ('pending', 'confirmed'))
);

create index bookings_shop_starts_idx on public.bookings (shop_id, starts_at);

alter table public.bookings enable row level security;

create policy "members see their shop's bookings" on public.bookings
  for select to authenticated using ((select public.is_shop_member(shop_id)));
create policy "members update their shop's bookings" on public.bookings
  for update to authenticated
  using ((select public.is_shop_member(shop_id)))
  with check ((select public.is_shop_member(shop_id)));

-- Nobody inserts directly: customers book through book_slot().
revoke insert, update, delete, truncate on public.bookings from anon;
revoke insert, delete, truncate on public.bookings from authenticated;

-- ------------------------------------------------------------ slots

-- Free start times for one service on one local date, per staff member.
-- Slots sit on a 15-minute grid inside opening hours and skip anything that
-- overlaps an active booking or is already in the past.
create function public.available_slots(p_shop_slug text, p_service_id uuid, p_date date)
returns table (staff_id uuid, starts_at timestamptz)
language sql stable security definer set search_path = ''
as $$
  with shop as (
    select s.id, s.timezone from public.shops s where s.slug = p_shop_slug
  ),
  service as (
    select sv.id, make_interval(mins => sv.duration_minutes) as duration
    from public.services sv join shop on sv.shop_id = shop.id
    where sv.id = p_service_id and sv.active
  ),
  windows as (
    select (p_date + oh.opens_at)  at time zone shop.timezone as opens,
           (p_date + oh.closes_at) at time zone shop.timezone as closes
    from public.opening_hours oh join shop on oh.shop_id = shop.id
    where oh.weekday = extract(dow from p_date)
  ),
  candidates as (
    select st.id as staff_id, g.slot as starts_at, g.slot + service.duration as ends_at
    from windows
    cross join service
    cross join lateral generate_series(windows.opens, windows.closes - service.duration, interval '15 minutes') as g(slot)
    join public.staff st on st.shop_id = (select id from shop) and st.active
  )
  select c.staff_id, c.starts_at
  from candidates c
  where c.starts_at > now()
    and not exists (
      select 1 from public.bookings b
      where b.staff_id = c.staff_id
        and b.status in ('pending', 'confirmed')
        and b.during && tstzrange(c.starts_at, c.ends_at, '[)')
    )
  order by c.starts_at, c.staff_id;
$$;

grant execute on function public.available_slots(text, uuid, date) to anon, authenticated;

-- ------------------------------------------------------------ booking

-- Books a slot. p_staff_id null means "anyone free". Raises SQLSTATE
-- 'SL409' when the slot is taken, so the app can show a friendly message.
create function public.book_slot(
  p_shop_slug      text,
  p_service_id     uuid,
  p_staff_id       uuid,
  p_starts_at      timestamptz,
  p_customer_name  text,
  p_customer_email text
) returns uuid
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_shop     public.shops%rowtype;
  v_service  public.services%rowtype;
  v_ends_at  timestamptz;
  v_local    timestamp;
  v_staff_id uuid;
  v_id       uuid;
begin
  select * into v_shop from public.shops where slug = p_shop_slug;
  if not found then
    raise exception 'shop not found' using errcode = 'P0002';
  end if;

  select * into v_service from public.services
  where id = p_service_id and shop_id = v_shop.id and active;
  if not found then
    raise exception 'service not found' using errcode = 'P0002';
  end if;

  if p_starts_at <= now() then
    raise exception 'that time has passed' using errcode = '22023';
  end if;

  v_ends_at := p_starts_at + make_interval(mins => v_service.duration_minutes);
  v_local   := p_starts_at at time zone v_shop.timezone;

  -- must fit entirely inside one opening window on that local day
  if not exists (
    select 1 from public.opening_hours oh
    where oh.shop_id = v_shop.id
      and oh.weekday = extract(dow from v_local)
      and v_local::time >= oh.opens_at
      and (v_ends_at at time zone v_shop.timezone)::time <= oh.closes_at
      and (v_ends_at at time zone v_shop.timezone)::date = v_local::date
  ) then
    raise exception 'outside opening hours' using errcode = '22023';
  end if;

  -- Try the requested staff member, or each active one in turn. The
  -- exclusion constraint decides who wins; we never check-then-insert.
  for v_staff_id in
    select st.id from public.staff st
    where st.shop_id = v_shop.id and st.active
      and (p_staff_id is null or st.id = p_staff_id)
    order by st.created_at
  loop
    begin
      insert into public.bookings
        (shop_id, staff_id, service_id, customer_name, customer_email,
         starts_at, ends_at, status, hold_expires_at)
      values
        (v_shop.id, v_staff_id, v_service.id, btrim(p_customer_name), lower(btrim(p_customer_email)),
         p_starts_at, v_ends_at,
         case when v_service.deposit_cents > 0 then 'pending'::public.booking_status
              else 'confirmed'::public.booking_status end,
         case when v_service.deposit_cents > 0 then now() + interval '10 minutes' end)
      returning id into v_id;
      return v_id;
    exception when exclusion_violation then
      -- taken: try the next staff member
    end;
  end loop;

  raise exception 'that slot was just taken' using errcode = 'SL409';
end;
$$;

revoke all on function public.book_slot(text, uuid, uuid, timestamptz, text, text) from public;
grant execute on function public.book_slot(text, uuid, uuid, timestamptz, text, text) to anon, authenticated;
