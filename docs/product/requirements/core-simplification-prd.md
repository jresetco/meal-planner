# PRD: Recipe list to managed grocery list (Phases 1 and 1.5)

**Status:** DRAFT, written 2026-12-28 after a full grill. Mockup feedback may change it.
**Prototype:** `docs/product/prototypes/trip-flow-prototype.html`

How to read this document: bracketed IDs such as `[P1-F3]` point to the decision record from the design session. A line marked **Proposed, not yet confirmed** is a default chosen while writing this PRD that the owner has not reviewed. A line marked **Confirmed 2026-12-28** is a decision the owner made after the first build, by accepting the recommendations in the run report.

## Problem

Planning meals across a calendar with the AI has not produced plans that are usable without heavy editing, and the plan-editing screens are clunky. What the owner actually needs each week is simpler: pick a handful of recipes, get one well-organized grocery list, and manage that list in the store.

## Solution

A **shopping trip** replaces the meal plan as the main unit. The owner pastes recipe names as plain text, the app works out which recipe each line means, the owner confirms on one review screen, and the app builds a grocery list to edit and check off on a phone, shared with a second shopper. The calendar planner stays in the app, lower in the navigation.

## User stories

Phase 1, core flow:
1. I paste my list as I would write it (meals, with ingredients under some of them, loose items, a store section) and the app resolves each meal to a Paprika recipe or a simple meal, or tells me it found nothing. `[P1-F1]`
2. I see every line and its match on a review screen before anything is built, and I fix only the uncertain ones. `[P1-F2]`
3. I choose the servings for each recipe on that screen, starting from the recipe's written yield, and the ingredients scale. `[P1-F3]`
4. I tick or untick my recurring buys for this trip on the same screen. `[P1-F4]`
5. A simple meal I have typed before reuses the ingredient list I saved. A new one is drafted for me to edit. `[P1-F5]`
6. I build the list. It is organized by store section, merges the same ingredient across recipes, and leaves out my pantry staples. `[P1-D1]` `[P1-D6]`
7. I add, edit, move, check off, and hide items, and none of that is lost when I add or remove a recipe or change servings. `[P1-D5]` `[P1-A1]`
8. Items I want to buy eventually sit on a universal list and show up on every trip until I buy them. `[P1-D3]` `[P1-A2]`
9. Staples I marked "check first" appear in a "Check you have" section where one tap dismisses the item or puts it on the list. `[P1-D6]`
10. I finish a trip and it becomes read-only history that I can reopen. Only universal items carry into the next trip. `[P1-D1]` `[P1-D2]` `[P1-D4]`
11. Trips are the home page, and the planner is still reachable. `[P1-N1]`

Phase 1, Paprika write features (after the core flow):
12. For a line that matches nothing, I paste a recipe URL and the app adds that recipe to Paprika and matches the line. If the site blocks it, I am sent to the page to use the bookmarklet myself, then I re-sync. `[P1-F6]`
13. I can tick a box so the app unpins everything in Paprika and pins this trip's recipes. `[P1-F7]`

Phase 1.5, mobile:
14. Two of us can see the active list on our phones, and a check-off on one phone shows on the other within a few seconds. `[P15-1]`
15. The list works in the store with no signal and syncs when the connection returns. `[P15-2]`
16. I can sign in inside the iPhone Home Screen app by typing a code from the email. `[P15-3]`
17. Sections appear in the order I walk my store. `[P15-4]`
18. The trip list, universal list, sign-in, and navigation have proper phone layouts. `[P15-5]`

## Implementation decisions

### Build order

**Proposed, not yet confirmed.** Four slices: (1a) core flow, stories 1-11; (1b) URL push to Paprika, story 12, after a spike on 3-4 recipe sites `[P1-F6]`; (1c) pins, story 13, after a backup and a throwaway-recipe test `[P1-F7]`; (1.5) mobile, stories 14-18. The backend of 1a can be built before the mockups are reviewed; all UI waits for that feedback.

**Prerequisite:** Paprika sync must be working in the target environment before 1b, and before the resolver is useful there. `[P1-P1]`

### Trips and lifecycle

