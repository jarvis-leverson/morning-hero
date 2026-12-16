-- Morning Hero community: real posts, cheers and comments, plus safe member cards.
-- Everyone signed in can read the community. You can only write or delete your own things.
-- Member cards come from security definer functions that return public fields only (never email or saved app state).

create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  key text not null check (char_length(key) between 1 and 40),
  kind text not null check (kind in ('am','win','five','text')),
  body text check (char_length(body) <= 500),
  stars smallint check (stars between 0 and 5),
  streak integer check (streak between 0 and 100000),
  acts jsonb check (acts is null or (jsonb_typeof(acts) = 'array' and jsonb_array_length(acts) <= 5 and char_length(acts::text) <= 1000)),
  created_at timestamptz not null default now(),
  unique (user_id, day, key)
);
create index if not exists posts_created_idx on public.posts (created_at desc);

create table if not exists public.cheers (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists comments_post_idx on public.comments (post_id, created_at);

alter table public.posts enable row level security;
alter table public.cheers enable row level security;
alter table public.comments enable row level security;

drop policy if exists "posts read" on public.posts;
drop policy if exists "posts add own" on public.posts;
drop policy if exists "posts change own" on public.posts;
drop policy if exists "posts delete own" on public.posts;
create policy "posts read" on public.posts for select to authenticated using (true);
create policy "posts add own" on public.posts for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "posts change own" on public.posts for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "posts delete own" on public.posts for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "cheers read" on public.cheers;
drop policy if exists "cheers add own" on public.cheers;
drop policy if exists "cheers delete own" on public.cheers;
create policy "cheers read" on public.cheers for select to authenticated using (true);
create policy "cheers add own" on public.cheers for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "cheers delete own" on public.cheers for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "comments read" on public.comments;
drop policy if exists "comments add own" on public.comments;
drop policy if exists "comments delete own" on public.comments;
create policy "comments read" on public.comments for select to authenticated using (true);
create policy "comments add own" on public.comments for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "comments delete own" on public.comments for delete to authenticated using ((select auth.uid()) = user_id);

-- Read saved app state without ever failing on a bad record.
create or replace function public.safe_jsonb(t text) returns jsonb
language plpgsql immutable set search_path = public
as $$ begin return coalesce(t::jsonb, '{}'::jsonb); exception when others then return '{}'::jsonb; end $$;
revoke all on function public.safe_jsonb(text) from public, anon, authenticated;

-- Public member cards: name, photo, wake time, streak, weekly points, and whether they did their morning on p_day.
create or replace function public.tribe_members(p_day text)
returns table (id uuid, name text, photo text, wake text, streak integer, week_pts integer, last_seen timestamptz, up boolean, me boolean)
language sql stable security definer set search_path = public
as $$
  with h as (
    select h.*, public.safe_jsonb(h.state->>'mh_min') as m
    from public.heroes h
    where auth.uid() is not null
      and h.onboarded and coalesce(btrim(h.name), '') <> ''
      and h.last_seen > now() - interval '21 days'
  )
  select h.id, btrim(h.name), h.profile->>'photo', h.wake, coalesce(h.streak, 0), coalesce(h.week_pts, 0), h.last_seen,
         coalesce(h.m->>'ritDay' = p_day, false) or coalesce(h.m->>'waited' = p_day, false) or coalesce(h.m->'amDays' ? p_day, false) or coalesce(h.m->'amPts' ? p_day, false),
         h.id = auth.uid()
  from h
  order by coalesce(h.week_pts, 0) desc, h.last_seen desc
  limit 60;
$$;

-- Feed: recent posts with the author card, cheer and comment counts, and what I have done.
create or replace function public.tribe_feed(p_since timestamptz)
returns table (id uuid, user_id uuid, day date, key text, kind text, body text, stars smallint, streak integer, acts jsonb, created_at timestamptz,
               name text, photo text, cheers integer, cheered boolean, comments integer, ocomments integer, me boolean)
language sql stable security definer set search_path = public
as $$
  select p.id, p.user_id, p.day, p.key, p.kind, p.body, p.stars, p.streak, p.acts, p.created_at,
         coalesce(nullif(btrim(h.name), ''), 'A Morning Hero'), h.profile->>'photo',
         (select count(*)::int from public.cheers c where c.post_id = p.id),
         exists (select 1 from public.cheers c where c.post_id = p.id and c.user_id = auth.uid()),
         (select count(*)::int from public.comments k where k.post_id = p.id),
         (select count(*)::int from public.comments k where k.post_id = p.id and k.user_id <> p.user_id),
         p.user_id = auth.uid()
  from public.posts p
  left join public.heroes h on h.id = p.user_id
  where auth.uid() is not null and p.created_at >= greatest(p_since, now() - interval '3 days')
  order by p.created_at desc
  limit 100;
$$;

-- Comments on one post, with the author card.
create or replace function public.post_comments(p_post uuid)
returns table (id uuid, user_id uuid, body text, created_at timestamptz, name text, photo text, me boolean)
language sql stable security definer set search_path = public
as $$
  select k.id, k.user_id, k.body, k.created_at, coalesce(nullif(btrim(h.name), ''), 'A Morning Hero'), h.profile->>'photo', k.user_id = auth.uid()
  from public.comments k
  left join public.heroes h on h.id = k.user_id
  where auth.uid() is not null and k.post_id = p_post
  order by k.created_at
  limit 200;
$$;

revoke all on function public.tribe_members(text) from public, anon;
revoke all on function public.tribe_feed(timestamptz) from public, anon;
revoke all on function public.post_comments(uuid) from public, anon;
grant execute on function public.tribe_members(text) to authenticated;
grant execute on function public.tribe_feed(timestamptz) to authenticated;
grant execute on function public.post_comments(uuid) to authenticated;
