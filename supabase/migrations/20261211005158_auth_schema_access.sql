-- Hosted Supabase owns auth schema; the migration role cannot delegate its USAGE.
-- Keep auth.uid canonical and expose only this scalar identity lookup to the engine.
create function private.request_uid() returns uuid
language sql stable security definer set search_path = '' as $$
  select auth.uid()
$$;
revoke all on function private.request_uid() from public, anon, authenticated;
grant execute on function private.request_uid() to pupusa_engine;

create or replace function private.require_uid() returns uuid
language plpgsql stable set search_path = '' as $$
declare v_uid uuid := private.request_uid();
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '28000';
  end if;
  return v_uid;
end
$$;
