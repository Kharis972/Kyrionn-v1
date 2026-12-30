-- KYRIONN : miroir des comptes de l'application (flowpilot."User") vers Supabase Auth (auth.users + auth.identities).
-- Source de vérité : flowpilot."User" (connexion gérée par l'application). Supabase Auth est une copie synchronisée,
-- avec le même hash bcrypt : le même mot de passe fonctionne des deux côtés.
-- Comptes de test en @example.com (domaine réservé) ignorés. Un échec de synchronisation n'empêche jamais l'inscription.
-- Le schéma public n'est pas modifié.

create or replace function flowpilot.sync_auth_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(new.email);
  v_id uuid;
  v_now timestamptz := now();
  v_meta jsonb;
begin
  if v_email like '%@example.com' then return new; end if;

  if tg_op = 'UPDATE' then
    select u.id into v_id from auth.users u where lower(u.email) = lower(old.email) limit 1;
  end if;
  if v_id is null then
    select u.id into v_id from auth.users u where lower(u.email) = v_email limit 1;
  end if;

  if v_id is null then
    v_id := case when new.id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                  and not exists (select 1 from auth.users u where u.id = new.id::uuid)
             then new.id::uuid else gen_random_uuid() end;
    v_meta := jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true, 'phone_verified', false);
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, recovery_token, email_change_token_new, email_change,
      email_change_token_current, reauthentication_token, is_sso_user, is_anonymous)
    values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email, new."hashedPassword",
      coalesce(new."emailVerified", new."createdAt", v_now),
      jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'kyrionn_user_id', new.id),
      v_meta || jsonb_build_object('name', new.name),
      coalesce(new."createdAt", v_now), v_now, '', '', '', '', '', '', false, false);
    insert into auth.identities (provider_id, user_id, identity_data, provider, created_at, updated_at)
    values (v_id::text, v_id, v_meta, 'email', v_now, v_now);
  else
    update auth.users set
      email = v_email,
      encrypted_password = coalesce(new."hashedPassword", encrypted_password),
      raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('email', v_email, 'name', new.name),
      raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || jsonb_build_object('kyrionn_user_id', new.id),
      updated_at = v_now
    where id = v_id;
    update auth.identities set identity_data = identity_data || jsonb_build_object('email', v_email), updated_at = v_now
    where user_id = v_id and provider = 'email';
  end if;
  return new;
exception when others then
  raise warning 'KYRIONN : synchronisation auth.users échouée pour % : %', new.id, sqlerrm;
  return new;
end $$;

revoke all on function flowpilot.sync_auth_user() from public;

drop trigger if exists kyrionn_sync_auth_user on flowpilot."User";
create trigger kyrionn_sync_auth_user
  after insert or update of email, "hashedPassword", name on flowpilot."User"
  for each row execute function flowpilot.sync_auth_user();

-- Rattrapage : comptes réels absents de Supabase Auth (valeurs inchangées, déclenche seulement la synchronisation)
update flowpilot."User" set email = email
where email not like '%@example.com'
  and lower(email) not in (select lower(email) from auth.users where email is not null);
