import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("vaultAPI", {
  getStatus: () => ipcRenderer.invoke("status:get"),
  setupMaster: (payload: { password: string; recoveryQuestion: string; recoveryAnswer: string }) =>
    ipcRenderer.invoke("auth:setup", payload),
  login: (password: string) => ipcRenderer.invoke("auth:login", password),
  logout: () => ipcRenderer.invoke("auth:logout"),
  updateMasterPassword: (currentPassword: string, nextPassword: string) =>
    ipcRenderer.invoke("auth:change-master", currentPassword, nextPassword),
  updateRecovery: (question: string, answer: string) =>
    ipcRenderer.invoke("auth:update-recovery", question, answer),
  recoverVaultAccess: (answer: string) => ipcRenderer.invoke("auth:recover-access", answer),
  getRecoveryQuestion: () => ipcRenderer.invoke("auth:get-recovery-question"),
  listItems: () => ipcRenderer.invoke("vault:list"),
  addFile: () => ipcRenderer.invoke("vault:add-file"),
  addFolder: () => ipcRenderer.invoke("vault:add-folder"),
  addShortcut: () => ipcRenderer.invoke("vault:add-shortcut"),
  setLock: (id: string, locked: boolean) => ipcRenderer.invoke("vault:set-lock", id, locked),
  setHidden: (id: string, hidden: boolean) => ipcRenderer.invoke("vault:set-hidden", id, hidden),
  renameItem: (id: string, name: string) => ipcRenderer.invoke("vault:rename", id, name),
  moveItem: (id: string) => ipcRenderer.invoke("vault:move", id),
  deleteItem: (id: string) => ipcRenderer.invoke("vault:delete", id),
  openItem: (id: string) => ipcRenderer.invoke("vault:open", id),
  restoreItem: (id: string, removeFromVault: boolean) =>
    ipcRenderer.invoke("vault:restore", id, removeFromVault),
  exportBackup: () => ipcRenderer.invoke("backup:export"),
  importBackup: () => ipcRenderer.invoke("backup:import"),
  listLogs: () => ipcRenderer.invoke("logs:list"),
  clearLogs: () => ipcRenderer.invoke("logs:clear")
});
