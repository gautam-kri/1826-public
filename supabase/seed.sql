-- ===========================================================================
-- 1826: seed
--
-- Gives every new auth user their `settings` row, then does the same for any
-- user that already exists, so it does not matter whether the account is made
-- before or after this runs. The starting goals and routines are written by the
-- app the first time a page is opened (src/lib/db/life.ts).
--
-- Applied by `npm run db:push`, which passes --include-seed. Safe to repeat.
-- ===========================================================================

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  insert into public.settings (user_id)
  values (new.id)
  on conflict (user_id) do nothing;
  return new;
end;
$fn$;

drop trigger if exists on_auth_user_created on auth.users;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

insert into public.settings (user_id)
select id from auth.users
on conflict (user_id) do nothing;
