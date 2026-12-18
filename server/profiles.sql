-- Friend profiles: planets reached and total focus hours.
-- Run once in the Supabase SQL editor, after setup-database.sql. Safe to run again.

alter table ag_players add column if not exists planets int not null default 0;
alter table ag_players add column if not exists total_ms bigint not null default 0;

create or replace function ag_profile_set(p_code text, p_secret text, p_planets int, p_total_ms bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  update ag_players
     set planets = least(greatest(coalesce(p_planets, 0), 0), 8),
         total_ms = least(greatest(coalesce(p_total_ms, 0), 0), 360000000000)
   where code = p_code
     and secret_hash = encode(sha256(convert_to(coalesce(p_secret, ''), 'UTF8')), 'hex');
end $$;

create or replace function ag_profiles(p_codes text[])
returns table (code text, name text, week text, week_ms bigint, streak int, planets int, total_ms bigint)
language sql security definer stable set search_path = public as $$
  select p.code::text, p.name::text, p.week::text, p.week_ms::bigint, p.streak::int, p.planets, p.total_ms
    from ag_players p
   where p.code = any(p_codes[1:100]);
$$;

revoke all on function ag_profile_set(text, text, int, bigint) from public;
revoke all on function ag_profiles(text[]) from public;
grant execute on function ag_profile_set(text, text, int, bigint) to anon, authenticated;
grant execute on function ag_profiles(text[]) to anon, authenticated;
