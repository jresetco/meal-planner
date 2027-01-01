/** Turns one YouTube video into a Paprika recipe. Everything it talks to is passed in as `deps`. */
import { PaprikaRefusedError, type PaprikaClient, type PaprikaRecipe } from '@/lib/paprika/client'
import { PaprikaHttpError, PaprikaInvalidResponseError } from '@/lib/paprika/recipe-fetcher'
import {
  buildRecipePayload,
  stableRecipeUid,
  updateRecipePayload,
  withPhoto,
  type PaprikaRecipeContent,
  type PaprikaRecipePayload,
} from '@/lib/paprika/recipe-payload'
import { creatorText, GeminiError } from './ai'
import { FetchFailedError, UnsafeUrlError } from './safe-fetch'
import type { PageRecipe, ParsedRecipe, RecipeSourceKind, VideoInfo } from './types'
import { extractLinks } from './youtube'

/** Put on every import. They must already exist in Paprika; missing ones are reported. */
export const IMPORT_LABELS = ['YouTube Import', '*Add to Meal Planner App']

/** Railway cuts requests off at 5 minutes, so nothing may start writing after this long. */
const WRITE_BY_MS = 180_000
/** The same for a second attempt without the photo. */
const RETRY_BY_MS = 215_000
const READ_BACK_MS = 20_000
const MAX_LINKS = 5
/** Notes lines starting with this ask James to check something, and survive a lost response. */
const TO_CHECK = 'TO CHECK: '
const SOURCE_NOTE = 'Import source: '

/** The review reason when no recipe was found because an AI service failed. */
export const AI_FAILED = 'An AI step failed, so the recipe may have been missed. Send the video again later.'

/** Paprika could not be read, or did not accept the recipe. */
export class PaprikaImportError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PaprikaImportError'
  }
}

/** The import ran out of time before writing anything. */
export class ImportTimeoutError extends Error {
  constructor() {
    super('The import took too long. Nothing was saved')
    this.name = 'ImportTimeoutError'
  }
}

/** Something is not configured. The message is safe to show. */
export class ImportSetupError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ImportSetupError'
  }
}

export type PaprikaWriter = Pick<
  PaprikaClient,
  'getCategories' | 'findRecipe' | 'getRecipe' | 'saveRecipe' | 'notifyDevices'
>

export interface ImportDeps {
  fetchVideo(videoId: string): Promise<VideoInfo>
  fetchPage(url: string): Promise<PageRecipe | null>
  /** Null when no AI key is set; those steps are then skipped. */
  ai: {
    recipeFromText(video: VideoInfo): Promise<{ recipe: ParsedRecipe; doubts: string[] } | null>
    commentTips(video: VideoInfo, recipeName: string): Promise<string[]>
    chooseFrame(frames: string[], recipeName: string): Promise<string | null>
  } | null
  recipeFromVideo: ((video: VideoInfo) => Promise<ParsedRecipe | null>) | null
  /** Downloads a still of the video. */
  fetchImage(url: string): Promise<Uint8Array>
  /** Downloads the photo of a recipe page. */
  fetchPagePhoto(url: string): Promise<Uint8Array>
  connectPaprika(): Promise<PaprikaWriter>
}

export interface ImportOptions {
  dryRun?: boolean
  /** Rebuild a recipe this importer saved before. Keeps rating, favorite and added labels. */
  force?: boolean
}

export interface ImportResult {
  status: 'imported' | 'updated' | 'not_updated' | 'already_imported' | 'previously_trashed' | 'no_recipe' | 'dry_run'
  recipe: ParsedRecipe | null
  source: RecipeSourceKind
  recipePageUrl: string | null
  videoUrl: string
  imageUrl: string | null
  commentTips: string[]
  paprika: {
    uid: string
    name: string
    /** What Paprika held before this run. */
    before: 'absent' | 'found' | 'trashed'
    /** Import labels on the recipe, or, in a preview, those it would get. */
    labels: string[]
    missingLabels: string[]
    photo: boolean
    /** Read back after saving and found identical. Null when nothing was saved. */
    verified: boolean | null
  } | null
  /** What a forced re-import overwrote, in case it is wanted back. */
  replaced: { name: string; ingredients: string; directions: string; notes: string } | null
  needsReview: boolean
  reviewReasons: string[]
  reviewTask: { title: string; description: string } | null
  warnings: string[]
}

