-- 1) Rate limits on user-generated content (admins exempt)
create or replace function public.enforce_rate_limit() returns trigger
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); max_n int := tg_argv[1]::int; win interval := tg_argv[2]::interval; col text := tg_argv[0]; n int;
begin
  if uid is null or public.is_admin() then return new; end if;
  execute format('select count(*) from %I.%I where %I = $1 and created_at > now() - $2', tg_table_schema, tg_table_name, col)
    into n using uid, win;
  if n >= max_n then
    raise exception 'rate_limited: slow down a little and try again shortly';
  end if;
  return new;
end; $$;

drop trigger if exists trg_rate_limit on public.cafe_messages;
create trigger trg_rate_limit before insert on public.cafe_messages for each row execute function public.enforce_rate_limit('user_id','15','1 minute');
drop trigger if exists trg_rate_limit on public.prompt_responses;
create trigger trg_rate_limit before insert on public.prompt_responses for each row execute function public.enforce_rate_limit('user_id','30','1 hour');
drop trigger if exists trg_rate_limit on public.circles;
create trigger trg_rate_limit before insert on public.circles for each row execute function public.enforce_rate_limit('host_id','3','1 day');
drop trigger if exists trg_rate_limit on public.reports;
create trigger trg_rate_limit before insert on public.reports for each row execute function public.enforce_rate_limit('reporter_id','20','1 day');

-- 2) Trigger-only functions: nobody needs to call these over the API
revoke execute on function public.enforce_not_suspended(), public.enforce_rate_limit(), public.handle_mutual_like(), public.handle_new_user(),
  public.notify_waitlist_signup(), public.sync_circle_member_count(), public.sync_prompt_response_count()
  from public, anon, authenticated;

-- 3) Signed-in only
revoke execute on function public.delete_user(), public.is_admin() from public, anon;
grant execute on function public.delete_user(), public.is_admin() to authenticated;

-- 4) Pin search_path on older functions
alter function public.sync_circle_member_count() set search_path = public;
alter function public.sync_prompt_response_count() set search_path = public;
alter function public.is_circle_member(uuid) set search_path = public;
alter function public.is_circle_host(uuid) set search_path = public;
alter function public.contains_blocked_content(text) set search_path = public;
alter function public.enforce_content_filter_cafe_messages() set search_path = public;
alter function public.enforce_content_filter_prompt_responses() set search_path = public;
alter function public.enforce_content_filter_prompts() set search_path = public;
alter function public.enforce_content_filter_sessions() set search_path = public;
alter function public.enforce_content_filter_circles() set search_path = public;
notify pgrst, 'reload schema';
