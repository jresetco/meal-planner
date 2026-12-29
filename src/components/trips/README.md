# Trips UI: shared pieces

```tsx
import { useTrip, showMessage, showUndo, type Line } from '@/components/trips/data'
import { TripScreen, LoadingBlock, ErrorBlock, ServingsStepper, lineYield } from '@/components/trips'
```

Never import `@/lib/trips/service` except with `import type`. Safe to import: `section-order`, `units`, `item-name`, `parse-lines`.

## Hooks (`data/hooks.ts`)

All load on mount and return `error`, `saving`, `refresh()` and `mutate()`. The data is `null` until loaded.

| Hook | Data | Changes |
|---|---|---|
| `useTrip(id)` | `trip` | `updateTrip(change)`, `addLines(text)`, `updateLine(lineId, change)`, `removeLine(lineId)`, `resolveLines()`, `build({ confirmFinishActive })`, `rebuild()`, `finish()`, `reopen()`, `addItem({ name, quantity, unit, section })`, `updateItem(itemId, change)`, `removeItem(itemId)` |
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
- An item just added has a temporary id (`new-1`) until the server answers. Changing it meanwhile works. `rowId(item.id)` from `useTrip` is a React key that survives the switch.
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
- When nothing was answered for 10 seconds, `problem` is set (`data/connection.ts`). Item changes and loads are given up after that time (`QUICK` in `data/request.ts`); a failed change loads the data again.
- `useKeepPlace()` keeps the rows in sight where they are. Rows need `data-place`, which changes when the row itself moves.
- A row with an open editor or menu is held as it was when that opened: `listSections(trip, rowId, held)`.
- `useTripSync` returns `hasEnded` when the open trip was finished elsewhere, and `currentTrip`. Show `problem` with `<SyncNotice />` as the `notice` of `TripScreen`.
- The snapshot's version comes from `updatedAt` values. A change that deletes rows has to touch a row that stays.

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
| `TripScreen` | `title`, `titleTestId?`, `description?`, `actions?`, `children` |
| `SectionHeading` | `title`, `count?` (number or "3 of 7"), `description?`, `children?` (on the right) |
| `LoadingBlock` / `EmptyBlock` / `ErrorBlock` | `rows?` / `title`, `children?` / `error`, `onRetry?` |
| `ServingsStepper` | `index`, `idPrefix?` (`servings` or `chip-servings`), `servings`, `writtenYield`, `onChange(n)`, `disabled?` |
| `IngredientChecklist` | `index`, `items` (`note?` replaces the amount), `onToggle(k, included)`, `onRemove?(k)`, `onAdd?(name)` resolving to success, `firstIndex?`, `removeIdPrefix?`, `disabled?` |
| `SegmentedControl` | `label`, `options` (`value`, `label`, `testId?`), `value`, `onChange(value)`, `disabled?`, `className?` |
| `StatusBadge` / `Tag` | `line`, `index` / `tone?` (`neutral`, `ok`, `info`, `warn`, `bad`), `data-testid?`, `children` |
| `ConfirmDialog` | `open`, `title`, `children`, `confirmLabel`, `onConfirm`, `onCancel`, `busy?`, `destructive?`, `confirmTestId?`, `cancelTestId?` |
| `FinishTripDialog` | `open`, `tripName`, `starting?` (another trip is being built), `onConfirm`, `onCancel`, `busy?` |
| `AddMeal` | `isAdding`, `onAdd(text)` resolving to success |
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

## Phones

Below the `md` breakpoint the app has a bottom navigation (`components/layout/bottom-nav.tsx`, its tabs and the More page's links are in `nav.ts`). Write phone styles as `max-md:` classes, so that wider screens stay as they are.

- `TripScreen isCompact` keeps the buttons beside the title.
- `<StickyBar>` stays at the top; headings with `STICKY_HEADING` stick below it, whatever its height. Put `BELOW_STICKY` on what scrolls under them.
- `useIsPhone()` is for what CSS can't switch, such as the item menu's bottom sheet.
- Fields get 16px text from `globals.css`, so that iOS doesn't zoom. Touch targets are at least 44px high.
- The page scrolls inside `<main>`, not the window.

## Helpers

- `formatAmount(1.5, 'cup')` is "1½ cups". `parseAmount('1 1/2 cups')` is `{ quantity: 1.5, unit: 'cup' }`, or `null` when unusable: show an error.
- `lineName`, `lineYield`, `lineStatus`, `tripName(trip)`, `formatTripDates(trip)` (use it for trip dates: `formatDate` in `lib/utils` can show the day before).
- `listItems(trip)`, `stockItems(trip)` ("Check you have"), `excludedItems(trip)` (pantry), `tripProgress(trip)`. All keep the server's order.
- `sectionLabel(section)`, `slug(text)`, `countLabel(2, 'meal')`.
