UI-5 follow-up 1 — fixes to §1–§4 on branch ui-5-polish (do not merge)

WHAT THIS FIXES
§1–§4 landed with the right structure. Screenshots of the branch at 1440px and 390px show eight problems to fix
before §5. Also: the copy of docs/tickets/UI-5-PROMPT.md on this branch is an older version. AB has committed the final
ticket over it in this push; it adds §1g (one inset work panel) and §1h (phone, tablet and desktop layouts), plus
matching tests and the ui:shots screenshot check in §9. Re-read the ticket now. Do §1g and §1h next (commit
"UI-5 §1g–h: inset panel and layouts"), then this note's fixes (commit "UI-5 fix 1"), then continue with §5.

Branch ui-5-polish. Do NOT commit on main. Do NOT merge.

1. Professional Overview still shows the people conversation inline, and its heading is covered.
   HiveHome renders HiveConversation under Client requests; on desktop and phone the composer box sits on top of the
   "Conversation with Dana" heading (the heading shows as "C…"). Per §4, the conversation lives only in the drawer's
   Messages tab. Replace the inline block with the "Messages with <first name>" card from §3a (latest message, time,
   unread pill, Reply opens the Messages tab). Remove HiveConversation from the Overview.
2. The Ask button floats over the content on phones. On the professional Overview at 390px the blue "Ask" button sits
   on top of a Next steps row. Until §1h's sticky action bar exists, the phone Ask button must not cover content; with
   §1h it goes into the action bar as the ticket says.
3. Paper count disagrees with the menu. The parent Overview says "Your hive · 2 papers" while the menu says "Your
   papers 9" for the same hive. Use one count everywhere: the number of documents in the hive, the same number the
   menu badge shows. `documentsIn` counts something else; do not show it as "papers".
4. People appear twice on the parent Overview, with wrong initials. On desktop the SectionHead shows avatars "YO" and
   "PP" (YO is "You" cut short); on phones the hive head also shows "You and Sarah" with avatars. Show people once:
   in SectionHead's action slot next to Invite, with real initials (the viewer's own initials, never "YO"), and
   remove the second copy. Also remove the duplicated meta: under the hive title it says "Personal file · your hive"
   and the SectionHead meta says "Your hive · 2 papers · Checked Nov 2". Keep one line: "Your hive · <n> papers ·
   Checked <Mon D>".
5. Empty states inside the Overview read wrongly.
   - "What's missing" with nothing missing shows "All 0" as a link. Hide the link when the count is 0.
   - "What we need from you" with no open requests says "Everything else is in." There is no "else" when nothing is
     listed. Use "Nothing needed from you right now." (keep "Everything else is in." only under a non-empty list).
6. Spacing between the lead block and the cards. The lead card touches the first row of cards (about 2px apart)
   while the rows are 15px apart. Use one gap (24px) between every block on the Overview. With §1g the cards become
   sections with hairlines; keep the same 24px rhythm.
7. Client view order. With an unread message, ClientHome now puts Messages above "Still to send". The ticket asked
   for Messages above Ask, not above the list of things to send, which is the client's main job. Order: the
   "<n> things left to send" sentence, Still to send, then Messages (when unread) and Ask, else Ask and Messages.
8. The professional Overview shows both a meta line under the hive title ("Five-year financial review… · for Dana
   Ellis") and a SectionHead titled "Overview" with "Checked Oct 20". The parent Overview has no section title. Make
   them the same: no "Overview" title on either; one meta line under the hive title, ending "· Checked <Mon D>".

Tests: add or update tests for 1, 3, 4, 5, 7 and 8 (rendered order, counts, no duplicate avatars, empty-state copy,
no inline HiveConversation on the Overview).

Run npm run typecheck, npm run lint, npm test (state counts; known failures may remain). Push after each commit.
Do not merge. Report the files changed for §1g–h and for this note, and the ui:shots summary once §1g–h is in.
