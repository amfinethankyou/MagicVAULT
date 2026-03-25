import { createReadStream, createWriteStream } from "fs";
import { mkdir, readdir, readFile, rm, stat, writeFile } from "fs/promises";
import path from "path";
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from "crypto";
import { pipeline } from "stream/promises";
import { decryptBuffer, encryptBuffer } from "./crypto";
import type { EncryptedPayload, VaultItemKind } from "../../src/shared/types";

interface EncryptedBlobMeta {
  iv: string;
  tag: string;
}

interface PackedFolderFile {
  relativePath: string;
  blob: string;
}

interface PackedManifest {
  type: "file" | "folder" | "shortcut";
  shortcutPayload?: EncryptedPayload;
  fileBlob?: string;
  files?: PackedFolderFile[];
}

interface LegacyPackedFile {
  relativePath: string;
  payload: EncryptedPayload;
}

interface LegacyPackedFolder {
  type: "folder";
  files: LegacyPackedFile[];
}

interface LegacyPackedBlob {
  type: "file" | "shortcut";
  payload: EncryptedPayload;
}

export async function encryptIntoVault(
  kind: VaultItemKind,
  sourcePath: string,
  storageRoot: string,
  key: Buffer
): Promise<string> {
  const id = randomUUID();
  const storagePath = path.join(storageRoot, `${id}.vault`);
  await mkdir(storagePath, { recursive: true });

  if (kind === "file") {
    const blob = "file.enc";
    await encryptFileToBlob(sourcePath, path.join(storagePath, blob), key);
    const manifest: PackedManifest = { type: "file", fileBlob: blob };
    await writeFile(path.join(storagePath, "manifest.json"), JSON.stringify(manifest), "utf8");
    return storagePath;
  }

  if (kind === "shortcut") {
    const manifest: PackedManifest = {
      type: "shortcut",
      shortcutPayload: encryptBuffer(key, Buffer.from(sourcePath, "utf8"))
    };
    await writeFile(path.join(storagePath, "manifest.json"), JSON.stringify(manifest), "utf8");
    return storagePath;
  }

  const files = await collectFiles(sourcePath);
  const manifest: PackedManifest = {
    type: "folder",
    files: []
  };

  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    const blob = `${index}.enc`;
    await encryptFileToBlob(file.absolute, path.join(storagePath, blob), key);
    manifest.files!.push({ relativePath: file.relative, blob });
  }

  await writeFile(path.join(storagePath, "manifest.json"), JSON.stringify(manifest), "utf8");
  return storagePath;
}

export async function removeFromVault(storagePath: string): Promise<void> {
  await rm(storagePath, { recursive: true, force: true });
}

export async function removeOriginalFromDisk(kind: VaultItemKind, sourcePath: string): Promise<void> {
  if (kind === "shortcut") {
    return;
  }

  if (kind === "folder") {
    await rm(sourcePath, { recursive: true, force: true });
    return;
  }

  await rm(sourcePath, { force: true });
}

export async function restoreToOriginalPath(
  kind: VaultItemKind,
  storagePath: string,
  sourcePath: string,
  key: Buffer
): Promise<void> {
  const legacyData = await readLegacyPackedData(storagePath);
  if (legacyData) {
    await restoreLegacyToOriginalPath(kind, legacyData, sourcePath, key);
    return;
  }

  const manifest = await readManifest(storagePath);

  if (kind === "shortcut") {
    return;
  }

  if (kind === "file") {
    if (!manifest.fileBlob) {
      throw new Error("Invalid vault metadata for file.");
    }
    await mkdir(path.dirname(sourcePath), { recursive: true });
    await decryptBlobToFile(path.join(storagePath, manifest.fileBlob), sourcePath, key);
    return;
  }

  await mkdir(sourcePath, { recursive: true });
  for (const file of manifest.files ?? []) {
    const destination = path.join(sourcePath, file.relativePath);
    await mkdir(path.dirname(destination), { recursive: true });
    await decryptBlobToFile(path.join(storagePath, file.blob), destination, key);
  }
}

export async function decryptToCache(
  kind: VaultItemKind,
  storagePath: string,
  cacheRoot: string,
  preferredName: string,
  key: Buffer
): Promise<string> {
  const legacyData = await readLegacyPackedData(storagePath);
  if (legacyData) {
    return decryptLegacyToCache(kind, legacyData, cacheRoot, preferredName, key);
  }

  const manifest = await readManifest(storagePath);
  await mkdir(cacheRoot, { recursive: true });
  const targetRoot = path.join(cacheRoot, `${Date.now()}-${sanitizeName(preferredName)}`);

  if (kind === "shortcut") {
    if (!manifest.shortcutPayload) {
      throw new Error("Invalid vault metadata for shortcut.");
    }
    return decryptBuffer(key, manifest.shortcutPayload).toString("utf8");
  }

  if (kind === "file") {
    if (!manifest.fileBlob) {
      throw new Error("Invalid vault metadata for file.");
    }
    await decryptBlobToFile(path.join(storagePath, manifest.fileBlob), targetRoot, key);
    return targetRoot;
  }

  await mkdir(targetRoot, { recursive: true });
  for (const file of manifest.files ?? []) {
    const destination = path.join(targetRoot, file.relativePath);
    await mkdir(path.dirname(destination), { recursive: true });
    await decryptBlobToFile(path.join(storagePath, file.blob), destination, key);
  }

  return targetRoot;
}

