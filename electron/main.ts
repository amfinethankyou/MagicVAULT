import { app, BrowserWindow, dialog, ipcMain, shell } from "electron";
import path from "path";
import { randomUUID } from "crypto";
import {
  ensureRuntimeLayout,
  getRuntimePaths,
  readDB,
  writeDB,
  type RuntimePaths
} from "./services/store";
import { createVaultKey, deriveKey, hashSecret, verifySecret } from "./services/security";
import { decryptBuffer, digestText, encryptBuffer } from "./services/crypto";
import {
  decryptToCache,
  encryptIntoVault,
  removeFromVault,
  removeOriginalFromDisk,
  restoreToOriginalPath
} from "./services/vault";
import type { AuditLogEntry, SecurityConfig, VaultDB, VaultItem, VaultItemKind } from "../src/shared/types";

let mainWindow: BrowserWindow | null = null;
let runtimePaths: RuntimePaths;
let sessionVaultKey: Buffer | null = null;
let isAuthenticated = false;

async function createWindow(): Promise<void> {
  runtimePaths = getRuntimePaths();
  await ensureRuntimeLayout(runtimePaths);

  mainWindow = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 1120,
    minHeight: 760,
    backgroundColor: "#0A0F1A",
    title: "VaultShell",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  const devURL = process.env.VITE_DEV_SERVER_URL;
  if (devURL) {
    await mainWindow.loadURL(devURL);
  } else {
    await mainWindow.loadFile(path.join(__dirname, "../../dist/index.html"));
  }

  mainWindow.webContents.on("did-fail-load", (_event, errorCode, errorDescription, validatedURL) => {
    console.error("Renderer failed to load", {
      errorCode,
      errorDescription,
      validatedURL
    });
  });
}

function assertAuthenticated(): Buffer {
  if (!isAuthenticated || !sessionVaultKey) {
    throw new Error("Please unlock VaultShell first.");
  }
  return sessionVaultKey;
}

async function appendLog(entry: Omit<AuditLogEntry, "id" | "at">): Promise<void> {
  const db = await readDB(runtimePaths);
  const log: AuditLogEntry = {
    id: randomUUID(),
    at: new Date().toISOString(),
    ...entry
  };
  db.logs.unshift(log);
  db.logs = db.logs.slice(0, 1000);
  await writeDB(runtimePaths, db);
}

async function mutateDB<T>(
  mutator: (db: VaultDB) => Promise<T> | T,
  options?: { log?: Omit<AuditLogEntry, "id" | "at"> }
): Promise<T> {
  const db = await readDB(runtimePaths);
  const result = await mutator(db);
  if (options?.log) {
    db.logs.unshift({
      id: randomUUID(),
      at: new Date().toISOString(),
      ...options.log
    });
    db.logs = db.logs.slice(0, 1000);
  }
  await writeDB(runtimePaths, db);
  return result;
}

function requireSecurity(db: VaultDB): SecurityConfig {
  if (!db.security) {
    throw new Error("VaultShell is not initialized.");
  }
  return db.security;
}

ipcMain.handle("status:get", async () => {
  const db = await readDB(runtimePaths);
  return {
    onboarded: Boolean(db.security),
    authenticated: isAuthenticated,
    windowsHelloAvailable: false
  };
});

