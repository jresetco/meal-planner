# Trips UI: shared pieces

```tsx
import { useTrip, showMessage, showUndo, type Line } from '@/components/trips/data'
import { TripScreen, LoadingBlock, ErrorBlock, ServingsStepper, lineYield } from '@/components/trips'
```

Never import `@/lib/trips/service` except with `import type`. Safe to import: `section-order`, `units`, `item-name`, `parse-lines`, `food`, `store-amount`, `format-amount`, `source-key`, `leftovers`.

## Hooks (`data/hooks.ts`)

All load on mount and return `error`, `saving`, `refresh()` and `mutate()`. The data is `null` until loaded.

| Hook | Data | Changes |
|---|---|---|
| `useTrip(id)` | `trip` | `updateTrip(change)`, `addLines(text)`, `updateLine(lineId, change)`, `removeLine(lineId)`, `resolveLines()`, `build({ finishActive })`, `rebuild()`, `finish(leftovers)`, `reopen()`, `addItem({ name, quantity, unit, section })`, `updateItem(itemId, change)`, `removeItem(itemId)`, `setHouseholdItem({ name, inPantry, isRecurring })`, `discardEdits()` |
| `useTripList()` | `data`: `{ active, review, history }` | none; use `tripsApi`, then `refresh()` |
| `useUniversalItems()` | `items`, bought ones (`boughtAt`) included | `addItem(input)`, `updateItem(id, { isBought, … })`, `removeItem(id)` |
| `useSimpleMeals()` | `meals` | `addMeal(meal)`, `updateMeal(id, change)`, `removeMeal(id)` |
| `useResource(load)` | `data` | `mutate({ optimistic, send, commit })` |

```tsx
const { trip, error, refresh, updateItem, build } = useTrip(id)
if (!trip) return error ? <ErrorBlock error={error} onRetry={refresh} /> : <LoadingBlock />

void updateItem(item.id, { isChecked: true })   // shown at once; undone with a message if it fails

const result = await build()
if (!result.ok && result.reason === 'needs_confirmation') setAskFinish(result.activeTrip)
if (!result.ok && result.reason === 'not_buildable') setMarked(result.lineIds)
```

- Every change resolves to `{ ok: true, data }` or `{ ok: false, reason, message }`; none throws. Reasons: `not_found`, `validation`, `wrong_status`, `reopen_refused`, `not_buildable`, `needs_confirmation`, `unauthorized`, `network`, `server`.
- The hooks already show the message of a failed change, except for `not_buildable` and `needs_confirmation`. After a direct `…Api` call, call `showError(result.message)` yourself.
- Changes are sent one after another. `saving` is true while any is under way; use your own state to disable one button.
- `addItem` and `updateItem` of `useTrip` also work without a connection. They resolve to `{ ok: true, data: null }` when the change has to wait: see "Without a connection".
- An added item keeps the id it gets here. A recurring buy has a temporary id (`new-1`) until the server answers.
- `mutate` for other data:

```tsx
const { data: order, mutate } = useResource(sectionOrderApi.get)
const save = (next: StoreSection[]) =>
  mutate({ optimistic: () => next, send: () => sectionOrderApi.save(next), commit: (_, saved) => saved })
```

## Changes from other devices (`data/sync.ts`)

`useTripSync(store, id, …)` and `useUniversalSync(store, …)` ask `tripsApi.active(since)` every 4 seconds while the page is visible, at once when it becomes visible again, and less often while the server doesn't answer (`data/poller.ts`).

