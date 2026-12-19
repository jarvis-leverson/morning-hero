-- Huddle schedule: coaches run repeating or one time sessions, heroes reserve a spot.
create table if not exists public.huddle_series (
  id uuid primary key default gen_random_uuid(),
  coach uuid not null references auth.users(id) on delete cascade,
  title text not null default 'Morning Huddle' check (char_length(title) between 1 and 60),
  days int[] not null default '{1,2,3,4,5}',
  start_local time not null default '05:00',
  tz text not null default 'America/Los_Angeles',
  duration int not null default 30 check (duration between 10 and 180),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists public.huddle_sessions (
  id uuid primary key default gen_random_uuid(),
  series_id uuid references public.huddle_series(id) on delete set null,
  coach uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 60),
  starts_at timestamptz not null,
  duration int not null default 30 check (duration between 10 and 180),
  status text not null default 'scheduled' check (status in ('scheduled','live','ended','canceled')),
  room text, url text, started_at timestamptz, ended_at timestamptz,
  created_at timestamptz not null default now(),
  unique (series_id, starts_at)
);
create index if not exists huddle_sessions_starts on public.huddle_sessions (starts_at);
create table if not exists public.huddle_regs (
  session_id uuid not null references public.huddle_sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (session_id, user_id)
);
alter table public.huddle_series enable row level security;
alter table public.huddle_sessions enable row level security;
alter table public.huddle_regs enable row level security;
grant select, insert, update, delete on public.huddle_series, public.huddle_sessions, public.huddle_regs to service_role;

-- Make sure the next two weeks of sessions exist for every active series.
create or replace function public.huddle_fill() returns void
language sql security definer set search_path = public
as $$
  insert into public.huddle_sessions (series_id, coach, title, starts_at, duration)
  select s.id, s.coach, s.title, ((d::date + s.start_local) at time zone s.tz), s.duration
  from public.huddle_series s,
       generate_series((now() at time zone s.tz)::date, (now() at time zone s.tz)::date + 14, interval '1 day') d
  where s.active and extract(dow from d)::int = any (s.days)
    and ((d::date + s.start_local) at time zone s.tz) > now() - interval '3 hours'
  on conflict (series_id, starts_at) do nothing;
$$;
revoke all on function public.huddle_fill() from public, anon, authenticated;
grant execute on function public.huddle_fill() to service_role;

-- Jarvis's weekday 5 AM Pacific huddle.
insert into public.huddle_series (coach, title, days, start_local, tz, duration)
select h.id, 'Morning Huddle', '{1,2,3,4,5}', '05:00', 'America/Los_Angeles', 30
from public.heroes h
where lower(h.email) = 'jarvis@themorninghero.com'
  and not exists (select 1 from public.huddle_series);

-- The first version's single room table is replaced by sessions.
drop table if exists public.huddles;
