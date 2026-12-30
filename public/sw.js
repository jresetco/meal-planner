/**
 * Opens the active trip's list without a connection.
 *
 * It keeps one page, the list, with the code and styles that page needs, and
 * uses it only when the server can't be reached. While there is a connection
 * every page comes from the server, so a new version of the app is never held
 * back. Answers of the API and other pages are not kept. The trip itself and
 * the unsent changes are kept by the page (src/components/trips/data/offline).
 *
 * How to switch it off: src/components/trips/README.md.
 */
const PREFIX = 'meal-planner-'
const CACHE = `${PREFIX}list-1`

/** A phone in a store can wait forever for an answer. */
const PATIENCE_MS = 4000
/** Once that long was waited, the next page opened right after isn't waited for again. */
const SHORT_PATIENCE_MS = 500
const GAVE_UP_MS = 6000

const LIST = /^\/trips\/(?!(?:new|active)$)[\w-]+$/
/** Leads to the list of the active trip. */
const ACTIVE = '/trips/active'
const ASSETS = '/_next/static/'

let gaveUpAt = -Infinity
/** Goes up when everything kept is dropped, so that nothing begun before is kept after. */
let round = 0

self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys()
    await Promise.all(names.filter(name => name.startsWith(PREFIX) && name !== CACHE).map(name => caches.delete(name)))
    await self.clients.claim()
  })())
})

self.addEventListener('message', event => {
  const { type, path } = event.data ?? {}
  if (type === 'keep-list') event.waitUntil(keepList(path).catch(() => undefined))
  if (type === 'forget-list') event.waitUntil(forgetList())
})

self.addEventListener('fetch', event => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return

  if (url.pathname.startsWith(ASSETS)) return event.respondWith(getAsset(request))
  if (request.mode === 'navigate') {
    // Signing in always needs the server, and what the API answers is not a page.
    if (url.pathname.startsWith('/auth/') || url.pathname.startsWith('/api/')) return
    return event.respondWith(getPage(event, url))
  }
  // Next.js loads the data of the next page this way. When that fails it opens
  // the page itself, which then comes from here. So it only must not hang.
  const isNextPage = request.headers.get('RSC') === '1' && !request.headers.has('Next-Router-Prefetch') &&
    !request.headers.has('Next-Router-Segment-Prefetch')
  if (isNextPage && (LIST.test(url.pathname) || url.pathname === ACTIVE)) event.respondWith(getData(request, url))
})

/** The kept page and its path, or null. */
async function findKept() {
  try {
    const cache = await caches.open(CACHE)
    const request = (await cache.keys()).find(({ url }) => LIST.test(new URL(url).pathname))
    const response = request && (await cache.match(request))
    return response ? { path: new URL(request.url).pathname, response } : null
  } catch {
    return null
  }
}

/** The names of these files change with what is in them, so a kept one is never out of date. */
async function getAsset(request) {
  const kept = await caches.open(CACHE).then(cache => cache.match(request.url)).catch(() => undefined)
  return kept ?? fetch(request)
}

async function getPage(event, url) {
  const kept = await findKept()
  const isKept = kept?.path === url.pathname
  const canHelp = kept !== null && (isKept || url.pathname === ACTIVE)
  const answer = fetch(event.request)
  try {
    const response = await (canHelp ? inTime(answer) : answer)
    // A redirect, such as the one to signing in, is an answer like any other.
    if (response.status < 500 || !canHelp) return response
  } catch {
    // No connection.
  }
  if (!canHelp) return offlinePage(kept)
  if (!isKept) return Response.redirect(kept.path)
  const shown = kept.response.clone()
  event.waitUntil(answer.then(late => takeOver(event, kept.path, shown, late)).catch(() => undefined))
  return kept.response
}

async function getData(request, url) {
  const kept = await findKept()
  const answer = fetch(request)
  if (!kept || (kept.path !== url.pathname && url.pathname !== ACTIVE)) return answer
  try {
    return await inTime(answer)
  } catch {
    return Response.error()
  }
}

