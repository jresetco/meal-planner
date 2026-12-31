/** Merging items by hand, the question "are these the same thing?", and undoing either. */
import type { GroceryItem, Prisma } from '@prisma/client'
import { z } from 'zod'
import { resolveFood } from '../food'
import { rootOf } from '../leftovers'
import { foodSourceKey, rowFood } from '../source-key'
import { sumAmounts, unitFamily } from '../units'
import {
  changeHousehold, findTrip, invalid, notFound, toJson, touchTrip, wrongStatus,
  type AiHelpers, type Db, type Failure, type Result,
} from './common'
import { changeLines } from './lines'
import { loadSynonyms } from './loose'
import { setChecked, wordingsOf } from './merge-rows'
import { getTrip, type TripDetail } from './read'

export interface MergeInput {
  itemId: string
  /** The item it is merged into. */
  intoItemId?: string
  /** Or the pantry staple it is the same as; always for good. */
  staple?: string
  /** The name for both; left out, that of the other item. */
  name?: string
  /** Also on later trips. False: this trip only. */
  isAlways?: boolean
  /** They are two different things: don't ask again. */
  keepApart?: boolean
  source?: 'HAND' | 'QUESTION'
}

const BeforeSchema = z.object({
  rows: z.array(z.object({
    id: z.string(), name: z.string(), quantity: z.number().nullable(), unit: z.string().nullable(),
    userEditedName: z.boolean(), userEditedQuantity: z.boolean(), isChecked: z.boolean(), checkedByUserId: z.string().nullable(),
  })),
  /** What the kept row looked like after the merge: only fields that still do are put back. */
  after: z.object({
    name: z.string(), quantity: z.number().nullable(), unit: z.string().nullable(), isChecked: z.boolean(),
  }).optional(),
  /** Synonyms the merge set, with what they were before. */
  synonyms: z.array(z.object({ from: z.string(), to: z.string(), before: z.string().nullable() })),
})
type Before = z.infer<typeof BeforeSchema>

const isDerived = (row: GroceryItem) => row.origin === 'RECIPE' || row.origin === 'RECURRING'
/** The row to keep: one that a rebuild updates, else one that isn't on the universal list, whose rows follow that list. */
const rank = (row: GroceryItem) => (isDerived(row) ? 0 : row.origin === 'MANUAL' ? 1 : 2)

const stateOf = ({ id, name, quantity, unit, userEditedName, userEditedQuantity, isChecked, checkedByUserId }: GroceryItem) =>
  ({ id, name, quantity, unit, userEditedName, userEditedQuantity, isChecked, checkedByUserId })

/** Make foods go by one name on every list from now on. */
async function setSynonyms(tx: Db, householdId: string, keys: string[], name: string): Promise<Before['synonyms']> {
  const stored = await tx.ingredientSynonym.findMany({ where: { householdId } })
  const others = new Map(stored.filter(s => !keys.includes(s.fromName)).map(s => [s.fromName, s.toName]))
  const nameKey = resolveFood(name, others).key
  const changes: Before['synonyms'] = []
  for (const from of new Set(keys)) {
    const before = stored.find(s => s.fromName === from)
    if (from === nameKey) {
      // The name to use mustn't lead away again.
      if (before) {
        await tx.ingredientSynonym.delete({ where: { id: before.id } })
        changes.push({ from, to: '', before: before.toName })
      }
      continue
    }
    await tx.ingredientSynonym.upsert({
      where: { householdId_fromName: { householdId, fromName: from } },
      create: { householdId, fromName: from, toName: name },
      update: { toName: name },
    })
    changes.push({ from, to: name, before: before?.toName ?? null })
  }
  return changes
}

/** An amount for both when the user had typed one of them; their own amounts are not in the recipes'. */
function typedAmount(parent: GroceryItem, child: GroceryItem): Pick<GroceryItem, 'quantity' | 'unit'> | null {
  if (!parent.userEditedQuantity && !child.userEditedQuantity) return null
  const canAdd = parent.quantity !== null && child.quantity !== null && unitFamily(parent.unit) === unitFamily(child.unit)
  if (canAdd) return sumAmounts([parent, child])
  const typed = parent.userEditedQuantity ? parent : child
  return { quantity: typed.quantity, unit: typed.unit }
}