- An answer is dropped when a change of our own was under way or began meanwhile (`store.startSync()`), and asked for again.
- A load that a poll's answer overtook is dropped as well.
- An answer waits while the screen is touched and 300 ms longer, at most 5 seconds (`data/pointer-hold.ts`).
- When nothing was answered for 10 seconds, `problem` is set (`data/connection.ts`). Item changes and loads are given up after that time (`QUICK` in `data/request.ts`). An item change is then sent again later; any other failed change loads the data again.
- Unsent item changes are drawn over whatever a poll brings (`overlay` in `data/trip-store.ts`), so a poll never undoes them.
- `useKeepPlace()` keeps the rows in sight where they are. Rows need `data-place`, which changes when the row itself moves.
- A row with an open editor or menu is held as it was when that opened: `listSections(trip, rowId, held)`.
- `useTripSync` returns `hasEnded` when the open trip was finished elsewhere, and `currentTrip`. Show `problem` with `<SyncNotice />` as the `notice` of `TripScreen`.
- The snapshot's version comes from `updatedAt` values. A change that deletes rows has to touch a row that stays.

## Without a connection (`data/offline/`)

The active trip's list opens and can be changed with no signal: check off, add, edit, move, hide, and answer "Check you have". Everything else needs a connection.

- **Outbox** (`outbox.ts`): every change to an item is shown and saved in IndexedDB at once, then sent, one at a time and in order. Without an answer, or after a 5xx, it stays and is sent again: after 2 to 30 seconds, and at once when the page is shown again, the browser reports a connection, or a poll succeeds. After a 401 it waits until the same person has signed in again.
- **Refusals**: a change refused while the user waits is undone with a message. One refused later stays in `<RefusedChanges />`, which `TripScreen` shows, until it is dismissed or sent again. After 6 errors for one change while other requests are answered, it counts as refused.
- **Sent twice or late**: each change has an id, which the server remembers for 90 days, and its age. The later check-off counts by when it was tapped. A name, amount or section that someone else changed meanwhile is kept, and ours is refused (`lib/trips/service/items.ts`).
- **Tabs** share the saved changes; a Web Lock lets one send at a time (`tabs.ts`).
- **Accounts**: what is saved belongs to the account in `data-account`, set by the layout. Signing out clears it (`components/layout/use-sign-out.ts`) and asks first when that would lose changes.
- **Is there a connection?** Judged by failing requests (`data/connection.ts`), because `navigator.onLine` is true with a signal too weak to use. `useIsOffline()` tells a component.
- **Actions that need a connection** begin with a guard, which shows a message and returns true when offline. Keep what was typed:

```tsx
if (needsConnection('Adding a meal')) return false
```

### The service worker (`public/sw.js`)

It keeps one page, the active trip's list, with the scripts, styles and fonts that page names. Pages come from the server; the kept one is used only when the server doesn't answer, answers with a 5xx, or takes longer than 4 seconds. So a new deploy is never held back. When the server answers late with a newer version, the page reloads as soon as nothing is being typed. Answers of `/api` and sign-in pages are never kept. Other pages show a short offline page that leads to the list. It runs in production builds only, and the app works without it.

**To switch it off**, set `OFFLINE_WORKER=off` and restart or redeploy. `/sw.js` then serves `public/sw-off.js`, which deletes what was kept and unregisters the worker, and open pages remove it as well. Each device does this the next time it opens the app with a connection. Unsent changes are not affected. Remove the setting to switch it on again. Keep both files at their addresses for as long as any device may have the worker.

When `sw.js` keeps something in a different form, raise the number in `CACHE`; the old one is deleted.

## Endpoints (`data/api.ts`)

`tripsApi` (also `create`, `searchRecipes(q, limit)`, `active(since)`), `universalItemsApi`, `simpleMealsApi`, `sectionOrderApi` (`get`, `save`), `recurringApi` (`list`, `save`, `update`, `remove`), `staplesApi` (`list`, `save(name, mode)`, `remove(name)`).

- `staplesApi.list()` includes removed staples: filter on `isActive`.
- `recurringApi.save` overwrites an item of the same name, and resets fields you leave out. Use `update` for one field.
- Trip summaries hold no item counts. For "3 of 9 bought", load the trip with `useTrip(id)` and use `tripProgress(trip)`.
- Paprika re-sync: `startPaprikaSync(onProgress)` and `describeSyncProgress(run)` from `@/lib/paprika/sync-client` (they throw), then `resolveLines()`.

