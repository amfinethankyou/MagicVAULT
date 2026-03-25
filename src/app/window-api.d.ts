import type { AppStatus, AuditLogEntry, VaultItem } from "../shared/types";

declare global {
  interface Window {
    vaultAPI: {
      getStatus: () => Promise<AppStatus>;
      setupMaster: (payload: {
        password: string;
        recoveryQuestion: string;
        recoveryAnswer: string;
      }) => Promise<void>;
      login: (password: string) => Promise<boolean>;
      logout: () => Promise<void>;
      updateMasterPassword: (currentPassword: string, nextPassword: string) => Promise<void>;
      updateRecovery: (question: string, answer: string) => Promise<void>;
      recoverVaultAccess: (answer: string) => Promise<void>;
      listItems: () => Promise<VaultItem[]>;
      addFile: () => Promise<void>;
      addFolder: () => Promise<void>;
      addShortcut: () => Promise<void>;
      setLock: (id: string, locked: boolean) => Promise<void>;
      setHidden: (id: string, hidden: boolean) => Promise<void>;
      renameItem: (id: string, name: string) => Promise<void>;
      moveItem: (id: string) => Promise<void>;
      deleteItem: (id: string) => Promise<void>;
      openItem: (id: string) => Promise<void>;
      restoreItem: (id: string, removeFromVault: boolean) => Promise<void>;
      exportBackup: () => Promise<void>;
      importBackup: () => Promise<void>;
      listLogs: () => Promise<AuditLogEntry[]>;
      clearLogs: () => Promise<void>;
      getRecoveryQuestion: () => Promise<string>;
    };
  }
}

export {};
