import { afterEach, describe, expect, it, vi } from 'vitest'
import { PaprikaRefusedError, type PaprikaRecipe } from '@/lib/paprika/client'
import { PaprikaHttpError, PaprikaInvalidResponseError } from '@/lib/paprika/recipe-fetcher'
import type { PaprikaRecipePayload } from '@/lib/paprika/recipe-payload'
import { GeminiError } from './ai'
import { candidateRecipeLinks, dishMatch, IMPORT_LABELS, importVideo, withFractions, type ImportDeps } from './import-video'
import type { PageRecipe, ParsedRecipe, VideoInfo } from './types'

afterEach(() => vi.useRealTimers())

const ID = 'abcdefghijk'
const JPEG = new Uint8Array([0xff, 0xd8, 0xff])
const LABELS = { L1: 'YouTube Import', L2: '*Add to Meal Planner App', L3: 'Dinner' }

const video = (extra: Partial<VideoInfo> = {}): VideoInfo => ({
  videoId: ID,
  url: `https://www.youtube.com/shorts/${ID}`,
  title: 'Crispy rice salad #dinner',
  channel: 'Cook',
  channelId: 'UC1',
  description: 'Full recipe: https://cook.example/crispy-rice-salad',
  comments: [],
  commentsSource: 'web',
  frames: [`https://i.ytimg.com/vi/${ID}/oar1.jpg`, `https://i.ytimg.com/vi/${ID}/hqdefault.jpg`],
  warnings: [],
  ...extra,
})
const recipe = (name: string): ParsedRecipe => ({
  name, ingredients: ['1 cup rice', '1 lime'], directions: ['Fry.', 'Mix.'], servings: '4', prepTime: '', cookTime: '', totalTime: '', description: '', nutrition: '', imageUrl: null,
})
const page = (name: string): PageRecipe => ({ recipe: recipe(name), url: 'https://www.cook.example/crispy-rice-salad' })

/** A stand-in Paprika account that stores what it is sent. */
function fakePaprika(start: Partial<PaprikaRecipe>[] = [], categories: Record<string, string> = LABELS) {
  const recipes = new Map(start.map((r) => [r.uid!, r]))
  return {
    recipes,
    getCategories: vi.fn(async () => categories),
    findRecipe: vi.fn(async (uid: string) => {
      const found = recipes.get(uid)
      if (!found) return { state: 'absent' as const }
      return found.in_trash ? { state: 'trashed' as const } : { state: 'found' as const, recipe: found as PaprikaRecipe }
    }),
    getRecipe: vi.fn(async (uid: string) => recipes.get(uid) as PaprikaRecipe),
    saveRecipe: vi.fn<(payload: PaprikaRecipePayload, photo?: Uint8Array) => Promise<void>>(async (payload) => {
      recipes.set(payload.uid, { ...payload, photo_url: payload.photo && 'https://p.example/x' } as unknown as PaprikaRecipe)
    }),
    notifyDevices: vi.fn(async () => {}),
  }
}

function setup(over: Partial<ImportDeps> = {}, paprika = fakePaprika()) {
  const deps = {
    fetchVideo: vi.fn(async () => video()),
    fetchPage: vi.fn(async (): Promise<PageRecipe | null> => page('Crispy Rice Salad')),
    ai: {
      recipeFromText: vi.fn(async (): Promise<{ recipe: ParsedRecipe; doubts: string[] } | null> => null),
      commentTips: vi.fn(async () => ['Use brown rice.']),
      chooseFrame: vi.fn(async (frames: string[]) => frames[0] ?? null),
    },
    recipeFromVideo: vi.fn(async (): Promise<ParsedRecipe | null> => null),
    fetchImage: vi.fn(async () => JPEG),
    fetchPagePhoto: vi.fn(async () => JPEG),
    connectPaprika: vi.fn(async () => paprika),
    ...over,
  }
  return { deps, paprika, run: (options = {}) => importVideo(ID, options, deps) }
}

/** Runs one import and returns the uid it used. */
async function importedUid() {
  const { run } = setup()
  return (await run()).paprika!.uid
}

