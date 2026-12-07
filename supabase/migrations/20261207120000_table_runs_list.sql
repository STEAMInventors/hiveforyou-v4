-- EX-2: list a hive's table runs; return the spec with a run so the screen can run it again with changes.
BEGIN;

CREATE OR REPLACE FUNCTION public.list_table_runs(p_hive_id uuid, p_limit integer DEFAULT 20)
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = hive, public, pg_temp
AS $$
DECLARE
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '42501';
  END IF;
  IF NOT hive.is_hive_member(p_hive_id) THEN
    RAISE EXCEPTION 'hive_not_found' USING ERRCODE = 'P0002';
  END IF;
  RETURN coalesce((
    SELECT json_agg(item ORDER BY created_at DESC)
      FROM (
        SELECT r.created_at,
               (hive.table_run_json(r)::jsonb || jsonb_build_object(
                 'rowCount', CASE WHEN r.result IS NULL THEN NULL
                                  ELSE jsonb_array_length(coalesce(r.result -> 'rows', '[]'::jsonb)) END,
                 'conflictCount', CASE WHEN r.result IS NULL THEN NULL
                                       ELSE jsonb_array_length(coalesce(r.result -> 'conflicts', '[]'::jsonb)) END,
                 'missingCount', CASE WHEN r.result IS NULL THEN NULL
                                      ELSE jsonb_array_length(coalesce(r.result -> 'missing', '[]'::jsonb)) END,
                 'requestedByMe', r.requested_by = auth.uid()
               )) AS item
          FROM hive.table_runs r
         WHERE r.hive_id = p_hive_id
         ORDER BY r.created_at DESC
         LIMIT v_limit
      ) t
  ), '[]'::json);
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
    'spec', v_run.spec
  );
END;
$$;

REVOKE ALL ON FUNCTION public.list_table_runs(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_table_runs(uuid, integer) TO authenticated;
REVOKE ALL ON FUNCTION public.get_table_run(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_table_run(uuid, uuid) TO authenticated;

COMMIT;
