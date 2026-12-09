# UI-11 — Invite card up top, clean header

Branch: create `ui-11-invite-header` from main (eeccaef or later). Never work on main, never merge. No migration, no prompt change, no Oracle change. Don't invent UI: **`docs/prototypes/parent-overview-v2.html` is the spec** (see note 6 and "Header" at the bottom of it).

**What this accomplishes:**

- The "Get a second pair of eyes" invite sits at the very bottom of the parent Overview, as plain text with a small grey button, so nobody sees it.
- The header shows a stray "People in this hive · You · owner" next to Ask, in mismatched sizes and off the baseline.

This ticket moves the invite to a visible blue card under the lead card. It also makes the header show only Ask when you're alone on the hive.

---

## §1. Invite card (parent Overview, no professional yet)

Build it exactly as drawn in the prototype (desktop and phone):

- **Position:** directly under the lead card, full column width, 16px gap above it and 28px gap before the two columns.
- **Card:** `blue-wash` background, 12px radius, 16 × 20px padding, no border.
- **Left:** a 40px white circle with a two-person icon (22px, `blue-deep`, stroke 1.8). Reuse the Clients/people icon from `clients-home-icons.tsx` if it's a two-person mark. Otherwise copy the prototype's SVG. Say which you used.
- **Middle:**
  - Title "Invite a professional", 16px, 600, ink.
  - Desktop line: "Add an advocate, lawyer or other professional. You can message them here once they join." (14px, ink-2).
  - Phone line: "Add an advocate, lawyer or other professional to work on this with you."
- **Right:** an outline button "Invite a professional": white, 1px `blue-deep` border, `blue-deep` text, 36px high on desktop. On a phone it goes full width, 44px high, under the text. If `Button` has an outline variant, use it. If not, add `variant="outline"` to the kit `Button`, which is the only kit change allowed.
- **Click:** opens the existing invite dialog.
- **Remove** the old bottom "Get a second pair of eyes" row (that wording goes everywhere).
- **With a professional on the hive:** the card's spot shows "Messages with <first name>" (last message + Reply), as today.

## §2. Header

Applies to every hive page (parent and pro) and to the phone header.

- **Bug:** in `HiveBoardPeople.tsx` with `appearance="avatars"`, when there are no avatars to show, the component falls through to the list branch and renders "People in this hive" + "You · owner". With `appearance="avatars"`, render **nothing** when the avatar list is empty.
- **Title row:**
  - The h1 sits on the left, with the meta line under it.
  - On the right is the actions group: Ask, plus the avatar group when there are other people. Top-align the actions group with the title (`items-start`, 4px top offset), so Ask lines up with the title, not the meta line.
  - With others on the hive, the avatars sit left of Ask on the same row, vertically centred with it.
- **The parent Overview header shows only Ask** (Invite now lives in the card). Pro pages keep their header Invite as today.

## Tests and checks

- Tests:
  - `HiveBoardPeople` with avatars and one member renders nothing;
  - the parent Overview with no professional has exactly one Invite control (the card) and no "People in this hive" text;
  - with a professional, there's no invite card and the Messages block shows.
- ui:shots at 390, 820, 1440:
  - fail if "People in this hive" appears in any hive header;
  - fail if the Ask button's top differs from the h1's top by more than 6px at 1440.
- Run only the tests for files you change, then `npm run build` and `npm run ui:shots`. **Don't run the full suite.**

## Report back

- Branch, commit hash, pushed.
- The icon source used.
- Whether you added an outline `Button` variant.
- ui:shots result.
