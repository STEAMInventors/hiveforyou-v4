-- UI-12: when each person joined, when they were last active, and the owner's view of emails.
-- No new tables. Replaces public.list_hive_people(uuid) only.
--
-- lastActiveAt is the latest of these five, each limited to this hive. greatest() skips nulls.
--   hive.source_documents.created_at — a paper they added (uploaded_by_user_id), still listed
--   hive.intent_requests.created_at  — a question they saved (owner_user_id)
--   hive.hive_messages.created_at    — a message they sent (author_kind = 'person', author_user_id)
--   hive.requests.created_at         — a request they created (created_by, hive_id)
--   hive.request_events.created_at   — a request change they made (actor_user_id; hive via requests)
-- hive.team_notes is left out. Notes are visible only to the professional team, and this one
-- timestamp is returned to every member, so a note time would tell a parent that a private note
-- was written. Document reads, study revisions, and report runs stay out: the Activity list
-- attributes those to HiveForYou.
-- A pending invitation's email is returned only when the caller is the hive owner.
BEGIN;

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
  ) ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'professional' THEN 1 ELSE 2 END), '[]'::json)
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

REVOKE ALL ON FUNCTION public.list_hive_people(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.list_hive_people(uuid) TO authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';