- A trip holds the pasted text, its resolved recipes, an optional label and date range, and one grocery list. It stands alone from `MealPlan`. `[P1-D1]`
- One trip is active at a time. Building a new trip finishes the active one after a confirmation. `[P1-D2]`
- A finished trip is read-only and can be reopened. `[P1-D1]` **Proposed, not yet confirmed:** reopening is allowed only when no trip is active.
- **Confirmed 2026-12-29:** finishing a trip lists its unbought items, each with a choice: Leave off, Add to universal list, I bought it, Add to pantry staples, Add to recurring buys. One control sets all. The same question comes up when building a new trip finishes the active one. Preselected: Leave off for recipe items and recurring buys, Add to universal list for items typed by hand, and Keep for next trip for universal items, which offer only that and I bought it.
- **Proposed, not yet confirmed:** the choices are saved together with the finish. When the unbought items have changed since the dialog showed them, nothing is saved and the dialog asks again, with the choices kept. Without unbought items the dialog is the short one from before.
- **Proposed, not yet confirmed:** unanswered "Check you have" items count as unbought, with Leave off preselected. Items merged by hand get one choice, and one with a universal item in it counts as universal. For a "Check you have" item, adding to pantry staples reads "Always have it, stop asking", and the control for all items skips it.
- **Proposed, not yet confirmed:** when the connection is lost while finishing, sending the same finish again is safe, and the trip then reads as finished here. Choices changed after the first try don't count if the first try was saved, and the app says so. An item whose amount has two parts is saved with its own amount only, which the dialog shows.
- **Proposed, not yet confirmed:** when a new trip starts, what is added to the universal list or recurring buys is on its list, and a new pantry staple is left off it.
- **Proposed, not yet confirmed:** reopening a trip takes back the universal items its finish added, unless someone bought or changed them since. Items marked as bought, pantry staples and recurring buys stay.
- **Proposed, not yet confirmed:** a trip between paste and build has status `REVIEW`. A household has at most one; pasting again replaces it. This is storage for the review screen, and it is separate from the "drafts" feature, which stays out of scope `[OOS-3]`.
- Carry-over: only unbought universal items appear on the next trip. Recipe items end with their trip. Recurring buys are chosen fresh each time. `[P1-D4]`

### Resolving pasted lines

- Resolution runs in the app, on the server, with the app's configured AI provider. `[P1-F1]` `[P1-A3]`
- **Confirmed 2026-12-28 (from the first real list):** the paste is read as an outline as well as one recipe per line.
  - A top-level line is a meal. Lines indented under it, or dash lines directly under it, are that meal's ingredients. Formats vary, so the reader is tolerant (tabs, spaces, dashes, "Meal: a, b"), and an AI pass can structure messier text, with the plain parser as the fallback.
  - A source hint can sit on the line or under it: "Paprika recipe", "- Paprika", "(Paprika?)", "(Youtube)". A Paprika hint limits matching to Paprika recipes. A web hint marks a recipe found elsewhere.
  - A meal with listed ingredients that is not a Paprika recipe becomes a simple meal with exactly those ingredients, saved for reuse (for example Chicken Gyros). On a meal that matches a Paprika recipe, listed items are extras on top of the recipe. If a saved simple meal of the same name exists, the "Save for future meals" checkbox decides whether the newly listed ingredients replace its saved ones.
  - A header such as "Misc Items" holds loose items. Each loose item gets a choice on the review screen: every trip (it becomes a recurring buy), until bought (universal list), or this trip only. The default is every trip, and an item that already is a recurring buy is just ticked.
  - A store header such as "Costco" puts its items in that store's group at the end of the list. Costco joins Asian Store as an other-store group. There are no routing rules: an item goes to a store group only when it is listed under that header. The same loose item listed twice is kept once, and the store wins.
