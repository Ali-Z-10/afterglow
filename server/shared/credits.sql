-- Quiz credits: spending caps for the shared Claude server.
-- Run once in Supabase: SQL Editor, New query, paste all of it, Run. Safe to run again.
-- Only the Edge Function (service role) can change these. Students can only read their own credits.

create table if not exists public.ag_ai_settings (
  id              int primary key default 1 check (id = 1),
  cap_usd         numeric not null default 1.50,   -- lifetime cap for each account
  credit_usd      numeric not null default 0.002 check (credit_usd > 0),  -- what one "quiz credit" is worth
  month_limit_usd numeric not null default 20,     -- all accounts together, per calendar month (UTC)
  per_minute      int not null default 10,         -- calls per account per minute
  at_once         int not null default 3,          -- calls per account running at the same time
  paused          boolean not null default false   -- true turns the shared server off
);
insert into public.ag_ai_settings default values on conflict do nothing;

-- Keyed by a fingerprint of the email, and deliberately not tied to auth.users:
-- deleting an account and signing up again does not reset the credits.
create table if not exists public.ag_ai_accounts (
  who        text primary key,
  user_id    uuid not null,
  spent_usd  numeric not null default 0,
  held_usd   numeric not null default 0,  -- set aside for calls still running
  cap_usd    numeric,                     -- null = use the shared cap
  updated_at timestamptz not null default now()
);

create table if not exists public.ag_ai_calls (
  id            bigint generated always as identity primary key,
  who           text not null references public.ag_ai_accounts(who) on delete cascade,
  at            timestamptz not null default now(),
  open          boolean not null default true,
  held_usd      numeric not null,
  cost_usd      numeric not null default 0,
  model         text,
  input_tokens  int,
  output_tokens int
);
create index if not exists ag_ai_calls_who on public.ag_ai_calls (who, at);
create index if not exists ag_ai_calls_at on public.ag_ai_calls (at);

alter table public.ag_ai_settings enable row level security;
alter table public.ag_ai_accounts enable row level security;
alter table public.ag_ai_calls    enable row level security;
revoke all on public.ag_ai_settings, public.ag_ai_accounts, public.ag_ai_calls from anon, authenticated;

create or replace function public.ag_ai_who(p_user uuid, p_email text) returns text
language sql immutable as $$
  select encode(sha256(convert_to(coalesce(nullif(lower(trim(p_email)), ''), p_user::text), 'UTF8')), 'hex')
$$;

create or replace function public.ag_ai_credits(p_user uuid, p_email text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s ag_ai_settings; a ag_ai_accounts; v_cap numeric;
begin
  select * into s from ag_ai_settings where id = 1;
  select * into a from ag_ai_accounts where who = ag_ai_who(p_user, p_email);
  v_cap := coalesce(a.cap_usd, s.cap_usd);
  return jsonb_build_object(
    'total', floor(v_cap / s.credit_usd),
    'left',  greatest(0, floor((v_cap - coalesce(a.spent_usd, 0)) / s.credit_usd)));
end $$;

-- Before a call: check every limit and set aside the most the call could cost.
-- A call starts only while spent + held is under the cap, so the cap can be
-- passed by at most the last call (under a cent with Haiku).
create or replace function public.ag_ai_reserve(p_user uuid, p_email text, p_hold numeric) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s ag_ai_settings; a ag_ai_accounts; v_who text := ag_ai_who(p_user, p_email); v_month numeric; v_call bigint;
begin
  if p_hold is null or p_hold < 0 then raise exception 'bad hold'; end if;
  perform pg_advisory_xact_lock(hashtext('ag_ai'));  -- one check at a time, so parallel calls can't slip past
  select * into s from ag_ai_settings where id = 1;
  if s.paused then return jsonb_build_object('ok', false, 'code', 'paused'); end if;

  insert into ag_ai_accounts (who, user_id) values (v_who, p_user)
    on conflict (who) do update set user_id = excluded.user_id;

  -- A call that never reported back (crash) is charged what was set aside for it.
  with stale as (
    update ag_ai_calls set open = false, cost_usd = held_usd
     where who = v_who and open and at < now() - interval '15 minutes'
    returning held_usd)
  update ag_ai_accounts set
    spent_usd = spent_usd + coalesce((select sum(held_usd) from stale), 0),
    held_usd  = held_usd  - coalesce((select sum(held_usd) from stale), 0)
  where who = v_who;

  select * into a from ag_ai_accounts where who = v_who;
  if a.spent_usd + a.held_usd >= coalesce(a.cap_usd, s.cap_usd) then
    return jsonb_build_object('ok', false, 'code', 'out_of_credits');
  end if;
  if (select count(*) from ag_ai_calls where who = v_who and open) >= s.at_once
     or (select count(*) from ag_ai_calls where who = v_who and at > now() - interval '1 minute') >= s.per_minute then
    return jsonb_build_object('ok', false, 'code', 'slow_down');
  end if;
  select coalesce(sum(case when open then held_usd else cost_usd end), 0) into v_month
    from ag_ai_calls where at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc';
  if v_month >= s.month_limit_usd then
    return jsonb_build_object('ok', false, 'code', 'pool_empty');
  end if;

  insert into ag_ai_calls (who, held_usd) values (v_who, p_hold) returning id into v_call;
  update ag_ai_accounts set held_usd = held_usd + p_hold, updated_at = now() where who = v_who;
  return jsonb_build_object('ok', true, 'call', v_call);
end $$;

-- After a call: swap the amount set aside for what it really cost (0 if it never ran).
create or replace function public.ag_ai_settle(p_call bigint, p_cost numeric, p_model text, p_in int, p_out int) returns void
language plpgsql security definer set search_path = public as $$
declare c ag_ai_calls;
begin
  if p_cost is null or p_cost < 0 then raise exception 'bad cost'; end if;
  perform pg_advisory_xact_lock(hashtext('ag_ai'));
  select * into c from ag_ai_calls where id = p_call and open;
  if not found then return; end if;
  update ag_ai_calls set open = false, cost_usd = p_cost, model = p_model, input_tokens = p_in, output_tokens = p_out where id = p_call;
  update ag_ai_accounts set held_usd = held_usd - c.held_usd, spent_usd = spent_usd + p_cost, updated_at = now() where who = c.who;
end $$;

-- What the site calls to show "quiz credits left".
create or replace function public.ag_ai_my_credits() returns jsonb
language sql security definer set search_path = public as $$
  select public.ag_ai_credits(auth.uid(), auth.jwt() ->> 'email') where auth.uid() is not null
$$;

revoke all on function public.ag_ai_who(uuid, text)                          from public, anon, authenticated;
revoke all on function public.ag_ai_credits(uuid, text)                      from public, anon, authenticated;
revoke all on function public.ag_ai_reserve(uuid, text, numeric)             from public, anon, authenticated;
revoke all on function public.ag_ai_settle(bigint, numeric, text, int, int)  from public, anon, authenticated;
revoke all on function public.ag_ai_my_credits()                             from public, anon;
grant execute on function public.ag_ai_credits(uuid, text)                     to service_role;
grant execute on function public.ag_ai_reserve(uuid, text, numeric)            to service_role;
grant execute on function public.ag_ai_settle(bigint, numeric, text, int, int) to service_role;
grant execute on function public.ag_ai_my_credits()                            to authenticated;
