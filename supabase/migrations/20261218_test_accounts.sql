-- Practice accounts (any email at test.com) stay out of the community and the command center.
create or replace function public.is_test_email(e text) returns boolean
language sql immutable set search_path = public
as $$ select coalesce(lower(e), '') ~ '@test\.com$' $$;

create or replace function public.hide_test_hero() returns trigger
language plpgsql set search_path = public
as $$ begin if public.is_test_email(new.email) then new.community_hidden := true; end if; return new; end $$;
drop trigger if exists hide_test_hero on public.heroes;
create trigger hide_test_hero before insert or update of email on public.heroes
  for each row execute function public.hide_test_hero();
update public.heroes set community_hidden = true where public.is_test_email(email) and not community_hidden;

create or replace function public.cc_feed(since timestamp with time zone DEFAULT (now() - '400 days'::interval))
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select jsonb_build_object(
    'at', now(),
    'leads', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'email', lower(l.email), 'source', l.source, 'at', l.created_at) order by l.created_at)
                       from leads l where l.created_at >= since and not public.is_test_email(l.email)), '[]'::jsonb),
    'heroes', coalesce((select jsonb_agg(jsonb_build_object(
        'id', h.id, 'name', h.name, 'email', lower(h.email), 'source', h.source, 'at', h.created_at,
        'last_seen', h.last_seen, 'onboarded', h.onboarded, 'streak', h.streak, 'week_pts', h.week_pts,
        'phone', case when h.sms_ok then h.phone end, 'sms_ok', h.sms_ok,
        'days', coalesce((select jsonb_object_agg(d.key, coalesce(jsonb_array_length(d.value->'done'), 0))
                          from jsonb_each(coalesce(public.cc_safe_json(h.state->>'mh_min')->'hist', '{}'::jsonb)) d
                          where d.key >= to_char(now() - interval '35 days', 'YYYY-MM-DD')
                            and jsonb_typeof(d.value->'done') = 'array'), '{}'::jsonb)
      ) order by h.created_at) from heroes h where not public.is_test_email(h.email)), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'email', lower(coalesce(p.email, (select q.email from payments q where q.customer = p.customer and q.email is not null limit 1))), 'name', p.name, 'amount', p.amount_cents, 'desc', p.description, 'kind', p.kind, 'refunded', p.refunded, 'at', p.paid_at) order by p.paid_at)
                          from payments p where p.paid_at >= now() - interval '120 days' and p.status = 'succeeded'), '[]'::jsonb),
    'subscriptions', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'email', lower(coalesce(s.email, (select q.email from payments q where q.customer = s.customer and q.email is not null order by q.paid_at desc limit 1))), 'name', s.name, 'status', s.status, 'amount', s.amount_cents, 'interval', s.interval, 'desc', s.description, 'started', s.started_at, 'canceled', s.canceled_at))
                          from subscriptions s), '[]'::jsonb)
  )
$function$;
