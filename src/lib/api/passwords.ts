import type { Row } from './model';

const legacyIterations = 100000;
const iterations = 600000;
export const minimumPasswordLength = 8;

export async function passwordHash(password: string, salt: string, rounds = legacyIterations) {
  if (!globalThis.crypto?.subtle) throw Error('Passwords only work when PPMS is opened on localhost or over HTTPS.');
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: encoder.encode(salt), iterations: rounds, hash: 'SHA-256' }, key, 256);
  return Array.from(new Uint8Array(bits), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function createCredential(password: string) {
  if (password.length < minimumPasswordLength) throw Error(`Use at least ${minimumPasswordLength} characters for the password.`);
  const salt = crypto.randomUUID();
  return { salt, iterations, hash: await passwordHash(password, salt, iterations) };
}

/** An account with no saved password never matches. */
export async function passwordMatches(password: string, credential?: Row) {
  if (!credential?.hash || !credential.salt) return false;
  return (await passwordHash(password, credential.salt, credential.iterations)) === credential.hash;
}