## Messages (`data/messages.ts`)

`showMessage(text)`, `showError(text)`, `showUndo(text, undo)`, `clearMessage()`. One at a time. `TripScreen` shows them; other pages render `<MessageArea />` once. Call `showUndo` after starting the change, because every new change withdraws an earlier offer:

```tsx
void updateItem(item.id, { isHidden: true })
showUndo(`${item.name} hidden for this trip.`, () => void updateItem(item.id, { isHidden: false }))
```

"Always hide" is `{ isHidden: true, alwaysHide: true }`. Unhiding does not remove the staple it created.

## Components

| Component | Props |
|---|---|
| `TripScreen` | `title`, `titleTestId?`, `description?`, `actions?`, `notice?` (`<SyncNotice />` unless given), `children` |
| `SectionHeading` | `title`, `Icon?`, `count?` (number or "3 of 7"), `description?`, `children?` (on the right) |
| `LoadingBlock` / `EmptyBlock` / `ErrorBlock` | `rows?` / `title`, `children?` / `error`, `onRetry?` |
| `ServingsStepper` | `index`, `idPrefix?` (`servings` or `chip-servings`), `servings`, `writtenYield`, `onChange(n)`, `disabled?` |
| `IngredientChecklist` | `index`, `items`, `marks?`, `onToggle(k, included)`, `onRemove?(k)`, `onAdd?(lines)` resolving to success, `firstIndex?`, `removeIdPrefix?`, `disabled?` |
| `CheckAll` / `AddIngredient` | `index`, `items`, `onChange(included)` / `index`, `onAdd(lines)`, `disabled?` |
| `SegmentedControl` | `label`, `options` (`value`, `label`, `Icon?`, `testId?`), `value`, `onChange(value)`, `disabled?`, `isStackedOnPhone?`, `className?` |
| `StatusBadge` / `Tag` | `line`, `index` / `tone?` (`neutral`, `ok`, `info`, `warn`, `bad`), `data-testid?`, `children` |
| `ConfirmDialog` | `open`, `title`, `children`, `confirmLabel`, `onConfirm`, `onCancel`, `busy?`, `destructive?`, `confirmTestId?`, `cancelTestId?` |
| `FinishTripDialog` | `open`, `trip` (the active one), `starting?` (another trip is being built), `onConfirm(leftovers)`, `onCancel`, `busy?`. From `finish-trip-dialog.tsx` |
| `AddMeal` | `isAdding`, `onAdd(text)` resolving to success, `isLabelHidden?` |
| `AiNotice` | `tripId`; shown when an answer for the trip had `aiFailed` |
| `CheckInput` | a native checkbox's props; wrap it in a `<label>` or pass `aria-label` |

```tsx
<ServingsStepper index={i} servings={line.servings} writtenYield={lineYield(line)}
  onChange={servings => void updateLine(line.id, { servings })} />

<IngredientChecklist index={i} items={line.ingredients}
  onToggle={(k, included) => void updateLine(line.id, {
    excludedIngredients: excludedAfterToggle(line.ingredients, k, included), // from review/review-view.ts
  })} />
```

`line.ingredients` ends with the line's `extraItems`. To list those separately, split at `line.ingredients.length - line.extraItems.length` and give the second list `firstIndex` and `removeIdPrefix="extra-remove"`; add the offset to `k` in its handlers. `line.ingredients` is empty while the line isn't ready.

`updateLine(id, { addExtra: '2 cups rice' })` adds an extra item to a recipe for this trip, a list of them adds all or none, and `{ removeExtra: 'rice' }` takes one off.

## Several ingredients at once

