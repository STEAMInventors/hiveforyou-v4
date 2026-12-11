-- ON-1: paste into the Supabase SQL editor (one transaction). Expect: ALL CHECKS PASSED, then ROLLBACK.
-- A trusted member can read documents and the study, and can insert a document the way upload does.
-- They cannot delete or archive the hive, create an invitation, or remove a person.
BEGIN;

DO $check$
DECLARE
  v_owner uuid := '0a010001-0000-4000-8000-000000000001';
  v_member uuid := '0a010001-0000-4000-8000-000000000002';
  v_pro uuid := '0a010001-0000-4000-8000-000000000003';
  v_hive uuid;
  v_firm uuid := '0a010001-0000-4000-8000-000000000004';
  v_doc uuid := '0a010003-0000-4000-8000-000000000001';
  v_added uuid := '0a010003-0000-4000-8000-000000000009';
  v_intent uuid := '0a010003-0000-4000-8000-000000000002';
  v_run uuid := '0a010003-0000-4000-8000-000000000003';
  v_canonical uuid := '0a010003-0000-4000-8000-000000000004';
  v_revision uuid := '0a010003-0000-4000-8000-000000000005';
  v_client_req uuid := '0a010003-0000-4000-8000-000000000001';
  v_token text := repeat('a', 64);
  v_token_pro text := repeat('b', 64);
  v_json json;
  v_count integer;
  v_view text;
  v_study jsonb := jsonb_build_object(
    'schema', 'hive.canonical-study/1',
    'documents', '[]'::jsonb,
    'spineSource', 'ANCHOR',
    'spine', '[]'::jsonb,
    'outsideSpine', '[]'::jsonb,
    'conflicts', '[]'::jsonb,
    'timeline', '[]'::jsonb,
    'gaps', '[]'::jsonb,
    'domainLabel', 'unknown'
  );
