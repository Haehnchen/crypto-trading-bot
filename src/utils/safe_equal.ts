import crypto from 'crypto';

/**
 * Compare two secrets without leaking, through response timing, how many leading characters match.
 * Both sides are hashed first so inputs of different length can be compared with timingSafeEqual.
 */
export function safeEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(String(a)).digest();
  const hashB = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}
