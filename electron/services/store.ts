import { app } from "electron";
import { mkdir, readFile, writeFile } from "fs/promises";
import { existsSync } from "fs";
import path from "path";
import { digestText } from "./crypto";
import type { VaultDB } from "../../src/shared/types";

interface WrappedDB {
  checksum: string;
  payload: VaultDB;
}

export interface RuntimePaths {
  root: string;
  dbPath: string;
  storageRoot: string;
  cacheRoot: string;
}

export function getRuntimePaths(): RuntimePaths {
  const root = path.join(app.getPath("userData"), "VaultShell");
  return {
    root,
    dbPath: path.join(root, "state.json"),
    storageRoot: path.join(root, "storage"),
    cacheRoot: path.join(root, "cache")
  };
}

export async function ensureRuntimeLayout(paths: RuntimePaths): Promise<void> {
  await mkdir(paths.root, { recursive: true });
  await mkdir(paths.storageRoot, { recursive: true });
  await mkdir(paths.cacheRoot, { recursive: true });
  if (!existsSync(paths.dbPath)) {
    await writeDB(paths, { items: [], logs: [] });
  }
}

export async function readDB(paths: RuntimePaths): Promise<VaultDB> {
  const raw = await readFile(paths.dbPath, "utf8");
  const parsed = JSON.parse(raw) as WrappedDB;
  const actual = digestText(JSON.stringify(parsed.payload));
  if (actual !== parsed.checksum) {
    throw new Error("Vault metadata integrity check failed. Restore from backup.");
  }
  return parsed.payload;
}

export async function writeDB(paths: RuntimePaths, payload: VaultDB): Promise<void> {
  const wrapped: WrappedDB = {
    checksum: digestText(JSON.stringify(payload)),
    payload
  };
  await writeFile(paths.dbPath, JSON.stringify(wrapped, null, 2), "utf8");
}
