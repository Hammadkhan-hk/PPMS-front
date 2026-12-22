-- Accounts are made by the Super Admin, never by the public, and nobody signs in through an emailed link.
-- Anyone who can open a person's inbox would otherwise be able to take over their account.

-- Looked at when the save completes, because Supabase adds the ppms mark a moment after the new row.
create function private.guard_new_sign_in() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from auth.users u where u.id = new.id and u.raw_app_meta_data ->> 'ppms' = 'true')
     and exists (select 1 from auth.users u where u.id = new.id) then
    raise exception 'PPMS accounts are made by the Super Admin.' using errcode = '42501';
  end if;
  return null;
end $$;
create constraint trigger ppms_guard_new_user after insert on auth.users deferrable initially deferred
  for each row execute function private.guard_new_sign_in();

create function private.guard_links() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(new.recovery_token, '') <> '' and new.recovery_token is distinct from old.recovery_token then
    raise exception 'PPMS does not use emailed sign-in or reset links. Ask your administrator.' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger ppms_guard_links before update of recovery_token on auth.users for each row execute function private.guard_links();
revoke execute on function private.guard_new_sign_in(), private.guard_links() from public, anon, authenticated;
