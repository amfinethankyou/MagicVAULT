import { describe, expect, it } from "vitest";
import { createVaultKey, deriveKey, hashSecret, verifySecret } from "../electron/services/security";
import { decryptBuffer, encryptBuffer } from "../electron/services/crypto";

describe("security primitives", () => {
  it("hashes and verifies secrets", async () => {
    const secret = "StrongPassphrase!123";
    const record = await hashSecret(secret);
    expect(await verifySecret(secret, record.salt, record.hash)).toBe(true);
    expect(await verifySecret("wrong", record.salt, record.hash)).toBe(false);
  });

  it("encrypts and decrypts data with wrapped payload", async () => {
    const key = createVaultKey();
    const encrypted = encryptBuffer(key, Buffer.from("vaultshell-test", "utf8"));
    const decrypted = decryptBuffer(key, encrypted);
    expect(decrypted.toString("utf8")).toBe("vaultshell-test");
  });

  it("derives deterministic keys", async () => {
    const hash = await hashSecret("my-secret");
    const keyOne = await deriveKey("my-secret", hash.salt);
    const keyTwo = await deriveKey("my-secret", hash.salt);
    expect(keyOne.equals(keyTwo)).toBe(true);
  });
});
