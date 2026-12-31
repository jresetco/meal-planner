/**
 * Connects the importer to the real services. Server settings, all optional except the first,
 * which the route checks: IMPORT_API_KEY, YOUTUBE_API_KEY (more comments), GEMINI_API_KEY
 * (watching videos with no written recipe), GEMINI_MODEL.
 */
import { DEFAULT_HOUSEHOLD_ID } from '@/lib/auth'
import { decrypt, isEncrypted } from '@/lib/crypto'
import prisma from '@/lib/db'
import { createPaprikaClient } from '@/lib/paprika/client'
import { chooseFrame, commentTips, recipeFromText, recipeFromVideo } from './ai'
import { ImportSetupError, type ImportDeps } from './import-video'
import { fetchRecipePage } from './recipe-page'
import { FetchFailedError, safeFetchBytes } from './safe-fetch'
import { fetchVideoInfo } from './youtube'

const MAX_IMAGE_BYTES = 3 * 1024 * 1024

function checkJpeg(bytes: Uint8Array): Uint8Array {
  if (bytes.length > MAX_IMAGE_BYTES) throw new FetchFailedError('The image is too large')
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) throw new FetchFailedError('The image is not a JPEG')
  return bytes
}

/** Downloads the photo of a recipe page. The address comes from a stranger's page. */
export async function fetchPagePhoto(url: string): Promise<Uint8Array> {
  const { status, body } = await safeFetchBytes(url, { maxBytes: MAX_IMAGE_BYTES, timeoutMs: 15_000 })
  if (status !== 200) throw new FetchFailedError(`The image returned HTTP ${status}`)
  return checkJpeg(new Uint8Array(body))
}

/** Downloads a still. Only YouTube's image host is allowed. */
export async function fetchStill(url: string, fetchImpl: typeof fetch = fetch): Promise<Uint8Array> {
  const { protocol, host } = new URL(url)
  if (protocol !== 'https:' || host !== 'i.ytimg.com') throw new FetchFailedError('Not a YouTube image')
  const res = await fetchImpl(url, { redirect: 'error', signal: AbortSignal.timeout(15_000) })
  if (!res.ok) throw new FetchFailedError(`YouTube returned HTTP ${res.status}`)
  if (Number(res.headers.get('content-length')) > MAX_IMAGE_BYTES) throw new FetchFailedError('The image is too large')
  return checkJpeg(new Uint8Array(await res.arrayBuffer()))
}

export async function connectPaprika() {
  // This route has no session. The app has one household, and only its login may be used.
  const settings = await prisma.mealSettings.findUnique({
    where: { householdId: DEFAULT_HOUSEHOLD_ID },
    select: { paprikaEmail: true, paprikaPassword: true },
  })
  if (!settings?.paprikaEmail || !settings.paprikaPassword) {
    throw new ImportSetupError('Paprika login is not set in the app settings')
  }
  const password = isEncrypted(settings.paprikaPassword) ? decrypt(settings.paprikaPassword) : settings.paprikaPassword
  return createPaprikaClient(settings.paprikaEmail, password)
}

export function defaultDeps(env: NodeJS.ProcessEnv = process.env): ImportDeps {
  const hasAi = Boolean(env.AI_PROVIDER === 'anthropic' ? env.ANTHROPIC_API_KEY : env.OPENAI_API_KEY)
  const geminiKey = env.GEMINI_API_KEY
  return {
    fetchVideo: (videoId) => fetchVideoInfo(videoId, { apiKey: env.YOUTUBE_API_KEY || undefined }),
    fetchPage: fetchRecipePage,
    ai: hasAi ? { recipeFromText, commentTips, chooseFrame } : null,
    recipeFromVideo: geminiKey
      ? (video) => recipeFromVideo(video, { apiKey: geminiKey, model: env.GEMINI_MODEL || undefined })
      : null,
    fetchImage: (url) => fetchStill(url),
    fetchPagePhoto,
    connectPaprika,
  }
}
