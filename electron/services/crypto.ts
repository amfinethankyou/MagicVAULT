import { createCipheriv, createDecipheriv, randomBytes, createHash } from "crypto";
import type { EncryptedPayload } from "../../src/shared/types";

export function encryptBuffer(key: Buffer, data: Buffer): EncryptedPayload {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(data), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    data: encrypted.toString("base64")
  };
}

export function decryptBuffer(key: Buffer, payload: EncryptedPayload): Buffer {
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(payload.iv, "base64")
  );
  decipher.setAuthTag(Buffer.from(payload.tag, "base64"));
  return Buffer.concat([
    decipher.update(Buffer.from(payload.data, "base64")),
    decipher.final()
  ]);
}

export function digestText(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}
