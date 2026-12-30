const IPV4_REGEX = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function parseIpv4Octets(ip) {
  const match = IPV4_REGEX.exec(ip);
  if (!match) return null;
  const octets = match.slice(1).map((n) => Number.parseInt(n, 10));
  if (octets.some((o) => o < 0 || o > 255)) return null;
  return octets;
}

function expandIpv6(ip) {
  if (!ip.includes(':')) return null;

  // Handle embedded IPv4 at the end (e.g. ::ffff:192.0.2.128)
  let work = ip;
  const lastColon = work.lastIndexOf(':');
  const tail = work.slice(lastColon + 1);
  if (tail.includes('.')) {
    const octets = parseIpv4Octets(tail);
    if (!octets) return null;
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    work = `${work.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const parts = work.split('::');
  if (parts.length > 2) return null;

  const left = parts[0] ? parts[0].split(':').filter(Boolean) : [];
  const right = parts.length === 2 && parts[1] ? parts[1].split(':').filter(Boolean) : [];

  let groups;
  if (parts.length === 2) {
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    groups = [...left, ...Array(missing).fill('0'), ...right];
  } else {
    if (left.length !== 8) return null;
    groups = left;
  }

  const hextets = [];
  for (const g of groups) {
    if (!/^[0-9a-fA-F]{1,4}$/.test(g)) return null;
    hextets.push(Number.parseInt(g, 16));
  }
  return hextets;
}

export function normalizeIp(ip) {
  if (!ip || typeof ip !== 'string') {
    return '127.0.0.1';
  }

  let s = ip.trim();

  // Strip surrounding brackets for IPv6 literals like [::1]
  if (s.startsWith('[') && s.endsWith(']')) {
    s = s.slice(1, -1).trim();
  }

  // Strip IPv6 zone identifier (e.g. fe80::1%eth0)
  const zoneIdx = s.indexOf('%');
  if (zoneIdx !== -1) {
    s = s.slice(0, zoneIdx);
  }

  const lower = s.toLowerCase();

  // Strip IPv4-mapped IPv6 prefix ::ffff:
  if (lower.startsWith('::ffff:')) {
    const rest = s.slice(7);
    if (parseIpv4Octets(rest)) {
      s = rest;
    }
  } else if (lower.startsWith('0:0:0:0:0:ffff:')) {
    const rest = s.slice(15);
    if (parseIpv4Octets(rest)) {
      s = rest;
    }
  }

  // Check IPv4 loopback 127.0.0.0/8
  const v4 = parseIpv4Octets(s);
  if (v4) {
    if (v4[0] === 127) {
      return '127.0.0.1';
    }
    return v4.join('.');
  }

  // Check IPv6 loopback ::1 (and expanded form)
  const v6 = expandIpv6(s);
  if (v6) {
    const isLoopback =
      v6[0] === 0 &&
      v6[1] === 0 &&
      v6[2] === 0 &&
      v6[3] === 0 &&
      v6[4] === 0 &&
      v6[5] === 0 &&
      v6[6] === 0 &&
      v6[7] === 1;
    if (isLoopback) {
      return '127.0.0.1';
    }
    return s.toLowerCase();
  }

  return s.toLowerCase() || '127.0.0.1';
}

export function getClientIp(req, trustProxy = false) {
  let raw = '';
  if (trustProxy && req?.headers?.['x-forwarded-for']) {
    const xff = req.headers['x-forwarded-for'];
    const headerStr = Array.isArray(xff) ? xff[0] : String(xff);
    raw = headerStr.split(',')[0].trim();
  }
  if (!raw) {
    raw = req?.socket?.remoteAddress || req?.connection?.remoteAddress || '127.0.0.1';
  }
  return normalizeIp(raw);
}

export function isPrivateOrLoopback(ip) {
  const normalized = normalizeIp(ip);

  const v4 = parseIpv4Octets(normalized);
  if (v4) {
    const [a, b] = v4;
    if (a === 127) return true; // 127.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
    return false;
  }

  const v6 = expandIpv6(normalized);
  if (v6) {
    const first = v6[0];
    // fc00::/7 (Unique Local Address)
    if ((first & 0xfe00) === 0xfc00) return true;
    // fe80::/10 (Link-local)
    if ((first & 0xffc0) === 0xfe80) return true;
    // ::1 (already mapped to 127.0.0.1 above, kept for completeness)
    if (
      v6[0] === 0 &&
      v6[1] === 0 &&
      v6[2] === 0 &&
      v6[3] === 0 &&
      v6[4] === 0 &&
      v6[5] === 0 &&
      v6[6] === 0 &&
      v6[7] === 1
    ) {
      return true;
    }
    return false;
  }

  return false;
}

export function ipGroupKey(ip) {
  const normalized = normalizeIp(ip);
  if (isPrivateOrLoopback(normalized)) {
    return 'LAN-private';
  }

  const v6 = expandIpv6(normalized);
  if (v6) {
    const prefix = v6
      .slice(0, 4)
      .map((h) => h.toString(16).padStart(4, '0'))
      .join(':');
    return `${prefix}::/64`;
  }

  return normalized;
}