- **Proposed, not yet confirmed:** matching is two-stage. Stage 1 is deterministic name similarity against the household's recipes and saved simple meals. A clear winner is `MATCHED`; several close candidates are `NEEDS_PICK`. A short line whose words all appear in a longer recipe name ("fajitas" against "Sheet Pan Chicken Fajitas") is also `NEEDS_PICK`, so a saved recipe is always offered before anything is drafted. Stage 2 runs only for lines with no candidate: an AI call classifies the line as a simple meal (and drafts ingredients) or as a real recipe that is missing (`UNMATCHED`). Every AI call takes its model as a parameter so tests can substitute a fake.
- Confident matches are pre-accepted on the review screen. `[P1-F2]`
- **Confirmed 2026-12-29 (prototype feedback):** every line on the review screen can be switched to another outcome, whatever the app resolved: a Paprika recipe, a simple meal, or a recipe link. Choosing Paprika recipe opens a search over the household's recipes, pre-filled with the meal name. Switching away and back keeps what was entered for the other outcome.
- **Confirmed 2026-12-29:** a simple meal has a "Save for future meals" checkbox, ticked by default. Unticked, the meal is used for this trip only and the saved simple meals are not added to or changed. This replaces the earlier proposal that newly listed ingredients always replace a saved meal's.
- **Confirmed 2026-12-29:** the review screen shows each meal's ingredients as a checklist. **Proposed, not yet confirmed:** unticking an ingredient leaves it off this trip's list (for things already in the house); it is not removed from the recipe or the saved meal.
- **Confirmed 2026-12-29 (feedback on the live app):** each meal's ingredient list has one check-all / uncheck-all box, and an "Add ingredient" button at the bottom, also for Paprika recipes. An added ingredient is for this trip only and is never written to the recipe or to Paprika.
- **Confirmed 2026-12-29:** every ingredient has "Add to pantry" (saves an always-have pantry staple) and "Add to recurring buys" buttons. Each idea has one icon, used everywhere it appears in the app: a cabinet for the pantry, circling arrows for recurring buys. All trip icons are in `src/components/trips/icons.tsx`.
- **Confirmed 2026-12-29:** the review screen has "Discard edits". **Proposed, not yet confirmed:** after a confirmation it returns the review to how the app first read the pasted list; pantry staples and recurring buys already saved stay saved.
- **Confirmed 2026-12-29:** removing a recipe or meal uses a trash icon. The X stays for closing messages and removing single ingredients or items.
- **Confirmed 2026-12-29:** the review screen is laid out for scanning: a one-line summary of how the lines resolved, lines that need attention marked clearly, one card per meal with the outcome control and servings beside the name, and the Build action always visible.

### Servings

- Each recipe's written yield is recorded and shown; the servings selector defaults to it and scales that recipe's ingredients. `[P1-F3]`
- **Proposed, not yet confirmed:** the Paprika sync currently stores `parseInt(servings) || 2`, which turns "Serves 4" and a blank into 2. The sync will also store Paprika's raw yield text, and a parser reads the number from it. A recipe with no readable yield is "yield unknown": it is not scaled and the review screen says so. Recipes synced before this change show as unknown until the next sync. Recipes that did not come from Paprika use their stored servings as the written yield.

### Simple meals

- A saved simple meal is a name plus a flat ingredient list. The AI drafts it the first time, the owner edits it on the review screen, and later matches reuse the saved version. The planner's component library is not used. `[P1-F5]`
- **Confirmed 2026-12-29:** the screens call this outcome "Manual entry", and the saved ones "Saved meals". "Simple meal" stays the name in the code. Ingredients can be typed or pasted several lines at a time.
- **Confirmed 2026-12-29:** a new trip's start date is today and can be changed.

### Building and rebuilding the list

- **Confirmed 2026-12-28:** list building has two steps. (1) Each recipe's ingredient lines are normalized once into name, amount, unit, section, and an optional flag. Paprika ingredients are stored as raw lines today, so this uses an AI call with a deterministic parser as fallback, and the result is cached against the recipe's content hash. (2) Scaling, synonyms, merging across recipes, pantry exclusion, and section rules are plain code. The existing `generateGroceryList` is not used for trips, because it asks the AI to merge the whole list on every run and item names can change between runs.
- **Proposed, not yet confirmed:** each recipe-derived item has a stable source key (normalized name plus unit family). When a trip's recipes or servings change, derived items are matched by key and only untouched fields are recomputed. The user's check-offs, renames, amount edits, section moves, hides, and "check first" decisions are kept. Manual and universal items are never changed by a rebuild. Ticked recurring buys are one more input to the merge, so a recurring amount is recomputed along with the recipes and stays on the list when a recipe that shared the item is removed. This is how `[P1-D5]` is met.
- **Confirmed 2026-12-28:** an item that is already checked off, marked "have it", or has an edited amount keeps that state when a later change raises the amount needed, and shows a "needs more" marker with the newly required amount. The marker clears on the next check, uncheck, amount edit, or stock decision for that item.
- **Confirmed 2026-12-28:** a trip can be built with no recipes. Its list then holds only the ticked recurring buys and the universal items.
- **Confirmed 2026-12-28:** amounts of whole goods (no unit, or a count-like unit such as can or bunch) are rounded up to a whole number, so 3 1/4 cans shows as 4. Volume and weight amounts keep fractions.
- **Proposed, not yet confirmed:** the normalized ingredients a trip first used for a recipe are stored with that trip's line and reused on every rebuild, so item names cannot change mid-trip (for example when the AI was unavailable at build time and available later). A recipe is re-normalized for a trip only when the recipe itself changes.
- **Confirmed 2026-12-28:** removing a recipe from a trip removes the unchecked items only that recipe needed, edited or not. Items already checked off stay on the list, marked "no longer needed".
- **Proposed, not yet confirmed:** existing behavior carries over to trip lists: ingredient synonyms, permanent section moves, the Asian Store section, optional tags, and the excluded-by-pantry tab.
- Editing an item's name and amount is added. `[P1-A1]`
- **Confirmed 2026-12-29, replaces the source key above:** items are matched by food. "Garlic minced" and "3 garlic cloves" are one item, and match a pantry staple of the same food. The rules are fixed word lists, with no AI. A word the lists don't know keeps two items apart.
- **Confirmed 2026-12-29:** when two items are probably the same (yellow onion, onion), the list asks once and remembers the answer.
- **Confirmed 2026-12-29:** two items can be merged by hand, for this trip or always, and separated again. Every recipe and its own amount stay visible. The original wordings are stored to improve the rules later.
- **Confirmed 2026-12-29:** produce and common packages show the amount to pick up in the store first (2 medium), with the recipes' amounts below (3 cups). Meat stays in weight. A food without a known size keeps the recipes' amount, and an amount the user typed always wins.
- **Confirmed 2026-12-29:** on wide screens each item's actions are icons in its row; on narrower ones they stay in the "..." menu. The trip's recipes are folded by default, beside one "Add" button for items and meals.

