import { BlockList, isIP } from 'node:net'

/** Addresses no visitor from the internet has: seeing one means the proxy's or this machine's own. */
const NOT_A_VISITOR = new BlockList()
for (const [network, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.168.0.0', 16],
] as const) NOT_A_VISITOR.addSubnet(network, prefix, 'ipv4')
for (const [network, prefix] of [['::', 127], ['fc00::', 7], ['fe80::', 10]] as const) {
  NOT_A_VISITOR.addSubnet(network, prefix, 'ipv6')
}

/** The first four groups: one visitor usually has all the addresses of such a network. */
function ipv6Network(ip: string): string {
  const [head, tail] = ip.split('::').map(part => (part ? part.split(':') : []))
  const groups = tail ? [...head, ...Array<string>(8 - head.length - tail.length).fill('0'), ...tail] : head
  return groups.slice(0, 4).map(group => parseInt(group, 16).toString(16)).join(':') + '::/64'
}

function visitorIp(value: string | undefined | null): string | null {
  // An IPv4 address may come in its IPv6 form.
  const ip = value?.trim().replace(/^::ffff:(?=\d+\.)/i, '') ?? ''
  const version = isIP(ip)
  if (version === 0 || NOT_A_VISITOR.check(ip, version === 4 ? 'ipv4' : 'ipv6')) return null
  return version === 4 ? ip : ipv6Network(ip)
}

/**
 * The visitor's IP as the hosting proxy reports it, or null when it isn't known.
 * In `x-forwarded-for` only the last entry comes from the proxy. Where no proxy
 * sets these headers, a client can make them up: nothing may rely on them alone.
 */
export function clientIp(headers: Headers): string | null {
  return visitorIp(headers.get('x-real-ip')) ?? visitorIp(headers.get('x-forwarded-for')?.split(',').at(-1))
}
