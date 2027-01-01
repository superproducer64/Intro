create or replace function public._diag_whoami()
returns table(cu text, su text, jwt_role text, jwt_claims text)
language sql
security invoker
as $$
  select current_user::text, session_user::text,
    current_setting('request.jwt.claim.role', true),
    current_setting('request.jwt.claims', true);
$$;

grant execute on function public._diag_whoami() to anon;
