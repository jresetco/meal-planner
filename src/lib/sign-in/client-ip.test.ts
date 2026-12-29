import { describe, expect, it } from 'vitest'
import { clientIp } from './client-ip'

const ipOf = (headers: Record<string, string>) => clientIp(new Headers(headers))

describe('clientIp', () => {
  it('takes what the proxy reports', () => {
    expect(ipOf({ 'x-real-ip': '203.0.113.7' })).toBe('203.0.113.7')
    expect(ipOf({ 'x-real-ip': '203.0.113.7', 'x-forwarded-for': '198.51.100.1' })).toBe('203.0.113.7')
  })

  it('takes only the last forwarded address, as a client can send the others', () => {
    expect(ipOf({ 'x-forwarded-for': '198.51.100.1, 203.0.113.9' })).toBe('203.0.113.9')
  })

  it.each([
    '127.0.0.1', '10.0.0.4', '172.16.9.9', '192.168.1.5', '100.64.0.3', '169.254.1.1', '0.0.0.0',
    '::1', '::', 'fd12::7', 'fe80::1', '::ffff:10.0.0.4', 'unknown', '203.0.113.7:4711', '',
  ])('does not take "%s" for a visitor', ip => {
    expect(ipOf({ 'x-real-ip': ip })).toBeNull()
    expect(ipOf({ 'x-forwarded-for': `203.0.113.7, ${ip}` })).toBeNull()
  })

  it('knows no IP without the headers', () => {
    expect(ipOf({})).toBeNull()
  })

  it('counts an IPv6 network as one, since one visitor has all its addresses', () => {
    const network = ipOf({ 'x-real-ip': '2001:db8:0:7::1' })
    expect(network).not.toBeNull()
    expect(ipOf({ 'x-real-ip': '2001:0DB8:0000:0007:aaaa:bbbb:cccc:dddd' })).toBe(network)
    expect(ipOf({ 'x-real-ip': '2001:db8:0:8::1' })).not.toBe(network)
    expect(ipOf({ 'x-real-ip': '::ffff:203.0.113.7' })).toBe('203.0.113.7')
  })
})
