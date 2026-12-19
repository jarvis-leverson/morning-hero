-- Live Morning Huddle: facilitators start a Daily room, heroes join inside the app.
alter table public.heroes add column if not exists facilitator boolean not null default false;
update public.heroes set facilitator = true where lower(email) = 'jarvis@themorninghero.com';

create table if not exists public.huddles (
  id uuid primary key default gen_random_uuid(),
  room text not null unique,
  url text not null,
  host uuid references auth.users(id) on delete set null,
  host_name text,
  started_at timestamptz not null default now(),
  ended_at timestamptz
);
alter table public.huddles enable row level security;
-- No client policies: only the huddle edge function (service role) reads and writes this table.
grant select, insert, update, delete on public.huddles to service_role;