### Recurring buys, universal list, pantry

- Recurring buys appear on the review screen as a checklist. Each has a default-ticked or default-unticked setting. No cadence. `[P1-F4]`
- Universal items show on the active trip and on each new trip until checked off. A manual item marked "keep until bought" becomes a universal item. Universal items can be added in the app; adding them by API is Phase 2.5. `[P1-D3]` `[P1-A2]`
- The pantry exclusion list is unchanged. A staple gains a mode: always have, or check first. Grouping rules stay parked. `[P1-D6]` `[OOS-4]`

### Navigation

- Trips are the home page. The planner pages stay visible lower in the nav under a Planner group. Nothing is deleted or hidden, and existing plan-based grocery lists are untouched. `[P1-N1]` `[OOS-7]`
- **Proposed, not yet confirmed:** the main nav items are Trips, Universal list, Recipes, Saved meals, Settings.

### Paprika write features (slices 1b and 1c)

- URL push: the app fetches the page and posts it to Paprika's bookmarklet endpoint with the owner's bookmarklet token, stored encrypted, then re-syncs and matches the line. Fallback: an "Open page" button so the owner clicks the bookmarklet himself, then "Re-sync". A spike decides whether the server path is kept. `[P1-F6]`
- Pins: an opt-in checkbox on the review screen. Unpin all, pin this trip's recipes; each change re-reads the recipe and writes it back whole. Enabled only after a Paprika backup export, a test on one throwaway recipe, and confirmation that the pin shows on the phone. `[P1-F7]`
- Risks: Paprika's terms prohibit access outside their software and allow account blocking, which already applies to today's read sync; writes add exposure `[P1-R1]`. The server-side bookmarklet post is unconfirmed `[P1-R2]`. No written confirmation exists that an API-set pin appears on the phone `[P1-R3]`.

### Mobile (Phase 1.5)

