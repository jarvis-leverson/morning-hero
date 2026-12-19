-- Reserving a repeating huddle saves a seat for every session in the series.
create table if not exists public.huddle_members (
  series_id uuid not null references public.huddle_series(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (series_id, user_id)
);
alter table public.huddle_members enable row level security;
grant select, insert, update, delete on public.huddle_members to service_role;

-- anyone already holding a seat in a series becomes a member
insert into public.huddle_members (series_id, user_id)
select distinct s.series_id, r.user_id
from public.huddle_regs r join public.huddle_sessions s on s.id = r.session_id
where s.series_id is not null
on conflict do nothing;

create or replace function public.huddle_fill() returns void
language plpgsql security definer set search_path = public
as $$
begin
  insert into public.huddle_sessions (series_id, coach, title, blurb, starts_at, duration)
  select s.id, s.coach,
         coalesce(nullif(s.themes -> (extract(dow from d)::int)::text ->> 't', ''), s.title),
         coalesce(nullif(s.themes -> (extract(dow from d)::int)::text ->> 'b', ''), s.blurb),
         ((d::date + s.start_local) at time zone s.tz), s.duration
  from public.huddle_series s,
       generate_series((now() at time zone s.tz)::date, (now() at time zone s.tz)::date + 14, interval '1 day') d
  where s.active and extract(dow from d)::int = any (s.days)
    and ((d::date + s.start_local) at time zone s.tz) > now() - interval '3 hours'
  on conflict (series_id, starts_at) do nothing;

  insert into public.huddle_regs (session_id, user_id)
  select x.id, m.user_id
  from public.huddle_sessions x join public.huddle_members m on m.series_id = x.series_id
  where x.status in ('scheduled', 'live') and x.starts_at > now() - interval '3 hours'
  on conflict do nothing;
end $$;
revoke all on function public.huddle_fill() from public, anon, authenticated;
grant execute on function public.huddle_fill() to service_role;
