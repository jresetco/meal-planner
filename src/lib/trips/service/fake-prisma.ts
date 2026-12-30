import { Prisma } from '@prisma/client'

// In-memory stand-in for the parts of the Prisma client the trip service uses.
// Test support only. Anything it doesn't know throws, so a query it can't
// answer faithfully fails the test.

type Row = Record<string, unknown>
type Args = Record<string, unknown>
interface Relation { model: string; many?: boolean; local: string; foreign: string }

const DEFAULTS: Record<string, Row> = {
  household: {},
  shoppingTrip: {
    label: null, startDate: null, endDate: null, status: 'REVIEW', pastedText: null, pinToPaprika: false,
    finishedAt: null, recurringItemIds: [], looseItems: null, reviewState: null, finishAdded: null, finishId: null, groceryListId: null,
  },
  tripRecipe: {
    confidence: null, recipeId: null, simpleMealId: null, candidateRecipeIds: [], draftSimpleMeal: null,
    servings: null, sourceUrl: null, normalizedIngredients: null, normalizedHash: null,
    sourceHint: null, extraItems: null, saveSimpleMeal: true, excludedIngredients: [], outcomeMemory: null,
  },
  recipe: { source: 'CUSTOM', yieldText: null, servings: 2, isActive: true },
  recipeIngredientCache: {},
  simpleMeal: { servings: 2 },
  groceryList: { mealPlanId: null },
  groceryItem: {
    quantity: null, unit: null, section: 'OTHER', mealNames: [], isChecked: false, isStaple: false,
    isOptional: false, origin: 'RECIPE', sourceKey: null, universalItemId: null, stockCheck: 'NONE',
    isHidden: false, userEditedName: false, userEditedQuantity: false, userMovedSection: false,
    checkedByUserId: null, checkChangedAt: null, checkChangedOn: null,
    derivedQuantity: null, derivedUnit: null, needsMore: false, noLongerNeeded: false,
    sources: null, mergedIntoId: null,
  },
  savedItemChange: {},
  universalItem: {
    quantity: null, unit: null, section: 'OTHER', source: 'manual', boughtAt: null, boughtOnTripId: null,
  },
  recurringGroceryItem: { quantity: null, unit: null, section: 'OTHER', isActive: true, defaultTicked: true },
  pantryStaple: { isActive: true, mode: 'ALWAYS_HAVE' },
  grocerySectionOverride: {},
  ingredientSynonym: {},
  itemMergeChoice: {
    tripId: null, isAlways: true, source: 'HAND', fromWordings: [], toWordings: [], name: null, itemId: null,
    intoItemId: null, undo: null, undoneAt: null,
  },
  mealSettings: { sectionOrder: [] },
}

const RELATIONS: Record<string, Record<string, Relation>> = {
  shoppingTrip: {
    recipes: { model: 'tripRecipe', many: true, local: 'id', foreign: 'tripId' },
    groceryList: { model: 'groceryList', local: 'groceryListId', foreign: 'id' },
  },
  tripRecipe: {
    trip: { model: 'shoppingTrip', local: 'tripId', foreign: 'id' },
    recipe: { model: 'recipe', local: 'recipeId', foreign: 'id' },
    simpleMeal: { model: 'simpleMeal', local: 'simpleMealId', foreign: 'id' },
  },
  recipe: { ingredientCache: { model: 'recipeIngredientCache', local: 'id', foreign: 'recipeId' } },
  groceryList: {
    trip: { model: 'shoppingTrip', local: 'id', foreign: 'groceryListId' },
    items: { model: 'groceryItem', many: true, local: 'id', foreign: 'groceryListId' },
  },
  groceryItem: { groceryList: { model: 'groceryList', local: 'groceryListId', foreign: 'id' } },
}

/** Foreign keys to follow on delete: [child model, child column, action]. */
const ON_DELETE: Record<string, [string, string, 'cascade' | 'setNull'][]> = {
  shoppingTrip: [['tripRecipe', 'tripId', 'cascade']],
  groceryList: [['groceryItem', 'groceryListId', 'cascade'], ['shoppingTrip', 'groceryListId', 'setNull']],
  recipe: [['tripRecipe', 'recipeId', 'setNull'], ['recipeIngredientCache', 'recipeId', 'cascade']],
  simpleMeal: [['tripRecipe', 'simpleMealId', 'setNull']],
}

const isPlainObject = (v: unknown): v is Row =>
  typeof v === 'object' && v !== null && Object.getPrototypeOf(v) === Object.prototype

