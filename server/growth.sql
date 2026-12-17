-- Afterglow Focus: school board and weekly challenges. Paste into the Supabase SQL editor and press Run.
-- Run AFTER setup-database.sql. Safe to run again. Nothing here touches ag_items (accounts and sync).
--
-- Only camera-checked study time counts here (vweek_ms, vtotal_ms). The friends board keeps using week_ms.
-- Everything stays closed: the page can only call the functions below, never read the tables.

alter table public.ag_players add column if not exists school text;
alter table public.ag_players add column if not exists vweek_ms bigint not null default 0;
alter table public.ag_players add column if not exists vtotal_ms bigint not null default 0;
alter table public.ag_players add column if not exists last_week date;
alter table public.ag_players add column if not exists last_vweek_ms bigint not null default 0;
create index if not exists ag_players_school on public.ag_players (lower(school)) where school is not null;

-- 70 hours of checked study a week is the most one person can add to a school or a challenge.
-- The old 6-argument version is replaced by one with optional extras, so the live page keeps working.
drop function if exists public.ag_publish(text, text, text, date, bigint, int);
create or replace function public.ag_publish(p_code text, p_secret text, p_name text, p_week date, p_week_ms bigint, p_streak int,
  p_school text default null, p_vweek_ms bigint default null, p_vtotal_ms bigint default null)
returns void language plpgsql security definer set search_path = public as $$
declare s text := nullif(regexp_replace(trim(coalesce(p_school, '')), '\s+', ' ', 'g'), '');
begin
  if p_code !~ '^[A-Z0-9]{10}$' or length(p_secret) < 20 or length(trim(p_name)) not between 1 and 24
     or p_week_ms not between 0 and 604800000 or p_streak not between 0 and 5000
     or (s is not null and length(s) not between 2 and 60)
     or coalesce(p_vweek_ms, 0) not between 0 and 604800000
     or coalesce(p_vtotal_ms, 0) not between 0 and 72000000000 then
    raise exception 'bad input';
  end if;
  insert into ag_players as p (code, secret_hash, name, week, week_ms, streak, school, vweek_ms, vtotal_ms)
  values (p_code, encode(sha256(convert_to(p_secret, 'UTF8')), 'hex'), trim(p_name), p_week, p_week_ms, p_streak,
          s, least(coalesce(p_vweek_ms, 0), 252000000), coalesce(p_vtotal_ms, 0))
  on conflict (code) do update set
    -- a new week moves this week's checked time into last week, so challenges can name who lost
    last_week     = case when excluded.week > p.week then p.week else p.last_week end,
    last_vweek_ms = case when excluded.week > p.week then p.vweek_ms else p.last_vweek_ms end,
    name = excluded.name, week = excluded.week, week_ms = excluded.week_ms, streak = excluded.streak,
    school    = case when p_school is null then p.school else s end,          -- '' clears it
    vweek_ms  = case when p_vweek_ms is null then (case when excluded.week > p.week then 0 else p.vweek_ms end) else excluded.vweek_ms end,
    vtotal_ms = case when p_vtotal_ms is null then p.vtotal_ms else excluded.vtotal_ms end,
    updated = now()
    where p.secret_hash = excluded.secret_hash and excluded.week >= p.week;   -- an old device can't wind the week back
end $$;

-- Schools ranked by checked study hours: this week (p_order 'week') or all time ('all').
-- Spelling differences in case and spaces are merged; the most common spelling is shown.
create or replace function public.ag_schools(p_week date, p_order text default 'week')
returns table (school text, students int, week_ms bigint, total_ms bigint)
language sql stable security definer set search_path = public as $$
  select mode() within group (order by p.school), count(*)::int,
         coalesce(sum(case when p.week = p_week then p.vweek_ms else 0 end), 0)::bigint,
         coalesce(sum(p.vtotal_ms), 0)::bigint
  from ag_players p where p.school is not null
  group by lower(p.school)
  order by case when p_order = 'all' then coalesce(sum(p.vtotal_ms), 0) else coalesce(sum(case when p.week = p_week then p.vweek_ms else 0 end), 0) end desc
  limit 100;
$$;

