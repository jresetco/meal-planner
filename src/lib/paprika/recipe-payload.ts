import { createHash, randomUUID } from 'node:crypto'

/**
 * Every field Paprika 3 stores on a recipe. The sync API keeps exactly what it is sent, and other
 * clients report that leaving fields out produces broken recipes, so all of them are always sent.
 */
export interface PaprikaRecipePayload {
  uid: string
  name: string
  ingredients: string
  directions: string
  description: string
  notes: string
  nutritional_info: string
  servings: string
  difficulty: string
  prep_time: string
  cook_time: string
  total_time: string
  source: string
  source_url: string
  image_url: string
  photo: string | null
  photo_hash: string | null
  photo_large: string | null
  photo_url: string | null
  scale: string | null
  hash: string
  categories: string[]
  rating: number
  in_trash: boolean
  is_pinned: boolean
  on_favorites: boolean
  on_grocery_list: boolean
  created: string
  [extra: string]: unknown
}

export type PaprikaRecipeContent = Pick<PaprikaRecipePayload, 'uid' | 'name' | 'ingredients' | 'directions'> &
  Partial<
    Pick<
      PaprikaRecipePayload,
      | 'description'
      | 'notes'
      | 'nutritional_info'
      | 'servings'
      | 'prep_time'
      | 'cook_time'
      | 'total_time'
      | 'source'
      | 'source_url'
      | 'image_url'
      | 'categories'
      | 'created'
    >
  >

const sha256 = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex').toUpperCase()

/** Same key always gives the same uid, so importing a source twice finds the first import. */
export function stableRecipeUid(key: string): string {
  const b = createHash('sha256').update(key).digest().subarray(0, 16)
  b[6] = (b[6] & 0x0f) | 0x80 // UUID version 8 (custom)
  b[8] = (b[8] & 0x3f) | 0x80
  const h = b.toString('hex')
  return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join('-').toUpperCase()
}

/** Paprika uses the hash only to notice changes, so any value that changes with the content works. */
export function withHash(recipe: PaprikaRecipePayload): PaprikaRecipePayload {
  return { ...recipe, hash: sha256(JSON.stringify({ ...recipe, hash: '' })) }
}

function emptyLike(value: unknown): unknown {
  if (typeof value === 'string') return ''
  if (typeof value === 'number') return 0
  if (typeof value === 'boolean') return false
  if (Array.isArray(value)) return []
  return null
}

function paprikaTimestamp(date: Date): string {
  return date.toISOString().slice(0, 19).replace('T', ' ')
}

/**
 * @param template a recipe read from the same account. Any field it has that is not known here is
 *   sent empty; none of its values are copied.
 */
export function buildRecipePayload(
  content: PaprikaRecipeContent,
  options: { template?: object; now?: Date } = {}
): PaprikaRecipePayload {
  const extras = Object.fromEntries(Object.entries(options.template ?? {}).map(([k, v]) => [k, emptyLike(v)]))
  return withHash({
    ...extras,
    description: '',
    notes: '',
    nutritional_info: '',
    servings: '',
    difficulty: '',
    prep_time: '',
    cook_time: '',
    total_time: '',
    source: '',
    source_url: '',
    image_url: '',
    photo: null,
    photo_hash: null,
    photo_large: null,
    photo_url: null,
    scale: null,
    hash: '',
    categories: [],
    rating: 0,
    in_trash: false,
    is_pinned: false,
    on_favorites: false,
    on_grocery_list: false,
    created: paprikaTimestamp(options.now ?? new Date()),
    // An undefined value would replace the default and then vanish from the JSON
    ...(Object.fromEntries(Object.entries(content).filter(([, v]) => v !== undefined)) as PaprikaRecipeContent),
  })
}

/**
 * Replace the imported content of a stored recipe. Everything else on it stays: rating, favorite,
 * photo, creation date and any categories added by hand.
 */
export function updateRecipePayload(
  stored: { uid: string; categories?: string[] | null },
  content: PaprikaRecipeContent
): PaprikaRecipePayload {
  if (stored.uid !== content.uid) throw new Error('The stored recipe has a different uid')
  const kept = Object.fromEntries(Object.entries(stored).filter(([, v]) => v !== undefined && v !== null))
  const added = Object.fromEntries(Object.entries(content).filter(([k, v]) => v !== undefined && k !== 'created'))
  return withHash({
    ...buildRecipePayload(content),
    ...kept,
    ...added,
    categories: [...new Set([...(stored.categories ?? []), ...(content.categories ?? [])])],
  })
}

/** Point a payload at a JPEG that will be uploaded with it. */
export function withPhoto(recipe: PaprikaRecipePayload, jpeg: Uint8Array): PaprikaRecipePayload {
  return withHash({ ...recipe, photo: `${randomUUID().toUpperCase()}.jpg`, photo_hash: sha256(jpeg) })
}