async function mergeRows(
  tx: Db, householdId: string, tripId: string, groceryListId: string, input: MergeInput
): Promise<Failure | void> {
  const rows = await tx.groceryItem.findMany({ where: { groceryListId } })
  const given = [input.itemId, input.intoItemId].map(id => rows.find(row => row.id === id))
  const [item, into] = given.map(row => row && rootOf(rows, row))
  if (!item || !into) return notFound('Item')
  if (item.id === into.id) return invalid('These are one item already')

  const synonyms = await loadSynonyms(tx, householdId)
  const [parent, child] = rank(item) < rank(into) ? [item, into] : [into, item]
  const isAlways = input.isAlways ?? true
  const name = input.name?.trim() || into.name
  const choice = {
    householdId, tripId, source: input.source ?? 'HAND',
    fromKey: rowFood(child, synonyms), toKey: rowFood(parent, synonyms),
    fromName: child.name, toName: parent.name,
    fromWordings: wordingsOf(child), toWordings: wordingsOf(parent),
    itemId: child.id, intoItemId: parent.id,
  }
  if (input.keepApart) {
    await tx.itemMergeChoice.create({ data: { ...choice, decision: 'KEEP_APART' } })
    return
  }

  const undo: Before = { rows: [stateOf(parent), stateOf(child)], synonyms: [] }
  if (isAlways && choice.fromKey !== choice.toKey) {
    undo.synonyms = await setSynonyms(tx, householdId, [choice.fromKey, choice.toKey], name)
  }
  // Bought only when both are.
  const isChecked = parent.isChecked && child.isChecked
  const amount = typedAmount(parent, child)
  const data: Prisma.GroceryItemUncheckedUpdateInput = {
    ...(name !== parent.name && { name, userEditedName: true }),
    ...(amount && { ...amount, userEditedQuantity: true }),
  }
  await tx.groceryItem.update({ where: { id: child.id }, data: { mergedIntoId: parent.id } })
  const kept = await tx.groceryItem.update({ where: { id: parent.id }, data })
  for (const row of rows) {
    const root = rootOf(rows, row).id
    if (root === parent.id || root === child.id) await setChecked(tx, householdId, tripId, row, isChecked, row.checkedByUserId)
  }
  undo.after = { name: kept.name, quantity: kept.quantity, unit: kept.unit, isChecked }
  await tx.itemMergeChoice.create({ data: { ...choice, decision: 'MERGE', isAlways, name, undo: toJson(undo) } })
}

/** Treat an item as a pantry staple of another name, now and on later trips. */
async function mergeIntoStaple(
  tx: Db, householdId: string, tripId: string, groceryListId: string, input: MergeInput
): Promise<Failure | void> {
  const item = await tx.groceryItem.findFirst({ where: { id: input.itemId, groceryListId } })
  if (!item) return notFound('Item')
  const synonyms = await loadSynonyms(tx, householdId)
  const staple = (await tx.pantryStaple.findMany({ where: { householdId, isActive: true } }))
    .find(({ ingredientName }) => resolveFood(ingredientName, synonyms).key === input.staple)
  if (!staple) return notFound('Pantry staple')
  const fromKey = rowFood(item, synonyms)
  const choice = {
    householdId, tripId, source: input.source ?? 'QUESTION', fromKey, toKey: input.staple ?? '',
    fromName: item.name, toName: staple.ingredientName, fromWordings: wordingsOf(item), toWordings: [staple.ingredientName],
    itemId: item.id,
  }
  if (input.keepApart) {
    await tx.itemMergeChoice.create({ data: { ...choice, decision: 'KEEP_APART' } })
    return
  }
  const undo: Before = { rows: [], synonyms: await setSynonyms(tx, householdId, [fromKey], staple.ingredientName) }
  await tx.itemMergeChoice.create({ data: { ...choice, decision: 'MERGE', name: staple.ingredientName, undo: toJson(undo) } })
}

/**
 * Merge two items of the active trip's list, or remember that they are two
 * things. Both rows are kept, the merged one behind the other, so that it can
 * be undone exactly. "Always" makes them one food, for later trips too.
 */
export async function mergeItems(
  householdId: string, tripId: string, input: MergeInput, ai: AiHelpers = {}
): Promise<Result<TripDetail>> {
  if ((input.intoItemId === undefined) === (input.staple === undefined)) return invalid('Choose one item to merge with')
  if (input.staple !== undefined && !input.keepApart) {
    // The list is built again, so that the staple counts.
    return changeLines(householdId, tripId, ai, [], async (tx, trip) => {
      if (trip.status !== 'ACTIVE' || !trip.groceryListId) return NOT_ACTIVE
      return mergeIntoStaple(tx, householdId, tripId, trip.groceryListId, input)
    })
  }
  const failure = await changeHousehold(householdId, async tx => {
    const trip = await findTrip(tx, householdId, tripId)
    if (!trip) return notFound('Trip')
    if (trip.status !== 'ACTIVE' || !trip.groceryListId) return NOT_ACTIVE
    const change = input.staple === undefined ? mergeRows : mergeIntoStaple
    const failed = await change(tx, householdId, tripId, trip.groceryListId, input)
    if (failed) return failed
    await touchTrip(tx, tripId)
  })
  return failure ?? getTrip(householdId, tripId)
}

