-- Hide test or duplicate accounts from the community (they still see themselves).
alter table public.heroes add column if not exists community_hidden boolean not null default false;
-- tribe_members and tribe_feed were recreated with: and (not h.community_hidden or h.id = auth.uid())
