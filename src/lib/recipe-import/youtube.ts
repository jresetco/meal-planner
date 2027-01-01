/** Reads a YouTube video's title, description, comments and still frames. */
import { FetchFailedError } from './safe-fetch'
import type { VideoComment, VideoInfo } from './types'

/** The video does not exist or is private. */
export class VideoUnavailableError extends Error {
  constructor(message = 'This video does not exist or is private') {
    super(message)
    this.name = 'VideoUnavailableError'
  }
}

const TIMEOUT_MS = 15_000
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/
const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
])
const SHORT_HOSTS = new Set(['youtu.be', 'www.youtu.be'])
// Labels cannot contain dots, so this cannot backtrack catastrophically
const BARE_DOMAIN_WITH_PATH = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){1,10}[a-z]{2,24}\/./i
const MAX_TOKEN = 2048

// ---------------------------------------------------------------- URLs in text

function count(text: string, char: string): number {
  return text.split(char).length - 1
}

function trimEnd(token: string): string {
  let end = token.length
  let spareClose = count(token, ')') - count(token, '(')
  while (end > 0) {
    const char = token[end - 1]
    if ('.,;:!?\'*~…”’'.includes(char)) end--
    else if (char === ')' && spareClose > 0) {
      end--
      spareClose--
    } else break
  }
  return token.slice(0, end)
}