const NOT_ACTIVE = wrongStatus('Only the active trip\'s list can be changed')

/** Put back what a merge changed on the rows, as far as nobody changed it since. */
async function restoreRows(tx: Db, householdId: string, tripId: string, rows: GroceryItem[], undo: Before): Promise<void> {
  const kept = rows.find(row => row.id === undo.rows.at(0)?.id)
  const isUntouched = kept !== undefined && kept.isChecked === undo.after?.isChecked
  for (const [i, before] of undo.rows.entries()) {
    const row = rows.find(({ id }) => id === before.id)
    if (!row) continue
    // The merge changed the name and amount of the first row only.
    const { after } = undo
    if (i === 0 && after) {
      await tx.groceryItem.update({
        where: { id: row.id },
        data: {
          ...(row.name === after.name && { name: before.name, userEditedName: before.userEditedName }),
          ...(row.quantity === after.quantity && row.unit === after.unit && !before.userEditedQuantity && row.userEditedQuantity && {
            quantity: row.derivedQuantity, unit: row.derivedUnit, userEditedQuantity: false,
          }),
          ...(row.quantity === after.quantity && row.unit === after.unit && before.userEditedQuantity && {
            quantity: before.quantity, unit: before.unit,
          }),
        },
      })
    }
    if (isUntouched) await setChecked(tx, householdId, tripId, row, before.isChecked, before.checkedByUserId)
  }
}

/** Take back a merge or a "keep apart". A merge that a rebuild already made one row becomes two rows again. */
export async function undoMerge(
  householdId: string, tripId: string, choiceId: string, ai: AiHelpers = {}
): Promise<Result<TripDetail>> {
  return changeLines(householdId, tripId, ai, [], async (tx, trip) => {
    if (trip.status !== 'ACTIVE' || !trip.groceryListId) return NOT_ACTIVE
    const { groceryListId } = trip
    const choice = await tx.itemMergeChoice.findFirst({ where: { id: choiceId, householdId } })
    if (!choice || (!choice.isAlways && choice.tripId !== tripId)) return notFound('Merge')
    if (choice.undoneAt) return
    await tx.itemMergeChoice.update({ where: { id: choiceId }, data: { undoneAt: new Date() } })
    if (choice.decision !== 'MERGE') return

    const undo = BeforeSchema.safeParse(choice.undo).data ?? { rows: [], synonyms: [] }
    const synonyms = await loadSynonyms(tx, householdId)
    const rows = await tx.groceryItem.findMany({ where: { groceryListId } })
    const child = rows.find(row => row.id === choice.itemId && row.mergedIntoId !== null)
    if (child) {
      await tx.groceryItem.update({ where: { id: child.id }, data: { mergedIntoId: null } })
      await restoreRows(tx, householdId, tripId, rows, undo)
    } else if (undo.synonyms.length > 0) {
      const joint = rows.find(row => isDerived(row) && row.sourceKey !== null && rowFood(row, synonyms) === resolveFood(choice.name ?? '', synonyms).key)
      // The food that left gets its row back; the rebuild that follows fills it in, or drops it when nothing needs it.
      if (joint) {
        await tx.groceryItem.create({
          data: {
            groceryListId, origin: 'RECIPE', name: choice.fromName, sourceKey: foodSourceKey(choice.fromKey), section: joint.section,
            isChecked: joint.isChecked, checkedByUserId: joint.checkedByUserId,
          },
        })
        await tx.groceryItem.update({
          where: { id: joint.id },
          data: { sourceKey: foodSourceKey(choice.toKey), ...(joint.name === choice.name && { userEditedName: false }) },
        })
      }
    }
    for (const { from, to, before } of undo.synonyms) {
      const current = await tx.ingredientSynonym.findFirst({ where: { householdId, fromName: from } })
      // Changed in the settings since: that choice stands.
      if ((current?.toName ?? '') !== to) continue
      if (before === null) {
        if (current) await tx.ingredientSynonym.delete({ where: { id: current.id } })
      } else {
        await tx.ingredientSynonym.upsert({
          where: { householdId_fromName: { householdId, fromName: from } },
          create: { householdId, fromName: from, toName: before },
          update: { toName: before },
        })
      }
    }
  })
}
