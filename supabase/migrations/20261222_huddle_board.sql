-- Guided huddle scoreboard: everyone's stars for a day, plus the month so far.
-- Day keys match the app: 'YYYY-M-D'. Month prefix looks like '2026-12-'.
create or replace function public.mh_day_stars(m jsonb, k text) returns int
language sql immutable as $$
  select least(5, greatest(0, coalesce(
    case when jsonb_typeof(m->'scores'->k->'stars') = 'number' then (m->'scores'->k->>'stars')::int end,
    case when m->>'day' = k and jsonb_typeof(m->'done') = 'array' then jsonb_array_length(m->'done') end,
    case when jsonb_typeof(m->'hist'->k->'done') = 'array' then jsonb_array_length(m->'hist'->k->'done') end,
    0)))
$$;

create or replace function public.huddle_board(p_session uuid, p_day text, p_month text, p_scope text default 'call')
returns table(id uuid, name text, photo text, streak int, week_pts int, day_stars int, month_stars int, five_days int, on_call boolean, me boolean)
language sql stable security definer set search_path = public as $$
  with ids as (
    select a.user_id as id from public.huddle_attend a where a.session_id = p_session
    union select s.coach from public.huddle_sessions s where s.id = p_session
  ),
  h as (
    select h.*, public.safe_jsonb(h.state->>'mh_min') as m, (h.id in (select id from ids)) as on_call
    from public.heroes h
    where auth.uid() is not null and coalesce(btrim(h.name), '') <> '' and not public.is_test_email(h.email)
      and (h.id in (select id from ids)
           or (p_scope = 'tribe' and h.onboarded and not h.community_hidden and h.last_seen > now() - interval '21 days'))
  )
  select h.id, btrim(h.name), h.profile->>'photo', coalesce(h.streak, 0), coalesce(h.week_pts, 0),
         public.mh_day_stars(h.m, p_day),
         coalesce(ms.total, 0), coalesce(ms.fives, 0), h.on_call, h.id = auth.uid()
  from h
  left join lateral (
    select sum(st)::int as total, count(*) filter (where st = 5)::int as fives
    from (select public.mh_day_stars(h.m, k) as st
          from (select jsonb_object_keys(case when jsonb_typeof(h.m->'hist') = 'object' then h.m->'hist' else '{}'::jsonb end) as k
                union select jsonb_object_keys(case when jsonb_typeof(h.m->'scores') = 'object' then h.m->'scores' else '{}'::jsonb end)
                union select h.m->>'day') ks
          where k like p_month || '%') x
  ) ms on true
  order by 6 desc, 7 desc, 2
  limit 80;
$$;
revoke all on function public.huddle_board(uuid, text, text, text) from public, anon;
grant execute on function public.huddle_board(uuid, text, text, text) to authenticated;
