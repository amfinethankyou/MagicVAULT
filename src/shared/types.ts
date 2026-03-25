export type VaultItemKind = "file" | "folder" | "shortcut";

export interface SecurityConfig {
  masterSalt: string;
  masterHash: string;
  recoveryQuestion: string;
  recoverySalt: string;
  recoveryHash: string;
  keyWrapByMaster: EncryptedPayload;
  keyWrapByRecovery: EncryptedPayload;
  windowsHelloEnabled: boolean;
  createdAt: string;
}

export interface EncryptedPayload {
  iv: string;
  tag: string;
  data: string;
}

export interface VaultItem {
  id: string;
  kind: VaultItemKind;
  name: string;
  sourcePath: string;
  storagePath: string;
  hidden: boolean;
  locked: boolean;
  targetRestorePath?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuditLogEntry {
  id: string;
  action:
    | "onboard"
    | "login"
    | "add"
    | "lock"
    | "unlock"
    | "hide"
    | "unhide"
    | "rename"
    | "move"
    | "delete"
    | "open"
    | "restore"
    | "backup-export"
    | "backup-import"
    | "password-change"
    | "recovery-update";
  itemId?: string;
  itemName?: string;
  detail?: string;
  at: string;
}

export interface VaultDB {
  security?: SecurityConfig;
  items: VaultItem[];
  logs: AuditLogEntry[];
}

export interface AppStatus {
  onboarded: boolean;
  authenticated: boolean;
  windowsHelloAvailable: boolean;
}

export interface BackupBundle {
  version: 1;
  exportedAt: string;
  db: VaultDB;
  integrity: string;
}
