import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { brotliCompressSync, deflateRawSync, deflateSync, gzipSync } from 'node:zlib'
import type { LookupFunction } from 'node:net'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FetchFailedError, isPublicAddress, safeFetchBytes, safeFetchText, UnsafeUrlError } from './safe-fetch'

interface Reply {
  status?: number
  headers?: Record<string, string>
  body?: string | Buffer
  hang?: boolean
}

const net = vi.hoisted(() => ({
  dns: {} as Record<string, string[]>,
  replies: {} as Record<string, unknown>,
  requested: [] as string[],
  options: [] as Record<string, unknown>[],
}))

vi.mock('node:dns', () => {
  const lookup = (host: string, _opts: unknown, cb: (err: Error | null, addresses?: unknown) => void) => {
    const found = net.dns[host]
    if (!found) return cb(new Error('ENOTFOUND'))
    cb(null, found.map((address) => ({ address, family: address.includes(':') ? 6 : 4 })))
  }
  return { lookup, default: { lookup } }
})

/** Fake request that resolves through the supplied lookup, like a real socket. */
function fakeRequest(url: URL, options: { lookup: LookupFunction } & Record<string, unknown>) {
  net.options.push(options)
  const req = Object.assign(new EventEmitter(), {
    destroy: vi.fn(),
    end: () => {
      queueMicrotask(() => {
        const respond = () => {
          net.requested.push(url.href)
          const reply = (net.replies[url.href] ?? { status: 404 }) as Reply
          if (reply.hang) return
          const res = Object.assign(new PassThrough(), { statusCode: reply.status ?? 200, headers: reply.headers ?? {} })
          req.emit('response', res)
          res.end(reply.body ?? '')
        }
        if (/^[\d.]+$|^\[/.test(url.hostname)) return respond()
        options.lookup(url.hostname, { all: true }, (err) => (err ? req.emit('error', err) : respond()))
      })
    },
  })
  return req
}

vi.mock('node:http', () => ({ request: fakeRequest, default: { request: fakeRequest } }))
vi.mock('node:https', () => ({ request: fakeRequest, default: { request: fakeRequest } }))

beforeEach(() => {
  net.dns = { 'site.test': ['93.184.216.34'] }
  net.replies = {}
  net.requested = []
  net.options = []
})
afterEach(() => vi.restoreAllMocks())

describe('isPublicAddress', () => {
  it.each(['8.8.8.8', '93.184.216.34', '172.32.0.1', '100.128.0.1', '2606:4700:4700::1111', '2a00:1450:4001::8a'])(
    'allows %s',
    (ip) => expect(isPublicAddress(ip)).toBe(true),
  )

  it.each([
    '0.0.0.0', '10.1.2.3', '100.64.0.1', '100.100.100.200', '127.0.0.1', '127.255.0.9', '169.254.169.254', '172.16.0.1',
    '172.31.255.255', '192.168.1.1', '192.0.0.192', '198.18.0.1', '203.0.113.5', '224.0.0.1', '240.0.0.1',
    '255.255.255.255', '168.63.129.16',
    '::', '::1', 'fc00::1', 'fd00:ec2::254', 'fe80::1', 'fe80::1%en0', 'ff02::1', '::ffff:127.0.0.1', '::ffff:a9fe:a9fe',
    '::ffff:10.0.0.1', '::127.0.0.1', '64:ff9b::a9fe:a9fe', '64:ff9b:1::1', '2002:7f00:1::', '2001:0:4136:e378::1',
    '2001:db8::1', 'localhost', '', '999.1.1.1',
  ])('rejects %s', (ip) => expect(isPublicAddress(ip)).toBe(false))
})

describe('safeFetchText', () => {
  it.each([
    'ftp://site.test/x',
    'file:///etc/passwd',
    'http://user:pw@site.test/',
    'http://site.test:8080/',
    'http://127.0.0.1/',
    'http://2130706433/',
    'http://0x7f.1/',
    'http://[::1]/',
    'http://[::ffff:169.254.169.254]/',
    'not a url',
  ])('rejects %s without a request', async (url) => {
    await expect(safeFetchText(url)).rejects.toBeInstanceOf(UnsafeUrlError)
    expect(net.requested).toEqual([])
  })

  it('returns the body and sends browser headers through its own lookup', async () => {
    net.replies['https://site.test/a'] = { body: 'hello', headers: { 'content-type': 'text/html' } }
    await expect(safeFetchText('https://site.test/a')).resolves.toEqual({
      url: 'https://site.test/a',
      status: 200,
      contentType: 'text/html',
      body: 'hello',
    })
    expect(net.options[0]).toMatchObject({ agent: false, headers: { 'accept-language': expect.stringContaining('en-US') } })
  })

  it.each([[['10.0.0.5']], [['93.184.216.34', '127.0.0.1']], [['93.184.216.34', 'fd00::1']]])(
    'rejects a host resolving to %j',
    async (addresses) => {
      net.dns['bad.test'] = addresses
      await expect(safeFetchText('https://bad.test/')).rejects.toBeInstanceOf(UnsafeUrlError)
      expect(net.requested).toEqual([])
    },
  )

  it('reports DNS failures as fetch failures', async () => {
    await expect(safeFetchText('https://nowhere.test/')).rejects.toBeInstanceOf(FetchFailedError)
  })

  it('follows redirects and returns the final URL', async () => {
    net.replies['https://site.test/a'] = { status: 301, headers: { location: '/b' } }
    net.replies['https://site.test/b'] = { body: 'done' }
    await expect(safeFetchText('https://site.test/a')).resolves.toMatchObject({ url: 'https://site.test/b', body: 'done' })
  })

  it.each([
    'http://169.254.169.254/latest/meta-data/',
    'http://[fe80::1]/',
    'http://internal.test/',
    'file:///etc/passwd',
    'http://site.test:22/',
  ])('rejects a redirect to %s', async (location) => {
    net.dns['internal.test'] = ['192.168.0.10']
    net.replies['https://site.test/a'] = { status: 302, headers: { location } }
    await expect(safeFetchText('https://site.test/a')).rejects.toBeInstanceOf(UnsafeUrlError)
    expect(net.requested).toEqual(['https://site.test/a'])
  })

  it('returns bytes unchanged, under the same address rules', async () => {
    const bytes = Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x80])
    net.replies['https://site.test/a.jpg'] = { body: bytes }
    expect((await safeFetchBytes('https://site.test/a.jpg')).body.equals(bytes)).toBe(true)
    net.dns['internal.test'] = ['192.168.0.10']
    await expect(safeFetchBytes('https://internal.test/a.jpg')).rejects.toBeInstanceOf(UnsafeUrlError)
  })

  it('stops after maxRedirects', async () => {
    net.replies['https://site.test/loop'] = { status: 302, headers: { location: '/loop' } }
    await expect(safeFetchText('https://site.test/loop', { maxRedirects: 2 })).rejects.toThrow('Too many redirects')
    expect(net.requested).toHaveLength(3)
  })

  it.each([
    ['gzip', gzipSync('squeezed text')],
    ['br', brotliCompressSync('squeezed text')],
    ['deflate', deflateSync('squeezed text')],
    ['deflate', deflateRawSync('squeezed text')],
  ])('decodes %s', async (encoding, body) => {
    net.replies['https://site.test/z'] = { headers: { 'content-encoding': encoding }, body }
    await expect(safeFetchText('https://site.test/z')).resolves.toMatchObject({ body: 'squeezed text' })
  })

  it('caps the plain size', async () => {
    net.replies['https://site.test/big'] = { body: 'x'.repeat(200) }
    await expect(safeFetchText('https://site.test/big', { maxBytes: 100 })).rejects.toThrow('too large')
  })

  it('caps the decompressed size', async () => {
    net.replies['https://site.test/bomb'] = {
      headers: { 'content-encoding': 'gzip' },
      body: gzipSync('x'.repeat(100_000)),
    }
    await expect(safeFetchText('https://site.test/bomb', { maxBytes: 1000 })).rejects.toThrow('too large')
  })

  it('rejects corrupt compressed data', async () => {
    net.replies['https://site.test/bad'] = { headers: { 'content-encoding': 'gzip' }, body: 'not gzip' }
    await expect(safeFetchText('https://site.test/bad')).rejects.toBeInstanceOf(FetchFailedError)
  })

  it('gives up at the deadline', async () => {
    net.replies['https://site.test/slow'] = { hang: true }
    await expect(safeFetchText('https://site.test/slow', { timeoutMs: 20 })).rejects.toThrow('Timed out')
  })
})