ipcMain.handle(
  "auth:setup",
  async (
    _event,
    payload: { password: string; recoveryQuestion: string; recoveryAnswer: string }
  ) => {
    if (payload.password.length < 10) {
      throw new Error("Master password must be at least 10 characters.");
    }

    await mutateDB(async (db) => {
      if (db.security) {
        throw new Error("VaultShell is already set up.");
      }

      const master = await hashSecret(payload.password);
      const recovery = await hashSecret(payload.recoveryAnswer.trim().toLowerCase());
      const vaultKey = createVaultKey();
      const masterKey = await deriveKey(payload.password, master.salt);
      const recoveryKey = await deriveKey(payload.recoveryAnswer.trim().toLowerCase(), recovery.salt);

      db.security = {
        masterSalt: master.salt,
        masterHash: master.hash,
        recoveryQuestion: payload.recoveryQuestion,
        recoverySalt: recovery.salt,
        recoveryHash: recovery.hash,
        keyWrapByMaster: encryptBuffer(masterKey, vaultKey),
        keyWrapByRecovery: encryptBuffer(recoveryKey, vaultKey),
        windowsHelloEnabled: false,
        createdAt: new Date().toISOString()
      };

      sessionVaultKey = vaultKey;
      isAuthenticated = true;
    }, { log: { action: "onboard", detail: "Master lock created" } });
  }
);

ipcMain.handle("auth:login", async (_event, password: string) => {
  const db = await readDB(runtimePaths);
  const security = requireSecurity(db);
  const valid = await verifySecret(password, security.masterSalt, security.masterHash);
  if (!valid) {
    return false;
  }

  let derived = await deriveKey(password, security.masterSalt, "current");
  try {
    sessionVaultKey = decryptBuffer(derived, security.keyWrapByMaster);
  } catch {
    derived = await deriveKey(password, security.masterSalt, "legacy");
    sessionVaultKey = decryptBuffer(derived, security.keyWrapByMaster);
  }

  isAuthenticated = true;
  await appendLog({ action: "login", detail: "Master unlock success" });
  return true;
});

ipcMain.handle("auth:logout", async () => {
  sessionVaultKey = null;
  isAuthenticated = false;
});

ipcMain.handle(
  "auth:change-master",
  async (_event, currentPassword: string, nextPassword: string) => {
    if (nextPassword.length < 10) {
      throw new Error("New password must be at least 10 characters.");
    }

    await mutateDB(async (db) => {
      const security = requireSecurity(db);
      const valid = await verifySecret(currentPassword, security.masterSalt, security.masterHash);
      if (!valid) {
        throw new Error("Current password is incorrect.");
      }

      const vaultKey = assertAuthenticated();
      const next = await hashSecret(nextPassword);
      const nextMasterKey = await deriveKey(nextPassword, next.salt);
      security.masterSalt = next.salt;
      security.masterHash = next.hash;
      security.keyWrapByMaster = encryptBuffer(nextMasterKey, vaultKey);
    }, { log: { action: "password-change", detail: "Master password changed" } });
  }
);

ipcMain.handle("auth:update-recovery", async (_event, question: string, answer: string) => {
  await mutateDB(async (db) => {
    const security = requireSecurity(db);
    const vaultKey = assertAuthenticated();
    const next = await hashSecret(answer.trim().toLowerCase());
    const recoveryKey = await deriveKey(answer.trim().toLowerCase(), next.salt);

    security.recoveryQuestion = question;
    security.recoverySalt = next.salt;
    security.recoveryHash = next.hash;
    security.keyWrapByRecovery = encryptBuffer(recoveryKey, vaultKey);
  }, { log: { action: "recovery-update", detail: "Recovery question changed" } });
});

ipcMain.handle("auth:recover-access", async (_event, answer: string) => {
  await mutateDB(async (db) => {
    const security = requireSecurity(db);
    const valid = await verifySecret(answer.trim().toLowerCase(), security.recoverySalt, security.recoveryHash);
    if (!valid) {
      throw new Error("Recovery answer is incorrect.");
    }

    for (const item of db.items) {
      item.locked = false;
      item.updatedAt = new Date().toISOString();
    }
  }, { log: { action: "unlock", detail: "Recovery flow unlocked all vault items" } });
});

ipcMain.handle("auth:get-recovery-question", async () => {
  const db = await readDB(runtimePaths);
  return db.security?.recoveryQuestion ?? "";
});

