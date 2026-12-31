/**
 * Fetches untrusted URLs (found in video descriptions and comments) without
 * letting them reach anything but the public internet.
 */
import { lookup as dnsLookup, type LookupAddress } from 'node:dns'
import { request as httpRequest, type IncomingMessage } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { BlockList, isIP, type LookupFunction } from 'node:net'
import { createBrotliDecompress, createGunzip, createInflate, createInflateRaw } from 'node:zlib'
import type { Transform } from 'node:stream'

/** The URL or an address it resolves to is not allowed. */
export class UnsafeUrlError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'UnsafeUrlError'
  }
}

/** The URL was allowed but could not be fetched. */
export class FetchFailedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'FetchFailedError'
  }
}

const DEFAULT_MAX_BYTES = 5 * 1024 * 1024
const DEFAULT_TIMEOUT_MS = 15_000
const DEFAULT_MAX_REDIRECTS = 5

const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

const blockedV4 = new BlockList()
for (const [network, prefix] of [
  ['0.0.0.0', 8], // unspecified / "this network"
  ['10.0.0.0', 8],
  ['100.64.0.0', 10], // CGNAT (includes Alibaba metadata 100.100.100.200)
  ['127.0.0.0', 8],
  ['169.254.0.0', 16], // link-local, cloud metadata
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24], // 6to4 relay
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved and broadcast
] as const) {
  blockedV4.addSubnet(network, prefix, 'ipv4')
}
blockedV4.addAddress('168.63.129.16', 'ipv4') // Azure platform endpoint

// IPv6 is allow-listed: only global unicast, minus its special-purpose ranges.
// Everything else (loopback, unspecified, ULA, link-local, multicast,
// IPv4-mapped, NAT64) falls outside 2000::/3.
const globalV6 = new BlockList()
globalV6.addSubnet('2000::', 3, 'ipv6')

const blockedV6 = new BlockList()
for (const [network, prefix] of [
  ['2001::', 23], // IETF protocol assignments, includes Teredo
  ['2001:db8::', 32],
  ['2002::', 16], // 6to4
  ['3ffe::', 16],
  ['3fff::', 20],
] as const) {
  blockedV6.addSubnet(network, prefix, 'ipv6')
}

/** True only for an IP literal that is a normal public internet address. */
export function isPublicAddress(ip: string): boolean {
  if (ip.includes('%')) return false // zone ids only make sense locally
  const family = isIP(ip)
  if (family === 4) return !blockedV4.check(ip, 'ipv4')
  if (family === 6) return globalV6.check(ip, 'ipv6') && !blockedV6.check(ip, 'ipv6')
  return false
}

/**
 * DNS lookup handed to the socket, so the address that was validated is the
 * one connected to. Every resolved address must be public.
 */
const publicLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { all: true }, (err, addresses: LookupAddress[]) => {
    if (err) return callback(new FetchFailedError(`Could not resolve ${hostname}`), '', 0)
    if (!addresses.length || !addresses.every((a) => isPublicAddress(a.address))) {
      return callback(new UnsafeUrlError(`${hostname} does not resolve to a public address`), '', 0)
    }
    const wanted = options.family === 4 || options.family === 6
      ? addresses.filter((a) => a.family === options.family)
      : addresses
    if (!wanted.length) return callback(new FetchFailedError(`Could not resolve ${hostname}`), '', 0)
    if (options.all) return callback(null, wanted)
    callback(null, wanted[0].address, wanted[0].family)
  })
}

