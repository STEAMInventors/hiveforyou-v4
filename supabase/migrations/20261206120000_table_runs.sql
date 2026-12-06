-- EX-1: table runs (one spec over one hive's document set) and cached extraction parts.
-- Reads are for hive members. All writes after start are service_role, fenced by lease_token.
BEGIN;

CREATE TABLE IF NOT EXISTS hive.table_runs (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  hive_id uuid NOT NULL,
  requested_by uuid NOT NULL,
  request_id uuid NOT NULL,
  correlation_id uuid NOT NULL,
  spec jsonb NOT NULL,
  spec_digest text NOT NULL,
  extraction_digest text NOT NULL,
  engine_version text NOT NULL,
  case_date date,
  source_snapshot jsonb NOT NULL,
  document_set_digest text NOT NULL,
  cache_key text NOT NULL,
  status text NOT NULL DEFAULT 'QUEUED',
  attempt_count integer NOT NULL DEFAULT 0,
  lease_token uuid,
  lease_expires_at timestamptz,
  in_flight jsonb NOT NULL DEFAULT '{}'::jsonb,
  progress jsonb NOT NULL DEFAULT '{}'::jsonb,
  stats jsonb NOT NULL DEFAULT '{}'::jsonb,
  result jsonb,
  error_code text,
  error_message_safe text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  CONSTRAINT pk_table_runs PRIMARY KEY (id),
  CONSTRAINT fk_table_runs__hives FOREIGN KEY (hive_id) REFERENCES hive.hives (id) ON DELETE CASCADE,
  CONSTRAINT ck_table_runs__status CHECK (status IN ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED')),
  CONSTRAINT ck_table_runs__attempts CHECK (attempt_count BETWEEN 0 AND 3),
  CONSTRAINT ck_table_runs__digests CHECK (
    spec_digest ~ '^sha256:[0-9a-f]{64}$'
    AND extraction_digest ~ '^sha256:[0-9a-f]{64}$'
    AND document_set_digest ~ '^sha256:[0-9a-f]{64}$'
  ),
  CONSTRAINT ck_table_runs__engine CHECK (engine_version ~ '^table-engine/[0-9]{1,4}$'),
  CONSTRAINT ck_table_runs__spec_size CHECK (pg_column_size(spec) <= 65536),
  CONSTRAINT ck_table_runs__finished CHECK ((status IN ('SUCCEEDED', 'FAILED')) = (finished_at IS NOT NULL)),
  CONSTRAINT ck_table_runs__result CHECK ((status = 'SUCCEEDED') = (result IS NOT NULL)),
  CONSTRAINT ck_table_runs__error_code CHECK (error_code IS NULL OR error_code ~ '^[A-Z_]{1,64}$'),
  CONSTRAINT ck_table_runs__error_message CHECK (
    error_message_safe IS NULL OR char_length(error_message_safe) BETWEEN 1 AND 300
  )
);

COMMENT ON TABLE hive.table_runs IS
  'EX-1: one table spec run over one hive document set. Result is hive.extracted-table/1.';

CREATE UNIQUE INDEX IF NOT EXISTS uq_table_runs__request ON hive.table_runs (requested_by, request_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_table_runs__active_key
  ON hive.table_runs (hive_id, cache_key) WHERE status IN ('QUEUED', 'RUNNING');
CREATE INDEX IF NOT EXISTS idx_table_runs__hive_key ON hive.table_runs (hive_id, cache_key, created_at DESC);

CREATE TABLE IF NOT EXISTS hive.table_extract_parts (
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  hive_id uuid NOT NULL,
  source_document_id uuid NOT NULL,
  page_set_digest text NOT NULL,
  extraction_digest text NOT NULL,
  page_range text NOT NULL,
  part jsonb NOT NULL,
  stats jsonb NOT NULL DEFAULT '{}'::jsonb,
  model_alias text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pk_table_extract_parts PRIMARY KEY (id),
  CONSTRAINT fk_table_extract_parts__hives FOREIGN KEY (hive_id) REFERENCES hive.hives (id) ON DELETE CASCADE,
  CONSTRAINT fk_table_extract_parts__documents
    FOREIGN KEY (source_document_id) REFERENCES hive.source_documents (id) ON DELETE CASCADE,
  CONSTRAINT ck_table_extract_parts__digest CHECK (extraction_digest ~ '^sha256:[0-9a-f]{64}$'),
  CONSTRAINT ck_table_extract_parts__range CHECK (page_range ~ '^[0-9]{1,5}(-[0-9]{1,5})?$'),
  CONSTRAINT uq_table_extract_parts__key
    UNIQUE (hive_id, extraction_digest, source_document_id, page_set_digest, page_range)
);

COMMENT ON TABLE hive.table_extract_parts IS
  'EX-1: verified rows for one document page range under one extraction digest. Reused across runs.';

ALTER TABLE hive.table_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE hive.table_extract_parts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS pol_table_runs__select__member ON hive.table_runs;
CREATE POLICY pol_table_runs__select__member ON hive.table_runs
  FOR SELECT TO authenticated
  USING (hive.is_hive_member(hive_id));

REVOKE ALL ON hive.table_runs FROM PUBLIC, anon, authenticated;
REVOKE ALL ON hive.table_extract_parts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON hive.table_runs TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON hive.table_runs TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON hive.table_extract_parts TO service_role;

CREATE OR REPLACE FUNCTION hive.table_run_json(r hive.table_runs)
RETURNS json
LANGUAGE sql
STABLE
SET search_path = hive, public, pg_temp
AS $$
  SELECT json_build_object(
    'id', r.id,
    'hiveId', r.hive_id,
    'specId', r.spec ->> 'id',
    'specTitle', r.spec ->> 'title',
    'specDigest', r.spec_digest,
    'engineVersion', r.engine_version,
    'caseDate', r.case_date,
    'documentSetDigest', r.document_set_digest,
    'documentCount', jsonb_array_length(coalesce(r.source_snapshot -> 'documents', '[]'::jsonb)),
    'status', r.status,
    'attemptCount', r.attempt_count,
    'progress', r.progress,
    'errorCode', r.error_code,
    'errorMessage', r.error_message_safe,
    'createdAt', r.created_at,
    'updatedAt', r.updated_at,
    'finishedAt', r.finished_at
  );
$$;

CREATE OR REPLACE FUNCTION public.start_table_run(
  p_hive_id uuid,
  p_spec jsonb,
  p_spec_digest text,
  p_extraction_digest text,
  p_engine_version text,
  p_case_date date,
  p_request_id uuid,
  p_correlation_id uuid
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = hive, public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_run hive.table_runs%ROWTYPE;
  v_snapshot jsonb;
  v_docs jsonb;
  v_doc_digest text;
  v_key text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '42501';
  END IF;
  IF p_hive_id IS NULL OR p_spec IS NULL OR p_request_id IS NULL OR p_correlation_id IS NULL
     OR p_spec_digest IS NULL OR p_extraction_digest IS NULL OR p_engine_version IS NULL THEN
    RAISE EXCEPTION 'invalid_request' USING ERRCODE = '22023';
  END IF;
  IF NOT hive.is_hive_member(p_hive_id) THEN
    RAISE EXCEPTION 'hive_not_found' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_run FROM hive.table_runs
   WHERE requested_by = v_uid AND request_id = p_request_id;
  IF FOUND THEN
    IF v_run.hive_id <> p_hive_id OR v_run.spec_digest <> p_spec_digest
       OR v_run.case_date IS DISTINCT FROM p_case_date THEN
      RAISE EXCEPTION 'idempotency_conflict' USING ERRCODE = 'P0001';
    END IF;
    RETURN json_build_object('tableRun', hive.table_run_json(v_run), 'created', false, 'cached', false);
  END IF;

  v_snapshot := hive.compute_study_source_snapshot(p_hive_id);
  v_docs := coalesce(v_snapshot -> 'documents', '[]'::jsonb);
  IF jsonb_array_length(v_docs) = 0 THEN
    RAISE EXCEPTION 'no_documents' USING ERRCODE = 'P0001';
  END IF;
  SELECT 'sha256:' || encode(sha256(convert_to(coalesce(string_agg(
           (d ->> 'sourceDocumentId') || ':' || lower(btrim(d ->> 'pageSetDigest')), '|'
           ORDER BY (d ->> 'sourceDocumentId')), ''), 'UTF8')), 'hex')
    INTO v_doc_digest
    FROM jsonb_array_elements(v_docs) AS d;
  v_key := p_spec_digest || '|' || p_engine_version || '|' || v_doc_digest || '|'
           || coalesce(p_case_date::text, 'none');

  SELECT * INTO v_run FROM hive.table_runs
   WHERE hive_id = p_hive_id AND cache_key = v_key AND status = 'SUCCEEDED'
   ORDER BY created_at DESC LIMIT 1;
  IF FOUND THEN
    RETURN json_build_object('tableRun', hive.table_run_json(v_run), 'created', false, 'cached', true);
  END IF;

  SELECT * INTO v_run FROM hive.table_runs
   WHERE hive_id = p_hive_id AND cache_key = v_key AND status IN ('QUEUED', 'RUNNING');
  IF FOUND THEN
    RETURN json_build_object('tableRun', hive.table_run_json(v_run), 'created', false, 'cached', false);
  END IF;

  BEGIN
    INSERT INTO hive.table_runs (
      hive_id, requested_by, request_id, correlation_id, spec, spec_digest, extraction_digest,
      engine_version, case_date, source_snapshot, document_set_digest, cache_key
    ) VALUES (
      p_hive_id, v_uid, p_request_id, p_correlation_id, p_spec, p_spec_digest, p_extraction_digest,
      p_engine_version, p_case_date, v_snapshot, v_doc_digest, v_key
    )
    RETURNING * INTO v_run;
  EXCEPTION WHEN unique_violation THEN
    SELECT * INTO v_run FROM hive.table_runs
     WHERE hive_id = p_hive_id AND cache_key = v_key AND status IN ('QUEUED', 'RUNNING');
    IF NOT FOUND THEN
      RAISE;
    END IF;
    RETURN json_build_object('tableRun', hive.table_run_json(v_run), 'created', false, 'cached', false);
  END;
  RETURN json_build_object('tableRun', hive.table_run_json(v_run), 'created', true, 'cached', false);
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
    'result', v_run.result
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.claim_table_run(p_table_run_id uuid)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = hive, public, pg_temp
AS $$
DECLARE
  v_run hive.table_runs%ROWTYPE;
  v_crashed boolean;
BEGIN
  PERFORM hive.require_service_role();
  SELECT * INTO v_run FROM hive.table_runs WHERE id = p_table_run_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'table_run_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_run.status IN ('SUCCEEDED', 'FAILED')
     OR (v_run.lease_expires_at IS NOT NULL AND v_run.lease_expires_at > now()) THEN
    RETURN json_build_object('claimed', false, 'tableRun', hive.table_run_json(v_run));
  END IF;
  v_crashed := v_run.lease_expires_at IS NOT NULL;
  IF (v_crashed OR v_run.attempt_count = 0) AND v_run.attempt_count >= 3 THEN
    UPDATE hive.table_runs
       SET status = 'FAILED',
           error_code = 'TABLE_INTERRUPTED',
           error_message_safe = 'The table stopped before it finished. You can run it again.',
           lease_token = NULL,
           lease_expires_at = NULL,
           updated_at = now(),
           finished_at = now()
     WHERE id = p_table_run_id
    RETURNING * INTO v_run;
    RETURN json_build_object('claimed', false, 'tableRun', hive.table_run_json(v_run));
  END IF;
  UPDATE hive.table_runs
     SET status = 'RUNNING',
         attempt_count = CASE WHEN v_crashed OR attempt_count = 0 THEN attempt_count + 1 ELSE attempt_count END,
         lease_token = gen_random_uuid(),
         lease_expires_at = now() + interval '300 seconds',
         updated_at = now()
   WHERE id = p_table_run_id
  RETURNING * INTO v_run;
  RETURN json_build_object(
    'claimed', true,
    'leaseToken', v_run.lease_token,
    'tableRun', hive.table_run_json(v_run),
    'spec', v_run.spec,
    'caseDate', v_run.case_date,
    'sourceSnapshot', v_run.source_snapshot,
    'extractionDigest', v_run.extraction_digest,
    'inFlight', v_run.in_flight,
    'stats', v_run.stats
  );
END;
$$;

REVOKE ALL ON FUNCTION hive.table_run_json(hive.table_runs) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.start_table_run(uuid, jsonb, text, text, text, date, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_table_run(uuid, jsonb, text, text, text, date, uuid, uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.get_table_run(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_table_run(uuid, uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.claim_table_run(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_table_run(uuid) TO service_role;

COMMIT;