/**
 * Why a step failed, in words that are safe to return, log and put in a to-do item. Errors from
 * libraries, the database and the Paprika login can quote keys, tokens or addresses, so their own
 * text is never passed on.
 */
function reasonFor(err: unknown): string {
  const cause = (err as { lastError?: unknown } | null)?.lastError ?? err // the AI SDK wraps retries
  if (
    cause instanceof FetchFailedError || cause instanceof UnsafeUrlError || cause instanceof GeminiError ||
    cause instanceof ImportSetupError || cause instanceof PaprikaRefusedError || cause instanceof PaprikaInvalidResponseError
  ) return cause.message
  const { name, status, statusCode, message } = (cause ?? {}) as Record<string, unknown>
  if (name === 'TimeoutError' || name === 'AbortError') return 'it took too long'
  if (typeof status === 'number' || typeof statusCode === 'number') return `HTTP ${status ?? statusCode}`
  if (/^Invalid email address or password/.test(String(message))) return 'Paprika rejected the login'
  return 'unexpected error'
}

// ---------------------------------------------------------------- choosing the recipe

const NOT_RECIPE_HOSTS =
  /(^|\.)(youtube\.com|youtu\.be|instagram\.com|tiktok\.com|facebook\.com|fb\.com|threads\.net|twitter\.com|x\.com|pinterest\.[a-z.]+|snapchat\.com|discord\.(gg|com)|twitch\.tv|spotify\.com|patreon\.com|amazon\.[a-z.]+|amzn\.to|a\.co|ltk\.app|shopltk\.com|liketk\.it|paypal\.(com|me)|venmo\.com|apple\.com|play\.google\.com)$/i

/** Links the creator posted that could lead to the recipe. Commenters' links are ignored. */
export function candidateRecipeLinks(video: VideoInfo): string[] {
  return extractLinks(creatorText(video))
    .filter((link) => !NOT_RECIPE_HOSTS.test(new URL(link).hostname))
    .slice(0, MAX_LINKS)
}

const COMMON_WORDS = new Set(
  'the and with for easy best healthy high protein low calorie recipe recipes ingredient ingredients minute minutes homemade simple quick how make'.split(' '),
)

