alter table public.prompts alter column created_by drop not null;
alter table public.prompts drop constraint prompts_created_by_fkey;
alter table public.prompts
  add constraint prompts_created_by_fkey
  foreign key (created_by) references auth.users(id) on delete set null;

create or replace function public.delete_user()
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Not authenticated';
  end if;

  delete from public.messages where sender_id = uid or receiver_id = uid;
  delete from public.matches where user1_id = uid or user2_id = uid;
  delete from public.swipes where swiper_id = uid or target_id = uid;
  delete from public.profiles where id = uid;
  delete from auth.users where id = uid;
end;
$function$;