- Two shoppers on the same active trip, synced by polling within a few seconds. The second person signs in with their own email on the allowlist. `[P15-1]`
- **Confirmed 2026-12-28:** each allowlisted email gets its own user record as part of Phase 1.5, so the list can show who checked an item. Today `src/lib/auth.ts` gives every signed-in person the same default user ID.
- Browser-based with an offline-capable trip list: a service worker and a local cache. **Confirmed 2026-12-29:** everything done to an item (check off, add, edit, move, hide) works offline and is sent on reconnect; meals, merging, pantry staples, recurring buys and the review need a connection. The last check-off wins by the time it was made. An offline edit never replaces what someone else changed meanwhile; it is listed as not saved. Add to Home Screen is optional, and recommended on iPhone because Safari can clear a site's cached data after about a week without a visit (to be verified against current Apple documentation at build time). `[P15-2]`
- The sign-in email gains a short code that can be typed in, because an iPhone Home Screen app keeps cookies separate from Safari. `[P15-3]`
- One custom section order, set by dragging in settings. Checked items drop to the bottom of their section. Other-store sections are grouped last. `[P15-4]`
- **Confirmed 2026-12-28:** within a section, unchecked items are in alphabetical order, and checked items follow at the bottom, also alphabetical.
- **Confirmed 2026-12-29:** a switch on the active list keeps the phone's screen on, and the phone remembers it. It works while the list is open and in front. A browser that can't do it, or a phone that refuses, for example at low battery, is shown as such.
- **Confirmed 2026-12-29:** the list can be locked for the pocket. It stays readable and scrolls, taps do nothing, and a slide unlocks it. The lock survives a reload. A web page can't lock the phone itself, or block the side button and the system's own gestures. **Proposed, not yet confirmed:** the lock leaves the screen-on switch as it is.
- **Confirmed 2026-12-29:** checked items can be hidden, with their count on the button. The device remembers it.
- **Confirmed 2026-12-29:** the last three items checked or unchecked on this device show for about five seconds, newest on top, each with Undo.
- **Proposed, not yet confirmed:** hiding checked items and these notifications also work on a computer; the screen-on switch and the lock are for phones and tablets.
- Phone layouts for the active trip list, universal list, sign-in, and bottom nav. New-trip paste and review, recipes, settings, and the planner stay desktop-first. `[P15-5]`

### Data model

**Proposed, not yet confirmed** (names and fields; the entities themselves follow from the decisions above).

New models:
- `ShoppingTrip`: household, label, start and end dates, status (`REVIEW`, `ACTIVE`, `FINISHED`), pasted text, pin-to-Paprika flag, finished-at, the recurring buys ticked for the trip, the loose items from the paste with each one's choice, the universal items its finish added (`finishAdded`, nullable), the id the finishing device gave its request (`finishId`, nullable), and a unique `groceryListId`.
- `TripRecipe`: trip, position, source line, kind (`RECIPE`, `SIMPLE_MEAL`, `UNRESOLVED`), status (`MATCHED`, `NEEDS_PICK`, `UNMATCHED`), confidence, linked recipe or simple meal, an unsaved simple-meal draft, candidate recipe IDs, chosen servings, source URL, a source hint, extra items listed under the meal, the normalized ingredients this trip uses for the recipe, a save-for-future flag, the ingredients left off for this trip, and what was entered for the line's other outcomes.
- `SimpleMeal`: household, name, normalized name (unique per household), ingredients, default servings.
- `UniversalItem`: household, name, amount, unit, section, source (`manual` or `api`), bought-at, bought-on-trip.
- `RecipeIngredientCache`: recipe (unique), content hash, normalized ingredients.

Changes to existing models, all additive with defaults:
- `GroceryList.mealPlanId` becomes optional (it stays unique). The trip side holds the link, so no unique constraint is added to an existing table. Railway runs a plain `prisma db push` before each deploy and would stop on such a warning.
- `GroceryItem`: origin (`RECIPE`, `MANUAL`, `RECURRING`, `UNIVERSAL`), source key, universal item link, stock-check state, hidden flag, and flags recording which fields the user edited, plus who checked it, the amount the recipes currently require, a needs-more flag, and a no-longer-needed flag.
- `PantryStaple`: mode (`ALWAYS_HAVE`, `CHECK_FIRST`).
- `RecurringGroceryItem`: default-ticked flag.
- `MealSettings`: section order.
- `Recipe`: raw yield text.
- `StoreSection` gains a `COSTCO` value.

Added 2026-12-29, also additive: models `SavedItemChange` (changes already received from a device) and `ItemMergeChoice` (merges and "keep apart" answers); on `GroceryItem` the amounts per recipe, the item it was merged into, and when and on which device it was last checked; on `ShoppingTrip` the state "Discard edits" returns to. After a release with these has rows, roll back the code but keep the schema.

Merging this work and deploying applies the schema to the production database automatically, so the schema diff needs review before any merge.

## Testing decisions

The repo has vitest (`vitest.config.ts`; four test files and 166 tests before this work) and CI runs type-check, lint, tests, and a build. The project `CLAUDE.md` line saying there is no test framework is out of date.

