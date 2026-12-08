# UI-9 — "All" shows every hive; add a Clients menu item; Audit activity layout

Branch: create `ui-9-hive-list` from main (after the UI-8 merge). Never work on main, never merge. No migration, no prompt change, no Oracle change. Don't invent UI. Use the existing menu, tab and list components exactly as they are.

**What this fixes:** On the Your hives page, "All" shows only client hives. AB has 1 client hive and 6 own hives. The menu reads "All 1 / Your own 6", and All lists only Kimberly Shaw. The cause is in `apps/web/src/lib/hives/clients-home-queue.ts`:

- `clientsHomeQueueCounts` sets `all: clientHives.length`.
- `hiveMatchesClientsHomeQueue` returns false for any non-client hive unless the queue is `own`.

There's also no "Clients" item. This ticket makes All mean every hive, adds Clients, and fixes a squeezed column on the Audit trail.

---

## §1. Queues

In `clients-home-queue.ts`:

1. Add `"clients"` to `ClientsHomeQueue` and to `parseClientsHomeQueue`.
2. Set the counts:
   - `all` = every live hive (own + client)
   - `clients` = client hives
   - `own` = own hives
   - `needs`, `ready`, `mine` and `unassigned` stay client-only, as now
3. Matching:
   - `all` → every hive
   - `clients` → `kind === "client"`
   - `own` → `kind === "own"`
   - the rest unchanged

## §2. Menu (MyHivesPanel and HivesLeftMenu)

Order: **All · Clients · Your own · Mine · Unassigned**.

- **All:** always shown, with the total count.
- **Clients and Your own:** shown only when the person has both kinds, with their counts.
- **Mine and Unassigned:** shown only for firm members (`showFirmRail`), as now.
- Delete the special case "All shows own hives when there are no client hives" (`queueForRows`). All is simply every hive.
- Icon for Clients: reuse an existing icon from `clients-home-icons.tsx` (the people/client one if there is one, otherwise the same style as Your own). Don't draw a new one, and say which one you used.
- The state sentence ("1 is waiting on documents.") and the groups (To review, Being read, Waiting on documents, Up to date) are built from the selected queue, as now. Under All they cover every hive.
- `?queue=clients` must work in the URL like the others.

## §3. Audit trail activity rows

In the Activity list on the Audit trail page, the text beside each date is squeezed into a narrow column ("added checking-march.pdf" wraps onto three lines at 1440/1920). Use the same row layout as the "Checks and methods" list above it:

- A fixed 120px date column in ink-3.
- Then the actor (ink, 500) and the text on one line, wrapping across the full remaining width.
- On phones, the date goes on its own line above.

## Tests

Only what this ticket touches:

- **Queue counts and matching** for a person with 6 own + 1 client hives:
  - all = 7, clients = 1, own = 6
  - All lists 7 hives
  - Clients lists 1
- **A person with only own hives:** the menu shows only All, and it lists every hive.
- **`MyHivesPanel` tests** updated for the new menu order.

Then run `npm run build` and `npm run ui:shots`. Add a hives-list gallery state with 6 own + 1 client hives if none exists. **Don't run the full suite.**

## Report back

- Branch, commit hash, pushed.
- The icon used for Clients.
- ui:shots result.