/** Share of the recipe name's words found in the title, or 0 if too few match to be the same dish. */
export function dishMatch(recipeName: string, title: string): number {
  const words = [...new Set(recipeName.toLowerCase().match(/\p{L}{3,}/gu) ?? [])]
    .filter((word) => !COMMON_WORDS.has(word))
    .map((word) => word.replace(/s$/, ''))
  const known = title.toLowerCase()
  const whole = new Set((known.match(/\p{L}+/gu) ?? []).map((word) => word.replace(/s$/, '')))
  // Only a hashtag such as #crispyricesushi can hold several words
  const tags = known.match(/#[\p{L}\p{N}_]+/gu) ?? []
  const hits = words.filter((word) => whole.has(word) || (word.length > 3 && tags.some((tag) => tag.includes(word)))).length
  // One shared word, such as "chicken", is not enough for a longer name
  if (!hits || (words.length > 1 && (hits < 2 || hits / words.length <= 0.5))) return 0
  return hits / words.length
}

interface Found {
  recipe: ParsedRecipe
  source: RecipeSourceKind
  page: PageRecipe | null
  reviewReasons: string[]
}

async function findRecipe(
  video: VideoInfo,
  deps: ImportDeps,
  warnings: string[],
): Promise<{ found: Found | null; pageFailed: boolean; aiFailed?: boolean }> {
  const pages: PageRecipe[] = []
  let pageFailed = false
  let aiFailed = false
  for (const outcome of await Promise.allSettled(candidateRecipeLinks(video).map((link) => deps.fetchPage(link)))) {
    if (outcome.status === 'rejected') {
      pageFailed = true
      warnings.push(`A linked page could not be read: ${reasonFor(outcome.reason)}`)
    } else if (outcome.value) pages.push(outcome.value)
  }
  const pageFor = (dish: string) =>
    pages
      .map((page) => ({ page, match: dishMatch(page.recipe.name, dish) }))
      .filter(({ match }) => match > 0)
      .sort((a, b) => b.match - a.match)[0]?.page
  const fromPage = (page: PageRecipe, reviewReasons: string[] = []) => ({
    found: { recipe: page.recipe, source: 'recipe-page' as const, page, reviewReasons },
    pageFailed,
  })

  // Compared with the title only. Descriptions also name other dishes next to their links.
  const titled = pageFor(video.title)
  if (titled) return fromPage(titled)

  if (deps.ai) {
    try {
      const typed = await deps.ai.recipeFromText(video)
      if (typed) {
        return { found: { recipe: typed.recipe, source: 'video-text', page: null, reviewReasons: typed.doubts }, pageFailed }
      }
    } catch (err) {
      aiFailed = true
      warnings.push(`The AI could not read the description: ${reasonFor(err)}`)
    }
  } else warnings.push('No AI key is set, so the description was not searched for a recipe')

  if (deps.recipeFromVideo) {
    try {
      const recipe = await deps.recipeFromVideo(video)
      if (recipe) {
        const page = pageFor(recipe.name)
        if (page) return fromPage(page, ['AI matched the linked recipe page to this video. Check that it is the same dish.'])
        const reviewReasons = ['AI wrote this recipe by watching the video. Check the ingredients and amounts.']
        return { found: { recipe, source: 'video-ai', page: null, reviewReasons }, pageFailed }
      }
    } catch (err) {
      aiFailed = true
      warnings.push(`The AI could not watch the video: ${reasonFor(err)}`)
    }
  } else warnings.push('No Gemini key is set, so the video itself was not watched')

  if (pages[0]) return fromPage(pages[0], ['The linked recipe page may be for a different dish than the video.'])
  return { found: null, pageFailed, aiFailed }
}

// ---------------------------------------------------------------- building the Paprika recipe

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

function dishName(recipe: ParsedRecipe | null, video: VideoInfo): string {
  const fromTitle = oneLine(video.title.replace(/[#@]\S+/g, ' ').replace(/\p{Extended_Pictographic}|\uFE0F/gu, ''))
  return (oneLine(recipe?.name ?? '') || fromTitle || oneLine(video.title) || 'YouTube recipe').slice(0, 200)
}

const FRACTIONS: Record<string, string> = {
  '1/2': '½', '1/3': '⅓', '2/3': '⅔', '1/4': '¼', '3/4': '¾', '1/8': '⅛', '3/8': '⅜', '5/8': '⅝', '7/8': '⅞',
}

/** "1/4 cup" as "¼ cup". "1 1/2" stays as it is, because Paprika reads it as one amount. */
export const withFractions = (line: string) =>
  line.replace(/(?<![\d./]|\d\s)([1-7]\/[2-8])(?![\d/])/g, (match) => FRACTIONS[match] ?? match)

function buildContent(
  uid: string,
  video: VideoInfo,
  found: Found,
  tips: string[],
  imageUrl: string | null,
  categories: string[],
): PaprikaRecipeContent {
  const { recipe, page } = found
  const checks = found.reviewReasons.map((reason) => `${TO_CHECK}${reason}`)
  const notes = [
    checks.length ? [...checks, '(Delete these lines once you have checked.)'].join('\n') : '',
    [`Video: ${video.url}`, page && `Recipe page: ${page.url}`].filter(Boolean).join('\n'),
    tips.length ? `Tips from commenters (not tested):\n${tips.map((tip) => `- ${tip}`).join('\n')}` : '',
    // Only a lesser source is worth a line; without one, a recipe page is assumed
    found.source === 'recipe-page' ? '' : `${SOURCE_NOTE}${found.source}`,
  ]
  return {
    uid,
    name: dishName(recipe, video),
    ingredients: recipe.ingredients.map(withFractions).join('\n'),
    directions: recipe.directions.join('\n\n'),
    description: '', // on recipe pages this is text written for search engines
    notes: notes.filter(Boolean).join('\n\n'),
    nutritional_info: recipe.nutrition,
    servings: recipe.servings,
    prep_time: recipe.prepTime,
    cook_time: recipe.cookTime,
    total_time: recipe.totalTime,
    source: page ? new URL(page.url).hostname.replace(/^www\./, '') : `YouTube: ${video.channel}`,
    source_url: page?.url ?? video.url,
    image_url: imageUrl ?? '',
    categories,
  }
}

const RANK: Record<RecipeSourceKind, number> = { 'recipe-page': 3, 'video-text': 2, 'video-ai': 1, none: 0 }

/** How good the stored recipe's source was. No note means a recipe page, or that it was edited away. */
function storedRank(notes: string): number {
  const source = notes.split('\n').find((line) => line.startsWith(SOURCE_NOTE))?.slice(SOURCE_NOTE.length).trim()
  return RANK[source as RecipeSourceKind] ?? RANK['recipe-page']
}

/** Strangers write the titles, so links and markdown are taken out before they reach a to-do item. */
const plain = (text: string) => oneLine(text.replace(/(https?:\/\/|www\.)\S+/gi, ' ').replace(/[[\]<>`*]/g, ' '))

function reviewTask(name: string, reasons: string[], links: (string | null)[]): ImportResult['reviewTask'] {
  if (!reasons.length) return null
  return {
    title: `Check recipe: ${plain(name)}`.slice(0, 200),
    description: [...reasons.map((reason) => `- ${plain(reason)}`), '', ...links.filter(Boolean)].join('\n'),
  }
}

// ---------------------------------------------------------------- Paprika

async function paprikaStep<T>(what: string, step: Promise<T>): Promise<T> {
  try {
    return await step
  } catch (err) {
    throw new PaprikaImportError(`${what}: ${reasonFor(err)}`)
  }
}

/** Paprika answered and said no, for a reason other than sign-in or throttling. */
function wasRefused(err: unknown): boolean {
  if (err instanceof PaprikaRefusedError) return true
  return err instanceof PaprikaHttpError && err.status >= 400 && err.status < 500 && ![401, 403, 408, 429].includes(err.status)
}

const COMPARED = ['name', 'ingredients', 'directions', 'notes', 'servings', 'source_url'] as const

/** Reads the recipe back. True or false if it does or does not match, null if it cannot be read. */
async function isStored(paprika: PaprikaWriter, sent: PaprikaRecipePayload): Promise<{ same: boolean; stored: PaprikaRecipe } | null> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const stored = await Promise.race([
      paprika.getRecipe(sent.uid),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('too slow')), READ_BACK_MS)
      }),
    ])
    const fields = stored as unknown as Record<string, unknown>
    const same =
      COMPARED.every((key) => String(fields[key] ?? '').trim() === sent[key].trim()) &&
      sent.categories.every((uid) => stored.categories?.includes(uid)) &&
      (!sent.photo || stored.photo === sent.photo) &&
      !stored.in_trash
    return { same, stored }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

/** Saves the recipe, without the new photo if Paprika refuses the photo. */
async function save(
  paprika: PaprikaWriter,
  payload: PaprikaRecipePayload,
  jpeg: Uint8Array | null,
  warnings: string[],
  retryBy: number,
): Promise<PaprikaRecipePayload> {
  const attempt = async (recipe: PaprikaRecipePayload, photo?: Uint8Array) => {
    try {
      await (photo ? paprika.saveRecipe(recipe, photo) : paprika.saveRecipe(recipe))
    } catch (err) {
      // After a lost or unclear answer the recipe may be there, so look before calling it a failure
      const answered = wasRefused(err) || err instanceof PaprikaHttpError
      if (answered || !(await isStored(paprika, recipe))?.same) throw err
      warnings.push('Paprika gave no clear answer, but the recipe was found there afterwards')
    }
  }
  const failed = (err: unknown) =>
    new PaprikaImportError(`Paprika did not confirm the save. Check Paprika before sending the video again: ${reasonFor(err)}`)

  if (jpeg) {
    const full = withPhoto(payload, jpeg)
    try {
      await attempt(full, jpeg)
      return full
    } catch (err) {
      if (!wasRefused(err) || Date.now() >= retryBy) throw failed(err)
      warnings.push(`Paprika refused the photo: ${reasonFor(err)}`)
    }
  }
  try {
    await attempt(payload)
    return payload
  } catch (err) {
    throw failed(err)
  }
}

// ---------------------------------------------------------------- the import

export async function importVideo(
  videoId: string,
  options: ImportOptions,
  deps: ImportDeps,
): Promise<ImportResult> {
  const { dryRun = false, force = false } = options
  const startedAt = Date.now()
  let timer: ReturnType<typeof setTimeout> | undefined
  const outOfTime = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new ImportTimeoutError()), WRITE_BY_MS)
  })
  outOfTime.catch(() => {}) // only matters to whoever is racing it
  const inTime = <T>(step: Promise<T>): Promise<T> => Promise.race([step, outOfTime])

  try {
    const uid = stableRecipeUid(`youtube:${videoId}`)
    const warnings: string[] = []
    const result: ImportResult = {
      status: 'no_recipe',
      recipe: null,
      source: 'none',
      recipePageUrl: null,
      videoUrl: `https://www.youtube.com/watch?v=${videoId}`,
      imageUrl: null,
      commentTips: [],
      paprika: null,
      replaced: null,
      needsReview: false,
      reviewReasons: [],
      reviewTask: null,
      warnings,
    }

    // Look before doing any paid work. A failed lookup stops a real import: writing blind could
    // replace a recipe that was edited by hand.
    let paprika: PaprikaWriter | null = null
    let stored: Awaited<ReturnType<PaprikaWriter['findRecipe']>> = { state: 'absent' }
    let categories: Record<string, string> = {}
    try {
      paprika = await inTime(paprikaStep('Could not sign in to Paprika', deps.connectPaprika()))
      stored = await inTime(paprikaStep('Could not check Paprika', paprika.findRecipe(uid)))
      categories = await inTime(paprikaStep('Could not read the Paprika labels', paprika.getCategories()))
      // The client also returns this when Paprika answers with an error
      if (!Object.keys(categories).length) throw new PaprikaImportError('Paprika sent no labels')
    } catch (err) {
      if (!dryRun || err instanceof ImportTimeoutError) throw err
      warnings.push(`${(err as Error).message}. The preview could not check labels or earlier imports`)
      paprika = null
    }

    const labelUids: string[] = []
    const missingLabels: string[] = []
    const shownLabels: string[] = []
    const onStored = (uid: string) => stored.state === 'found' && Boolean(stored.recipe.categories?.includes(uid))
    if (paprika) {
      const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
      for (const label of IMPORT_LABELS) {
        const match = Object.entries(categories).find(([, name]) => same(name, label))
        if (!match) missingLabels.push(label)
        else {
          labelUids.push(match[0])
          if (stored.state !== 'found' || force || onStored(match[0])) shownLabels.push(label)
        }
      }
      result.paprika = {
        uid,
        name: stored.state === 'found' ? stored.recipe.name : '',
        before: stored.state,
        labels: shownLabels,
        missingLabels,
        photo: stored.state === 'found' && Boolean(stored.recipe.photo),
        verified: null,
      }
    }

    if (!dryRun && stored.state === 'trashed') return { ...result, status: 'previously_trashed' }
    if (!dryRun && stored.state === 'found' && !force) {
      // An earlier answer may have been lost, so a check that is still open is reported again
      const { name } = stored.recipe
      const notes = String((stored.recipe as { notes?: unknown }).notes ?? '')
      const reviewReasons = notes
        .split('\n')
        .filter((line) => line.startsWith(TO_CHECK))
        .map((line) => line.slice(TO_CHECK.length).trim())
      if (!stored.recipe.ingredients?.trim()) reviewReasons.push('The recipe in Paprika has no ingredients.')
      if (!stored.recipe.photo) warnings.push('The recipe in Paprika has no photo')
      return {
        ...result,
        status: 'already_imported',
        needsReview: reviewReasons.length > 0,
        reviewReasons,
        reviewTask: reviewTask(name, reviewReasons, [result.videoUrl]),
      }
    }

    const video = await inTime(deps.fetchVideo(videoId))
    result.videoUrl = video.url
    warnings.push(...video.warnings)

    const { found, pageFailed, aiFailed } = await inTime(findRecipe(video, deps, warnings))
    if (!found) {
      const reviewReasons = [
        aiFailed
          ? AI_FAILED
          : 'No recipe was found in this video, its text or its links. Check that it was not missed.',
      ]
      return {
        ...result,
        needsReview: true,
        reviewReasons,
        reviewTask: reviewTask(dishName(null, video), [...reviewReasons, ...warnings], [video.url]),
      }
    }

    if (!found.recipe.directions.length) found.reviewReasons.push('No steps were found, only ingredients.')

    const name = dishName(found.recipe, video)
    const vertical = video.frames.filter((frame) => /\/oar[^/]*$/.test(frame))
    const frames = vertical.length ? vertical : video.frames.slice(0, 1)
    const { ai } = deps
    const pickFrame = async () =>
      ai
        ? ai.chooseFrame(frames, name).catch(() => {
            warnings.push('The AI could not choose a photo, so the first one was used')
            return frames[0] ?? null
          })
        : (frames[0] ?? null)
    // A recipe page's own photo shows the finished dish without captions, so it comes first
    const pagePhoto = found.source === 'recipe-page' ? found.recipe.imageUrl : null
    const [tips, chosen] = await inTime(
      Promise.all([
        ai
          ? ai.commentTips(video, name).catch((err) => {
              warnings.push(`The comments could not be searched for tips: ${reasonFor(err)}`)
              return []
            })
          : [],
        pagePhoto ?? pickFrame(),
      ]),
    )
    let imageUrl = chosen

    Object.assign(result, {
      recipe: { ...found.recipe, name },
      source: found.source,
      recipePageUrl: found.page?.url ?? null,
      imageUrl,
      commentTips: tips,
    })
    if (stored.state === 'found') {
      const { name, ingredients, directions } = stored.recipe
      const notes = String((stored.recipe as { notes?: unknown }).notes ?? '')
      // A page that is down today must not turn a good recipe into a guess
      const doubtfulPage = pageFailed && found.source === 'recipe-page' && found.reviewReasons.length > 0
      if (!dryRun && (doubtfulPage || RANK[found.source] < storedRank(notes))) {
        warnings.push('The recipe in Paprika came from a better source than what could be read now, so it was left alone')
        return { ...result, status: 'not_updated' }
      }
      result.replaced = { name, ingredients: ingredients ?? '', directions: directions ?? '', notes }
    }
    const review = (reasons: string[]) => ({
      needsReview: reasons.length > 0,
      reviewReasons: reasons,
      reviewTask: reviewTask(name, reasons, [video.url, found.page?.url ?? null]),
    })
    if (missingLabels.length) warnings.push(`Not found in Paprika, so not added: ${missingLabels.join(', ')}`)

    if (dryRun || !paprika) return { ...result, ...review(found.reviewReasons), status: 'dry_run' }

    let jpeg: Uint8Array | null = null
    if (pagePhoto) {
      try {
        jpeg = await inTime(deps.fetchPagePhoto(pagePhoto))
      } catch (err) {
        if (err instanceof ImportTimeoutError) throw err
        warnings.push(`The recipe page's photo could not be used, so a video frame was: ${reasonFor(err)}`)
        imageUrl = result.imageUrl = await inTime(pickFrame())
      }
    }
    if (jpeg) {
      // already have the page's photo
    } else if (imageUrl) {
      try {
        jpeg = await inTime(deps.fetchImage(imageUrl))
      } catch (err) {
        if (err instanceof ImportTimeoutError) throw err
        warnings.push(`The photo could not be downloaded: ${reasonFor(err)}`)
      }
    } else warnings.push('The video has no usable photo')

    // Look again: this may have taken minutes, and the stored copy is about to be written back
    const now = await inTime(paprikaStep('Could not check Paprika', paprika.findRecipe(uid)))
    if (now.state === 'trashed') return { ...result, status: 'previously_trashed', paprika: { ...result.paprika!, before: 'trashed' } }
    const unchanged = now.state === 'found' && stored.state === 'found' ? now.recipe.hash === stored.recipe.hash : now.state === stored.state
    if (!unchanged) throw new PaprikaImportError('The recipe changed in Paprika during the import. Nothing was saved')

    const content = buildContent(uid, video, found, tips, imageUrl, labelUids)
    const payload = now.state === 'found' ? updateRecipePayload(now.recipe, content) : buildRecipePayload(content)

    if (Date.now() - startedAt >= WRITE_BY_MS) throw new ImportTimeoutError()
    const sent = await save(paprika, payload, jpeg, warnings, startedAt + RETRY_BY_MS)
    const check = await isStored(paprika, sent)
    const verified = check?.same ?? false
    if (!verified) warnings.push(check ? 'The recipe in Paprika differs from what was sent' : 'The saved recipe could not be read back')
    if (check && sent.photo && !(check.stored as { photo_url?: unknown }).photo_url) {
      warnings.push('Paprika did not confirm the photo. Check that it shows in the app')
    }
    await paprika.notifyDevices().catch(() => {
      warnings.push('Paprika was not told to sync. The recipe appears at the next sync')
    })

    const reasons = verified
      ? found.reviewReasons
      : [...found.reviewReasons, 'The saved recipe could not be confirmed. Check that it looks right in Paprika.']
    return {
      ...result,
      ...review(reasons),
      status: stored.state === 'found' ? 'updated' : 'imported',
      paprika: { ...result.paprika!, name, photo: Boolean(sent.photo), verified },
    }
  } finally {
    clearTimeout(timer)
  }
}