/** The answer, unless it takes too long. */
async function inTime(answer) {
  const patience = Date.now() < gaveUpAt + GAVE_UP_MS ? SHORT_PATIENCE_MS : PATIENCE_MS
  try {
    const response = await Promise.race([
      answer,
      new Promise((_, reject) => setTimeout(() => reject(new Error('No answer')), patience)),
    ])
    gaveUpAt = -Infinity
    return response
  } catch (error) {
    gaveUpAt = Date.now()
    throw error
  }
}

/**
 * The page came after all, once the kept one was shown. If the app has a newer version, the page is told.
 * What is kept by now can't tell that: the page that was shown has it renewed as well.
 */
async function takeOver(event, path, shown, response) {
  if (!isPage(response)) return
  const before = findFiles(await shown.text())
  const after = findFiles(await response.clone().text())
  if (before.join() === after.join()) return
  await keepList(path, response)
  const client = await self.clients.get(event.resultingClientId)
  client?.postMessage({ type: 'new-version' })
}

const isPage = response =>
  response.ok && !response.redirected && response.type === 'basic' &&
  (response.headers.get('Content-Type') ?? '').startsWith('text/html')

/** The addresses of the scripts and styles that a page names, in its tags and in its data. */
function findFiles(html) {
  const names = html.match(/static\/(?:chunks|css|media)\/[\w\-./%()[\]@~]+\.(?:js|css|woff2)/g) ?? []
  return [...new Set(names)].sort().map(name => `/_next/${name}`)
}

/** Fetch the list's page with all it needs, and keep it in place of the one before. All or nothing. */
async function keepList(path, given) {
  if (!LIST.test(path)) return
  const mine = round
  const page = given ?? (await fetch(path, { cache: 'no-store' }))
  // When signed out this is the sign-in page, and in a store it can be that of the wifi.
  if (!isPage(page)) return

  const cache = await caches.open(CACHE)
  const load = async file => {
    const response = (await cache.match(file)) ?? (await fetch(file))
    if (!response.ok) throw new Error(`${file} could not be loaded`)
    return [file, response]
  }
  const loaded = await Promise.all(findFiles(await page.clone().text()).map(load))
  // The fonts are named by the styles only. Without one the page is still usable.
  const styles = loaded.filter(([file]) => file.endsWith('.css'))
  const names = await Promise.all(styles.map(async ([, response]) => findFonts(await response.clone().text())))
  const fonts = await Promise.all([...new Set(names.flat())].map(file => load(file).catch(() => null)))
  const files = new Map([...loaded, ...fonts.filter(entry => entry !== null)])

  if (mine !== round) return
  for (const [file, response] of files) await cache.put(file, response)
  await cache.put(path, page)
  const wanted = new Set([path, ...files.keys()].map(name => new URL(name, self.location.origin).href))
  for (const request of await cache.keys()) if (!wanted.has(request.url)) await cache.delete(request)
  if (mine !== round) await caches.delete(CACHE)
}

const findFonts = css => [...css.matchAll(/url\([^)]*?(static\/media\/[^)"']+\.woff2)/g)].map(([, name]) => `/_next/${name}`)

async function forgetList() {
  round++
  await caches.delete(CACHE)
}

/** In place of the browser's own error page: every other page needs a connection. */
function offlinePage(kept) {
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Offline - Meal Planner</title>
<style>
body { margin: 0; padding: 4rem 1.5rem; font: 16px/1.5 system-ui, sans-serif; color: #111827; background: #f9fafb; text-align: center }
h1 { margin: 0 0 .5rem; font-size: 1.25rem }
p { margin: 0 0 1.5rem; color: #4b5563 }
a { display: block; box-sizing: border-box; max-width: 20rem; min-height: 48px; margin: .75rem auto; padding: 11px 1rem; border: 1px solid #d1d5db; border-radius: 8px; background: #fff; color: inherit; font-weight: 600; text-decoration: none }
a.main { border-color: #166534; background: #166534; color: #fff }
a:focus-visible { outline: 2px solid #166534; outline-offset: 2px }
</style>
</head>
<body>
<h1>Offline</h1>
<p>This page needs a connection.</p>
${kept ? `<a class="main" href="${kept.path}">Open the shopping list</a>` : ''}
<a href="">Try again</a>
</body>
</html>`
  return new Response(html, {
    status: 503,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}