/** Splits text (including markdown) into pieces that might be URLs. */
function urlTokens(text: string): string[] {
  const tokens: string[] = []
  for (const raw of text.replaceAll('](', '] (').split(/[\s<>"`|[\]{}]+/)) {
    if (!raw || raw.length > MAX_TOKEN) continue
    const wrapper = /^[^A-Za-z0-9]*/.exec(raw)![0]
    let token = raw.slice(wrapper.length)
    // Drop a label glued to the front, e.g. "Recipe:https://..."
    const scheme = token.search(/https?:\/\//i)
    if (scheme > 0 && !token.slice(0, scheme).includes('/')) token = token.slice(scheme)
    token = trimEnd(token)
    if (wrapper.includes('_')) token = token.replace(/_$/, '')
    if (token) tokens.push(token)
  }
  return tokens
}

function toUrl(token: string): URL | null {
  const hasScheme = /^https?:\/\//i.test(token)
  if (!hasScheme && token.includes('://')) return null
  try {
    return new URL(hasScheme ? token : `https://${token}`)
  } catch {
    return null
  }
}

function idFromUrl(url: URL): string | null {
  const host = url.hostname.toLowerCase()
  const parts = url.pathname.split('/').filter(Boolean)
  let id: string | null | undefined
  if (SHORT_HOSTS.has(host)) id = parts[0]
  else if (YOUTUBE_HOSTS.has(host)) {
    if (parts[0] === 'watch') id = url.searchParams.get('v')
    else if (['shorts', 'embed', 'live', 'v'].includes(parts[0])) id = parts[1]
  }
  return id && VIDEO_ID.test(id) ? id : null
}

/** Finds the different YouTube video ids in a text. */
export function parseVideoIds(input: string): string[] {
  const urls = urlTokens(input).map(toUrl)
  return [...new Set(urls.flatMap((url) => (url && idFromUrl(url)) ?? []))]
}

/** Finds the first YouTube video id in a URL or in text containing one. */
export const parseVideoId = (input: string): string | null => parseVideoIds(input)[0] ?? null

/** The destination of a youtube.com/redirect?q=... link, or null. */
function redirectTarget(url: URL): string | null {
  if (!YOUTUBE_HOSTS.has(url.hostname.toLowerCase()) || url.pathname !== '/redirect') return null
  const target = url.searchParams.get('q')
  return target && /^https?:\/\//i.test(target) && toUrl(target) ? target : null
}

export function extractLinks(text: string): string[] {
  const links = new Map<string, string>()
  for (const token of urlTokens(text)) {
    const hasScheme = /^https?:\/\//i.test(token)
    if (!hasScheme && !BARE_DOMAIN_WITH_PATH.test(token)) continue
    const url = toUrl(token)
    if (!url || !url.hostname.includes('.')) continue
    const link = redirectTarget(url) ?? (hasScheme ? token : `https://${token}`)
    const key = new URL(link).href
    if (!links.has(key)) links.set(key, link)
  }
  return [...links.values()]
}

// ---------------------------------------------------------------- JSON helpers

type Json = Record<string, unknown>

function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function get(value: unknown, ...path: (string | number)[]): unknown {
  let current = value
  for (const key of path) {
    if (typeof current !== 'object' || current === null) return undefined
    current = (current as Record<string | number, unknown>)[key]
  }
  return current
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

/** Every value stored under `key`, anywhere in the tree, in document order. */
function findAll(tree: unknown, key: string, out: unknown[] = []): unknown[] {
  if (Array.isArray(tree)) for (const item of tree) findAll(item, key, out)
  else if (isObject(tree)) {
    for (const [name, value] of Object.entries(tree)) {
      if (name === key) out.push(value)
      findAll(value, key, out)
    }
  }
  return out
}

function runsText(value: unknown): string {
  const runs = get(value, 'runs')
  return Array.isArray(runs) ? runs.map((run) => str(get(run, 'text'))).join('') : str(get(value, 'simpleText'))
}

/** Text with YouTube's shortened link labels replaced by the full targets. */
function expandLinks(value: unknown): string {
  let text = str(get(value, 'content'))
  const runs = get(value, 'commandRuns')
  if (!Array.isArray(runs)) return text

  const sorted = [...runs].sort((a, b) => Number(get(b, 'startIndex') ?? 0) - Number(get(a, 'startIndex') ?? 0))
  for (const run of sorted) {
    const start = Number(get(run, 'startIndex') ?? 0)
    const length = Number(get(run, 'length') ?? 0)
    const href = str(get(run, 'onTap', 'innertubeCommand', 'urlEndpoint', 'url'))
    const url = href ? toUrl(href) : null
    if (!url || !length) continue
    const target = redirectTarget(url) ?? (YOUTUBE_HOSTS.has(url.hostname.toLowerCase()) ? null : href)
    const label = text.slice(start, start + length)
    // Only swap labels that are themselves URLs, not names like "Instagram"
    if (!target || !(/^(https?:\/\/|www\.)/i.test(label) || BARE_DOMAIN_WITH_PATH.test(label))) continue
    text = text.slice(0, start) + target + text.slice(start + length)
  }
  return text
}

// ---------------------------------------------------------------- fetching

type Fetch = typeof fetch

/** JSON from a fixed Google endpoint. Errors carry no request details. */
async function fetchJson(fetchImpl: Fetch, url: string, init: RequestInit = {}): Promise<unknown> {
  const res = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new FetchFailedError(`YouTube returned HTTP ${res.status}`)
  return res.json()
}

function dataApi(fetchImpl: Fetch, apiKey: string, path: string): Promise<unknown> {
  return fetchJson(fetchImpl, `https://www.googleapis.com/youtube/v3/${path}`, {
    headers: { 'X-goog-api-key': apiKey },
    redirect: 'error', // the key header must not follow a redirect
  })
}

function innertubeNext(fetchImpl: Fetch, body: Json): Promise<unknown> {
  return fetchJson(fetchImpl, 'https://www.youtube.com/youtubei/v1/next?prettyPrint=false', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'accept-language': 'en-US' },
    body: JSON.stringify({
      context: { client: { clientName: 'WEB', clientVersion: '2.20260501.00.00', hl: 'en', gl: 'US' } },
      ...body,
    }),
  })
}

interface Metadata {
  title: string
  channel: string
  channelId: string | null
  description: string
}

async function apiMetadata(fetchImpl: Fetch, apiKey: string, videoId: string): Promise<Metadata> {
  const data = await dataApi(fetchImpl, apiKey, `videos?part=snippet&id=${videoId}`)
  const items = get(data, 'items')
  if (!Array.isArray(items)) throw new FetchFailedError('Unexpected YouTube API response')
  if (!items.length) throw new VideoUnavailableError()
  const snippet = get(items[0], 'snippet')
  return {
    title: str(get(snippet, 'title')),
    channel: str(get(snippet, 'channelTitle')),
    channelId: str(get(snippet, 'channelId')) || null,
    description: str(get(snippet, 'description')),
  }
}

type ApiComment = Omit<VideoComment, 'isCreator'> & { authorChannelId: string }

async function apiComments(fetchImpl: Fetch, apiKey: string, videoId: string): Promise<ApiComment[]> {
  const data = await dataApi(
    fetchImpl,
    apiKey,
    `commentThreads?part=snippet&videoId=${videoId}&order=relevance&maxResults=100&textFormat=plainText`,
  )
  const items = get(data, 'items')
  if (!Array.isArray(items)) throw new FetchFailedError('Unexpected YouTube API response')
  return items.map((item) => {
    const snippet = get(item, 'snippet', 'topLevelComment', 'snippet')
    return {
      text: str(get(snippet, 'textDisplay')),
      author: str(get(snippet, 'authorDisplayName')),
      authorChannelId: str(get(snippet, 'authorChannelId', 'value')),
      likes: Number(get(snippet, 'likeCount')) || 0,
    }
  })
}

/** Metadata from the watch page data, or null if it describes no video. */
function webMetadata(page: unknown): Metadata | null {
  const primary = findAll(page, 'videoPrimaryInfoRenderer')[0]
  if (!primary) return null
  const owner = findAll(page, 'videoOwnerRenderer')[0]
  const channelId =
    str(get(owner, 'navigationEndpoint', 'browseEndpoint', 'browseId')) ||
    str(get(owner, 'title', 'runs', 0, 'navigationEndpoint', 'browseEndpoint', 'browseId'))
  const body = findAll(page, 'expandableVideoDescriptionBodyRenderer')[0]
  const description =
    get(body, 'attributedDescriptionBodyText') ?? findAll(page, 'videoSecondaryInfoRenderer').map((v) => get(v, 'attributedDescription'))[0]
  return {
    title: runsText(get(primary, 'title')),
    channel: runsText(get(owner, 'title')),
    channelId: channelId || null,
    // YouTube shows this placeholder when the creator left the description empty
    description: expandLinks(description).replace(/^\s*No description has been added.*$/i, ''),
  }
}

async function oembedMetadata(fetchImpl: Fetch, videoId: string, pageWasRead: boolean): Promise<Metadata> {
  const target = encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)
  let res: Response
  try {
    res = await fetchImpl(`https://www.youtube.com/oembed?url=${target}&format=json`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    throw new FetchFailedError('Could not reach YouTube')
  }
  // 401/403 also means "embedding disabled", so it only counts if the page showed no video either
  if (res.status === 400 || res.status === 404 || (pageWasRead && (res.status === 401 || res.status === 403))) {
    throw new VideoUnavailableError()
  }
  if (!res.ok) throw new FetchFailedError(`YouTube returned HTTP ${res.status}`)
  const data: unknown = await res.json().catch(() => {
    throw new FetchFailedError('YouTube sent an unreadable answer')
  })
  return { title: str(get(data, 'title')), channel: str(get(data, 'author_name')), channelId: null, description: '' }
}

function parseLikes(value: unknown): number {
  const match = /^([\d.,]+)\s*([KMB])?/i.exec(str(value).trim())
  if (!match) return 0
  const scale = { K: 1e3, M: 1e6, B: 1e9 }[match[2]?.toUpperCase() as 'K' | 'M' | 'B'] ?? 1
  return Math.round(Number(match[1].replaceAll(',', '')) * scale) || 0
}

type CommentResult = Pick<VideoInfo, 'comments' | 'commentsSource'> & { warning?: string }

const NO_COMMENTS = 'Comments are turned off or could not be read'

async function webComments(fetchImpl: Fetch, page: unknown): Promise<CommentResult> {
  const none: CommentResult = { comments: [], commentsSource: 'none', warning: NO_COMMENTS }
  const token = findAll(page, 'itemSectionRenderer')
    .filter((section) => get(section, 'sectionIdentifier') === 'comment-item-section')
    .flatMap((section) => findAll(section, 'continuationCommand'))
    .map((command) => str(get(command, 'token')))
    .find(Boolean)
  if (!token) return none

  try {
    const data = await innertubeNext(fetchImpl, { continuation: token })
    const comments = findAll(data, 'commentEntityPayload').map((payload) => ({
      text: expandLinks(get(payload, 'properties', 'content')),
      author: str(get(payload, 'author', 'displayName')),
      isCreator: get(payload, 'author', 'isCreator') === true,
      likes: parseLikes(get(payload, 'toolbar', 'likeCountNotliked')),
    }))
    return comments.length ? { comments, commentsSource: 'web' } : none
  } catch {
    return none
  }
}

async function exists(fetchImpl: Fetch, url: string): Promise<boolean> {
  try {
    const res = await fetchImpl(url, { method: 'HEAD', signal: AbortSignal.timeout(TIMEOUT_MS) })
    return res.status === 200
  } catch {
    return false
  }
}

export async function fetchVideoInfo(
  videoId: string,
  opts: { apiKey?: string; fetchImpl?: typeof fetch } = {},
): Promise<VideoInfo> {
  if (!VIDEO_ID.test(videoId)) throw new VideoUnavailableError('Not a YouTube video id')
  const { apiKey, fetchImpl = fetch } = opts
  const warnings: string[] = []

  // The watch page data is shared by the metadata and comment fallbacks
  let pageRequest: Promise<unknown> | undefined
  const watchPage = () => (pageRequest ??= innertubeNext(fetchImpl, { videoId }).catch(() => null))

  let metadata: Metadata | null = null
  if (apiKey) {
    try {
      metadata = await apiMetadata(fetchImpl, apiKey, videoId)
    } catch (err) {
      if (err instanceof VideoUnavailableError) throw err
      warnings.push('The YouTube API could not read the video details; used the public page instead')
    }
  }
  if (!metadata) {
    const page = await watchPage()
    metadata = webMetadata(page)
    if (!metadata) {
      metadata = await oembedMetadata(fetchImpl, videoId, page !== null)
      warnings.push('The video description could not be read')
    }
  }

  let result: CommentResult | undefined
  if (apiKey) {
    try {
      const { channelId } = metadata
      const comments = (await apiComments(fetchImpl, apiKey, videoId)).map(({ authorChannelId, text, author, likes }) => ({
        text,
        author,
        likes,
        isCreator: Boolean(channelId) && authorChannelId === channelId,
      }))
      result = { comments, commentsSource: 'data-api' }
    } catch {
      warnings.push('The YouTube API could not read the comments; used the public page instead')
    }
  }
  result ??= await webComments(fetchImpl, await watchPage())
  if (result.warning) warnings.push(result.warning)

  const candidates = ['oardefault', 'oar1', 'oar2', 'oar3', 'maxresdefault', 'hqdefault'].map(
    (name) => `https://i.ytimg.com/vi/${videoId}/${name}.jpg`,
  )
  const found = await Promise.all(candidates.map((url) => exists(fetchImpl, url)))

  return {
    videoId,
    // Only Shorts have the vertical "oar" stills, and some lack oardefault
    url: found.slice(0, 4).some(Boolean) ? `https://www.youtube.com/shorts/${videoId}` : `https://www.youtube.com/watch?v=${videoId}`,
    ...metadata,
    comments: result.comments,
    commentsSource: result.commentsSource,
    frames: candidates.filter((_, i) => found[i]),
    warnings,
  }
}
