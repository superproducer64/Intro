create or replace function public.is_user_suspended(uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.suspended_users where user_id = uid);
$$;
revoke execute on function public.is_user_suspended(uuid) from anon;

drop policy if exists cm_select on public.circle_members;
create policy cm_select on public.circle_members for select using (
  user_id = auth.uid()
  or public.is_circle_host(circle_id)
  or (
    public.is_circle_member(circle_id)
    and not public.is_blocked(auth.uid(), user_id)
    and not public.is_user_suspended(user_id)
  )
);
