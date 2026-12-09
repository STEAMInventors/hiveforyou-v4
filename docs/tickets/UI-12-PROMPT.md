# UI-12 — People and access: who joined, what they're doing, remove access

Branch: create `ui-12-people` from main, after UI-11 is merged. Never work on main, never merge. **This ticket has a migration.** Write it, commit it, push, and stop. Claude reviews it and AB runs it in Supabase before anything merges. No prompt change, no Oracle change. Don't invent UI: **`docs/prototypes/people-v1.html` is the spec**, including the numbered notes at the bottom.

**What this accomplishes:** A parent can invite a professional, but once that person joins, the parent can't see who has joined, what they've been doing, or take their access away without hunting for it. Access stays all or nothing, as AB decided: a person on the hive sees and does everything, and removing them takes all of it away. This ticket adds four things:

1. a "Your professional" card on the Overview once someone joins;
2. a People page listing each person with their status and recent activity;
3. Remove access and Cancel invite with clear confirmations;
4. a filter on the Audit trail for one person's activity.

Most of the back end exists already: invite, resend, revoke, remove, and the people list. What's missing is when people joined and when they were last active.

---

## §1. Migration (stop after this for review)

`supabase/migrations/<timestamp>_hive_people_activity.sql`:

1. **`CREATE OR REPLACE public.list_hive_people(p_hive_id uuid)`.** Same signature, same auth (`hive.require_hive_member`), same filters. Add these fields:
   - For each person:
     - `joinedAt`: the accepted invitation's `accepted_at` where `accepted_by = m.user_id`, else `m.created_at`;
     - `lastActiveAt`: the latest time that user did anything recorded in this hive. Use the same event source the Audit trail Activity list reads. Find which table(s) that is and name them in the report;
     - `email`: returned **only when the caller is the hive owner**, else null.
   - For each pending invitation: `invitedAt` (`i.created_at`).
   - Keep every existing field unchanged so current callers don't break.
2. If the Activity list is built in app code from several tables, don't move that logic into SQL. Return only `lastActiveAt` from SQL, and filter activity by actor in the app (§4).
3. `GRANT EXECUTE` as before. No new tables, no RLS changes.

Commit the migration alone, push, and report the SQL file path and the event source(s) used. **Wait for "migration ran"** before §2–§6.

## §2. "Your professional" card on the Overview (note 1)

- **Once at least one professional has joined:** it replaces the Invite a professional card in the same spot.
  - One card per joined professional, newest first, max 2. A third or more shows as "and <n> more · See people".
  - Layout, sizes and buttons exactly as drawn:
    - Message opens the Ask drawer on the Messages tab with that person.
    - Manage goes to People, scrolled to that person.
  - The last 3 actions come from §4.
- **Invite sent but nobody has joined:** keep the Invite a professional card, with the extra line "Invite sent to <email> · <Mon D>" and a "See people" link.
- **Header:** the avatar group (others first, you last) sits left of Ask, per UI-11.

## §3. People page (notes 2–5)

- **Route:** `/hives/<id>/people`. Add it to `hive-routes.ts` and the hive menu as "People <count>". The count is joined people plus pending invites, excluding you.
  - Placement: after Report on parent menus, after Team notes on pro menus, and under More on the phone tab bar.
- **Head:** the title "People" and the line "Everyone here can see all of <first name>'s papers, the report and messages." Use the hive subject's first name when the hive has one, otherwise "this hive's". Then the primary button "Invite a professional", which opens the existing invite dialog. On a phone that button lives in the action bar.
- **Rows (order: joined people newest first, then pending invites, then You):**
  - **Joined:**
    - Initials circle · name + role pill · "email · Joined <Mon D> · Active <today / yesterday / Mon D>".
    - Actions: Message and Remove access.
    - Their last 3 actions, then "See all of <first>'s activity" → `/hives/<id>/audit?actor=<userId>`.
  - **Pending:**
    - Grey initials from the email · the email + "Invited" to-do pill · "Invited <Mon D> · hasn't joined yet · invite ends <Mon D>".
    - Actions: Send again and Cancel invite (existing endpoints). Expired invites aren't listed.
  - **You:** the "Owner" pill and "Started this hive <Mon D>". No actions.
- **Professionals viewing People:** read-only. No Remove or Cancel; only the Message buttons. Emails are hidden, because the RPC returns null. A pending invite with a null email shows "Invited person".
- **Gallery:** add `people` (one joined, one pending, you) and `people-pro-view`, and add both to ui:shots.

## §4. Activity per person

- A small server helper `loadPersonActivity(hiveId, userId, limit)` reads the same events as the Audit trail's Activity list (the same loader), filtered by actor user id, newest first.
- It returns only what the log already records. **Don't add page-view or read tracking.**
- Overview and People include that person's messages and requests.
- Team notes are excluded unless the viewer is on the professional team. The sample action is "Sent you a message".
- Activity text uses the same wording the Audit trail shows. "You" is never shown for another person.
- The Audit trail accepts `?actor=<userId>`:
  - Activity is filtered to that person.
  - A line under the head reads "Showing <name>'s activity · Show everyone" (a link that clears the filter).
  - Checks and methods are unchanged.

## §5. Remove access and Cancel invite (note 6)

- **Remove access** uses the dialog exactly as drawn:
  - Title "Remove <name>?" and two sentences.
  - Buttons "Keep <first>" (default focus) and "Remove access" (error colour).
  - It uses the existing `/people/<userId>/remove` endpoint.
  - After it succeeds:
    - a toast: "<Name> no longer has access.";
    - the row disappears;
    - the avatar leaves the header;
    - the Overview card goes back to Invite a professional if no professional is left.
- **Cancel invite** uses the same dialog pattern: "Cancel the invite to <email>?" / "The link in their email will stop working." / "Keep invite" · "Cancel invite". Existing revoke endpoint.
- **Only the owner** sees these actions. Check the endpoints already refuse a non-owner. If either doesn't, say so in the report. Don't change the RPCs beyond §1 without asking.

## §6. Tests and checks

**Tests:**

- People row states: joined, pending and you.
- The read-only professional view.
- The Overview card swap: invite → one card → two cards → "and 1 more".
- The pending-invite line on the invite card.
- The remove and cancel dialogs call the right endpoint, then update the UI.
- `?actor=` filtering.
- The activity helper never returns another actor's events.

**Checks:** ui:shots for `people`, `people-pro-view` and the Overview with a joined professional at 390, 820 and 1440. Run only the tests for files you change, then `npm run build` and `npm run ui:shots`. **Don't run the full suite.**

## Report back

- First stop: the migration path and the event source used for `lastActiveAt`.
- After "migration ran": the branch and commit hash, pushed, plus the ui:shots result. Also say whether the remove and revoke endpoints already refuse non-owners.