async function readManifest(storagePath: string): Promise<PackedManifest> {
  const raw = await readFile(path.join(storagePath, "manifest.json"), "utf8");
  return JSON.parse(raw) as PackedManifest;
}

async function readLegacyPackedData(storagePath: string): Promise<LegacyPackedBlob | LegacyPackedFolder | null> {
  const info = await stat(storagePath);
  if (!info.isFile()) {
    return null;
  }
  const raw = await readFile(storagePath, "utf8");
  return JSON.parse(raw) as LegacyPackedBlob | LegacyPackedFolder;
}

async function restoreLegacyToOriginalPath(
  kind: VaultItemKind,
  legacy: LegacyPackedBlob | LegacyPackedFolder,
  sourcePath: string,
  key: Buffer
): Promise<void> {
  if (kind === "shortcut") {
    return;
  }

  if (kind === "file") {
    const packed = legacy as LegacyPackedBlob;
    await mkdir(path.dirname(sourcePath), { recursive: true });
    await writeFile(sourcePath, decryptBuffer(key, packed.payload));
    return;
  }

  const packedFolder = legacy as LegacyPackedFolder;
  await mkdir(sourcePath, { recursive: true });
  for (const file of packedFolder.files) {
    const destination = path.join(sourcePath, file.relativePath);
    await mkdir(path.dirname(destination), { recursive: true });
    await writeFile(destination, decryptBuffer(key, file.payload));
  }
}

async function decryptLegacyToCache(
  kind: VaultItemKind,
  legacy: LegacyPackedBlob | LegacyPackedFolder,
  cacheRoot: string,
  preferredName: string,
  key: Buffer
): Promise<string> {
  await mkdir(cacheRoot, { recursive: true });
  const targetRoot = path.join(cacheRoot, `${Date.now()}-${sanitizeName(preferredName)}`);

  if (kind === "shortcut") {
    const packed = legacy as LegacyPackedBlob;
    return decryptBuffer(key, packed.payload).toString("utf8");
  }

  if (kind === "file") {
    const packed = legacy as LegacyPackedBlob;
    await writeFile(targetRoot, decryptBuffer(key, packed.payload));
    return targetRoot;
  }

  const packedFolder = legacy as LegacyPackedFolder;
  await mkdir(targetRoot, { recursive: true });
  for (const file of packedFolder.files) {
    const destination = path.join(targetRoot, file.relativePath);
    await mkdir(path.dirname(destination), { recursive: true });
    await writeFile(destination, decryptBuffer(key, file.payload));
  }

  return targetRoot;
}

async function encryptFileToBlob(sourcePath: string, encryptedBlobPath: string, key: Buffer): Promise<void> {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  await pipeline(createReadStream(sourcePath), cipher, createWriteStream(encryptedBlobPath));
  const meta: EncryptedBlobMeta = {
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64")
  };
  await writeFile(`${encryptedBlobPath}.meta`, JSON.stringify(meta), "utf8");
}

async function decryptBlobToFile(encryptedBlobPath: string, outputPath: string, key: Buffer): Promise<void> {
  const rawMeta = await readFile(`${encryptedBlobPath}.meta`, "utf8");
  const meta = JSON.parse(rawMeta) as EncryptedBlobMeta;
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(meta.iv, "base64"));
  decipher.setAuthTag(Buffer.from(meta.tag, "base64"));
  await pipeline(createReadStream(encryptedBlobPath), decipher, createWriteStream(outputPath));
}

async function collectFiles(basePath: string): Promise<Array<{ absolute: string; relative: string }>> {
  const result: Array<{ absolute: string; relative: string }> = [];

  async function walk(current: string): Promise<void> {
    const entries = await readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      const absolute = path.join(current, entry.name);
      if (entry.isDirectory()) {
        await walk(absolute);
      } else if (entry.isFile()) {
        result.push({ absolute, relative: path.relative(basePath, absolute) });
      }
    }
  }

  const root = await stat(basePath);
  if (!root.isDirectory()) {
    throw new Error("Expected a folder path.");
  }

  await walk(basePath);
  return result;
}

function sanitizeName(name: string): string {
  return name.replace(/[<>:\\"/|?*]/g, "-").slice(0, 80);
}
