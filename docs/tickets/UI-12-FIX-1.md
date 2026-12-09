# UI-12 fix 1 — include UI-11, card position, a few People details

Branch: `ui-12-people`. Do not merge. Run only the tests for files you change, then `npm run build` and `npm run ui:shots`, then push. No new migration.

**What this fixes:** Claude reviewed def5ae0 against the prototypes. People, pending invites, the professional's read-only view, Remove access, and the `?actor=` filter all work. Two things are off:

- **UI-11 was never built.** There's no `ui-11-invite-header` branch, and main doesn't have it. As a result, on the Overview:
  - the professional card sits at the very bottom (where the old invite row was) instead of under the lead card;
  - the parent header still shows Invite;
  - the header alignment fix is missing.
- **Smaller People details** don't match the prototype.

---

## §1. Do UI-11 here

Add `docs/tickets/UI-11-PROMPT.md` and `docs/prototypes/parent-overview-v2.html` to this branch (AB will commit them). Implement UI-11 in full:

- **Invite card:** under the lead card, worded "Invite a professional", with the outline button "Invite a professional".
- **Parent Overview header:** shows Ask only (plus the avatar group when others are on the hive). No header Invite.
- **`HiveBoardPeople`:** with `appearance="avatars"` and no avatars, it renders nothing.
- **Header alignment:** Ask is top-aligned with the h1.
- **No old wording:** "Get a second pair of eyes" appears nowhere.

## §2. Professional card position

The "Your professional" card(s), and the pending-invite variant of the invite card, sit in the **same spot as the invite card**: directly under the lead card, before "What we need from you" and the two columns. Today they render at the bottom of the page. Add a ui:shots check at 1440: the card's top is above the top of "Papers to ask the school for".

## §3. People page details

1. **Initials:** "You" rows show the person's real initials ("MC"), not "YO". Use the same initials helper as the header avatars.
2. **Meta line:** under the hive title the meta reads "Your hive", not "your hive". Use the same meta line as the other hive pages.
3. **The professional's own row** (viewer = that professional):
   - Activity is in the second person: "You sent a message", "You asked for the written plan".
   - The link reads "See all your activity".
   - No "Sent you a message" on your own row.
   - Apply the same rule wherever activity text is built: the actor is "You" when the actor is the viewer.
4. **Remove access and Cancel invite are modal dialogs**, as drawn in prototype frame D: centred on the screen over a dimmed backdrop (ink at 35%), with the focus trapped and Esc = Keep. Today the dialog opens as a popover next to the row, with no backdrop. Use the existing kit dialog/modal if there is one; say which.
5. **Role pill:** show the role the invite was sent as (for example "Advocate", "Lawyer"), if the invite or membership stores one. If only "professional" is stored, keep "Professional". Don't add a field.

## Tests

- `HiveBoardPeople` with no avatars renders nothing.
- The parent Overview header has no Invite; the invite card has one.
- Initials for "You" rows.
- Second-person activity text for the viewer's own actions.
- The remove dialog renders as a modal with a backdrop.

## Report back

- Commit hash, pushed.
- Which modal component you used.
- Whether a specific role (advocate or lawyer) is stored anywhere.
- ui:shots result.