`<AddIngredient>` gives its `onAdd` cleaned lines (`ingredientLines` in `ingredient-lines.ts`). Pass them to `addNewIngredients(lines, existing, save)`: the server reads names and amounts (`tripsApi.readIngredients`, which saves nothing), those already in the meal are left out and named in one message, and `save` gets the rest in one call. Never import the parser (`lib/trips/ingredients.ts`) in the browser: it brings the AI code along.

A "manual entry" on the screens is a `SIMPLE_MEAL` in the code; the saved ones are called "saved meals".

## The trip list (`list/`)

- `TripRecipes` folds the recipes away; `useRecipesOpen(tripId)` remembers the choice in the browser's storage. The list stays in the page, hidden on screen only, because it is printed.
- `AddPanel` holds both add forms and stays in the page while closed, so typed text is kept. On a phone it is a `StickyBar`, and a round button opens it once the Add button is out of sight.
- `ItemMenu` shows `ItemToolbar` (icons, from `lg`) or the "..." menu. The words and `ItemActions` are in `item-actions.ts`. `onMerge` is optional; without it there is no merge action.
- `ROW_ICONS` in `item-toolbar.tsx` switches between icons that are always shown and icons shown for the row in use.
- The toolbar is one Tab stop. The icon that is the stop has the row's `data-focus-id` `menu-<key>`, as the "..." button does.
- `useNextFocus()` takes several ids and uses the first that isn't hidden.

### While shopping

`ListControls` is the row of buttons under the progress bar. What they remember is per device (`use-device-switch.ts`). The first two show on touch screens only (`useIsTouch()`).

- **Screen on** (`keep-awake.ts`, `use-keep-awake.ts`): asks for a wake lock, and again when the page is back in front, since the system takes it back whenever the page is hidden. The label says what is so, which can differ from what was asked for. iOS wants a tap for the first request.
- **Pocket lock** (`pocket-lock.ts`, `use-pocket-lock.ts`, `pocket-lock-bar.tsx`): everything in and beside `<main>` is `inert` except the bar, so `<main>` itself still scrolls. What is added to the page later becomes inert as well. The bar takes the place of the bottom navigation. `TripListScreen` renders it beside its screens, so that it stays mounted while they change. A history entry catches the first swipe back. After a reload, a small script in the `(app)` layout (`early-lock.ts`) swallows clicks until the bar is there, a script fails to load, or 10 seconds have passed. After scrolling, a round lock button stands above the round Add button.
- **Hide checked** (`use-hide-checked.ts`): `listSections(trip, rowId, held, gone)` leaves out the rows in `gone`. A row goes 1.5 seconds after its check-off, once the screen isn't touched, and a tap right after rows moved is ignored. A finger that scrolls still touches the screen, although the browser cancels its pointer (`data/pointer-hold.ts`).
- **Just checked** (`check-toasts.ts`, `check-toast-stack.tsx`): `ActiveList` adds a toast for each check-off made here. A tap on Undo right after a toast appeared or moved is ignored. The stack stands above the messages in `TripScreen`'s `notice`, and leaves room for the round buttons.

## Finishing a trip

`FinishTripDialog` gets the active trip and gives `onConfirm` a choice for each unbought item, or an empty list when there are none.

- `findLeftovers(items)` in `lib/trips/leftovers.ts` says what is left and which choices it has. The dialog and the server both use it.
- `finish(leftovers)` and `build({ finishActive: { tripId, leftovers } })` save the choices with the finish. They fail with `leftovers_changed` when the items left aren't those in the request: keep the dialog open, since it follows the trip and keeps the choices.
- Also keep it open after `network` and `server`. After `wrong_status` the trip was finished elsewhere, and the message says that the choices weren't saved.
- An answer can get lost after the server saved the finish. So send a `finishId` from `createFinishAttempt()` (`data/finish-attempt.ts`): the same choices have the same id, which the server takes twice, and other choices get a new one. The trip carries the id that was saved. When `finish` or `build` is refused because an earlier request of this device was saved after all, it succeeds with another `finishId` (`build` says `isEarlier`): say that the choices made before were saved.
- `finish()` and `build({ confirmFinishActive: true })` leave everything off.
- For a "Check you have" item, "Add to pantry staples" ends the question for good. Its own row says so (`choiceLabel`), and the choice for all skips it (`followsAll`).

