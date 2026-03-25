import { useCallback, useEffect, useMemo, useState } from "react";
import { FolderLock, KeyRound, Lock, Moon, Search, ShieldCheck, Sun } from "lucide-react";
import type { AppStatus, AuditLogEntry, VaultItem } from "../shared/types";

type Section = "overview" | "activity" | "settings";
type ItemFilter = "all" | "file" | "folder" | "shortcut";

type SetupForm = {
  password: string;
  confirmPassword: string;
  recoveryQuestion: string;
  recoveryAnswer: string;
};

export function App() {
  const [status, setStatus] = useState<AppStatus | null>(null);
  const [items, setItems] = useState<VaultItem[]>([]);
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [activeSection, setActiveSection] = useState<Section>("overview");
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<ItemFilter>("all");
  const [sortBy, setSortBy] = useState<"recent" | "name">("recent");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activityVisibleCount, setActivityVisibleCount] = useState(5);

  const [loginPassword, setLoginPassword] = useState("");
  const [setupForm, setSetupForm] = useState<SetupForm>({
    password: "",
    confirmPassword: "",
    recoveryQuestion: "",
    recoveryAnswer: ""
  });

  const [changePasswordForm, setChangePasswordForm] = useState({
    currentPassword: "",
    nextPassword: ""
  });

  const [recoveryForm, setRecoveryForm] = useState({
    question: "",
    answer: ""
  });

  const [recoveryQuestion, setRecoveryQuestion] = useState("");
  const [recoveryAnswer, setRecoveryAnswer] = useState("");

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const refreshStatus = useCallback(async (): Promise<void> => {
    try {
      const state = await window.vaultAPI.getStatus();
      setStatus(state);
      if (state.authenticated) {
        await Promise.all([refreshItems(), refreshLogs(), loadRecoveryQuestion()]);
      }
    } catch (caught) {
      setError((caught as Error).message);
    }
  }, []);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  async function refreshItems(): Promise<void> {
    setItems(await window.vaultAPI.listItems());
  }

  async function refreshLogs(): Promise<void> {
    setLogs(await window.vaultAPI.listLogs());
    setActivityVisibleCount(5);
  }

  async function loadRecoveryQuestion(): Promise<void> {
    const question = await window.vaultAPI.getRecoveryQuestion();
    setRecoveryQuestion(question);
    setRecoveryForm((prev) => ({ ...prev, question }));
  }

  async function runTask(task: () => Promise<void>): Promise<void> {
    setError(null);
    setBusy(true);
    try {
      await task();
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleSetup(): Promise<void> {
    await runTask(async () => {
      if (setupForm.password !== setupForm.confirmPassword) {
        throw new Error("Password confirmation does not match.");
      }
      if (setupForm.password.length < 10) {
        throw new Error("Use at least 10 characters for the master password.");
      }

      await window.vaultAPI.setupMaster({
        password: setupForm.password,
        recoveryQuestion: setupForm.recoveryQuestion,
        recoveryAnswer: setupForm.recoveryAnswer
      });

      await refreshStatus();
      setSetupForm({ password: "", confirmPassword: "", recoveryQuestion: "", recoveryAnswer: "" });
    });
  }

  async function handleLogin(): Promise<void> {
    await runTask(async () => {
      const ok = await window.vaultAPI.login(loginPassword);
      if (!ok) {
        throw new Error("Invalid master password.");
      }
      setLoginPassword("");
      await refreshStatus();
    });
  }

  async function handleLogout(): Promise<void> {
    await runTask(async () => {
      await window.vaultAPI.logout();
      setItems([]);
      setLogs([]);
      setActiveSection("overview");
      await refreshStatus();
    });
  }

  const visibleItems = useMemo(() => {
    const base = items;
    const searched = base.filter((item) =>
      `${item.name} ${item.sourcePath}`.toLowerCase().includes(search.toLowerCase())
    );
    const filtered = filter === "all" ? searched : searched.filter((item) => item.kind === filter);
    const sorted = [...filtered];
    if (sortBy === "name") {
      sorted.sort((a, b) => a.name.localeCompare(b.name));
    } else {
      sorted.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    }
    return sorted;
  }, [filter, items, search, sortBy]);

  if (!status) {
    return <div className="screen center">Loading VaultShell...</div>;
  }

  if (!status.onboarded) {
    return (
      <div className="screen auth-shell">
        <div className="auth-card">
          <div>
            <p className="eyebrow">VaultShell</p>
            <h1>Create Master Lock</h1>
            <p>Local-only, encrypted, and private by design.</p>
          </div>

          <label>
            Master password
            <input
              type="password"
              value={setupForm.password}
              onChange={(event) => setSetupForm((prev) => ({ ...prev, password: event.target.value }))}
            />
          </label>

          <label>
            Confirm password
            <input
              type="password"
              value={setupForm.confirmPassword}
              onChange={(event) =>
                setSetupForm((prev) => ({ ...prev, confirmPassword: event.target.value }))
              }
            />
          </label>

          <label>
            Recovery question
            <input
              value={setupForm.recoveryQuestion}
              onChange={(event) =>
                setSetupForm((prev) => ({ ...prev, recoveryQuestion: event.target.value }))
              }
            />
          </label>

          <label>
            Recovery answer
            <input
              type="password"
              value={setupForm.recoveryAnswer}
              onChange={(event) =>
                setSetupForm((prev) => ({ ...prev, recoveryAnswer: event.target.value }))
              }
            />
          </label>

          <button disabled={busy} onClick={() => void handleSetup()}>
            Initialize VaultShell
          </button>
          {error && <p className="error">{error}</p>}
        </div>
      </div>
    );
  }

  if (!status.authenticated) {
    return (
      <div className="screen auth-shell">
        <div className="auth-card">
          <div>
            <p className="eyebrow">Secure Entry</p>
            <h1>Unlock VaultShell</h1>
            <p>Use your master password to access encrypted local vault items.</p>
          </div>

          <label>
            Master password
            <input
              type="password"
              value={loginPassword}
              onChange={(event) => setLoginPassword(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  void handleLogin();
                }
              }}
            />
          </label>

          <button disabled={busy} onClick={() => void handleLogin()}>
            Unlock
          </button>

          <div className="hello-box">
            <KeyRound size={18} />
            <div>
              <strong>Windows Hello</strong>
              <p>{status.windowsHelloAvailable ? "Available soon" : "Not available on this system"}</p>
            </div>
          </div>

          {error && <p className="error">{error}</p>}
        </div>
      </div>
    );
  }

  return (
    <div className="screen app-shell">
      <aside className="sidebar">
        <div>
          <p className="eyebrow">VaultShell</p>
          <h2>Private Workspace</h2>
        </div>
        <nav>
          <button className={activeSection === "overview" ? "active" : ""} onClick={() => setActiveSection("overview")}>Overview</button>
          <button className={activeSection === "activity" ? "active" : ""} onClick={() => setActiveSection("activity")}>Activity</button>
          <button className={activeSection === "settings" ? "active" : ""} onClick={() => setActiveSection("settings")}>Settings</button>
        </nav>
        <button className="ghost" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
          {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
          {theme === "dark" ? "Light Mode" : "Dark Mode"}
        </button>
        <button className="ghost" onClick={() => void handleLogout()}>
          <Lock size={16} />
          Lock App
        </button>
      </aside>

      <main className="content">
        <header className="topbar">
          <div>
            <h1>{activeSection === "overview" ? "Vault Items" : activeSection === "activity" ? "Audit History" : "Security Settings"}</h1>
            <p>Encrypted local hide and restore controls for files, folders, images, videos, and archives.</p>
          </div>

          {activeSection === "overview" && (
            <div className="toolbar">
              <button onClick={() => void runTask(async () => { await window.vaultAPI.addFile(); await refreshItems(); await refreshLogs(); })}>Add File</button>
              <button onClick={() => void runTask(async () => { await window.vaultAPI.addFolder(); await refreshItems(); await refreshLogs(); })}>Add Folder</button>
            </div>
          )}
        </header>

        {activeSection === "activity" && (
          <section className="panel">
            {logs.length === 0 ? (
              <p className="empty">No local actions have been recorded yet.</p>
            ) : (
              <>
                <ul className="activity-list">
                {logs.slice(0, activityVisibleCount).map((log) => (
                  <li key={log.id}>
                    <strong>{log.action}</strong>
                    <span>{new Date(log.at).toLocaleString()}</span>
                    {log.detail && <p>{log.detail}</p>}
                  </li>
                ))}
                </ul>
                <div className="actions">
                  {logs.length > activityVisibleCount && (
                    <button
                      className="ghost"
                      onClick={() =>
                        setActivityVisibleCount((prev) => Math.min(prev + 5, logs.length))
                      }
                    >
                      See More (next 5)
                    </button>
                  )}
                  <button
                    className="danger"
                    onClick={() =>
                      void runTask(async () => {
                        const confirmed = window.confirm("Clear all activity logs?");
                        if (!confirmed) {
                          return;
                        }
                        await window.vaultAPI.clearLogs();
                        await refreshLogs();
                      })
                    }
                  >
                    Clear Activities
                  </button>
                </div>
              </>
            )}
          </section>
        )}

        {activeSection === "overview" && (
          <>
            <section className="filters">
              <label className="search">
                <Search size={16} />
                <input
                  placeholder="Search vault items"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </label>
              <select value={filter} onChange={(event) => setFilter(event.target.value as ItemFilter)}>
                <option value="all">All types</option>
                <option value="file">Files</option>
                <option value="folder">Folders</option>
                <option value="shortcut">Shortcuts</option>
              </select>
              <select value={sortBy} onChange={(event) => setSortBy(event.target.value as "recent" | "name") }>
                <option value="recent">Sort: Recent</option>
                <option value="name">Sort: Name</option>
              </select>
            </section>

            <section className="grid">
              {visibleItems.length === 0 ? (
                <div className="panel empty-state">
                  <FolderLock size={26} />
                  <h3>No items yet</h3>
                  <p>Add a file or folder to hide it from its original location.</p>
                </div>
              ) : (
                visibleItems.map((item) => (
                  <article className="card" key={item.id}>
                    <div className="card-head">
                      <div>
                        <h3>{item.name}</h3>
                        <p>{item.kind.toUpperCase()}</p>
                      </div>
                      <span className={item.hidden ? "badge locked" : "badge unlocked"}>
                        {item.hidden ? "Hidden" : "Restored"}
                      </span>
                    </div>

                    <p className="path">{item.sourcePath}</p>

                    <div className="actions">
                      <button onClick={() => void runTask(async () => { await window.vaultAPI.openItem(item.id); await refreshLogs(); })}>
                        Open
                      </button>
                      <button onClick={() => void runTask(async () => {
                        const shouldRestore = window.confirm("Restore this item to its original location?");
                        if (!shouldRestore) {
                          return;
                        }
                        const removeFromVault = window.confirm("Also remove it from vault after restore?");
                        await window.vaultAPI.restoreItem(item.id, removeFromVault);
                        await refreshItems();
                        await refreshLogs();
                      })}>
                        Restore
                      </button>
                    </div>

                    <div className="actions compact">
                      <button
                        className="ghost"
                        onClick={() => {
                          const next = prompt("Rename vault item", item.name);
                          if (next && next.trim()) {
                            void runTask(async () => {
                              await window.vaultAPI.renameItem(item.id, next.trim());
                              await refreshItems();
                              await refreshLogs();
                            });
                          }
                        }}
                      >
                        Rename
                      </button>
                      <button className="danger" onClick={() => void runTask(async () => { await window.vaultAPI.deleteItem(item.id); await refreshItems(); await refreshLogs(); })}>
                        Delete
                      </button>
                    </div>
                  </article>
                ))
              )}
            </section>
          </>
        )}

        {activeSection === "settings" && (
          <section className="settings-grid">
            <article className="panel">
              <h3>Change Master Password</h3>
              <label>
                Current password
                <input
                  type="password"
                  value={changePasswordForm.currentPassword}
                  onChange={(event) =>
                    setChangePasswordForm((prev) => ({ ...prev, currentPassword: event.target.value }))
                  }
                />
              </label>
              <label>
                New password
                <input
                  type="password"
                  value={changePasswordForm.nextPassword}
                  onChange={(event) =>
                    setChangePasswordForm((prev) => ({ ...prev, nextPassword: event.target.value }))
                  }
                />
              </label>
              <button
                onClick={() =>
                  void runTask(async () => {
                    await window.vaultAPI.updateMasterPassword(
                      changePasswordForm.currentPassword,
                      changePasswordForm.nextPassword
                    );
                    setChangePasswordForm({ currentPassword: "", nextPassword: "" });
                    await refreshLogs();
                  })
                }
              >
                Update Password
              </button>
            </article>

            <article className="panel">
              <h3>Recovery Question</h3>
              <label>
                Question
                <input
                  value={recoveryForm.question}
                  onChange={(event) =>
                    setRecoveryForm((prev) => ({ ...prev, question: event.target.value }))
                  }
                />
              </label>
              <label>
                Answer
                <input
                  type="password"
                  value={recoveryForm.answer}
                  onChange={(event) =>
                    setRecoveryForm((prev) => ({ ...prev, answer: event.target.value }))
                  }
                />
              </label>
              <button
                onClick={() =>
                  void runTask(async () => {
                    await window.vaultAPI.updateRecovery(recoveryForm.question, recoveryForm.answer);
                    setRecoveryAnswer("");
                    setRecoveryForm((prev) => ({ ...prev, answer: "" }));
                    await loadRecoveryQuestion();
                    await refreshLogs();
                  })
                }
              >
                Save Recovery Setup
              </button>
              <div className="recovery-inline">
                <ShieldCheck size={16} />
                <span>Recovery unlock question: {recoveryQuestion || "Not set"}</span>
              </div>
              <label>
                Recovery answer to unlock all vault items
                <input
                  type="password"
                  value={recoveryAnswer}
                  onChange={(event) => setRecoveryAnswer(event.target.value)}
                />
              </label>
              <button
                onClick={() =>
                  void runTask(async () => {
                    await window.vaultAPI.recoverVaultAccess(recoveryAnswer);
                    setRecoveryAnswer("");
                    await refreshItems();
                    await refreshLogs();
                  })
                }
              >
                Run Recovery Unlock
              </button>
            </article>

            <article className="panel">
              <h3>Backup and Integrity</h3>
              <p>Export and import encrypted vault metadata bundles for local disaster recovery.</p>
              <div className="actions">
                <button onClick={() => void runTask(async () => { await window.vaultAPI.exportBackup(); await refreshLogs(); })}>
                  Export Encrypted Backup
                </button>
                <button onClick={() => void runTask(async () => { await window.vaultAPI.importBackup(); await refreshItems(); await refreshLogs(); })}>
                  Import Backup
                </button>
              </div>
            </article>
          </section>
        )}

        {error && <p className="error floating">{error}</p>}
      </main>
    </div>
  );
}
