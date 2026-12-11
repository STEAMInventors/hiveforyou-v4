ON-1 FIX 1 — Migration review changes (before AB runs it)

Same branch: on-1-invitations (now at 916d89f). The migration has NOT been applied, so edit
supabase/migrations/20261210220000_hive_trusted_member.sql in place. Commit this file as docs/tickets/ON-1-FIX-1.md (AB did).

Review result: the migration is careful. Every replaced function matches its previous version except for the intended lines
(can_upload_to_hive, require_owned_hive, hive_participant_role, create_invitation, lookup_invitation, accept_invitation,
list_hives, list_hive_people were each diffed against their last definition). Four changes before it runs:

1. lookup_invitation is callable by anon. Do not return the accepting user's id to anyone holding the link.
   Replace 'acceptedBy', v_row.accepted_by with 'acceptedByViewer', (auth.uid() IS NOT NULL AND v_row.accepted_by = auth.uid()).
   Update the invite page's "used by the same person → go to the hive" logic and its test to use acceptedByViewer.

2. Storage policies: least privilege. Find how a CLIENT's upload reaches the hive-source-documents bucket today (the insert policy
   allows only the owner, yet clients upload). Members must use that same path.
   - If client uploads do not depend on a storage policy (for example the server writes after can_upload_to_hive passes),
     remove the two storage policy changes (insert_owner, update_owner) from this migration and leave them as they are.
   - If they do depend on one, say which, and keep the member change only if it mirrors the client's.
   Report which case it was, with the file and function that writes the object.

3. "Their name" is collected but not stored. Store it:
   - hive.hive_invitations gets `invited_name text NULL` with CHECK (invited_name IS NULL OR (invited_name = btrim(invited_name)
     AND char_length(invited_name) BETWEEN 1 AND 80)).
   - create_invitation takes p_invited_name text DEFAULT NULL (after p_note); same trim and length rule; stored for every role.
     Drop and recreate with the new signature as you did for p_note; re-grant; no anon.
   - list_hive_people returns it as 'invitedName' (owner only, like email), replacing the NULL already there. The pending row
     shows the name when present, else the email (people-list inviteLabel).
   - The member and professional emails open with "Hi <first name>," when a name is present.
   - Send again repeats name, note and role.

4. Attribution (no change now, record it): through require_owned_hive a member's study rebuilds, report runs and intent requests
   are written under the owner's user id, so they show as the owner's activity. Add one line under "Known follow-ups" in
   docs/HiveForYou-NEXT.md: "Member actions via require_owned_hive are recorded under the owner's id (ON-1). Record the acting
   user (actor_user_id) on processing_runs, report_runs and intent_requests in a later ticket."

Prototype deviations from your report: all accepted except one. Add the second sentence to the firm banner, as in the prototype:
"You joined <Firm> as <Title>. Take a hive from Unassigned to start. Hand it over with a note when you're done."
("Set up my practice" on the professional banner arrives with ON-2.)

TESTS AND CHECKS
- Re-run only the tests for files you change (invite page, people-list, email templates, invitation route, banner).
- Update supabase/tests/database/hive_trusted_member_check.sql for invited_name and acceptedByViewer (and storage, if §2 removed
  the policy changes, drop those assertions).
- npm run build. No ui:shots unless the banner shot changes (it does: re-run ui:shots for banner-joined only if the script allows
  a single shot; otherwise run it).
- Push. Report: commit hash, §2 finding, the final migration's full text.