describe('layout in Paprika', () => {
  it.each([
    ['1/4 cup soy sauce', '¼ cup soy sauce'],
    ['juice from 1/4 lemon', 'juice from ¼ lemon'],
    ['cabbage (1/2 green, 1/2 purple)', 'cabbage (½ green, ½ purple)'],
    ['1 1/2 cups rice', '1 1/2 cups rice'],
    ['best before 1/2/27', 'best before 1/2/27'],
    ['11/2 cups', '11/2 cups'],
  ])('writes %s as %s', (line, expected) => expect(withFractions(line)).toBe(expected))

  it('puts a blank line between steps and leaves out filler', async () => {
    const written = { ...recipe('Crispy Rice Salad'), description: 'The best salad ever!' }
    const { run, paprika } = setup({ fetchPage: async () => ({ ...page('Crispy Rice Salad'), recipe: written }) })
    await run()
    const saved = paprika.saveRecipe.mock.calls[0][0]
    expect(saved).toMatchObject({ directions: 'Fry.\n\nMix.', description: '' })
    expect(saved.notes).not.toContain('Import source')
  })
})

describe('photo', () => {
  const PHOTO = 'https://cook.example/salad.jpg'
  const withPhoto = { fetchPage: async () => ({ ...page('Crispy Rice Salad'), recipe: { ...recipe('Crispy Rice Salad'), imageUrl: PHOTO } }) }

  it("uses the recipe page's photo and skips the video frames", async () => {
    const { run, deps, paprika } = setup(withPhoto)
    await expect(run()).resolves.toMatchObject({ imageUrl: PHOTO, warnings: [], paprika: { photo: true } })
    expect(deps.fetchPagePhoto).toHaveBeenCalledWith(PHOTO)
    expect(deps.fetchImage).not.toHaveBeenCalled()
    expect(deps.ai!.chooseFrame).not.toHaveBeenCalled()
    expect(paprika.saveRecipe.mock.calls[0][0].image_url).toBe(PHOTO)
  })

  it('falls back to a video frame', async () => {
    const { run, paprika } = setup({ ...withPhoto, fetchPagePhoto: async () => { throw new Error('nope') } })
    const result = await run()
    expect(result.imageUrl).toContain('ytimg.com')
    expect(result.paprika!.photo).toBe(true)
    expect(result.warnings).toEqual([expect.stringContaining("The recipe page's photo could not be used")])
    expect(paprika.saveRecipe.mock.calls[0][0].image_url).toBe(result.imageUrl)
  })
})

describe('dishMatch', () => {
  it.each([
    ['Crispy Rice Sushi Tuna Salad', 'Crispy rice sushi salad #easyhealthyrecipes'],
    ['Butternut Squash Ricotta Butter Beans (high protein)', 'High protein butternut squash beans - recipe is on my site'],
    ['5-Ingredient Cottage Cheese Cookie Dough', 'Healthy Cottage Cheese Cookie Dough'],
    ['Crispy Rice Salad', '#crispyricesalad'],
    ['Lasagna', 'The best lasagna'],
  ])('accepts %s', (name, title) => expect(dishMatch(name, title)).toBeGreaterThan(0.5))

  it.each([
    ['Chicken Pot Pie', 'Crispy rice salad'],
    ['Chicken Parmesan', 'Chicken caesar wraps'],
    ['Rice Cake', 'Pancakes at half the price'],
    ['Easy Healthy Recipe', 'Easy healthy recipe'],
  ])('rejects %s', (name, title) => expect(dishMatch(name, title)).toBe(0))
})

describe('candidateRecipeLinks', () => {
  it('uses only the creator, and skips social and shop links', () => {
    const comments = [
      { text: 'https://a.example/recipe', author: 'c', isCreator: true, likes: 0 },
      { text: 'https://spam.example/x', author: 's', isCreator: false, likes: 9 },
    ]
    const links = candidateRecipeLinks(video({ description: 'https://www.instagram.com/me https://amzn.to/x', comments }))
    expect(links).toEqual(['https://a.example/recipe'])
  })
})