async function addPath(kind: VaultItemKind, selectedPath: string): Promise<void> {
  const vaultKey = assertAuthenticated();
  const name = path.basename(selectedPath);

  await mutateDB(async (db) => {
    const storagePath = await encryptIntoVault(kind, selectedPath, runtimePaths.storageRoot, vaultKey);
    await removeOriginalFromDisk(kind, selectedPath);

    const item: VaultItem = {
      id: randomUUID(),
      kind,
      name,
      sourcePath: selectedPath,
      storagePath,
      hidden: true,
      locked: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    db.items.unshift(item);
  }, { log: { action: "add", itemName: name, detail: `Added ${kind} to vault` } });
}

ipcMain.handle("vault:add-file", async () => {
  const result = await dialog.showOpenDialog({
    title: "Choose File",
    properties: ["openFile"]
  });
  if (result.canceled || result.filePaths.length === 0) {
    return;
  }
  await addPath("file", result.filePaths[0]);
});

ipcMain.handle("vault:add-folder", async () => {
  const result = await dialog.showOpenDialog({
    title: "Choose Folder",
    properties: ["openDirectory"]
  });
  if (result.canceled || result.filePaths.length === 0) {
    return;
  }
  await addPath("folder", result.filePaths[0]);
});

ipcMain.handle("vault:add-shortcut", async () => {
  const result = await dialog.showOpenDialog({
    title: "Choose App or Shortcut",
    properties: ["openFile"]
  });
  if (result.canceled || result.filePaths.length === 0) {
    return;
  }
  await addPath("shortcut", result.filePaths[0]);
});

ipcMain.handle("vault:list", async () => {
  const db = await readDB(runtimePaths);
  return db.items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
});

ipcMain.handle("vault:set-lock", async (_event, id: string, locked: boolean) => {
  await mutateDB((db) => {
    const item = db.items.find((it) => it.id === id);
    if (!item) {
      throw new Error("Vault item not found.");
    }

    item.locked = locked;
    item.updatedAt = new Date().toISOString();
  }, { log: { action: locked ? "lock" : "unlock", itemId: id } });
});

ipcMain.handle("vault:set-hidden", async (_event, id: string, hidden: boolean) => {
  const key = assertAuthenticated();

  await mutateDB(async (db) => {
    const item = db.items.find((it) => it.id === id);
    if (!item) {
      throw new Error("Vault item not found.");
    }

    item.hidden = hidden;
    item.updatedAt = new Date().toISOString();

    if (hidden) {
      await removeOriginalFromDisk(item.kind, item.sourcePath);
    } else {
      await restoreToOriginalPath(item.kind, item.storagePath, item.sourcePath, key);
    }
  }, { log: { action: hidden ? "hide" : "unhide", itemId: id } });
});

ipcMain.handle("vault:rename", async (_event, id: string, name: string) => {
  await mutateDB((db) => {
    const item = db.items.find((it) => it.id === id);
    if (!item) {
      throw new Error("Vault item not found.");
    }
    item.name = name;
    item.updatedAt = new Date().toISOString();
  }, { log: { action: "rename", itemId: id, itemName: name } });
});

ipcMain.handle("vault:move", async (_event, id: string) => {
  const result = await dialog.showOpenDialog({
    title: "Set Restore Destination",
    properties: ["openDirectory"]
  });

  if (result.canceled || result.filePaths.length === 0) {
    return;
  }

  await mutateDB((db) => {
    const item = db.items.find((it) => it.id === id);
    if (!item) {
      throw new Error("Vault item not found.");
    }
    item.targetRestorePath = result.filePaths[0];
    item.updatedAt = new Date().toISOString();
  }, { log: { action: "move", itemId: id, detail: result.filePaths[0] } });
});

ipcMain.handle("vault:delete", async (_event, id: string) => {
  await mutateDB(async (db) => {
    const index = db.items.findIndex((it) => it.id === id);
    if (index === -1) {
      throw new Error("Vault item not found.");
    }
    const [item] = db.items.splice(index, 1);
    await removeOriginalFromDisk(item.kind, item.sourcePath);
    await removeFromVault(item.storagePath);
  }, { log: { action: "delete", itemId: id } });
});

ipcMain.handle("vault:open", async (_event, id: string) => {
  const key = assertAuthenticated();
  const db = await readDB(runtimePaths);
  const item = db.items.find((it) => it.id === id);
  if (!item) {
    throw new Error("Vault item not found.");
  }

  const openedPath = await decryptToCache(
    item.kind,
    item.storagePath,
    runtimePaths.cacheRoot,
    item.name,
    key
  );
  await shell.openPath(openedPath);
  await appendLog({ action: "open", itemId: item.id, itemName: item.name });
});

ipcMain.handle("vault:restore", async (_event, id: string, removeAfterRestore: boolean) => {
  const key = assertAuthenticated();
  await mutateDB(async (db) => {
    const item = db.items.find((it) => it.id === id);
    if (!item) {
      throw new Error("Vault item not found.");
    }

    await restoreToOriginalPath(item.kind, item.storagePath, item.sourcePath, key);

    if (removeAfterRestore) {
      db.items = db.items.filter((it) => it.id !== id);
      await removeFromVault(item.storagePath);
    } else {
      item.hidden = false;
      item.updatedAt = new Date().toISOString();
    }
  }, {
    log: {
      action: "restore",
      itemId: id,
      detail: removeAfterRestore ? "Restored and removed from vault" : "Restored to original location"
    }
  });
});

ipcMain.handle("backup:export", async () => {
  const key = assertAuthenticated();
  const db = await readDB(runtimePaths);
  const result = await dialog.showSaveDialog({
    title: "Export Encrypted Backup",
    defaultPath: `VaultShell-backup-${Date.now()}.vsb`,
    filters: [{ name: "VaultShell Backup", extensions: ["vsb"] }]
  });

  if (result.canceled || !result.filePath) {
    return;
  }

  const payload = encryptBuffer(key, Buffer.from(JSON.stringify(db), "utf8"));
  const packed = {
    version: 1,
    exportedAt: new Date().toISOString(),
    payload,
    integrity: digestText(payload.iv + payload.tag + payload.data)
  };

  await import("fs/promises").then((fs) => fs.writeFile(result.filePath!, JSON.stringify(packed, null, 2), "utf8"));
  await appendLog({ action: "backup-export", detail: result.filePath });
});

ipcMain.handle("backup:import", async () => {
  const key = assertAuthenticated();
  const result = await dialog.showOpenDialog({
    title: "Import Encrypted Backup",
    properties: ["openFile"],
    filters: [{ name: "VaultShell Backup", extensions: ["vsb"] }]
  });

  if (result.canceled || result.filePaths.length === 0) {
    return;
  }

  const raw = await import("fs/promises").then((fs) => fs.readFile(result.filePaths[0], "utf8"));
  const parsed = JSON.parse(raw) as {
    payload: { iv: string; tag: string; data: string };
    integrity: string;
  };

  const expectedIntegrity = digestText(parsed.payload.iv + parsed.payload.tag + parsed.payload.data);
  if (expectedIntegrity !== parsed.integrity) {
    throw new Error("Backup integrity check failed.");
  }

  const decrypted = decryptBuffer(key, parsed.payload);
  const importedDB = JSON.parse(decrypted.toString("utf8")) as VaultDB;
  await writeDB(runtimePaths, importedDB);
  await appendLog({ action: "backup-import", detail: result.filePaths[0] });
});

ipcMain.handle("logs:list", async () => {
  const db = await readDB(runtimePaths);
  return db.logs.slice(0, 200);
});

ipcMain.handle("logs:clear", async () => {
  await mutateDB((db) => {
    db.logs = [];
  });
});

app.whenReady().then(createWindow);

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("activate", async () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    await createWindow();
  }
});
