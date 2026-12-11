-- ON-1: hive role `member` (someone the owner trusts) and an optional invitation note.
-- Do not apply. No triggers. No new grants to anon.
BEGIN;

ALTER TABLE hive.hive_members DROP CONSTRAINT IF EXISTS ck_hive_members__role;
ALTER TABLE hive.hive_members
  ADD CONSTRAINT ck_hive_members__role CHECK (role IN ('owner', 'professional', 'client', 'member'));

ALTER TABLE hive.hive_invitations DROP CONSTRAINT IF EXISTS ck_hive_invitations__role;
ALTER TABLE hive.hive_invitations
  ADD CONSTRAINT ck_hive_invitations__role CHECK (role IN ('professional', 'client', 'member'));

ALTER TABLE hive.hive_invitations
  ADD COLUMN IF NOT EXISTS note text;

ALTER TABLE hive.hive_invitations DROP CONSTRAINT IF EXISTS ck_hive_invitations__note;
ALTER TABLE hive.hive_invitations
  ADD CONSTRAINT ck_hive_invitations__note CHECK (
    note IS NULL OR (note = btrim(note) AND char_length(note) BETWEEN 1 AND 280)
  );

-- Active trusted member on a live hive. Not an owner, not firm staff.
CREATE OR REPLACE FUNCTION hive.is_trusted_member(p_hive_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = hive, public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM hive.hive_members m
      JOIN hive.hives h ON h.id = m.hive_id
     WHERE m.hive_id = p_hive_id
       AND m.user_id = auth.uid()
       AND m.role = 'member'
       AND m.state = 'active'
       AND h.archived_at IS NULL
       AND h.deleting_at IS NULL
  );
$$;

REVOKE ALL ON FUNCTION hive.is_trusted_member(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION hive.is_trusted_member(uuid) TO authenticated;

-- Upload: owner, firm staff, client, and trusted member.
CREATE OR REPLACE FUNCTION hive.can_upload_to_hive(p_hive_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = hive, public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM hive.hives h
     WHERE h.id = p_hive_id
       AND h.archived_at IS NULL
       AND h.deleting_at IS NULL
       AND (
         hive.can_write_hive(p_hive_id)
         OR hive.is_trusted_member(p_hive_id)
         OR EXISTS (
           SELECT 1
             FROM hive.hive_members m
            WHERE m.hive_id = h.id
              AND m.user_id = auth.uid()
              AND m.state = 'active'
              AND m.role = 'client'
         )
       )
  );
$$;

REVOKE ALL ON FUNCTION hive.can_upload_to_hive(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION hive.can_upload_to_hive(uuid) TO authenticated;

-- Content writes that already call this (study rebuild, intent) allow a trusted member.
-- The returned id is the hive owner's, so the member acts on the owner's rows.
-- Owner and firm staff still get their own id, as before.
CREATE OR REPLACE FUNCTION hive.require_owned_hive(p_hive_id uuid)
RETURNS uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = hive, public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_owner uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '42501';
  END IF;
  IF p_hive_id IS NULL THEN
    RAISE EXCEPTION 'invalid_request:hive_id_required' USING ERRCODE = '22023';
  END IF;
  IF hive.can_write_hive(p_hive_id) THEN
    RETURN v_uid;
  END IF;
  IF hive.is_trusted_member(p_hive_id) THEN
    SELECT h.owner_user_id INTO v_owner FROM hive.hives h WHERE h.id = p_hive_id;
    IF v_owner IS NULL THEN
      RAISE EXCEPTION 'hive_not_found' USING ERRCODE = 'P0002';
    END IF;
    RETURN v_owner;
  END IF;
  RAISE EXCEPTION 'hive_not_found' USING ERRCODE = 'P0002';
END;
$$;

-- Storage: a trusted member may add and replace files in the owner's prefix. Delete stays with the owner.
DROP POLICY IF EXISTS hive_source_documents_insert_owner ON storage.objects;
CREATE POLICY hive_source_documents_insert_owner ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'hive-source-documents'
    AND (
      hive.is_hive_owner(hive.storage_path_hive_id(name))
      OR hive.is_trusted_member(hive.storage_path_hive_id(name))
    )
    AND split_part(name, '/', 1) = (SELECT h.owner_user_id::text FROM hive.hives h WHERE h.id = hive.storage_path_hive_id(name))
  );

DROP POLICY IF EXISTS hive_source_documents_update_owner ON storage.objects;
CREATE POLICY hive_source_documents_update_owner ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'hive-source-documents'
    AND (
      hive.is_hive_owner(hive.storage_path_hive_id(name))
      OR hive.is_trusted_member(hive.storage_path_hive_id(name))
    )
  )
  WITH CHECK (
    bucket_id = 'hive-source-documents'
    AND (
      hive.is_hive_owner(hive.storage_path_hive_id(name))
      OR hive.is_trusted_member(hive.storage_path_hive_id(name))
    )
  );

