-- Founding 100: how many real Morning Heroes have joined (test accounts left out).
create or replace function public.hero_count() returns integer
language sql stable security definer set search_path = public
as $$ select count(*)::int from public.heroes where onboarded is not null and onboarded::text not in ('false','') and not public.is_test_email(email) $$;
revoke all on function public.hero_count() from public, anon;
grant execute on function public.hero_count() to authenticated;
