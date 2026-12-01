-- Throttle keys contain IP addresses too. Remove them daily once their
-- 15-minute lockout is long over, even when nobody else visits the site.
-- Applied via SQL to the isolated project after the migration API was down.
select cron.schedule('prankbux-expire-login-attempts', '10 3 * * *', $$delete from public.login_attempts where last_attempt < now() - interval '1 day'$$);
