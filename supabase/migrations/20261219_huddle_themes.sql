-- Huddle themes: a short description per session, and optional themes per weekday on a series.
alter table public.huddle_sessions add column if not exists blurb text check (blurb is null or char_length(blurb) <= 160);
alter table public.huddle_series add column if not exists blurb text check (blurb is null or char_length(blurb) <= 160);
alter table public.huddle_series add column if not exists themes jsonb not null default '{}'::jsonb;

create or replace function public.huddle_fill() returns void
language sql security definer set search_path = public
as $$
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
$$;
revoke all on function public.huddle_fill() from public, anon, authenticated;
grant execute on function public.huddle_fill() to service_role;