-- Weekly challenges inside a friend group
create table if not exists public.ag_groups (
  code text primary key check (code ~ '^[A-Z0-9]{8}$'),
  name text not null check (length(name) between 1 and 40),
  forfeit text not null check (length(forfeit) between 1 and 60),
  owner text not null references public.ag_players(code) on delete cascade,
  created timestamptz not null default now()
);
create table if not exists public.ag_members (
  grp text not null references public.ag_groups(code) on delete cascade,
  player text not null references public.ag_players(code) on delete cascade,
  joined timestamptz not null default now(),
  primary key (grp, player)
);
alter table public.ag_groups enable row level security;
alter table public.ag_members enable row level security;
revoke all on public.ag_groups, public.ag_members from anon, authenticated;

create or replace function public.ag_ok(p_code text, p_secret text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from ag_players where code = p_code and secret_hash = encode(sha256(convert_to(coalesce(p_secret, ''), 'UTF8')), 'hex'));
$$;

create or replace function public.ag_group_create(p_code text, p_secret text, p_group text, p_name text, p_forfeit text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not ag_ok(p_code, p_secret) then raise exception 'not allowed'; end if;
  if (select count(*) from ag_groups where owner = p_code) >= 10 then raise exception 'too many groups'; end if;
  if (select count(*) from ag_members where player = p_code) >= 20 then raise exception 'too many groups'; end if;
  insert into ag_groups (code, name, forfeit, owner) values (p_group, trim(p_name), trim(p_forfeit), p_code);
  insert into ag_members (grp, player) values (p_group, p_code);
end $$;

create or replace function public.ag_group_join(p_code text, p_secret text, p_group text)
returns text language plpgsql security definer set search_path = public as $$
declare n text;
begin
  if not ag_ok(p_code, p_secret) then raise exception 'not allowed'; end if;
  select name into n from ag_groups where code = upper(trim(p_group));
  if n is null then raise exception 'no such group'; end if;
  if (select count(*) from ag_members where grp = upper(trim(p_group))) >= 30 then raise exception 'group is full'; end if;
  if (select count(*) from ag_members where player = p_code) >= 20 then raise exception 'too many groups'; end if;
  insert into ag_members (grp, player) values (upper(trim(p_group)), p_code) on conflict do nothing;
  return n;
end $$;

create or replace function public.ag_group_leave(p_code text, p_secret text, p_group text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not ag_ok(p_code, p_secret) then raise exception 'not allowed'; end if;
  delete from ag_members where grp = p_group and player = p_code;
  delete from ag_groups g where g.code = p_group and not exists (select 1 from ag_members m where m.grp = g.code);
end $$;

-- Every group I'm in, with each member's checked time this week and last week. Friend codes are not returned.
create or replace function public.ag_groups_mine(p_code text, p_secret text, p_week date)
returns table (grp text, gname text, forfeit text, mine boolean, me boolean, name text, joined date, week_ms bigint, last_ms bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not ag_ok(p_code, p_secret) then raise exception 'not allowed'; end if;
  return query
  select g.code, g.name, g.forfeit, g.owner = p_code, p.code = p_code, p.name, m.joined::date,
         (case when p.week = p_week then p.vweek_ms else 0 end)::bigint,
         (case when p.week = p_week and p.last_week = p_week - 7 then p.last_vweek_ms
               when p.week = p_week - 7 then p.vweek_ms else 0 end)::bigint
  from ag_members mine join ag_groups g on g.code = mine.grp
  join ag_members m on m.grp = g.code join ag_players p on p.code = m.player
  where mine.player = p_code
  order by g.created, g.code;
end $$;

revoke all on function public.ag_publish(text, text, text, date, bigint, int, text, bigint, bigint) from public;
revoke all on function public.ag_schools(date, text) from public;
revoke all on function public.ag_ok(text, text) from public;
revoke all on function public.ag_group_create(text, text, text, text, text) from public;
revoke all on function public.ag_group_join(text, text, text) from public;
revoke all on function public.ag_group_leave(text, text, text) from public;
revoke all on function public.ag_groups_mine(text, text, date) from public;
grant execute on function public.ag_publish(text, text, text, date, bigint, int, text, bigint, bigint) to anon, authenticated;
grant execute on function public.ag_schools(date, text) to anon, authenticated;
grant execute on function public.ag_group_create(text, text, text, text, text) to anon, authenticated;
grant execute on function public.ag_group_join(text, text, text) to anon, authenticated;
grant execute on function public.ag_group_leave(text, text, text) to anon, authenticated;
grant execute on function public.ag_groups_mine(text, text, date) to anon, authenticated;
