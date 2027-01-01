create unique index signups_email_unique on public.signups (lower(trim(email)));
