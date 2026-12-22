-- Send every new signup (app account or website lead) to GoHighLevel.
create or replace function public.ghl_push() returns trigger
language plpgsql security definer set search_path = public, net
as $$
begin
  perform net.http_post(
    url := 'https://avxwdbjzvwlzzswvihbx.supabase.co/functions/v1/ghl-sync',
    body := jsonb_build_object('type', tg_argv[0], 'id', new.id),
    headers := '{"Content-Type":"application/json"}'::jsonb);
  return new;
exception when others then
  return new; -- never block a signup because of the email system
end $$;

drop trigger if exists heroes_ghl on public.heroes;
create trigger heroes_ghl after insert on public.heroes
  for each row execute function public.ghl_push('hero');
-- name or phone filled in later (onboarding): send the update once, only when it actually changed
drop trigger if exists heroes_ghl_upd on public.heroes;
create trigger heroes_ghl_upd after update of name, phone, email on public.heroes
  for each row when (old.name is distinct from new.name or old.phone is distinct from new.phone or old.email is distinct from new.email)
  execute function public.ghl_push('hero');

drop trigger if exists leads_ghl on public.leads;
create trigger leads_ghl after insert on public.leads
  for each row execute function public.ghl_push('lead');

grant select on public.leads to service_role;
