-- Friends board. Paste into the Supabase SQL editor and press Run.
-- The table is closed to everyone; the page can only call the two functions below.
create table if not exists public.ag_players (
  code text primary key,
  secret_hash text not null,
  name text not null,
  week date not null,
  week_ms bigint not null,
  streak int not null,
  updated timestamptz not null default now()
);
alter table public.ag_players enable row level security;
revoke all on public.ag_players from anon, authenticated;

create or replace function public.ag_publish(p_code text, p_secret text, p_name text, p_week date, p_week_ms bigint, p_streak int)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_code !~ '^[A-Z0-9]{10}$' or length(p_secret) < 20 or length(trim(p_name)) not between 1 and 24
     or p_week_ms not between 0 and 604800000 or p_streak not between 0 and 5000 then
    raise exception 'bad input';
  end if;
  insert into ag_players as p (code, secret_hash, name, week, week_ms, streak)
  values (p_code, encode(sha256(convert_to(p_secret, 'UTF8')), 'hex'), trim(p_name), p_week, p_week_ms, p_streak)
  on conflict (code) do update
    set name = excluded.name, week = excluded.week, week_ms = excluded.week_ms, streak = excluded.streak, updated = now()
    where p.secret_hash = excluded.secret_hash;
end $$;

create or replace function public.ag_board(p_codes text[])
returns table (code text, name text, week date, week_ms bigint, streak int)
language sql security definer set search_path = public as $$
  select code, name, week, week_ms, streak from ag_players where code = any (p_codes[1:50]);
$$;

revoke all on function public.ag_publish(text, text, text, date, bigint, int) from public;
revoke all on function public.ag_board(text[]) from public;
grant execute on function public.ag_publish(text, text, text, date, bigint, int) to anon;
grant execute on function public.ag_board(text[]) to anon;
