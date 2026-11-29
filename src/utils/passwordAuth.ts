export function normalizeUsername(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[^a-z0-9._@-]/g, '');
}

export function usernameToSyntheticEmail(username: string): string {
  const clean = normalizeUsername(username).replace(/@.*/, '');
  if (!clean) return '';
  return `${clean}@sikapbk.local`;
}

export function generateSalt(lengthBytes: number = 16): string {
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    const buf = new Uint8Array(lengthBytes);
    window.crypto.getRandomValues(buf);
    return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return `${Date.now().toString(16)}${Math.random().toString(16).slice(2, 18)}`;
}

async function sha256Hex(input: string): Promise<string> {
  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    const encoded = new TextEncoder().encode(input);
    const hashBuffer = await window.crypto.subtle.digest('SHA-256', encoded);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  // Fallback deterministic hash only if SubtleCrypto is unavailable in insecure contexts
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

export async function hashPassword(plainPassword: string, salt?: string): Promise<{ passwordHash: string; passwordSalt: string }> {
  const effectiveSalt = salt || generateSalt();
  const passwordHash = await sha256Hex(`${effectiveSalt}:${plainPassword}`);
  return { passwordHash, passwordSalt: effectiveSalt };
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function verifyPasswordAgainstRecord(
  plainPassword: string,
  record: { passwordHash?: string; passwordSalt?: string; password?: string } | null | undefined
): Promise<boolean> {
  if (!record || !plainPassword) return false;

  if (record.passwordHash) {
    if (record.passwordSalt) {
      const candidate = await sha256Hex(`${record.passwordSalt}:${plainPassword}`);
      return timingSafeEqual(candidate, String(record.passwordHash));
    }
    const candidateNoSalt = await sha256Hex(plainPassword);
    return timingSafeEqual(candidateNoSalt, String(record.passwordHash));
  }

  // Legacy plaintext compatibility if an older doc in Firestore still had password field
  if (typeof record.password === 'string' && record.password.length > 0) {
    return timingSafeEqual(plainPassword, record.password);
  }

  return false;
}