## Pantry staples and recurring buys

- Their icons are `PantryIcon` and `RecurringIcon` from `@/components/household-icons`. Use them wherever the two appear, and for nothing else. Where they stand without words, show `<IconLegend />`.
- `useIngredientMarks(trip, setHouseholdItem)` gives the `marks` for a checklist: which ingredients are one, and the two buttons.
- Ingredients are compared by `listName(name, synonyms)`, the name they have on the list.
- `canUndo` says whether the row was saved from this trip and not changed since. Only then does pressing again take it back.
- An ingredient that is both a staple and a ticked recurring buy is bought.

## One line per food, and amounts

The rules are in `src/lib/trips/`: `food.ts` (which food a name means, with the words in `food-words.ts`), `store-amount.ts` (what to pick up, with the sizes in `store-sizes.ts`), `units.ts` and `format-amount.ts`. To check the rules on a file of recipes: `node scripts/ingredient-audit.mjs recipes.json report.html`.

- A row keeps its recipes' amounts in `item.sources`. `quantity` and `unit` are their sum in one unit, or what the user typed (`userEditedQuantity`). Show amounts with `shownAmounts(item)` or `<ItemAmount>`, never with `formatAmount(item.quantity, item.unit)`.
- Two rows merged by hand both stay in `trip.items`; the second has `mergedIntoId`. `listItems`, `stockItems`, `excludedItems` and `tripProgress` fold them into one (`foldMerged`). When you read `trip.items` directly, do so too.
- `trip.mergeChoices` holds merges and "keep apart" answers. An "always" merge is also an `IngredientSynonym`, so later lists have one row from the start.
- `useMerge` (`list/use-merge.ts`) sends them; `nextQuestion(trip)` (`list/merge-questions.ts`) picks what to ask.

## Discarding edits

`trip.isEdited` compares the review with how the list was first resolved, which the server keeps in `ShoppingTrip.reviewState`. It is null when the trip has none, or is no longer under review. `discardEdits()` gives the lines new ids.

## Phones

Below the `md` breakpoint the app has a bottom navigation (`components/layout/bottom-nav.tsx`, its tabs and the More page's links are in `nav.ts`). Write phone styles as `max-md:` classes, so that wider screens stay as they are.

- `TripScreen isCompact` keeps the buttons beside the title.
- `<StickyBar isHidden?>` stays at the top; headings with `STICKY_HEADING` stick below it, whatever its height. Put `BELOW_STICKY` on what scrolls under them.
- `useIsPhone()` is for what CSS can't switch, such as the item menu's bottom sheet.
- Fields get 16px text from `globals.css`, so that iOS doesn't zoom. Touch targets are at least 44px high.
- The page scrolls inside `<main>`, not the window.

## Helpers

- `formatAmount(1.5, 'cup')` is "1½ cups". `parseAmount('1 1/2 cups')` is `{ quantity: 1.5, unit: 'cup' }`, or `null` when unusable: show an error.
- `lineName`, `lineYield`, `lineStatus`, `tripName(trip)`, `formatTripDates(trip)` (use it for trip dates: `formatDate` in `lib/utils` can show the day before).
- `listItems(trip)`, `stockItems(trip)` ("Check you have"), `excludedItems(trip)` (pantry), `tripProgress(trip)`. All keep the server's order.
- `useToday()` is today on this device as "YYYY-MM-DD", and blank while the server renders.
- `sectionLabel(section)`, `slug(text)`, `countLabel(2, 'meal')`.
