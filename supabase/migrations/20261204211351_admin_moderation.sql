-- Who counts as staff
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = auth.uid() and role in ('admin','moderator'));
$$;
grant execute on function public.is_admin() to authenticated;

-- Report outcome tracking
alter table public.reports add column if not exists resolution text
  check (resolution in ('dismissed','content_removed','user_suspended'));
alter table public.reports add column if not exists resolved_at timestamptz;
alter table public.reports add column if not exists resolved_by uuid references auth.users(id) on delete set null;

create policy "admins view all reports" on public.reports for select to authenticated using (public.is_admin());

-- Suspensions
create table if not exists public.suspended_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  reason text,
  suspended_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.suspended_users enable row level security;
create policy "admins view suspensions" on public.suspended_users for select to authenticated using (public.is_admin());
create policy "users see own suspension" on public.suspended_users for select to authenticated using (auth.uid() = user_id);

create or replace function public.enforce_not_suspended() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and exists (select 1 from public.suspended_users where user_id = auth.uid()) then
    raise exception 'account_suspended: this account has been suspended';
  end if;
  return new;
end; $$;

do $$ declare t text; begin
  foreach t in array array['cafe_messages','prompt_responses','prompts','circles','sessions','circle_members'] loop
    execute format('drop trigger if exists trg_not_suspended on public.%I', t);
    execute format('create trigger trg_not_suspended before insert on public.%I for each row execute function public.enforce_not_suspended()', t);
  end loop;
end $$;

-- Moderation actions (staff only)
create or replace function public.admin_list_reports(include_resolved boolean default false)
returns table (id uuid, created_at timestamptz, status text, resolution text, reason text, details text,
  content_type text, content_id uuid, content_excerpt text,
  reporter_id uuid, reporter_name text, reported_id uuid, reported_name text, reported_suspended boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not_authorized'; end if;
  return query
  select r.id, r.created_at, r.status, r.resolution, r.reason, r.details,
         r.content_type, r.content_id, r.content_excerpt,
         r.reporter_id, rp.name, r.reported_id, rd.name,
         exists (select 1 from public.suspended_users s where s.user_id = r.reported_id)
  from public.reports r
  left join public.profiles rp on rp.id = r.reporter_id
  left join public.profiles rd on rd.id = r.reported_id
  where include_resolved or r.status <> 'resolved'
  order by r.created_at desc;
end; $$;

create or replace function public.admin_resolve_report(report_id uuid, action text)
returns void language plpgsql security definer set search_path = public as $$
declare r public.reports;
begin
  if not public.is_admin() then raise exception 'not_authorized'; end if;
  if action not in ('dismissed','content_removed','user_suspended') then raise exception 'bad_action'; end if;
  select * into r from public.reports where id = report_id;
  if not found then raise exception 'report_not_found'; end if;

  if action = 'content_removed' then
    if r.content_type = 'cafe_message' then delete from public.cafe_messages where id = r.content_id;
    elsif r.content_type = 'prompt_response' then delete from public.prompt_responses where id = r.content_id;
    else raise exception 'no_content_on_report';
    end if;
  elsif action = 'user_suspended' then
    insert into public.suspended_users(user_id, reason, suspended_by)
    values (r.reported_id, r.reason, auth.uid()) on conflict (user_id) do nothing;
    if r.content_type = 'cafe_message' then delete from public.cafe_messages where id = r.content_id;
    elsif r.content_type = 'prompt_response' then delete from public.prompt_responses where id = r.content_id;
    end if;
  end if;

  update public.reports set status = 'resolved', resolution = action, resolved_at = now(), resolved_by = auth.uid()
  where id = report_id;
end; $$;

create or replace function public.admin_unsuspend_user(target uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not_authorized'; end if;
  delete from public.suspended_users where user_id = target;
end; $$;

revoke execute on function public.admin_list_reports(boolean), public.admin_resolve_report(uuid,text), public.admin_unsuspend_user(uuid) from public, anon;
grant execute on function public.admin_list_reports(boolean), public.admin_resolve_report(uuid,text), public.admin_unsuspend_user(uuid) to authenticated;

-- On a new database, give yourself admin access with your own auth user ID:
-- insert into public.user_roles(user_id, role) values ('<your-user-id>','admin')
-- on conflict (user_id) do update set role = 'admin';

notify pgrst, 'reload schema';
