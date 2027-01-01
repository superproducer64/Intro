-- Tracks whether David has been emailed about a report, independent of
-- moderation `status` (open/resolved/etc.) — used by the hourly report-alert
-- scheduled task so it only ever emails about each report once.
alter table public.reports add column if not exists notified_at timestamptz;