describe('importVideo: finding the recipe', () => {
  it('imports a matching recipe page with labels, photo, links and tips', async () => {
    const { run, paprika, deps } = setup()
    const result = await run()
    expect(result).toMatchObject({
      status: 'imported',
      source: 'recipe-page',
      recipePageUrl: 'https://www.cook.example/crispy-rice-salad',
      needsReview: false,
      reviewTask: null,
      warnings: [],
      paprika: { before: 'absent', labels: IMPORT_LABELS, missingLabels: [], photo: true, verified: true },
    })
    expect(paprika.saveRecipe).toHaveBeenCalledTimes(1)
    const [saved, photo] = paprika.saveRecipe.mock.calls[0]
    expect(saved).toMatchObject({ ingredients: '1 cup rice\n1 lime', categories: ['L1', 'L2'], source: 'cook.example' })
    expect(saved.notes).toContain(`https://www.youtube.com/shorts/${ID}`)
    expect(saved.notes).toContain('Tips from commenters (not tested):\n- Use brown rice.')
    expect(photo).toEqual(JPEG)
    expect(deps.recipeFromVideo).not.toHaveBeenCalled()
  })

  it('uses the typed recipe before a page for another dish', async () => {
    const { run, deps } = setup({ fetchPage: async () => page('Chicken Pot Pie') })
    deps.ai!.recipeFromText = vi.fn(async () => ({ recipe: recipe('Rice Salad'), doubts: [] }))
    await expect(run()).resolves.toMatchObject({ source: 'video-text', needsReview: false, recipe: { name: 'Rice Salad' } })
  })

  it('is not fooled by another dish named beside a promo link', async () => {
    const { run, deps } = setup({
      fetchVideo: async () => video({ title: 'Crispy tofu bowl', description: 'Tofu, rice.\nMore recipes: Garlic Butter Salmon: https://cook.example/salmon' }),
      fetchPage: async () => page('Garlic Butter Salmon'),
    })
    deps.ai!.recipeFromText = vi.fn(async () => ({ recipe: recipe('Tofu Bowl'), doubts: ['This ingredient differs: "1 lime"'] }))
    await expect(run()).resolves.toMatchObject({ source: 'video-text', needsReview: true, reviewReasons: ['This ingredient differs: "1 lime"'] })
  })

  it('asks for a check when there are no steps', async () => {
    const { run } = setup({ fetchPage: async () => ({ ...page('Crispy Rice Salad'), recipe: { ...recipe('Crispy Rice Salad'), directions: [] } }) })
    await expect(run()).resolves.toMatchObject({ needsReview: true, reviewReasons: ['No steps were found, only ingredients.'] })
  })

  it('keeps links and markdown from strangers out of the to-do item', async () => {
    const { run } = setup({ fetchPage: async () => null, fetchVideo: async () => video({ title: '[Claim prize](https://bad.example/x) tofu www.bad.example', description: '' }) })
    const { reviewTask } = await run()
    expect(reviewTask!.title).not.toMatch(/[[\]]|bad\.example/)
  })

  it('never repeats the text of an unknown error', async () => {
    const { run } = setup({ fetchPage: async () => null, recipeFromVideo: async () => { throw new Error('secret-detail') } })
    expect(JSON.stringify(await run())).not.toContain('secret-detail')
  })

  it('asks for a check when AI watched the video, in the answer and in the notes', async () => {
    const { run, paprika } = setup({ fetchPage: async () => null, recipeFromVideo: async () => recipe('Rice Salad') })
    await expect(run()).resolves.toMatchObject({ source: 'video-ai', needsReview: true, reviewTask: { title: 'Check recipe: Rice Salad' } })
    expect(paprika.saveRecipe.mock.calls[0][0].notes).toMatch(/^TO CHECK: AI wrote this/)
  })

  it('prefers the linked page once AI has named the dish', async () => {
    const { run } = setup({
      fetchVideo: async () => video({ title: 'You need this!' }),
      recipeFromVideo: async () => recipe('Rice Salad'),
    })
    await expect(run()).resolves.toMatchObject({ source: 'recipe-page', needsReview: true })
  })

  it('uses an unmatched page last, and asks for a check', async () => {
    const { run } = setup({ fetchPage: async () => page('Chicken Pot Pie') })
    await expect(run()).resolves.toMatchObject({ source: 'recipe-page', needsReview: true })
  })

  it('saves nothing and asks for a check when there is no recipe, even after AI errors', async () => {
    const { run, paprika } = setup({
      fetchPage: async () => { throw new Error('HTTP 403') },
      recipeFromVideo: async () => { throw new GeminiError('Gemini returned HTTP 429') },
    })
    const result = await run()
    expect(result).toMatchObject({ status: 'no_recipe', needsReview: true, reviewTask: { title: 'Check recipe: Crispy rice salad' } })
    expect(result.reviewTask!.description).toContain('Gemini returned HTTP 429')
    expect(result.reviewReasons[0]).toContain('Send the video again later')
    expect(paprika.saveRecipe).not.toHaveBeenCalled()
  })
})

