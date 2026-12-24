-- Day 3: payments, Stripe webhook idempotency, booking state machine, and hold expiry.

create extension if not exists pg_cron;

alter table public.bookings
  add column paid_at timestamptz,
  add column amount_paid_cents integer check (amount_paid_cents >= 0),
  add column stripe_checkout_session_id text unique;

create function public.enforce_booking_transition() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.status = old.status then
    return new;
  end if;

  if (old.status = 'pending' and new.status in ('confirmed', 'expired', 'cancelled'))
     or (old.status = 'confirmed' and new.status in ('completed', 'cancelled', 'no_show'))
     or (old.status = 'expired' and new.status = 'confirmed') then
    return new;
  end if;

  raise exception 'invalid booking transition from % to %', old.status, new.status
    using errcode = 'SL412';
end;
$$;

create trigger bookings_enforce_transition
  before update of status on public.bookings
  for each row execute function public.enforce_booking_transition();

create table public.stripe_events (
  id          text primary key,
  type        text not null,
  booking_id  uuid references public.bookings (id) on delete set null,
  outcome     text,
  received_at timestamptz not null default now()
);

alter table public.stripe_events enable row level security;
revoke all on table public.stripe_events from anon, authenticated;

create function public.record_payment(
  p_token text,
  p_event_id text,
  p_event_type text,
  p_booking_id uuid,
  p_session_id text,
  p_amount_cents integer
) returns text
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_expected_token text;
  v_booking        public.bookings%rowtype;
  v_deposit_cents  integer;
  v_outcome        text;
begin
  select decrypted_secret into v_expected_token
  from vault.decrypted_secrets
  where name = 'payments_webhook_token'
  limit 1;

  if v_expected_token is null or p_token is distinct from v_expected_token then
    raise exception 'unauthorized webhook token' using errcode = '42501';
  end if;

  insert into public.stripe_events (id, type)
  values (p_event_id, p_event_type)
  on conflict (id) do nothing;

  if not found then
    return 'duplicate';
  end if;

  select * into v_booking
  from public.bookings
  where id = p_booking_id
  for update;

  if not found then
    v_outcome := 'unknown_booking';
  else
    select deposit_cents into v_deposit_cents
    from public.services
    where id = v_booking.service_id;

    if v_booking.status = 'confirmed' then
      v_outcome := 'already_confirmed';
    elsif p_amount_cents is null or p_amount_cents < v_deposit_cents then
      v_outcome := 'underpaid';
    elsif v_booking.status = 'pending' then
      update public.bookings
      set status = 'confirmed',
          paid_at = now(),
          amount_paid_cents = p_amount_cents,
          stripe_checkout_session_id = p_session_id
      where id = v_booking.id;
      v_outcome := 'confirmed';
    elsif v_booking.status = 'expired' then
      begin
        update public.bookings
        set status = 'confirmed',
            paid_at = now(),
            amount_paid_cents = p_amount_cents,
            stripe_checkout_session_id = p_session_id
        where id = v_booking.id;
        v_outcome := 'confirmed_late';
      exception when exclusion_violation then
        v_outcome := 'needs_refund';
      end;
    else
      v_outcome := 'needs_refund';
    end if;
  end if;

  update public.stripe_events
  set booking_id = case when v_outcome = 'unknown_booking' then null else v_booking.id end,
      outcome = v_outcome
  where id = p_event_id;

  return v_outcome;
end;
$$;

revoke all on function public.record_payment(text, text, text, uuid, text, integer) from public;
grant execute on function public.record_payment(text, text, text, uuid, text, integer) to anon;

create function public.expire_holds() returns integer
language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.bookings
  set status = 'expired'
  where status = 'pending'
    and hold_expires_at <= now();

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke all on function public.expire_holds() from public, anon, authenticated;

select cron.schedule('expire-booking-holds', '* * * * *', 'select public.expire_holds()');

create or replace function public.available_slots(p_shop_slug text, p_service_id uuid, p_date date)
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
        and (b.status = 'confirmed' or (b.status = 'pending' and b.hold_expires_at > now()))
        and b.during && tstzrange(c.starts_at, c.ends_at, '[)')
    )
  order by c.starts_at, c.staff_id;
$$;

create or replace function public.book_slot(
  p_shop_slug text, p_service_id uuid, p_staff_id uuid,
  p_starts_at timestamptz, p_customer_name text, p_customer_email text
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
  if not found then raise exception 'shop not found' using errcode = 'P0002'; end if;

  select * into v_service from public.services
  where id = p_service_id and shop_id = v_shop.id and active;
  if not found then raise exception 'service not found' using errcode = 'P0002'; end if;

  if p_starts_at <= now() then
    raise exception 'that time has passed' using errcode = 'SL410';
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
    raise exception 'outside opening hours' using errcode = 'SL422';
  end if;

  -- Try the requested barber, or each active one in turn. The exclusion
  -- constraint decides who wins: we never check-then-insert.
  for v_staff_id in
    select st.id from public.staff st
    where st.shop_id = v_shop.id and st.active
      and (p_staff_id is null or st.id = p_staff_id)
    order by st.created_at
  loop
    update public.bookings
    set status = 'expired'
    where staff_id = v_staff_id
      and status = 'pending'
      and hold_expires_at <= now()
      and during && tstzrange(p_starts_at, v_ends_at, '[)');

    begin
      insert into public.bookings
        (shop_id, staff_id, service_id, customer_name, customer_email,
         starts_at, ends_at, status, hold_expires_at)
      values
        (v_shop.id, v_staff_id, v_service.id, btrim(p_customer_name), lower(btrim(p_customer_email)),
         p_starts_at, v_ends_at,
         case when v_service.deposit_cents > 0 then 'pending'::public.booking_status
              else 'confirmed'::public.booking_status end,
         case when v_service.deposit_cents > 0 then now() + interval '35 minutes' end)
      returning id into v_id;
      return v_id;
    exception when exclusion_violation then
      -- taken: try the next barber
    end;
  end loop;

  raise exception 'that slot was just taken' using errcode = 'SL409';
end;
$$;
