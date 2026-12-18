-- Afterglow: delete-my-account and feedback. Paste into the Supabase SQL editor and press Run. Safe to run again.
-- Deleting the auth user also removes their ag_items rows if that table references auth.users with on delete cascade;
-- the function removes them first either way.

create or replace function public.ag_delete_me() returns void
language plpgsql security definer set search_path = public, auth as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  delete from public.ag_items where user_id = auth.uid();
  delete from auth.users where id = auth.uid();
end $$;
revoke all on function public.ag_delete_me() from public, anon;
grant execute on function public.ag_delete_me() to authenticated;

create table if not exists public.ag_feedback (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid(),
  message text not null check (length(message) between 1 and 2000),
  created timestamptz not null default now()
);
alter table public.ag_feedback enable row level security;
revoke all on public.ag_feedback from anon;
grant insert on public.ag_feedback to authenticated;
drop policy if exists "send own feedback" on public.ag_feedback;
create policy "send own feedback" on public.ag_feedback for insert to authenticated with check (user_id = auth.uid());
