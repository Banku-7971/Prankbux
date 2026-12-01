-- Delete raw IP events after 90 days, even when nobody opens the site.
-- api_log_event also prunes on every new event.
create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule('prankbux-expire-access-events', '0 3 * * *', $$delete from public.access_events where occurred_at < now() - interval '90 days'$$);
