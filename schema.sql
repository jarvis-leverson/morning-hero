-- Morning Hero: users, leads and signup trigger
create table if not exists public.heroes(
  id uuid primary key references auth.users(id) on delete cascade,
  email text, name text, source text,
  created_at timestamptz not null default now(),
  last_seen timestamptz, onboarded boolean default false,
  wake text, streak int default 0, week_pts int default 0,
  profile jsonb, state jsonb
);
alter table public.heroes enable row level security;
create policy "heroes read own" on public.heroes for select using (auth.uid() = id);
create policy "heroes update own" on public.heroes for update using (auth.uid() = id) with check (auth.uid() = id);

create table if not exists public.leads(
  id bigint generated always as identity primary key,
  name text, email text, source text,
  created_at timestamptz not null default now()
);
alter table public.leads enable row level security;
create policy "anyone can add a lead" on public.leads for insert to anon, authenticated with check (true);

create or replace function public.handle_new_hero() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.heroes(id,email,name,source)
  values (new.id, new.email, new.raw_user_meta_data->>'name', coalesce(new.raw_user_meta_data->>'source','app'))
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_hero();
