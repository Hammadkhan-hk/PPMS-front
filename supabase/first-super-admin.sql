-- Makes the first Super Admin. Run once, by hand. Never save this file with a real email or hash in it.
-- Hash the password on your own computer first, so the password itself is never sent:
--   node -e "console.log(require('bcryptjs').hashSync(process.argv[1], 10))" "the password"
with person as (
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change, email_change_token_new)
  values ('00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated', '<email>', '<bcrypt hash>', now(),
    '{"provider":"email","providers":["email"],"ppms":true}', '{}', now(), now(), '', '', '', '')
  returning id, email
), sign_in as (
  insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  select id::text, id, jsonb_build_object('sub', id::text, 'email', email, 'email_verified', true, 'phone_verified', false), 'email', now(), now(), now() from person
  returning user_id
)
select user_id from sign_in;
insert into public.profiles (id, role, full_name, email) select id, 'super_admin', 'Super Admin', email from auth.users where email = '<email>';
