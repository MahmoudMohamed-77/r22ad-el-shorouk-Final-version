import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata.goog',
  '169.254.169.254',
]);

function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && parts[2] === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function isPrivateIPv6(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === '::1' || normalized === '::') return true;
  if (normalized.startsWith('::ffff:')) {
    const mappedV4 = normalized.slice(7);
    if (net.isIPv4(mappedV4)) {
      return isPrivateIPv4(mappedV4);
    }
  }
  // Unique local fc00::/7 (fc.. or fd..) and link-local fe80::/10 (fe8., fe9., fea., feb.)
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
  if (/^fe[89ab]/i.test(normalized)) return true;
  return false;
}

function isBlockedIp(ip: string): boolean {
  if (net.isIPv4(ip)) return isPrivateIPv4(ip);
  if (net.isIPv6(ip)) return isPrivateIPv6(ip);
  return true;
}

/**
 * Validates that a user-supplied or discovered URL uses http/https and resolves
 * exclusively to public routable IP addresses (blocking SSRF to loopback/private/metadata IPs).
 */
export async function validatePublicHttpUrl(rawUrl: string): Promise<URL> {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('رابط غير صالح.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('يُسمح فقط بروابط http أو https.');
  }

  if (parsed.username || parsed.password) {
    throw new Error('الروابط التي تحتوي على بيانات اعتماد غير مسموح بها.');
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || BLOCKED_HOSTNAMES.has(host) || host.endsWith('.local') || host.endsWith('.internal')) {
    throw new Error('نطاق الرابط غير مسموح به.');
  }

  if (net.isIP(host)) {
    if (isBlockedIp(host)) {
      throw new Error('عنوان IP الخاص أو الداخلي غير مسموح به.');
    }
    return parsed;
  }

  let addresses: Array<{ address: string; family: number }>;
  try {
    addresses = await dns.lookup(host, { all: true });
  } catch {
    throw new Error(`تعذر التحقق من نطاق الرابط: ${host}`);
  }

  if (!addresses || addresses.length === 0) {
    throw new Error(`لم يتم العثور على عنوان للنطاق: ${host}`);
  }

  for (const entry of addresses) {
    if (isBlockedIp(entry.address)) {
      throw new Error('الوصول إلى الشبكات الداخلية غير مسموح به.');
    }
  }

  return parsed;
}

/**
 * Safe file path confinement check for local storage files.
 */
export function resolveConfinedPath(baseDir: string, relativeFile: string): string {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, relativeFile);
  if (resolvedTarget !== resolvedBase && !resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('مسار ملف غير صالح.');
  }
  return resolvedTarget;
}

/**
 * Validates a URL string for safe browser rendering (`href`) to block `javascript:` and `data:`.
 */
export function sanitizeExternalHref(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}
