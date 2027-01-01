create policy "admins read all prompts" on public.prompts for select to authenticated using (public.is_admin());
create policy "admins insert prompts" on public.prompts for insert to authenticated with check (public.is_admin());
create policy "admins update prompts" on public.prompts for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admins delete prompts" on public.prompts for delete to authenticated using (public.is_admin());
create policy "admins read all circles" on public.circles for select to authenticated using (public.is_admin());
create policy "admins update circles" on public.circles for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admins delete circles" on public.circles for delete to authenticated using (public.is_admin());
notify pgrst, 'reload schema';
