import { describe, expect, it } from 'vitest';
import {
  decryptSecret,
  encryptSecret,
  generateRandomToken,
  hashPassword,
  sha256Hex,
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyPassword,
  verifyRefreshToken,
} from '../../src/utils/crypto';

describe('Crypto & Token Security Utilities', () => {
  it('hashes and verifies passwords with bcrypt cleanly', async () => {
    const hash = await hashPassword('Digidoost@2026');
    expect(hash).not.toBe('Digidoost@2026');
    expect(await verifyPassword('Digidoost@2026', hash)).toBe(true);
    expect(await verifyPassword('WrongPass123', hash)).toBe(false);
  });

  it('encrypts and decrypts AI provider secrets using AES-256-GCM', () => {
    const secret = 'sk-live-digidoost-test-key-987654321';
    const cipher = encryptSecret(secret);
    expect(cipher.split(':')).toHaveLength(3);
    expect(cipher).not.toContain('987654321');
    expect(decryptSecret(cipher)).toBe(secret);
  });

  it('throws on malformed ciphertext', () => {
    expect(() => decryptSecret('invalid-payload')).toThrow();
  });

  it('signs and verifies access and refresh tokens with strict token type checks', () => {
    const access = signAccessToken('user-1', 'user@digidoost.in');
    const decodedAccess = verifyAccessToken(access);
    expect(decodedAccess.sub).toBe('user-1');
    expect(decodedAccess.type).toBe('access');
    expect(() => verifyRefreshToken(access)).toThrow();

    const refresh = signRefreshToken('user-1', 'user@digidoost.in', 'fam-1', 'jti-1');
    const decodedRefresh = verifyRefreshToken(refresh);
    expect(decodedRefresh.familyId).toBe('fam-1');
    expect(decodedRefresh.jti).toBe('jti-1');
    expect(() => verifyAccessToken(refresh)).toThrow();
  });

  it('generates distinct random tokens and deterministic SHA-256 hashes', () => {
    const t1 = generateRandomToken(24);
    const t2 = generateRandomToken(24);
    expect(t1).not.toBe(t2);
    expect(sha256Hex('sample')).toBe(sha256Hex('sample'));
  });
});
