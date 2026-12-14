create table if not exists public.calendar_links(
  user_id uuid primary key references auth.users(id) on delete cascade,
  provider text not null default 'google',
  email text,
  refresh_token text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.calendar_links enable row level security;
revoke all on public.calendar_links from anon, authenticated;
