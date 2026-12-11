TICKET ON-1 — Every invitation goes straight to where the person belongs; people can share a hive with someone they trust

Depends on main 17d3949 (BK-2 merged).

WHAT THIS TICKET ACCOMPLISHES
This is the first of three onboarding tickets (design: project doc `claude/HiveForYou-PRO-ONBOARDING.md`; prototype:
`prototype/new/HiveForYou-Onboarding-v5.html`, committed by AB with this ticket). The rule it puts in place: an invitation already
says who the person is, so after sign-in they never see a welcome screen or a question. They land where they belong, with one
banner that says who invited them. It also adds the one new way in that the product lacks: a person can share their own hive with
someone they trust (a partner, family member or friend), who then sees and adds everything, as the owner does.

The four invitation paths after this ticket:
| Invitation | After sign-in, the person lands on | Banner |
|---|---|---|
| A firm invites its client (role client) | The hive's Documents page, at the starting checklist | "<Firm> asked you for <n> papers. Old, partial or out of order is fine." |
| A person invites a professional (role professional) | The hive's home page, already a member | "<Inviter> shared <hive> with you." + the note if any + "You can read everything and ask <first name> for papers." |
| A person invites someone they trust (NEW role member) | The hive's home page, already a member | "<Inviter> shared <hive> with you." + the note if any + "You can see and add everything." |
| A firm invites a team member (firm invite) | Your hives, Unassigned queue | "You joined <Firm> as <Title>. Take a hive from Unassigned to start." |

RULES
- Branch on-1-invitations (AB created and pushed it). Do NOT commit on main. Never push to main.
- UI: follow the prototype exactly for the share dialog (prototype bar: Home → Share), the landing banners (Home → Invited family,
  Invites → Client → pro, Invites → Firm → pro) and the home page Bankruptcy card. Same words, same order, same controls. Use the
  app's existing components and brand tokens (Button primary = blue-deep fill; selected options = blue-wash with blue-deep border);
  no black UI, no new hex values. One filled button per screen. Where the prototype and this ticket differ, this ticket wins.
- Hive Core stays domain-agnostic: no domain words in code. It is always "hive", never "case".
- Migration: write ONE new file under supabase/migrations/. Do not apply it. AB sends it to Claude for review and runs it in
  Supabase before merging. No database triggers (D-055). No new environment variables. No feature flags (D-008).
- Authorisation lives in RLS and the RPCs, and is re-checked in every route; never only in the screen.
- Commit this ticket as docs/tickets/ON-1-PROMPT.md and the prototype (AB already did both).

------------------------------------------------------------------------------------------------
1. Accept on arrival (hive invitations: app/invite/[token]/page.tsx and InviteAcceptPanel)
   a. Today a signed-in invitee sees a welcome screen with a Start / Join button. Replace that: when the lookup is valid and the
      session email matches, the page accepts the invitation on the server (same RPC as POST /api/v1/invitations/accept:
      `accept_invitation`), activates a pending professional membership the same way the panel does today
      (POST /api/v1/hives/{hiveId}/membership logic, called server-side), and redirects:
        client        → hiveDocumentsPath(hiveId) + "?welcome=invited#requested" (the existing "What we asked for" anchor, hiveRequestedItemsPath)
        professional  → hiveHomePath(hiveId) with ?welcome=shared
        member        → hiveHomePath(hiveId) with ?welcome=shared
      Factor the accept + activate steps into one server function used by both the page and the existing route (no copy-paste).
   b. Keep the panel's other modes unchanged: invalid, used, revoked, expired, wrong_email. "used" by the same user who accepted
      it redirects to the hive instead of the "cannot be used" screen (the link is clicked twice from email).
   c. The welcome-mode UI of InviteAcceptPanel (first-name field, Start / Join buttons) is removed. Delete code that is no longer
      reached and its tests; say which in the report.
   d. Accepting a member or client invitation on an account with no profile creates it with starting_view 'own'; a professional
      invitation creates it with 'clients'. An existing profile's starting_view is never changed by accepting.

2. Firm invitations (app/firm-invite/[token]/page.tsx and FirmInviteAcceptPanel)
   Same pattern: accept on the server on arrival (`accept_firm_invitation` via the same code path as
   /api/v1/firm-invitations/accept), then redirect to /hives?queue=unassigned&welcome=joined. Keep invalid / wrong-email modes.
   Remove the welcome form and its now-dead code. The first-name field moves to the banner (§3c).

3. Landing banners (one shared component, used in three places)
   a. Read `welcome` from the URL on the hive home page, the hive Documents page and Your hives. Show the banner described in the
      table above, built from server data (inviter display name, hive name, firm name, title, requested item count, the
      invitation note). Never trust banner text from the URL: the URL only says which banner; the words come from the database.
   b. Dismiss ("Got it", or the close button) removes the `welcome` param with router.replace; it does not come back on refresh.
   c. If the viewer has no display name, the banner also shows one field "What should we call you?" with a Save link
      (POST /api/v1/profile/display-name, existing). It never blocks anything.
   d. The client banner on Documents keeps today's reassurance line exactly: "Old, partial or out of order is fine. You can stop
      and come back."

