import { BlockList, isIP, SocketAddress } from 'node:net';

function canonical(address: string | undefined) {
  if (!address) return;
  const version = isIP(address);
  if (!version) return;
  const normalized = new SocketAddress({ address, family: version === 4 ? 'ipv4' : 'ipv6' })
    .address;
  return normalized.startsWith('::ffff:') && isIP(normalized.slice(7)) === 4
    ? normalized.slice(7)
    : normalized;
}

export function trustedProxyAddresses(value?: string) {
  const trusted = new BlockList();
  if (!value?.trim()) return trusted;
  for (const entry of value.split(',')) {
    const address = canonical(entry.trim());
    if (!address) throw new Error('TRUSTED_PROXY_IPS requires comma-separated IP addresses');
    trusted.addAddress(address, isIP(address) === 4 ? 'ipv4' : 'ipv6');
  }
  return trusted;
}

export function clientAddress(
  trusted: BlockList,
  peer: string | undefined,
  realIp: string | string[] | undefined,
) {
  const address = canonical(peer);
  if (!address || typeof realIp !== 'string') return address;
  if (!trusted.check(address, isIP(address) === 4 ? 'ipv4' : 'ipv6')) return address;
  return canonical(realIp.trim()) ?? address;
}

export function resolveOriginPath(rawUrl: string | undefined, baseOrigin: string): string | null {
  const target = rawUrl ?? '/';
  if (!target.startsWith('/') || target.startsWith('//')) return null;
  try {
    return new URL(target, baseOrigin).pathname;
  } catch {
    return null;
  }
}
