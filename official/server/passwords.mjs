import { Buffer } from 'node:buffer';
import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const scryptOptions = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const passwordHashPattern = /^scrypt:([0-9a-f]{32}):([0-9a-f]{64})$/;

export function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 14 || password.length > 256) {
    throw new TypeError('Use an administrator password with 14 to 256 characters.');
  }
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 32, scryptOptions);
  return `scrypt:${salt.toString('hex')}:${hash.toString('hex')}`;
}

export function validPasswordHash(hash) {
  return typeof hash === 'string' && passwordHashPattern.test(hash);
}

export function verifyPassword(password, hash) {
  if (typeof password !== 'string' || password.length === 0 || password.length > 256) return false;
  const parts = typeof hash === 'string' && hash.match(passwordHashPattern);
  if (!parts) return false;
  const candidate = scryptSync(password, Buffer.from(parts[1], 'hex'), 32, scryptOptions);
  return timingSafeEqual(candidate, Buffer.from(parts[2], 'hex'));
}

export function safeEqual(value, expected) {
  if (typeof value !== 'string' || value.length > 256) return false;
  return timingSafeEqual(sha256Buffer(value), sha256Buffer(expected));
}

function sha256Buffer(value) {
  return createHash('sha256').update(value).digest();
}

export function sha256(value) {
  return sha256Buffer(value).toString('hex');
}

export function keyedToken(key, purpose, ...parts) {
  return createHmac('sha256', key).update(JSON.stringify([purpose, ...parts])).digest('base64url');
}