4. New hive role: member ("someone you trust")
   Migration (one file):
   a. Allow 'member' in hive.hive_members.role and hive.hive_invitations.role (replace the two CHECK constraints).
   b. Add `note text NULL` to hive.hive_invitations with CHECK (note IS NULL OR char_length(note) BETWEEN 1 AND 280), trimmed.
   c. create_invitation: accept p_role 'member' and a new optional p_note. A 'member' invitation is allowed only when the hive
      has firm_id IS NULL and the caller is the hive's owner. Professional invitations also take p_note. Client invitations keep
      their current rules (note allowed but not shown in the UI).
   d. accept_invitation: a member becomes active at once (like client), returns role 'member'.
   e. Rights. A member has the owner's rights over the hive's CONTENT and none over its PEOPLE or LIFE:
        can: read everything the owner reads (documents, extractions, study, reports, conversation, requests, activity);
             upload documents; answer and respond to requests; post in the conversation; ask the assistant;
             start a study rebuild where the owner can; export what the owner can export.
        cannot: delete, archive or restore the hive; rename it; invite, revoke or remove anyone; change the hive's kind;
             read anything private to another person (each person's own assistant questions stay theirs, as today).
      Go through every SQL function and RLS policy that checks hive_members.role or calls the hive access helpers, and apply this.
      Put the full list in the report as a table: function or policy, what changed for 'member'.
   f. list_hives (and its union variants): a member sees the hive with the line "Shared with you by <owner name>", like a
      joined professional sees it today. Owners see joined members in their people counts.
   g. Grants: no new grants to anon. Every new or replaced function keeps SECURITY DEFINER + fixed search_path where its
      predecessor had them.
   Contracts and app:
   h. Add 'member' to HiveInvitationRole, the invitation route's role check (/api/v1/hives/[hiveId]/invitations: member only on
      a personal hive by its owner; same error shape as today), the entitlement call (use the existing "team_seat" feature for
      member until plans exist), HiveMessageAuthorRole if messages carry the author's hive role, and rolePill / people-list
      labels: a member's pill reads "Shared with".
   i. Server routes that gate by role (people, invitations, membership, documents, requests, messages, study-preparation,
      reports, tables, document-reads, intent-requests) follow §4e. Add a route test for one allowed and one forbidden action
      for a member in each group you change.

5. Share dialog (owner of a personal hive)
   a. Replace the "Invite a professional" entry on a personal hive (PeopleAccess / HiveBoardPeople) with "Share", which opens the
      prototype's dialog: title "Share <hive name>"; two choices, "Someone you trust" (default) and "A professional", with the
      prototype's descriptions; Their name, Their email, A note (optional, 280 characters, counter at 240+); the help line
      changes with the choice exactly as in the prototype; buttons Send invite (filled) and Cancel.
   b. Someone you trust → POST invitations with role member and the note; A professional → role professional and the note.
      Their name is stored as today's invitee display hint if the route already has one; otherwise it is used only in the email.
   c. Firm (client) hives keep today's controls; the dialog never offers "Someone you trust" there.
   d. People list: pending member invites show like pending professional invites (Send again, Cancel). "Send again" re-sends with
      the same role and note.

6. Emails (server/email/invitation-templates.ts)
   a. New member template. Subject: "<Inviter> shared <hive name> with you". Body: one line "<Inviter> shared <hive name> with you
      on HiveForYou. You can see and add everything.", the note as a quote when present, one button "Open the hive", and the
      existing footer. Plain words, grade 8 or below (use the repo's reading-grade check in the template test).
   b. Professional template: show the note as a quote when present. No other change.

7. Home page Bankruptcy card
   content/front-page.ts: the bankruptcy HOME_DOMAINS entry gets packIds ["bankruptcy-us-federal"], so it shows "Ready now"
   (it is published since BK-2). Update its front-page test.

8. Decision record (docs/HiveForYou-DECISIONS.md), row after D-073:
   | D-074 | DECIDED | Onboarding: an invitation already says who the person is, so accepting it never shows a welcome screen or a question; the person lands where they belong with one banner. A person can share their own hive with someone they trust (hive role `member`): the owner's rights over the hive's content, none over its people or its life (no delete, archive, rename or invites). Client-invited professionals work without a firm. Design: claude/HiveForYou-PRO-ONBOARDING.md, prototype HiveForYou-Onboarding-v5.html. | Founder, 2026-12-10. ON-1. |

------------------------------------------------------------------------------------------------
NOT IN THIS TICKET
- The "Who is this for?" sign-up, the professional "Is this your practice?" screen, the first-steps card (ON-2).
- Practice settings, the assistant page, demand records (ON-3).
- "Where should this hive go?" (door D): a person can be active in only one firm today (uq_firm_members__one_active_firm_per_user),
  so it never arises. A client's shared hive stays shared with the one professional they invited; giving their whole firm access
  would need the client's consent and is out of scope.

TESTS AND CHECKS
- Run only the tests for files you change or add (route tests, panel/banner component tests, people-list, email templates,
  front-page). Add: invite page redirects per role (server test with a mocked RPC), used-by-same-user redirect, wrong-email mode,
  banner text from data not URL, member allowed/forbidden route tests (§4i), template tests.
- Add a SQL check file next to the migration (same style as the repo's existing check files) that, as a member: can select the
  hive's documents and study, can insert a document row the way upload does, cannot delete/archive the hive, cannot create an
  invitation, cannot remove a person.
- Domain-word lint must show no new hits. Then `npm run build` and `npm run ui:shots`.
- Don't run the full suite. Don't check CI. Push.

REPORT BACK
- Branch, commit hash, pushed. The migration file name.
- The §4e table (every function and policy touched, and what 'member' can do there).
- Dead code removed in §1c and §2.
- ui:shots: which shots changed, and new shots for the share dialog and the three banners if the gallery can draw them.
- Anything in the prototype you could not follow exactly, and why.

AFTER CURSOR PUSHES (AB)
1. Send Claude the migration file for review.
2. Run it in Supabase (SQL editor) once Claude says it is fine.
3. Merge to main (Vercel deploys). No Oracle change.
4. Test from the UI: as a person, share a hive with "Someone you trust" at another of your addresses; open the email in a
   private window; you should land in the hive with the banner, and be able to upload but not see Delete or Share.
