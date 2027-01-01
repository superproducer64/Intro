create table if not exists public.suggestions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null check (kind in ('circle','prompt')),
  circle_id uuid references public.circles(id) on delete cascade,
  title text not null check (char_length(title) between 3 and 200),
  details text check (char_length(details) <= 500),
  status text not null default 'pending' check (status in ('pending','approved','declined')),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  check (kind = 'circle' or circle_id is not null)
);
alter table public.suggestions enable row level security;
create policy "users add own suggestions" on public.suggestions for insert to authenticated
  with check (auth.uid() = user_id and status = 'pending' and reviewed_by is null);
create policy "users see own suggestions" on public.suggestions for select to authenticated using (auth.uid() = user_id);
create policy "admins see all suggestions" on public.suggestions for select to authenticated using (public.is_admin());

create or replace function public.enforce_content_filter_suggestions() returns trigger
language plpgsql set search_path = public as $$
begin
  if public.contains_blocked_content(coalesce(new.title,'') || ' ' || coalesce(new.details,'')) then
    raise exception 'blocked_content_filter: suggestion contains disallowed content';
  end if;
  return new;
end; $$;
create trigger trg_content_filter before insert on public.suggestions for each row execute function public.enforce_content_filter_suggestions();
create trigger trg_not_suspended before insert on public.suggestions for each row execute function public.enforce_not_suspended();
create trigger trg_rate_limit before insert on public.suggestions for each row execute function public.enforce_rate_limit('user_id','5','1 day');
revoke execute on function public.enforce_content_filter_suggestions() from public, anon, authenticated;

-- Staff review: approve creates the real circle/prompt, decline just closes it
create or replace function public.admin_review_suggestion(suggestion_id uuid, approve boolean, prompt_date date default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare s public.suggestions; new_id uuid; d date;
begin
  if not public.is_admin() then raise exception 'not_authorized'; end if;
  select * into s from public.suggestions where id = suggestion_id for update;
  if not found then raise exception 'suggestion_not_found'; end if;
  if s.status <> 'pending' then raise exception 'already_reviewed'; end if;
  if approve then
    if s.kind = 'circle' then
      insert into public.circles(name, description, host_id, member_count, is_public)
      values (left(s.title, 60), s.details, auth.uid(), 0, true) returning id into new_id;
      insert into public.circle_members(circle_id, user_id, role) values (new_id, auth.uid(), 'host');
      if s.user_id <> auth.uid() then
        insert into public.circle_members(circle_id, user_id, role) values (new_id, s.user_id, 'member') on conflict do nothing;
      end if;
    else
      d := coalesce(prompt_date, (now() at time zone 'America/Chicago')::date + 1);
      insert into public.prompts(circle_id, body, active_date, created_by) values (s.circle_id, s.title, d, auth.uid()) returning id into new_id;
    end if;
  end if;
  update public.suggestions set status = case when approve then 'approved' else 'declined' end,
    reviewed_by = auth.uid(), reviewed_at = now() where id = suggestion_id;
  return new_id;
end; $$;

create or replace function public.admin_list_suggestions(include_reviewed boolean default false)
returns table (id uuid, created_at timestamptz, kind text, title text, details text, status text,
  circle_id uuid, circle_name text, user_id uuid, user_name text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not_authorized'; end if;
  return query select s.id, s.created_at, s.kind, s.title, s.details, s.status, s.circle_id, c.name, s.user_id, p.name
    from public.suggestions s left join public.circles c on c.id = s.circle_id left join public.profiles p on p.id = s.user_id
    where include_reviewed or s.status = 'pending' order by s.created_at desc;
end; $$;
revoke execute on function public.admin_review_suggestion(uuid, boolean, date), public.admin_list_suggestions(boolean) from public, anon;
grant execute on function public.admin_review_suggestion(uuid, boolean, date), public.admin_list_suggestions(boolean) to authenticated;

-- Circles now come only from staff (directly or via an approved suggestion); there is no create button for users
drop policy if exists circles_insert_authed on public.circles;
create policy "admins create circles" on public.circles for insert to authenticated with check (public.is_admin());

notify pgrst, 'reload schema';
