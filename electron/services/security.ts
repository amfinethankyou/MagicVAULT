import { randomBytes, scrypt as scryptCb, timingSafeEqual } from "crypto";

const SCRYPT_POLICY = {
  N: 1 << 15,
  r: 8,
  p: 1,
  maxmem: 128 * 1024 * 1024
} as const;

type DerivePolicy = "current" | "legacy";

async function scryptDerive(
  secret: string,
  salt: Buffer,
  length: number,
  policy: DerivePolicy = "current"
): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const callback = (error: Error | null, derivedKey: Buffer) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(derivedKey);
    };

    if (policy === "legacy") {
      scryptCb(secret, salt, length, callback);
      return;
    }

    scryptCb(secret, salt, length, SCRYPT_POLICY, callback);
  });
}

export async function deriveKey(
  secret: string,
  saltB64: string,
  policy: DerivePolicy = "current"
): Promise<Buffer> {
  const key = await scryptDerive(secret, Buffer.from(saltB64, "base64"), 32, policy);
  return key;
}

export async function hashSecret(secret: string): Promise<{ salt: string; hash: string }> {
  const salt = randomBytes(16).toString("base64");
  const hash = await scryptDerive(secret, Buffer.from(salt, "base64"), 64);
  return { salt, hash: hash.toString("base64") };
}

export async function verifySecret(secret: string, saltB64: string, hashB64: string): Promise<boolean> {
  const expected = Buffer.from(hashB64, "base64");
  const salt = Buffer.from(saltB64, "base64");

  const current = await scryptDerive(secret, salt, expected.length, "current");
  if (timingSafeEqual(expected, current)) {
    return true;
  }

  const legacy = await scryptDerive(secret, salt, expected.length, "legacy");
  return timingSafeEqual(expected, legacy);
}

export function createVaultKey(): Buffer {
  return randomBytes(32);
}