export function createFakePrisma() {
  let tables: Record<string, Row[]> = {}
  let nextId = 1
  let clock = Date.now()
  let inTransaction = false
  const hooks: { beforeTransaction?: () => void } = {}

  const table = (model: string): Row[] => (tables[model] ??= [])
  // Every write gets a later time, so `updatedAt` comparisons are exact.
  const tick = () => new Date((clock += 1000))

  function related(model: string, row: Row, name: string): Row[] {
    const { model: other, local, foreign } = RELATIONS[model][name]
    return row[local] === null ? [] : table(other).filter(r => r[foreign] === row[local])
  }

  function matches(model: string, row: Row, where: Args = {}): boolean {
    return Object.entries(where).every(([key, cond]) => {
      if (cond === undefined) return true
      const relation = RELATIONS[model]?.[key]
      if (relation) {
        if (relation.many) throw new Error(`Fake Prisma: filter on many-relation ${model}.${key}`)
        return related(model, row, key).some(r => matches(relation.model, r, cond as Args))
      }
      if (!(key in row)) {
        // Compound unique key: { householdId_name: { householdId, name } }
        if (isPlainObject(cond) && key === Object.keys(cond).join('_')) return matches(model, row, cond)
        throw new Error(`Fake Prisma: unknown field ${model}.${key}`)
      }
      if (isPlainObject(cond)) {
        if (cond.lt instanceof Date) return row[key] instanceof Date && row[key] < cond.lt
        if (Object.keys(cond).join() !== 'in') throw new Error(`Fake Prisma: unsupported filter on ${model}.${key}`)
        return (cond.in as unknown[]).includes(row[key])
      }
      return row[key] === cond
    })
  }

  function sort(rows: Row[], orderBy: unknown): Row[] {
    const orders = (Array.isArray(orderBy) ? orderBy : orderBy ? [orderBy] : []) as Record<string, 'asc' | 'desc'>[]
    return [...rows].sort((a, b) => {
      for (const order of orders) {
        const [[key, direction]] = Object.entries(order)
        const [x, y] = [a[key], b[key]] as [number, number]
        if (x < y) return direction === 'asc' ? -1 : 1
        if (x > y) return direction === 'asc' ? 1 : -1
      }
      return 0
    })
  }

  function project(model: string, row: Row, args: Args): Row {
    const wanted = (args.select ?? args.include ?? {}) as Args
    const result: Row = args.select ? {} : structuredClone(row)
    for (const [key, option] of Object.entries(wanted)) {
      if (!option) continue
      const relation = RELATIONS[model]?.[key]
      if (!relation) {
        result[key] = row[key]
        continue
      }
      const nested = option === true ? {} : (option as Args)
      const rows = sort(related(model, row, key), nested.orderBy).map(r => project(relation.model, r, nested))
      result[key] = relation.many ? rows : (rows[0] ?? null)
    }
    return result
  }

  function assign(model: string, row: Row, data: Args): void {
    for (const [key, value] of Object.entries(data)) {
      if (value === undefined) continue
      row[key] = value === Prisma.DbNull ? null : structuredClone(value)
    }
    // The fake clock replaces explicit times too, to keep them in order.
    row.updatedAt = tick()
  }

  function insert(model: string, data: Args): Row {
    if (!(model in DEFAULTS)) throw new Error(`Fake Prisma: unknown model ${model}`)
    const row: Row = { id: `${model}-${nextId++}`, createdAt: tick(), ...structuredClone(DEFAULTS[model]) }
    assign(model, row, data)
    table(model).push(row)
    return row
  }

  function drop(model: string, rows: Row[]): void {
    tables[model] = table(model).filter(r => !rows.includes(r))
    const ids = rows.map(r => r.id)
    for (const [child, column, action] of ON_DELETE[model] ?? []) {
      const children = table(child).filter(r => ids.includes(r[column]))
      if (action === 'cascade') drop(child, children)
      else for (const r of children) r[column] = null
    }
  }

  function only(model: string, where: Args): Row {
    const row = table(model).find(r => matches(model, r, where))
    if (!row) throw new Error(`Fake Prisma: no ${model} for ${JSON.stringify(where)}`)
    return row
  }

  function delegate(model: string) {
    const find = (args: Args = {}) =>
      sort(table(model).filter(r => matches(model, r, args.where as Args)), args.orderBy)
        .slice(0, (args.take as number | undefined) ?? Infinity)
        .map(r => project(model, r, args))
    const findFirst = async (args: Args = {}) => find(args)[0] ?? null
    return {
      findMany: async (args?: Args) => find(args),
      findFirst,
      findUnique: findFirst,
      findFirstOrThrow: async (args: Args) => project(model, only(model, args.where as Args), args),
      create: async (args: { data: Args }) => project(model, insert(model, args.data), args),
      createMany: async ({ data }: { data: Args[] }) => {
        data.forEach(row => insert(model, row))
        return { count: data.length }
      },
      update: async (args: { where: Args; data: Args }) => {
        const row = only(model, args.where)
        assign(model, row, args.data)
        return project(model, row, args)
      },
      updateMany: async ({ where, data }: { where: Args; data: Args }) => {
        const rows = table(model).filter(r => matches(model, r, where))
        rows.forEach(row => assign(model, row, data))
        return { count: rows.length }
      },
      upsert: async (args: { where: Args; create: Args; update: Args }) => {
        const row = table(model).find(r => matches(model, r, args.where))
        if (row) assign(model, row, args.update)
        return project(model, row ?? insert(model, args.create), args)
      },
      delete: async ({ where }: { where: Args }) => {
        const row = only(model, where)
        drop(model, [row])
        return row
      },
      deleteMany: async ({ where }: { where: Args }) => {
        const rows = table(model).filter(r => matches(model, r, where))
        drop(model, rows)
        return { count: rows.length }
      },
    }
  }

  const delegates = Object.fromEntries(Object.keys(DEFAULTS).map(model => [model, delegate(model)]))
  const client = {
    ...delegates,
    $transaction: async <T>(run: (tx: unknown) => Promise<T>): Promise<T> => {
      if (inTransaction) throw new Error('Fake Prisma: nested transaction')
      hooks.beforeTransaction?.()
      const before = structuredClone(tables)
      inTransaction = true
      try {
        return await run(delegates)
      } catch (error) {
        tables = before
        throw error
      } finally {
        inTransaction = false
      }
    },
  }

  return {
    client,
    /** Set `beforeTransaction` to change data between a pre-check and the transaction. */
    hooks,
    /** Insert a row and return its id. */
    seed: (model: string, data: Args): string => insert(model, data).id as string,
    /** Copies of the rows matching a filter. */
    rows: (model: string, where: Args = {}): Row[] =>
      structuredClone(table(model).filter(r => matches(model, r, where))),
    /** Change a row directly, bypassing the service. */
    set: (model: string, id: string, data: Args) => assign(model, only(model, { id }), data),
    reset: () => {
      tables = {}
      hooks.beforeTransaction = undefined
    },
  }
}
