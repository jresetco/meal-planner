// In-memory stand-in for the Prisma calls that signing in makes. Test support
// only. What happens at the same moment is tested on a real Postgres instead, in
// sign-in.integration.test.ts.

type Row = Record<string, unknown>
type Where = Record<string, unknown>

const DEFAULTS: Record<string, () => Row> = {
  signInChallenge: () => ({ codeAttempts: 0, usedAt: null }),
  signInLimit: () => ({}),
  user: () => ({ name: null, email: null, householdId: null }),
  household: () => ({}),
}

function matches(row: Row, where: Where): boolean {
  return Object.entries(where).every(([key, condition]) => {
    if (!(key in row)) throw new Error(`Fake database: unknown field ${key}`)
    const value = row[key]
    if (condition === null || typeof condition !== 'object') return value === condition
    return Object.entries(condition as Row).every(([operator, limit]) => {
      if (operator === 'gt') return Number(value) > Number(limit)
      if (operator === 'lt') return Number(value) < Number(limit)
      throw new Error(`Fake database: unknown operator ${operator}`)
    })
  })
}

export function createFakeDb() {
  const tables: Record<string, Row[]> = {}
  let nextId = 1

  const insert = (model: string, data: Row): Row => {
    const row = { id: `${model}-${nextId++}`, createdAt: new Date(), ...DEFAULTS[model](), ...data }
    tables[model].push(row)
    return row
  }
  const change = (row: Row, data: Row) => {
    for (const [key, value] of Object.entries(data)) {
      const isIncrement = typeof value === 'object' && value !== null && 'increment' in value
      row[key] = isIncrement ? Number(row[key]) + Number(value.increment) : value
    }
  }

  const delegate = (model: string) => {
    const find = (where: Where) => tables[model].filter(row => matches(row, where))
    return {
      findUnique: async ({ where }: { where: Where }) => structuredClone(find(where)[0] ?? null),
      // The only such query asks for the newest rows; rows are kept oldest first.
      findMany: async ({ where, take }: { where: Where; take: number }) =>
        structuredClone(find(where).reverse().slice(0, take)),
      create: async ({ data }: { data: Row }) => structuredClone(insert(model, data)),
      updateMany: async ({ where, data }: { where: Where; data: Row }) => {
        const rows = find(where)
        rows.forEach(row => change(row, data))
        return { count: rows.length }
      },
      upsert: async ({ where, create, update }: { where: Where; create: Row; update: Row }) => {
        const row = find(where)[0]
        if (row) change(row, update)
        return structuredClone(row ?? insert(model, create))
      },
      deleteMany: async ({ where }: { where: Where }) => {
        const rows = find(where)
        tables[model] = tables[model].filter(row => !rows.includes(row))
        return { count: rows.length }
      },
    }
  }

  const reset = () => {
    for (const model of Object.keys(DEFAULTS)) tables[model] = []
  }
  reset()
  return {
    client: Object.fromEntries(Object.keys(DEFAULTS).map(model => [model, delegate(model)])),
    rows: (model: string): Row[] => structuredClone(tables[model]),
    reset,
  }
}