- **Logic modules** get unit tests with no database and no network: line parsing, matching thresholds, yield parsing, scaling, merging (including unit conversion and items that must stay separate), reconcile (one test per kind of user edit that must survive a rebuild), carry-over, stock-check classification, and section ordering.
- **AI-dependent code** is tested with an injected fake model, including the fallback path when the model fails. No live AI calls in tests.
- **API routes** are tested with a mocked Prisma client for household scoping, the one-active-trip rule, finish, reopen, and build-with-confirmation.
- **Not covered by automated tests:** behavior against a real database. Before merge, the schema is pushed to a non-production database and the flow is exercised by hand.
- **UI** is validated first with the clickable prototype, then by hand on an iPhone and a Pixel for Phase 1.5 (offline, two-shopper sync, Home Screen sign-in).
- **Paprika writes** are verified by their spikes: 3-4 recipe sites for the URL push; a backup, one throwaway recipe, and a check on the phone for pins.

## Out of scope

- Web recipe search and automatic URL lookup (Phase 3). `[OOS-1]`
- Parsing recipes in the app, or creating recipes through the Paprika sync API. `[OOS-2]`
- Per-item recurring cadence; per-store profiles and store routing; multiple open trips; drafts. `[OOS-3]`
- Pantry grouping rules. `[OOS-4]`
- A full responsive pass on all pages; splitting the store between shoppers. `[OOS-5]`
- Feedback capture on mobile. `[OOS-6]`
- Removing or hiding the planner. `[OOS-7]`
- Changes to how plan-based grocery lists work.

## Proposed module map

Existing files (unchanged unless noted):
- `prisma/schema.prisma`: additions listed under Data model.
- `src/lib/ai/grocery-generator.ts`: reused helpers only (`normalizeItemName`, `suggestSection`, unit conversions). Not modified; trips do not call `generateGroceryList`.
- `src/lib/ai/provider.ts`: model selection, reused.
- `src/lib/auth.ts`: `auth()` session check, reused by every new route. Modified in Phase 1.5 for the sign-in code.
- `src/app/api/recipes/sync-paprika/route.ts`: store raw yield text.
- `src/app/api/settings/recurring-grocery/route.ts`, `src/app/api/settings/recurring-grocery/[id]/route.ts`, `src/app/api/settings/staples/route.ts`: accept the new fields.
- `src/lib/paprika/client.ts`: read sync today; gains writes in slices 1b and 1c.
- `src/components/layout/sidebar.tsx`: nav order (UI, after mockup feedback).

New, backend (slice 1a):
- `src/lib/trips/` (new): small pure modules behind one service. `parse-lines`, `similarity`, `resolve`, `yield`, `ingredients` (normalize + cache), `scale`, `merge`, `reconcile`, `compose` (recurring, universal, stock check), `lifecycle` (one active trip, finish, reopen, carry-over), `section-order`, and `service` (the only module that talks to Prisma; routes call it).
- `src/app/api/trips/` (new): list and create; trip detail; finish and reopen; resolve; trip recipes (pick a match, set servings, edit a drafted simple meal, add, remove); build; active-trip snapshot for polling.
- `src/app/api/trips/[id]/items/` (new): add, edit, check, move, keep until bought, stock decision, hide.
- `src/app/api/universal-items/` (new), `src/app/api/simple-meals/` (new), `src/app/api/settings/section-order/` (new).

New, UI (after mockup feedback): trips home, new trip, review, trip list, universal list, simple meals, and the settings additions, under `src/app/(app)/` (new pages).

New, Phase 1.5: service worker and offline cache for the trip list, polling on the list page, sign-in code entry.

## Appendix: questions that must be answered before later phases

**Phase 2 (portable feedback modal, backlog, scheduled agent workers)**
- Provisional answer given: submissions land in the app's Todoist project, New section, with a feedback label (plus bug or idea). Reconfirm.
- What does the modal capture: text and type with automatic context, a screenshot, voice, or text only?
- Packaging for reuse across apps: copy-in component and route handler per app, a shared package, or a central intake service?
- Where do secrets live per app, and how is the endpoint protected from abuse?
- Agent worker autonomy: triage and propose only, or fix after approval through the Agent Backlog gate? Usage budget per run and per week.
- Report-back format and cadence; where the scheduled tasks live (outside the app).
- Mobile support for the modal (the owner: not a concern for now).

**Phase 2.5 (universal list from Make.com and Todoist)**
- Auth for the inbound API: per-integration key, HMAC signature, rate limit. Today the middleware accepts `x-api-key` but the session check needs the cookie, so guarded routes would reject an API caller.
- Payload shape, section assignment, and duplicate handling for incoming items.
- Which Todoist trigger, and whether the Todoist task is completed when the item is bought.
- Does an incoming item appear on the active trip at once?

**Phase 3 (web recipe search and URL lookup)**
- How candidates are presented, a cap on metered search cost, and whether found recipes go through the same Paprika push.