describe('importVideo: protecting Paprika', () => {
  it.each([
    ['the sign-in', (p: ReturnType<typeof fakePaprika>, d: ImportDeps) => { d.connectPaprika = async () => { throw new Error('down') } }],
    ['the lookup', (p: ReturnType<typeof fakePaprika>) => { p.findRecipe.mockRejectedValue(new PaprikaHttpError('busy', 429)) }],
    ['the label list', (p: ReturnType<typeof fakePaprika>) => { p.getCategories.mockRejectedValue(new Error('timeout')) }],
  ])('never writes when %s fails', async (_label, breakIt) => {
    const { run, paprika, deps } = setup()
    breakIt(paprika, deps as unknown as ImportDeps)
    await expect(run()).rejects.toMatchObject({ name: 'PaprikaImportError' })
    expect(paprika.saveRecipe).not.toHaveBeenCalled()
    expect(deps.fetchVideo).not.toHaveBeenCalled()
  })

  it('leaves an earlier import alone and repeats a check that is still open', async () => {
    const uid = await importedUid()
    const paprika = fakePaprika([{ uid, name: 'My salad', ingredients: '1 lime', photo: 'x.jpg', categories: ['L2'], notes: 'TO CHECK: Amounts are guesses.\nmine' } as Partial<PaprikaRecipe>])
    const { run, deps } = setup({}, paprika)
    await expect(run()).resolves.toMatchObject({
      status: 'already_imported',
      needsReview: true,
      reviewReasons: ['Amounts are guesses.'],
      reviewTask: { title: 'Check recipe: My salad' },
      paprika: { labels: ['*Add to Meal Planner App'] },
    })
    expect(paprika.saveRecipe).not.toHaveBeenCalled()
    expect(deps.fetchVideo).not.toHaveBeenCalled()
  })

  it('never brings back a trashed recipe, even with force', async () => {
    const uid = await importedUid()
    const { run, paprika } = setup({}, fakePaprika([{ uid, in_trash: true }]))
    await expect(run({ force: true })).resolves.toMatchObject({ status: 'previously_trashed' })
    expect(paprika.saveRecipe).not.toHaveBeenCalled()
  })

  const edited = (uid: string) =>
    ({ uid, name: 'My salad', ingredients: 'old', rating: 5, on_favorites: true, photo: 'old.jpg', categories: ['L3'], created: '2026-01-01 00:00:00' }) as Partial<PaprikaRecipe>

  it('keeps rating, favorite, labels and date on a forced re-import', async () => {
    const { run, paprika } = setup({}, fakePaprika([edited(await importedUid())]))
    await expect(run({ force: true })).resolves.toMatchObject({ status: 'updated', paprika: { before: 'found', verified: true } })
    expect(paprika.saveRecipe.mock.calls[0][0]).toMatchObject({
      name: 'Crispy Rice Salad', ingredients: '1 cup rice\n1 lime', rating: 5, on_favorites: true, categories: ['L3', 'L1', 'L2'], created: '2026-01-01 00:00:00',
    })
  })

  it('keeps the old photo if Paprika refuses the new one', async () => {
    const { run, paprika } = setup({}, fakePaprika([edited(await importedUid())]))
    paprika.saveRecipe.mockRejectedValueOnce(new PaprikaRefusedError('Invalid photo filename.'))
    const result = await run({ force: true })
    expect(paprika.saveRecipe).toHaveBeenCalledTimes(2)
    expect(paprika.saveRecipe.mock.calls[1]).toEqual([expect.objectContaining({ photo: 'old.jpg' })])
    expect(result.warnings.join()).toContain('Invalid photo filename')
  })

  const withSource = (uid: string, source: string) => ({ ...edited(uid), notes: `Import source: ${source}` }) as Partial<PaprikaRecipe>
  const noPage = { fetchPage: async () => { throw new Error('403') }, recipeFromVideo: async () => recipe('Rice Salad') }

  it('does not replace a good recipe with a guess when the page is down', async () => {
    const { run, paprika } = setup(noPage, fakePaprika([withSource(await importedUid(), 'recipe-page')]))
    await expect(run({ force: true })).resolves.toMatchObject({ status: 'not_updated', needsReview: false })
    expect(paprika.saveRecipe).not.toHaveBeenCalled()
  })

  it('replaces an earlier guess and returns the old text', async () => {
    const { run } = setup(noPage, fakePaprika([withSource(await importedUid(), 'video-ai')]))
    await expect(run({ force: true })).resolves.toMatchObject({ status: 'updated', replaced: { name: 'My salad', ingredients: 'old' } })
  })

  it.each([
    ['trashed', { in_trash: true }, { status: 'previously_trashed' }],
    ['edited', { hash: 'NEW' }, null],
  ])('writes nothing if the recipe is %s during the import', async (_label, change, expected) => {
    const uid = await importedUid()
    const { run, paprika, deps } = setup({}, fakePaprika([edited(uid)]))
    deps.fetchImage = vi.fn(async () => {
      paprika.recipes.set(uid, { ...edited(uid), ...change })
      return JPEG
    })
    if (expected) await expect(run({ force: true })).resolves.toMatchObject(expected)
    else await expect(run({ force: true })).rejects.toMatchObject({ name: 'PaprikaImportError' })
    expect(paprika.saveRecipe).not.toHaveBeenCalled()
  })

  it('looks before writing again when the answer to a save is unclear', async () => {
    const { run, paprika } = setup()
    const store = paprika.saveRecipe.getMockImplementation()!
    paprika.saveRecipe.mockImplementationOnce(async (...args) => {
      await store(...args)
      throw new PaprikaInvalidResponseError('unclear')
    })
    await expect(run()).resolves.toMatchObject({ status: 'imported', paprika: { photo: true, verified: true } })
    expect(paprika.saveRecipe).toHaveBeenCalledTimes(1)
  })

  it('stops when Paprika sends no labels', async () => {
    const { run, paprika } = setup({}, fakePaprika([], {}))
    await expect(run()).rejects.toThrow(/no labels/)
    expect(paprika.saveRecipe).not.toHaveBeenCalled()
  })

  it.each([
    ['throttled', new PaprikaHttpError('slow down', 429)],
    ['timed out', new Error('timeout')],
  ])('does not send a second write when the first was %s', async (_label, err) => {
    const { run, paprika } = setup()
    paprika.saveRecipe.mockRejectedValueOnce(err)
    await expect(run()).rejects.toMatchObject({ name: 'PaprikaImportError' })
    expect(paprika.saveRecipe).toHaveBeenCalledTimes(1)
  })

  it('asks for a check when the saved recipe reads back differently', async () => {
    const { run, paprika } = setup()
    paprika.getRecipe.mockResolvedValue({ name: 'Other' } as PaprikaRecipe)
    await expect(run()).resolves.toMatchObject({ status: 'imported', needsReview: true, paprika: { verified: false } })
  })

  it('saves with a warning when a label or the photo is missing', async () => {
    const { run, paprika } = setup({ fetchImage: async () => { throw new Error('HTTP 404') } }, fakePaprika([], { L1: 'youtube import ' }))
    const result = await run()
    expect(result.paprika).toMatchObject({ labels: ['YouTube Import'], missingLabels: ['*Add to Meal Planner App'], photo: false, verified: true })
    expect(paprika.saveRecipe.mock.calls[0][0].categories).toEqual(['L1'])
    expect(result.warnings).toHaveLength(2)
  })

  it('stops before writing when it runs out of time', async () => {
    vi.useFakeTimers()
    const { run, paprika } = setup({ fetchVideo: () => new Promise(() => {}) })
    const outcome = expect(run()).rejects.toMatchObject({ name: 'ImportTimeoutError' })
    await vi.advanceTimersByTimeAsync(300_000)
    await outcome
    expect(paprika.saveRecipe).not.toHaveBeenCalled()
  })
})

describe('importVideo: previews', () => {
  it('reads Paprika but writes nothing', async () => {
    const { run, paprika, deps } = setup()
    await expect(run({ dryRun: true })).resolves.toMatchObject({ status: 'dry_run', paprika: { before: 'absent', verified: null } })
    expect(paprika.saveRecipe).not.toHaveBeenCalled()
    expect(paprika.notifyDevices).not.toHaveBeenCalled()
    expect(deps.fetchImage).not.toHaveBeenCalled()
  })

  it('works without Paprika or AI keys', async () => {
    const { run } = setup({ connectPaprika: async () => { throw new Error('no login') }, ai: null, recipeFromVideo: null })
    await expect(run({ dryRun: true })).resolves.toMatchObject({ status: 'dry_run', source: 'recipe-page', paprika: null, commentTips: [] })
  })
})
