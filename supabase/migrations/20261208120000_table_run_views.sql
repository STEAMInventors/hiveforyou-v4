-- EX-3: one saved view per table run (columns, headers, order, sort, picks, unticked rows, export settings).
BEGIN;

ALTER TABLE hive.table_runs
  ADD COLUMN IF NOT EXISTS view jsonb,
  ADD COLUMN IF NOT EXISTS view_version integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS view_updated_by uuid,
  ADD COLUMN IF NOT EXISTS view_updated_at timestamptz;

ALTER TABLE hive.table_runs DROP CONSTRAINT IF EXISTS ck_table_runs__view_size;
ALTER TABLE hive.table_runs
  ADD CONSTRAINT ck_table_runs__view_size CHECK (view IS NULL OR pg_column_size(view) <= 262144);

CREATE OR REPLACE FUNCTION public.save_table_run_view(
  p_hive_id uuid,
  p_table_run_id uuid,
  p_view jsonb,
  p_expected_version integer
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = hive, public, pg_temp
AS $$
DECLARE
  v_run hive.table_runs%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '42501';
  END IF;
  IF p_view IS NULL OR jsonb_typeof(p_view) <> 'object' OR p_expected_version IS NULL THEN
    RAISE EXCEPTION 'invalid_request' USING ERRCODE = '22023';
  END IF;
  IF NOT hive.is_hive_member(p_hive_id) THEN
    RAISE EXCEPTION 'hive_not_found' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO v_run FROM hive.table_runs
   WHERE id = p_table_run_id AND hive_id = p_hive_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'table_run_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_run.view_version <> p_expected_version THEN
    RAISE EXCEPTION 'view_conflict' USING ERRCODE = 'P0001';
  END IF;
  UPDATE hive.table_runs
     SET view = p_view,
         view_version = view_version + 1,
         view_updated_by = auth.uid(),
         view_updated_at = now()
   WHERE id = p_table_run_id
  RETURNING * INTO v_run;
  RETURN json_build_object('view', v_run.view, 'viewVersion', v_run.view_version);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_table_run(p_hive_id uuid, p_table_run_id uuid)
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = hive, public, pg_temp
AS $$
DECLARE
  v_run hive.table_runs%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '42501';
  END IF;
  IF NOT hive.is_hive_member(p_hive_id) THEN
    RAISE EXCEPTION 'hive_not_found' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO v_run FROM hive.table_runs WHERE id = p_table_run_id AND hive_id = p_hive_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'table_run_not_found' USING ERRCODE = 'P0002';
  END IF;
  RETURN json_build_object(
    'tableRun', hive.table_run_json(v_run),
    'needsDispatch', v_run.status IN ('QUEUED', 'RUNNING')
                     AND (v_run.lease_expires_at IS NULL OR v_run.lease_expires_at < now())
                     AND v_run.updated_at < now() - interval '20 seconds',
    'result', v_run.result,
    'spec', v_run.spec,
    'view', v_run.view,
    'viewVersion', v_run.view_version
  );
END;
$$;

REVOKE ALL ON FUNCTION public.save_table_run_view(uuid, uuid, jsonb, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_table_run_view(uuid, uuid, jsonb, integer) TO authenticated;
REVOKE ALL ON FUNCTION public.get_table_run(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_table_run(uuid, uuid) TO authenticated;

COMMIT;
