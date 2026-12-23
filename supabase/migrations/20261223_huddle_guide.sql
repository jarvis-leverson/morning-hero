-- Guided huddles: the host's current step, timer, music and scoreboard tab, for late joiners
alter table public.huddle_sessions add column if not exists guide jsonb;