-- Message author role: a trusted member is not a professional.
CREATE OR REPLACE FUNCTION hive.hive_participant_role(p_hive_id uuid, p_user_id uuid)
RETURNS TABLE (role_kind text, role_label text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = hive, public, pg_temp
AS $$
  SELECT r.role_kind, r.role_label
    FROM (
      SELECT 'staff'::text AS role_kind, fm.title AS role_label, 1 AS rank
        FROM hive.hives h
        JOIN hive.firm_members fm ON fm.firm_id = h.firm_id
       WHERE h.id = p_hive_id
         AND fm.user_id = p_user_id
         AND fm.state = 'active'
      UNION ALL
      SELECT
        CASE
          WHEN m.role = 'client' THEN 'client'
          WHEN m.role = 'member' THEN 'member'
          WHEN m.role = 'owner' AND h.firm_id IS NULL THEN 'owner'
          ELSE 'professional'
        END,
        CASE
          WHEN m.role = 'client' THEN 'Client'
          WHEN m.role = 'member' THEN 'Shared with'
          WHEN m.role = 'owner' AND h.firm_id IS NULL THEN 'Owner'
          ELSE 'Professional'
        END,
        CASE WHEN m.state = 'active' THEN 2 ELSE 4 END
        FROM hive.hive_members m
        JOIN hive.hives h ON h.id = m.hive_id
       WHERE m.hive_id = p_hive_id
         AND m.user_id = p_user_id
      UNION ALL
      SELECT 'staff'::text, fm.title, 3
        FROM hive.hives h
        JOIN hive.firm_members fm ON fm.firm_id = h.firm_id
       WHERE h.id = p_hive_id
         AND fm.user_id = p_user_id
         AND fm.state <> 'active'
    ) r
   ORDER BY r.rank
   LIMIT 1;
$$;

DROP FUNCTION IF EXISTS public.create_invitation(uuid, text, text, text);

CREATE OR REPLACE FUNCTION public.create_invitation(
  p_hive_id uuid,
  p_email text,
  p_role text,
  p_token_hash text,
  p_note text DEFAULT NULL
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = hive, public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_owner uuid;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_role text := lower(btrim(coalesce(p_role, '')));
  v_hash text := lower(btrim(coalesce(p_token_hash, '')));
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_firm uuid;
  v_row hive.hive_invitations%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '42501';
  END IF;
  IF NOT hive.can_write_hive(p_hive_id) THEN
    RAISE EXCEPTION 'access_denied' USING ERRCODE = '42501';
  END IF;
  SELECT h.owner_user_id, h.firm_id INTO v_owner, v_firm FROM hive.hives h WHERE h.id = p_hive_id;
  IF v_email = '' OR v_hash = '' OR char_length(v_hash) <> 64 THEN
    RAISE EXCEPTION 'invalid_request' USING ERRCODE = '22023';
  END IF;
  IF v_role NOT IN ('professional', 'client', 'member') THEN
    RAISE EXCEPTION 'invalid_request:role' USING ERRCODE = '22023';
  END IF;
  IF v_note IS NOT NULL AND char_length(v_note) > 280 THEN
    RAISE EXCEPTION 'invalid_request:note' USING ERRCODE = '22023';
  END IF;
  IF v_role = 'member' AND (v_firm IS NOT NULL OR NOT hive.is_hive_owner(p_hive_id)) THEN
    RAISE EXCEPTION 'invalid_request:role' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1 FROM auth.users u WHERE u.id = v_uid AND lower(u.email) = v_email
  ) THEN
    RAISE EXCEPTION 'invalid_request:owner_email' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (
    SELECT 1
      FROM hive.hive_members m
      JOIN auth.users u ON u.id = m.user_id
     WHERE m.hive_id = p_hive_id
       AND m.state IN ('active', 'pending')
       AND lower(u.email) = v_email
  ) THEN
    RAISE EXCEPTION 'invitation_member_exists' USING ERRCODE = '23505';
  END IF;
  IF EXISTS (
    SELECT 1 FROM hive.hive_invitations i
     WHERE i.hive_id = p_hive_id AND i.email = v_email
       AND i.accepted_at IS NULL AND i.revoked_at IS NULL
  ) THEN
    RAISE EXCEPTION 'invitation_already_open' USING ERRCODE = '23505';
  END IF;
  INSERT INTO hive.hive_invitations (
    hive_id, email, role, invited_by, token_hash, expires_at, note
  ) VALUES (
    p_hive_id, v_email, v_role, v_uid, v_hash, now() + interval '7 days', v_note
  )
  RETURNING * INTO v_row;

  PERFORM hive.write_membership_audit(
    p_hive_id, v_owner, 'invitation_created',
    jsonb_build_object('invitationId', v_row.id, 'role', v_role)
  );

  RETURN json_build_object(
    'invitationId', v_row.id,
    'hiveId', v_row.hive_id,
    'email', v_row.email,
    'role', v_row.role,
    'expiresAt', v_row.expires_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_invitation(uuid, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_invitation(uuid, text, text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.lookup_invitation(p_token_hash text)
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = hive, public, pg_temp
AS $$
DECLARE
  v_hash text := lower(btrim(coalesce(p_token_hash, '')));
  v_row hive.hive_invitations%ROWTYPE;
  v_status text;
  v_hive_name text;
BEGIN
  IF v_hash = '' OR char_length(v_hash) <> 64 THEN
    RETURN json_build_object('status', 'invalid');
  END IF;
  SELECT * INTO v_row FROM hive.hive_invitations i WHERE i.token_hash = v_hash LIMIT 1;
  IF NOT FOUND THEN
    RETURN json_build_object('status', 'invalid');
  END IF;
  IF v_row.revoked_at IS NOT NULL THEN
    v_status := 'revoked';
  ELSIF v_row.accepted_at IS NOT NULL THEN
    v_status := 'used';
  ELSIF v_row.expires_at <= now() THEN
    v_status := 'expired';
  ELSE
    v_status := 'valid';
  END IF;
  SELECT h.name INTO v_hive_name FROM hive.hives h WHERE h.id = v_row.hive_id;
  RETURN json_build_object(
    'status', v_status,
    'invitationId', v_row.id,
    'hiveId', v_row.hive_id,
    'hiveName', v_hive_name,
    'email', v_row.email,
    'role', v_row.role,
    'acceptedBy', v_row.accepted_by
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.accept_invitation(p_token_hash text)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = hive, public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_user_email text;
  v_hash text := lower(btrim(coalesce(p_token_hash, '')));
  v_row hive.hive_invitations%ROWTYPE;
  v_owner uuid;
  v_starting_view text;
  v_member_state text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'auth_required' USING ERRCODE = '42501'; END IF;
  IF v_hash = '' OR char_length(v_hash) <> 64 THEN RAISE EXCEPTION 'invalid_request' USING ERRCODE = '22023'; END IF;
  SELECT lower(u.email) INTO v_user_email FROM auth.users u WHERE u.id = v_uid;
  SELECT * INTO v_row FROM hive.hive_invitations i WHERE i.token_hash = v_hash FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'invitation_invalid' USING ERRCODE = 'P0002'; END IF;
  IF v_row.revoked_at IS NOT NULL THEN RAISE EXCEPTION 'invitation_revoked' USING ERRCODE = '42501'; END IF;
  IF v_row.accepted_at IS NOT NULL THEN RAISE EXCEPTION 'invitation_used' USING ERRCODE = '42501'; END IF;
  IF v_row.expires_at <= now() THEN RAISE EXCEPTION 'invitation_expired' USING ERRCODE = '42501'; END IF;
  IF v_user_email IS DISTINCT FROM v_row.email THEN RAISE EXCEPTION 'invitation_email_mismatch' USING ERRCODE = '42501'; END IF;
  IF hive.is_hive_owner(v_row.hive_id) THEN
    RAISE EXCEPTION 'invitation_invalid' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (
    SELECT 1 FROM hive.hive_members m
     WHERE m.hive_id = v_row.hive_id AND m.user_id = v_uid AND m.state = 'active'
  ) THEN
    RAISE EXCEPTION 'member_already_active' USING ERRCODE = '42501';
  END IF;
  SELECT h.owner_user_id INTO v_owner FROM hive.hives h WHERE h.id = v_row.hive_id;
  v_member_state := CASE WHEN v_row.role = 'professional' THEN 'pending' ELSE 'active' END;
  INSERT INTO hive.hive_members (hive_id, user_id, role, state, invited_by)
  VALUES (v_row.hive_id, v_uid, v_row.role, v_member_state, v_row.invited_by)
  ON CONFLICT (hive_id, user_id) DO UPDATE
    SET role = CASE WHEN hive.hive_members.state = 'active' THEN hive.hive_members.role ELSE EXCLUDED.role END,
        state = CASE WHEN hive.hive_members.state = 'active' THEN hive.hive_members.state ELSE EXCLUDED.state END,
        invited_by = EXCLUDED.invited_by,
        updated_at = now();
  UPDATE hive.hive_invitations SET accepted_at = now(), accepted_by = v_uid WHERE id = v_row.id;
  v_starting_view := CASE WHEN v_row.role = 'professional' THEN 'clients' ELSE 'own' END;
  INSERT INTO hive.user_profiles (user_id, starting_view, created_at, updated_at)
  VALUES (v_uid, v_starting_view, now(), now())
  ON CONFLICT (user_id) DO NOTHING;
  PERFORM hive.write_membership_audit(
    v_row.hive_id, v_owner, 'invitation_accepted',
    jsonb_build_object('invitationId', v_row.id, 'role', v_row.role, 'memberState', v_member_state)
  );
  RETURN json_build_object('hiveId', v_row.hive_id, 'role', v_row.role, 'memberState', v_member_state);
END;
$$;

-- Banner facts. The URL only names the kind; every word comes from these rows.
CREATE OR REPLACE FUNCTION public.arrival_banner(p_welcome text, p_hive_id uuid)
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = hive, public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_welcome text := lower(btrim(coalesce(p_welcome, '')));
  v_role text;
  v_hive_name text;
  v_firm_name text;
  v_title text;
  v_inviter text;
  v_note text;
  v_owner_first text;
  v_count integer := 0;
  v_named boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '42501';
  END IF;
  SELECT nullif(btrim(p.display_name), '') IS NOT NULL
    INTO v_named
    FROM hive.user_profiles p
   WHERE p.user_id = v_uid;
  v_named := coalesce(v_named, false);

  IF v_welcome = 'joined' THEN
    SELECT f.name, fm.title
      INTO v_firm_name, v_title
      FROM hive.firm_members fm
      JOIN hive.firms f ON f.id = fm.firm_id
     WHERE fm.user_id = v_uid AND fm.state = 'active'
     ORDER BY fm.updated_at DESC
     LIMIT 1;
    IF v_firm_name IS NULL OR v_title IS NULL THEN
      RETURN json_build_object('show', false);
    END IF;
    RETURN json_build_object(
      'show', true,
      'kind', 'joined',
      'role', 'firm',
      'firmName', v_firm_name,
      'title', v_title,
      'viewerHasDisplayName', v_named
    );
  END IF;

  IF p_hive_id IS NULL OR NOT hive.is_hive_member(p_hive_id) THEN
    RETURN json_build_object('show', false);
  END IF;

  SELECT m.role, h.name, f.name
    INTO v_role, v_hive_name, v_firm_name
    FROM hive.hive_members m
    JOIN hive.hives h ON h.id = m.hive_id
    LEFT JOIN hive.firms f ON f.id = h.firm_id
   WHERE m.hive_id = p_hive_id
     AND m.user_id = v_uid
     AND m.state = 'active';

  IF v_role IS NULL THEN
    RETURN json_build_object('show', false);
  END IF;
  IF v_welcome = 'invited' AND v_role IS DISTINCT FROM 'client' THEN
    RETURN json_build_object('show', false);
  END IF;
  IF v_welcome = 'shared' AND v_role NOT IN ('professional', 'member') THEN
    RETURN json_build_object('show', false);
  END IF;
  IF v_welcome NOT IN ('invited', 'shared') THEN
    RETURN json_build_object('show', false);
  END IF;

  SELECT coalesce(nullif(btrim(ip.display_name), ''), 'Someone'), i.note
    INTO v_inviter, v_note
    FROM hive.hive_invitations i
    LEFT JOIN hive.user_profiles ip ON ip.user_id = i.invited_by
   WHERE i.hive_id = p_hive_id AND i.accepted_by = v_uid
   ORDER BY i.accepted_at DESC NULLS LAST
   LIMIT 1;

  SELECT split_part(btrim(coalesce(nullif(op.display_name, ''), 'them')), ' ', 1)
    INTO v_owner_first
    FROM hive.hives h
    LEFT JOIN hive.user_profiles op ON op.user_id = h.owner_user_id
   WHERE h.id = p_hive_id;

  IF v_inviter IS NULL THEN
    SELECT coalesce(nullif(btrim(op.display_name), ''), 'Someone')
      INTO v_inviter
      FROM hive.hives h
      LEFT JOIN hive.user_profiles op ON op.user_id = h.owner_user_id
     WHERE h.id = p_hive_id;
  END IF;

  SELECT count(*)::integer INTO v_count FROM hive.requests r WHERE r.hive_id = p_hive_id;

  RETURN json_build_object(
    'show', true,
    'kind', v_welcome,
    'role', v_role,
    'inviterDisplayName', v_inviter,
    'hiveName', v_hive_name,
    'note', v_note,
    'firmName', v_firm_name,
    'requestedItemCount', v_count,
    'ownerFirstName', coalesce(nullif(v_owner_first, ''), 'them'),
    'viewerHasDisplayName', v_named
  );
END;
$$;

REVOKE ALL ON FUNCTION public.arrival_banner(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.arrival_banner(text, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.list_hives()
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = hive, public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_result json;
  v_firm_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'auth_required' USING ERRCODE = '42501';
  END IF;
  v_firm_id := hive.caller_active_firm_id();

  SELECT coalesce(json_agg(row ORDER BY row ->> 'sortKey' DESC), '[]'::json)
    INTO v_result
    FROM (
      SELECT json_build_object(
        'id', h.id,
        'hiveId', h.id,
        'name', h.name,
        'description', h.description,
        'kind', h.kind,
        'clientRequestId', h.client_request_id,
        'createdAt', h.created_at,
        'updatedAt', h.updated_at,
        'deletingAt', h.deleting_at,
        'membershipRole', m.role,
        'isOwner', m.role = 'owner',
        'memberState', m.state,
        'ownerDisplayName', op.display_name,
        'firmId', h.firm_id,
        'assigneeUserId', h.assignee_user_id,
        'stage', h.stage,
        'assigneeDisplayName', ap.display_name,
        'clientShareStatus', CASE WHEN m.role <> 'owner' OR h.kind <> 'client' THEN NULL
          WHEN EXISTS (SELECT 1 FROM hive.hive_members cm WHERE cm.hive_id = h.id AND cm.role = 'client' AND cm.state = 'active') THEN 'client_joined'
          WHEN EXISTS (SELECT 1 FROM hive.hive_invitations i WHERE i.hive_id = h.id AND i.role = 'client' AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now()) THEN 'invited'
          ELSE NULL END,
        'homeKicker', CASE
          WHEN m.role = 'client' AND m.state = 'active' THEN 'Your hive with ' || coalesce(op.display_name, 'the owner')
          WHEN m.role = 'professional' AND m.state = 'pending' THEN 'invited'
          WHEN m.role = 'member' AND m.state = 'active' THEN 'Shared with you by ' || coalesce(nullif(btrim(op.display_name), ''), 'the owner')
          WHEN m.role = 'owner' AND h.kind = 'client' THEN coalesce(h.description, h.name) || coalesce(
            CASE WHEN EXISTS (SELECT 1 FROM hive.hive_members cm WHERE cm.hive_id = h.id AND cm.role = 'client' AND cm.state = 'active') THEN ' · client joined'
                 WHEN EXISTS (SELECT 1 FROM hive.hive_invitations i WHERE i.hive_id = h.id AND i.role = 'client' AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now()) THEN ' · invited'
            END, '')
          ELSE NULL END
          || CASE WHEN h.firm_id IS NOT NULL AND m.state IN ('active', 'pending') THEN
            CASE WHEN h.stage = 'closed' THEN ' · closed'
                 WHEN h.assignee_user_id IS NULL THEN ' · unassigned'
                 WHEN h.assignee_user_id = v_uid THEN ' · you on it'
                 ELSE ' · ' || split_part(btrim(coalesce(nullif(ap.display_name, ''), 'someone')), ' ', 1) || ' on it'
            END
          ELSE '' END,
        'sortKey', (h.deleting_at IS NOT NULL)::text || h.created_at::text || h.id::text
      ) AS row
        FROM hive.hive_members m
        JOIN hive.hives h ON h.id = m.hive_id
        LEFT JOIN hive.user_profiles op ON op.user_id = h.owner_user_id
        LEFT JOIN hive.user_profiles ap ON ap.user_id = h.assignee_user_id
       WHERE m.user_id = v_uid AND m.state IN ('active', 'pending') AND h.archived_at IS NULL

      UNION ALL

      SELECT json_build_object(
        'id', h.id,
        'hiveId', h.id,
        'name', h.name,
        'description', h.description,
        'kind', h.kind,
        'clientRequestId', h.client_request_id,
        'createdAt', h.created_at,
        'updatedAt', h.updated_at,
        'deletingAt', h.deleting_at,
        'membershipRole', 'firm',
        'isOwner', false,
        'memberState', 'active',
        'ownerDisplayName', op.display_name,
        'firmId', h.firm_id,
        'assigneeUserId', h.assignee_user_id,
        'stage', h.stage,
        'assigneeDisplayName', ap.display_name,
        'clientShareStatus', CASE
          WHEN EXISTS (SELECT 1 FROM hive.hive_members cm WHERE cm.hive_id = h.id AND cm.role = 'client' AND cm.state = 'active') THEN 'client_joined'
          WHEN EXISTS (SELECT 1 FROM hive.hive_invitations i WHERE i.hive_id = h.id AND i.role = 'client' AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now()) THEN 'invited'
          ELSE NULL END,
        'homeKicker', coalesce(h.description, h.name)
          || CASE WHEN h.stage = 'closed' THEN ' · closed'
                  WHEN h.assignee_user_id IS NULL THEN ' · unassigned'
                  WHEN h.assignee_user_id = v_uid THEN ' · you on it'
                  ELSE ' · ' || split_part(btrim(coalesce(nullif(ap.display_name, ''), 'someone')), ' ', 1) || ' on it' END,
        'sortKey', (h.deleting_at IS NOT NULL)::text || h.created_at::text || h.id::text
      ) AS row
        FROM hive.hives h
        LEFT JOIN hive.user_profiles op ON op.user_id = h.owner_user_id
        LEFT JOIN hive.user_profiles ap ON ap.user_id = h.assignee_user_id
       WHERE v_firm_id IS NOT NULL
         AND h.firm_id = v_firm_id
         AND h.kind = 'client'
         AND h.archived_at IS NULL
         AND NOT EXISTS (
           SELECT 1 FROM hive.hive_members m
            WHERE m.hive_id = h.id AND m.user_id = v_uid AND m.state IN ('active', 'pending')
         )
    ) combined;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.list_hives() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_hives() TO authenticated;

-- People list: include the invitation note so Send again can repeat it. Owners count joined members.
CREATE OR REPLACE FUNCTION public.list_hive_people(p_hive_id uuid)
RETURNS json
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = hive, public, pg_temp
AS $$
DECLARE
  v_owner uuid;
  v_people json;
  v_pending json;
BEGIN
  v_owner := hive.require_hive_member(p_hive_id);

  SELECT coalesce(json_agg(json_build_object(
    'userId', m.user_id,
    'role', m.role,
    'state', m.state,
    'displayName', p.display_name,
    'joined', m.state = 'active',
    'joinedAt', coalesce(
      (
        SELECT max(i.accepted_at)
          FROM hive.hive_invitations i
         WHERE i.hive_id = m.hive_id
           AND i.accepted_by = m.user_id
      ),
      m.created_at
    ),
    'lastActiveAt', greatest(
      (
        SELECT max(sd.created_at)
          FROM hive.source_documents sd
         WHERE sd.case_id = m.hive_id
           AND sd.uploaded_by_user_id = m.user_id
           AND sd.deleted_at IS NULL
      ),
      (
        SELECT max(ir.created_at)
          FROM hive.intent_requests ir
         WHERE ir.hive_id = m.hive_id
           AND ir.owner_user_id = m.user_id
      ),
      (
        SELECT max(msg.created_at)
          FROM hive.hive_messages msg
         WHERE msg.hive_id = m.hive_id
           AND msg.author_kind = 'person'
           AND msg.author_user_id = m.user_id
      ),
      (
        SELECT max(rq.created_at)
          FROM hive.requests rq
         WHERE rq.hive_id = m.hive_id
           AND rq.created_by = m.user_id
      ),
      (
        SELECT max(ev.created_at)
          FROM hive.request_events ev
          JOIN hive.requests rq ON rq.id = ev.request_id
         WHERE rq.hive_id = m.hive_id
           AND ev.actor_user_id = m.user_id
      )
    ),
    'email', CASE WHEN auth.uid() = v_owner THEN u.email ELSE NULL END
  ) ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'professional' THEN 1 WHEN 'member' THEN 2 ELSE 3 END), '[]'::json)
    INTO v_people
    FROM hive.hive_members m
    LEFT JOIN hive.user_profiles p ON p.user_id = m.user_id
    LEFT JOIN auth.users u ON u.id = m.user_id
   WHERE m.hive_id = p_hive_id
     AND (m.state = 'active' OR (m.state = 'pending' AND m.role = 'professional'));

  SELECT coalesce(json_agg(json_build_object(
    'invitationId', i.id,
    'email', CASE WHEN auth.uid() = v_owner THEN i.email ELSE NULL END,
    'role', i.role,
    'note', CASE WHEN auth.uid() = v_owner THEN i.note ELSE NULL END,
    'invitedName', NULL,
    'joined', false,
    'expiresAt', i.expires_at,
    'invitedAt', i.created_at
  ) ORDER BY i.created_at), '[]'::json)
    INTO v_pending
    FROM hive.hive_invitations i
   WHERE i.hive_id = p_hive_id
     AND i.accepted_at IS NULL
     AND i.revoked_at IS NULL
     AND i.expires_at > now();

  RETURN json_build_object('people', v_people, 'pendingInvitations', v_pending);
END;
$$;

REVOKE ALL ON FUNCTION public.list_hive_people(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_hive_people(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