function checkUrl(raw: string, base?: URL): URL {
  let url: URL
  try {
    url = new URL(raw, base)
  } catch {
    throw new UnsafeUrlError('Not a valid URL')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new UnsafeUrlError('Only http and https URLs are allowed')
  if (url.username || url.password) throw new UnsafeUrlError('URLs with credentials are not allowed')
  if (url.port) throw new UnsafeUrlError('Only default ports are allowed')
  // lookup is not called for IP literals, so they are checked here
  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (isIP(host) && !isPublicAddress(host)) throw new UnsafeUrlError(`${host} is not a public address`)
  return url
}

type Hop =
  | { redirect: string }
  | { redirect?: undefined; status: number; contentType: string; body: Buffer }

function decoderFor(encoding: string, firstByte: number): Transform | null {
  switch (encoding) {
    case '':
    case 'identity':
      return null
    case 'gzip':
    case 'x-gzip':
      return createGunzip()
    case 'br':
      return createBrotliDecompress()
    case 'deflate':
      // Servers send both zlib-wrapped and raw deflate under this name
      return (firstByte & 0x0f) === 8 ? createInflate() : createInflateRaw()
    default:
      throw new FetchFailedError('Unsupported content encoding')
  }
}

function decodeText(body: Buffer, contentType: string): string {
  const charset = /charset\s*=\s*"?([\w.:-]+)/i.exec(contentType)?.[1]
  try {
    return new TextDecoder(charset ?? 'utf-8').decode(body)
  } catch {
    return new TextDecoder().decode(body)
  }
}

function readBody(res: IncomingMessage, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const encoding = (res.headers['content-encoding'] ?? '').trim().toLowerCase()
    const chunks: Buffer[] = []
    let received = 0
    let decoded = 0
    let decoder: Transform | null | undefined
    let failed = false

    const fail = (message: string) => {
      if (failed) return
      failed = true
      decoder?.destroy()
      res.destroy()
      reject(new FetchFailedError(message))
    }
    const collect = (chunk: Buffer) => {
      if (failed) return
      decoded += chunk.length
      if (decoded > maxBytes) return fail('Response is too large')
      chunks.push(chunk)
    }
    const done = () => {
      if (!failed) resolve(Buffer.concat(chunks))
    }

    res.on('data', (chunk: Buffer) => {
      if (failed) return
      received += chunk.length
      if (received > maxBytes) return fail('Response is too large')
      if (decoder === undefined) {
        try {
          decoder = decoderFor(encoding, chunk[0])
        } catch {
          return fail('Unsupported content encoding')
        }
        decoder?.on('data', collect).on('end', done).on('error', () => fail('Could not decompress response'))
      }
      if (decoder) decoder.write(chunk)
      else collect(chunk)
    })
    res.on('end', () => {
      if (decoder) decoder.end()
      else done()
    })
    res.on('error', () => fail('Connection failed while reading'))
    res.on('aborted', () => fail('Connection closed early'))
  })
}

function fetchHop(url: URL, maxBytes: number, signal: AbortSignal): Promise<Hop> {
  return new Promise((resolve, reject) => {
    const timedOut = () => new FetchFailedError('Timed out')
    if (signal.aborted) return reject(timedOut())

    const send = url.protocol === 'https:' ? httpsRequest : httpRequest
    const req = send(url, {
      method: 'GET',
      agent: false, // never reuse a socket that skipped this lookup
      lookup: publicLookup,
      headers: {
        'user-agent': USER_AGENT,
        accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'accept-language': 'en-US,en;q=0.9',
        'accept-encoding': 'gzip, deflate, br',
      },
    })

    const onAbort = () => settle(() => reject(timedOut()))
    const settle = (finish: () => void) => {
      signal.removeEventListener('abort', onAbort)
      finish()
      req.destroy()
    }
    signal.addEventListener('abort', onAbort)

    req.on('error', (err) => {
      const typed = err instanceof UnsafeUrlError || err instanceof FetchFailedError
      settle(() => reject(typed ? err : new FetchFailedError('Request failed')))
    })
    req.on('response', (res) => {
      const status = res.statusCode ?? 0
      const location = res.headers.location
      if ([301, 302, 303, 307, 308].includes(status) && location) {
        return settle(() => resolve({ redirect: location }))
      }
      const contentType = res.headers['content-type'] ?? ''
      readBody(res, maxBytes).then(
        (body) => settle(() => resolve({ status, contentType, body })),
        (err) => settle(() => reject(err)),
      )
    })
    req.end()
  })
}

interface FetchLimits {
  maxBytes?: number
  timeoutMs?: number
  maxRedirects?: number
}

export async function safeFetchBytes(
  url: string,
  opts: FetchLimits = {},
): Promise<{ url: string; status: number; contentType: string; body: Buffer }> {
  const { maxBytes = DEFAULT_MAX_BYTES, timeoutMs = DEFAULT_TIMEOUT_MS, maxRedirects = DEFAULT_MAX_REDIRECTS } = opts
  const deadline = new AbortController()
  const timer = setTimeout(() => deadline.abort(), timeoutMs)
  try {
    let current = checkUrl(url)
    for (let redirects = 0; ; redirects++) {
      const hop = await fetchHop(current, maxBytes, deadline.signal)
      if (hop.redirect === undefined) return { url: current.href, ...hop }
      if (redirects >= maxRedirects) throw new FetchFailedError('Too many redirects')
      current = checkUrl(hop.redirect, current)
    }
  } finally {
    clearTimeout(timer)
  }
}

export async function safeFetchText(
  url: string,
  opts: FetchLimits = {},
): Promise<{ url: string; status: number; contentType: string; body: string }> {
  const { body, ...rest } = await safeFetchBytes(url, opts)
  return { ...rest, body: decodeText(body, rest.contentType) }
}
