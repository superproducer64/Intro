-- The live secret is not stored here because this repo is public.
-- On a new database, use the same value as the WEBHOOK_SECRET set on the waitlist-notify function.
-- Enable async HTTP calls from Postgres
create extension if not exists pg_net;

-- On every new waitlist signup, call the waitlist-notify Edge Function
-- (confirmation email to signer + internal notification email).
create or replace function public.notify_waitlist_signup()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform net.http_post(
    url := 'https://mryeofmyqibadeiostsg.supabase.co/functions/v1/waitlist-notify',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-webhook-secret', 'REPLACE_WITH_WEBHOOK_SECRET'
    ),
    body := jsonb_build_object(
      'email', new.email,
      'name', new.name,
      'experience', new.experience,
      'created_at', new.created_at
    )
  );
  return new;
end;
$$;

drop trigger if exists trg_waitlist_signup_notify on public.signups;

create trigger trg_waitlist_signup_notify
after insert on public.signups
for each row execute function public.notify_waitlist_signup();
