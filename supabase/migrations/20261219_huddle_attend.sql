-- Who actually showed up to each huddle, and huddle recap posts in the Tribe feed.
create table if not exists public.huddle_attend (
  session_id uuid not null references public.huddle_sessions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (session_id, user_id)
);
alter table public.huddle_attend enable row level security;
grant select, insert, update, delete on public.huddle_attend to service_role;
alter table public.posts drop constraint if exists posts_kind_check;
alter table public.posts add constraint posts_kind_check check (kind = any (array['am','win','five','text','badge','rank','huddle']));
