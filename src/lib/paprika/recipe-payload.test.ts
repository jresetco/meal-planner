import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PaprikaClient, PaprikaHttpError, PaprikaRefusedError } from './client'
import { buildRecipePayload, stableRecipeUid, withHash, withPhoto } from './recipe-payload'

const content = { uid: stableRecipeUid('youtube:abc'), name: 'Soup', ingredients: '1 onion', directions: 'Simmer.' }
const now = new Date('2026-12-29T08:09:10.123Z')

describe('stableRecipeUid', () => {
  it('is an uppercase UUID that depends only on the key', () => {
    expect(stableRecipeUid('youtube:abc')).toMatch(/^[0-9A-F]{8}-[0-9A-F]{4}-8[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}$/)
    expect(stableRecipeUid('youtube:abc')).toBe(stableRecipeUid('youtube:abc'))
    expect(stableRecipeUid('youtube:abc')).not.toBe(stableRecipeUid('youtube:abd'))
  })
})

describe('buildRecipePayload', () => {
  it('sends every field, with defaults for those not given', () => {
    const p = buildRecipePayload(content, { now })
    expect(p).toMatchObject({
      ...content,
      notes: '',
      photo: null,
      categories: [],
      rating: 0,
      in_trash: false,
      created: '2026-12-29 08:09:10',
    })
    expect(Object.values(p)).not.toContain(undefined)
  })

  it('keeps the default when a value is undefined', () => {
    const p = buildRecipePayload({ ...content, description: undefined, categories: undefined }, { now })
    expect(p).toMatchObject({ description: '', categories: [] })
  })

  it('adds unknown fields from a template empty, never copying the template values', () => {
    const template = { uid: 'OTHER', name: 'Private', notes: 'secret', rating: 5, new_text: 'x', new_flag: true, new_list: ['a'], new_obj: { a: 1 } }
    const p = buildRecipePayload(content, { now, template })
    expect(p).toMatchObject({ uid: content.uid, name: 'Soup', notes: '', rating: 0, new_text: '', new_flag: false, new_list: [], new_obj: null })
  })

  it('changes the hash when the content changes, and not otherwise', () => {
    const a = buildRecipePayload(content, { now })
    expect(a.hash).toMatch(/^[0-9A-F]{64}$/)
    expect(withHash(a).hash).toBe(a.hash)
    expect(buildRecipePayload({ ...content, name: 'Stew' }, { now }).hash).not.toBe(a.hash)
  })
})

describe('withPhoto', () => {
  it('names the photo, records its checksum and updates the hash', () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 1])
    const before = buildRecipePayload(content, { now })
    const after = withPhoto(before, jpeg)
    expect(after.photo).toMatch(/^[0-9A-F-]{36}\.jpg$/)
    expect(after.photo_hash).toBe(createHash('sha256').update(jpeg).digest('hex').toUpperCase())
    expect(after.hash).not.toBe(before.hash)
  })
})

describe('PaprikaClient.saveRecipe', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  function clientReplying(reply: () => Response) {
    const requests: { url: string; init: RequestInit }[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      requests.push({ url, init })
      return reply()
    }))
    const client = new PaprikaClient()
    Object.assign(client, { token: 'test-token' }) // skip login()
    return { client, requests }
  }
  const ok = () => Response.json({ result: true })

  it('posts the recipe as gzipped JSON to its own uid', async () => {
    const { client, requests } = clientReplying(ok)
    const payload = buildRecipePayload(content, { now })
    await client.saveRecipe(payload)
    expect(requests).toHaveLength(1)
    expect(requests[0].url).toBe(`https://www.paprikaapp.com/api/v2/sync/recipe/${payload.uid}/`)
    const form = requests[0].init.body as FormData
    const sent = gunzipSync(Buffer.from(await (form.get('data') as File).arrayBuffer())).toString('utf8')
    expect(JSON.parse(sent)).toEqual(payload)
    expect(form.has('photo_upload')).toBe(false)
  })

  it('uploads the photo under the filename stored on the recipe', async () => {
    const { client, requests } = clientReplying(ok)
    const jpeg = new Uint8Array([0xff, 0xd8, 1, 2])
    const payload = withPhoto(buildRecipePayload(content, { now }), jpeg)
    await client.saveRecipe(payload, jpeg)
    const file = (requests[0].init.body as FormData).get('photo_upload') as File
    expect(file.name).toBe(payload.photo)
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(jpeg)
  })

  it('refuses a photo the recipe does not name', async () => {
    const { client, requests } = clientReplying(ok)
    await expect(client.saveRecipe(buildRecipePayload(content, { now }), new Uint8Array([1]))).rejects.toThrow(/photo/)
    expect(requests).toHaveLength(0)
  })

  it('treats an error inside a 200 response as a failure', async () => {
    const { client } = clientReplying(() => Response.json({ error: { code: 0, message: 'Invalid photo filename.' } }))
    await expect(client.saveRecipe(buildRecipePayload(content, { now }))).rejects.toThrow(/Invalid photo filename/)
  })

  it('tells a refusal from an unclear answer', async () => {
    const save = (reply: () => Response) => clientReplying(reply).client.saveRecipe(buildRecipePayload(content, { now })).catch((e) => e)
    expect(await save(() => Response.json({ error: { message: 'no' } }))).toBeInstanceOf(PaprikaRefusedError)
    expect(await save(() => new Response(''))).toMatchObject({ name: 'PaprikaInvalidResponseError' })
    expect(await save(() => Response.json({}))).toMatchObject({ name: 'PaprikaInvalidResponseError' })
  })

  describe('findRecipe', () => {
    const replies = (list: unknown, detail: unknown = {}) => {
      const queue = [Response.json(list), Response.json(detail)]
      return clientReplying(() => queue.shift()!).client
    }

    it('tells absent, trashed and found apart', async () => {
      await expect(replies({ result: [{ uid: 'B' }] }).findRecipe('A')).resolves.toEqual({ state: 'absent' })
      await expect(replies({ result: [{ uid: 'A', in_trash: true }] }).findRecipe('A')).resolves.toEqual({ state: 'trashed' })
      await expect(replies({ result: [{ uid: 'A' }] }, { result: { uid: 'A', in_trash: true } }).findRecipe('A')).resolves.toEqual({ state: 'trashed' })
      await expect(replies({ result: [{ uid: 'A' }] }, { result: { uid: 'A' } }).findRecipe('A')).resolves.toMatchObject({ state: 'found' })
    })

    it('throws, and never says absent, when the list cannot be read', async () => {
      await expect(replies({ result: [] }).findRecipe('A')).rejects.toThrow(/empty recipe list/)
      await expect(replies({ error: { message: 'no' } }).findRecipe('A')).rejects.toThrow(/Invalid response/)
      const { client } = clientReplying(() => new Response('busy', { status: 503 }))
      await expect(client.findRecipe('A')).rejects.toBeInstanceOf(PaprikaHttpError)
    })
  })

  it('reports the status and does not retry', async () => {
    const { client, requests } = clientReplying(() => new Response('busy', { status: 429, headers: { 'retry-after': '5' } }))
    const err = await client.saveRecipe(buildRecipePayload(content, { now })).catch((e) => e)
    expect(err).toBeInstanceOf(PaprikaHttpError)
    expect(err).toMatchObject({ status: 429, retryAfterMs: 5000 })
    expect(requests).toHaveLength(1)
  })
})
