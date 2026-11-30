-- V6-3a: remember the hive a person opened last. The app writes it.
-- No triggers. The hive id is cleared if that hive is deleted.

ALTER TABLE hive.user_profiles
  ADD COLUMN last_opened_hive_id uuid NULL REFERENCES hive.hives (id) ON DELETE SET NULL,
  ADD COLUMN last_opened_at timestamptz NULL;

CREATE INDEX IF NOT EXISTS idx_user_profiles__last_opened_hive
  ON hive.user_profiles (last_opened_hive_id);

CREATE OR REPLACE FUNCTION public.get_my_profile()
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = hive, public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row json;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '42501';
  END IF;

  SELECT json_build_object(
    'userId', p.user_id,
    'startingView', p.starting_view,
    'displayName', p.display_name,
    'createdAt', p.created_at,
    'updatedAt', p.updated_at,
    'lastOpenedHiveId', p.last_opened_hive_id,
    'lastOpenedAt', p.last_opened_at
  )
    INTO v_row
    FROM hive.user_profiles p
   WHERE p.user_id = v_uid;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_last_opened_hive(p_hive_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = hive, public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '42501';
  END IF;
  IF p_hive_id IS NULL THEN
    RAISE EXCEPTION 'invalid_request:hive_id' USING ERRCODE = '22023';
  END IF;

  -- Owner or member. Raises when this caller cannot read the hive.
  PERFORM hive.require_hive_member(p_hive_id);

  UPDATE hive.user_profiles
     SET last_opened_hive_id = p_hive_id,
         last_opened_at = now()
   WHERE user_id = v_uid;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'invalid_request:profile_missing' USING ERRCODE = '22023';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.get_my_profile() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.record_last_opened_hive(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_profile() TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_last_opened_hive(uuid) TO authenticated;