BEGIN
  RESET ROLE;

  INSERT INTO auth.users (id, email, aud, role)
  VALUES
    (v_owner, 'on1-owner@example.test', 'authenticated', 'authenticated'),
    (v_member, 'on1-member@example.test', 'authenticated', 'authenticated'),
    (v_pro, 'on1-pro@example.test', 'authenticated', 'authenticated');

  INSERT INTO hive.user_profiles (user_id, display_name, starting_view, created_at, updated_at)
  VALUES
    (v_owner, 'Priya Raman', 'own', now(), now()),
    (v_pro, 'Pat Pro', 'own', now(), now());

  INSERT INTO hive.firms (id, owner_user_id, name)
  VALUES (v_firm, v_owner, 'Check Firm');

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner::text, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  v_json := public.create_hive('Arjun hive', NULL, v_client_req, 'own');
  v_hive := (v_json->'hive'->>'id')::uuid;
  RESET ROLE;

  UPDATE hive.hives SET firm_id = v_firm WHERE id = v_hive;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner::text, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  BEGIN
    PERFORM public.create_invitation(v_hive, 'on1-member@example.test', 'member', v_token, 'Can you look at this before Thursday?');
    RAISE EXCEPTION 'member invite on a firm hive should fail';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT ILIKE '%invalid_request:role%' AND SQLERRM NOT ILIKE '%access_denied%' THEN
      RAISE;
    END IF;
  END;
  RESET ROLE;
  UPDATE hive.hives SET firm_id = NULL WHERE id = v_hive;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner::text, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  BEGIN
    PERFORM public.create_invitation(v_hive, 'on1-member@example.test', 'member', v_token, repeat('n', 281));
    RAISE EXCEPTION 'long note should fail';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT ILIKE '%invalid_request:note%' THEN
      RAISE;
    END IF;
  END;
  BEGIN
    PERFORM public.create_invitation(v_hive, 'on1-member@example.test', 'member', v_token, NULL, repeat('x', 81));
    RAISE EXCEPTION 'long name should fail';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT ILIKE '%invalid_request:invited_name%' THEN
      RAISE;
    END IF;
  END;
  v_json := public.create_invitation(v_hive, 'on1-member@example.test', 'member', v_token, 'Can you look at this before Thursday?', 'Arjun Mehta');
  IF (v_json->>'role') <> 'member' THEN
    RAISE EXCEPTION 'member invite role wrong: %', v_json;
  END IF;
  PERFORM public.create_invitation(v_hive, 'on1-pro@example.test', 'professional', v_token_pro, 'Please read this.');
  PERFORM public.create_invitation(v_hive, 'on1-wait@example.test', 'member', repeat('e', 64), 'Please hold this', 'Sam Lee');
  RESET ROLE;

  SELECT count(*)::integer INTO v_count
    FROM hive.hive_invitations
   WHERE hive_id = v_hive AND role = 'member' AND email = 'on1-member@example.test'
     AND note = 'Can you look at this before Thursday?' AND invited_name = 'Arjun Mehta';
  IF v_count <> 1 THEN
    RAISE EXCEPTION 'member note or name was not stored';
  END IF;

  INSERT INTO hive.source_documents (
    id, case_id, owner_user_id, original_filename, mime_type, byte_size, sha256,
    storage_bucket, storage_path, upload_status, lifecycle_status, read_status, created_at
  ) VALUES (
    v_doc, v_hive, v_owner, 'fixture.pdf', 'application/pdf', 1024, repeat('f', 64),
    'hive-source-documents', v_owner::text || '/' || v_hive::text || '/fixture.pdf',
    'UPLOADED', 'ACTIVE', 'SUCCEEDED', now()
  );

  INSERT INTO hive.intent_requests (id, hive_id, owner_user_id, intent_text, client_request_id)
  VALUES (v_intent, v_hive, v_owner, 'Synthetic intent.', v_client_req);

  INSERT INTO hive.processing_runs (
    id, hive_id, owner_user_id, kind, request_id, attempt_number, status, correlation_id,
    authorized_source_document_ids, intent_request_ids, source_snapshot,
    source_snapshot_digest, intent_snapshot_digest, coverage_digest, coverage_complete,
    coverage_acknowledged, coverage_status, coverage_gaps, coverage_acknowledgement,
    snapshot_frozen_at, stage_attempt, stage_outputs
  ) VALUES (
    v_run, v_hive, v_owner, 'STUDY_PREPARATION', gen_random_uuid(), 1, 'ACCEPTING_STUDY', gen_random_uuid(),
    ARRAY[v_doc], ARRAY[v_intent],
    jsonb_build_object('documents', '[]'::jsonb, 'excluded', '[]'::jsonb, 'coverageComplete', true),
    'sha256:' || repeat('1', 64), 'sha256:' || repeat('2', 64), 'sha256:' || repeat('3', 64),
    true, true, 'COMPLETE', '[]'::jsonb, 'NOT_REQUIRED',
    now(), 1, jsonb_build_object('canonicalStudy', v_study)
  );

  INSERT INTO hive.canonical_studies (id, hive_id, owner_user_id, current_revision_id)
  VALUES (v_canonical, v_hive, v_owner, NULL);

  INSERT INTO hive.study_revisions (
    id, canonical_study_id, hive_id, owner_user_id, revision_number, processing_run_id, format,
    investigation, verification, audience_configuration, investigation_digest, prompt_digest,
    source_snapshot_digest, intent_snapshot_digest, coverage_digest, coverage_complete, coverage_status,
    coverage_gaps, coverage_acknowledgement
  ) VALUES (
    v_revision, v_canonical, v_hive, v_owner, 1, v_run, 'canonical-study-1',
    v_study,
    jsonb_build_object('schema', 'hive.study-verification/1', 'counts', jsonb_build_object('documentFindings', 0, 'claims', 0),
                       'findings', '[]'::jsonb, 'documentCoverage', '[]'::jsonb),
    jsonb_build_object('schema', 'hive.audience-configuration/1'),
    'sha256:' || repeat('c', 64), 'sha256:' || repeat('d', 64),
    'sha256:' || repeat('1', 64), 'sha256:' || repeat('2', 64), 'sha256:' || repeat('3', 64),
    true, 'COMPLETE', '[]'::jsonb, 'NOT_REQUIRED'
  );

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_member::text, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  v_json := public.accept_invitation(v_token);
  IF (v_json->>'role') <> 'member' OR (v_json->>'memberState') <> 'active' THEN
    RAISE EXCEPTION 'member accept state wrong: %', v_json;
  END IF;
  RESET ROLE;

  SELECT starting_view INTO v_view FROM hive.user_profiles WHERE user_id = v_member;
  IF v_view IS DISTINCT FROM 'own' THEN
    RAISE EXCEPTION 'new member profile should start on own, got %', v_view;
  END IF;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_pro::text, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  PERFORM public.accept_invitation(v_token_pro);
  RESET ROLE;
  SELECT starting_view INTO v_view FROM hive.user_profiles WHERE user_id = v_pro;
  IF v_view IS DISTINCT FROM 'own' THEN
    RAISE EXCEPTION 'existing profile starting_view changed: %', v_view;
  END IF;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_member::text, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  v_json := public.lookup_invitation(v_token);
  IF (v_json->>'acceptedByViewer') IS DISTINCT FROM 'true'
     OR (v_json::jsonb ? 'acceptedBy')
     OR position(v_member::text IN v_json::text) > 0 THEN
    RAISE EXCEPTION 'accepter lookup wrong: %', v_json;
  END IF;
  RESET ROLE;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_pro::text, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  v_json := public.lookup_invitation(v_token);
  IF (v_json->>'acceptedByViewer') IS DISTINCT FROM 'false'
     OR position(v_member::text IN v_json::text) > 0 THEN
    RAISE EXCEPTION 'other user lookup leaked the accepter: %', v_json;
  END IF;
  RESET ROLE;

  PERFORM set_config('request.jwt.claims', '{}', true);
  SET LOCAL ROLE anon;
  v_json := public.lookup_invitation(v_token);
  IF (v_json->>'acceptedByViewer') IS DISTINCT FROM 'false'
     OR (v_json::jsonb ? 'acceptedBy')
     OR position(v_member::text IN v_json::text) > 0 THEN
    RAISE EXCEPTION 'anon lookup leaked the accepter: %', v_json;
  END IF;
  RESET ROLE;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_member::text, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;

  SELECT count(*)::integer INTO v_count FROM hive.source_documents WHERE case_id = v_hive AND deleted_at IS NULL;
  IF v_count < 1 THEN RAISE EXCEPTION 'member cannot select documents'; END IF;
  SELECT count(*)::integer INTO v_count FROM hive.study_revisions WHERE hive_id = v_hive;
  IF v_count < 1 THEN RAISE EXCEPTION 'member cannot select the study'; END IF;

  v_json := public.list_hives();
  IF position('Shared with you by Priya Raman' in v_json::text) = 0 THEN
    RAISE EXCEPTION 'member list line missing: %', v_json;
  END IF;

  v_json := public.get_upload_context(v_hive);
  IF (v_json->>'canUpload') IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'member upload context wrong: %', v_json;
  END IF;

  PERFORM public.apply_vault_transaction(jsonb_build_object(
    'operations', jsonb_build_array(jsonb_build_object(
      'op', 'insert_source_document',
      'row', jsonb_build_object(
        'id', v_added,
        'case_id', v_hive,
        'owner_user_id', v_owner,
        'uploaded_by_user_id', v_member,
        'original_filename', 'added.pdf',
        'mime_type', 'application/pdf',
        'byte_size', 100,
        'sha256', repeat('a', 64),
        'storage_bucket', 'hive-source-documents',
        'storage_path', v_owner::text || '/' || v_hive::text || '/added.pdf',
        'page_count', 1,
        'upload_status', 'UPLOADED',
        'lifecycle_status', 'ACTIVE',
        'created_at', now()
      )
    ))
  ));
  SELECT count(*)::integer INTO v_count
    FROM hive.source_documents
   WHERE id = v_added AND uploaded_by_user_id = v_member;
  IF v_count <> 1 THEN RAISE EXCEPTION 'member document insert did not land'; END IF;

  BEGIN
    PERFORM public.begin_hive_deletion(v_hive);
    RAISE EXCEPTION 'member delete should fail';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM ILIKE '%member delete should fail%' THEN RAISE; END IF;
  END;
  UPDATE hive.hives SET archived_at = now(), name = 'renamed' WHERE id = v_hive;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 0 THEN RAISE EXCEPTION 'member archive or rename should not change the hive'; END IF;
  BEGIN
    PERFORM public.create_invitation(v_hive, 'extra@example.test', 'professional', repeat('c', 64), NULL);
    RAISE EXCEPTION 'member create_invitation should fail';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM ILIKE '%member create_invitation should fail%' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.remove_member(v_hive, v_owner);
    RAISE EXCEPTION 'member remove should fail';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM ILIKE '%member remove should fail%' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.set_hive_kind(v_hive, 'client');
    RAISE EXCEPTION 'member set_hive_kind should fail';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM ILIKE '%member set_hive_kind should fail%' THEN RAISE; END IF;
  END;

  RESET ROLE;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_owner::text, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  v_json := public.list_hive_people(v_hive);
  IF NOT EXISTS (
    SELECT 1
      FROM json_array_elements(v_json->'pendingInvitations') elem
     WHERE elem->>'email' = 'on1-wait@example.test'
       AND elem->>'invitedName' = 'Sam Lee'
       AND elem->>'note' = 'Please hold this'
       AND elem->>'role' = 'member'
  ) THEN
    RAISE EXCEPTION 'owner pending name missing: %', v_json;
  END IF;
  RESET ROLE;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_member::text, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  v_json := public.list_hive_people(v_hive);
  IF EXISTS (
    SELECT 1
      FROM json_array_elements(v_json->'pendingInvitations') elem
     WHERE elem->>'invitedName' IS NOT NULL
        OR elem->>'email' IS NOT NULL
        OR elem->>'note' IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'member saw invite details: %', v_json;
  END IF;
  RESET ROLE;

  IF EXISTS (SELECT 1 FROM hive.hives WHERE id = v_hive AND (archived_at IS NOT NULL OR name <> 'Arjun hive')) THEN
    RAISE EXCEPTION 'hive life changed';
  END IF;
END;
$check$;

ROLLBACK;

SELECT 'ALL CHECKS PASSED' AS hive_trusted_member_check;
