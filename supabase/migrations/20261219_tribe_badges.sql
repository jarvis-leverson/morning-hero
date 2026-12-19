-- Profile cards also show each hero's latest badges.
drop function if exists public.tribe_members(text);
create function public.tribe_members(p_day text)
 returns table(id uuid, name text, photo text, wake text, streak integer, week_pts integer, last_seen timestamp with time zone, up boolean, me boolean, city text, role text, about text, joined timestamp with time zone, badges jsonb)
 language sql stable security definer set search_path to 'public'
as $function$
  with h as (
    select h.*, public.safe_jsonb(h.state->>'mh_min') as m
    from public.heroes h
    where auth.uid() is not null
      and h.onboarded and coalesce(btrim(h.name), '') <> ''
      and (not h.community_hidden or h.id = auth.uid())
      and h.last_seen > now() - interval '21 days'
  )
  select h.id, btrim(h.name), h.profile->>'photo', h.wake, coalesce(h.streak, 0), coalesce(h.week_pts, 0), h.last_seen,
         coalesce(h.m->>'ritDay' = p_day, false) or coalesce(h.m->>'waited' = p_day, false) or coalesce(h.m->'amDays' ? p_day, false) or coalesce(h.m->'amPts' ? p_day, false),
         h.id = auth.uid(),
         left(h.profile->>'city', 60), left(h.profile->>'role', 60), left(h.profile->>'about', 200), h.created_at,
         case when jsonb_typeof(h.m->'badges') = 'object' then h.m->'badges' end
  from h
  order by coalesce(h.week_pts, 0) desc, h.last_seen desc
  limit 60;
$function$;
revoke all on function public.tribe_members(text) from public, anon;
grant execute on function public.tribe_members(text) to authenticated;

-- Wins, badges and rank ups now post to the Tribe automatically.
alter table public.posts drop constraint if exists posts_kind_check;
alter table public.posts add constraint posts_kind_check check (kind = any (array['am','win','five','text','badge','rank']));
