import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ArrowLeft,
  Box,
  Copy,
  Database,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Lock,
  LockOpen,
  LogOut,
  Mail,
  RotateCcw,
  Search,
  Settings,
  Trash2,
  Volume2,
  VolumeX,
} from "lucide-react";
import { PostboxScene } from "../scene/PostboxScene";
import { LetterReaderModal } from "../components/LetterReaderModal";
import { getStampDataUrl } from "../stamps/stamps";
import type {
  ActivityLog,
  AdminOverviewStats,
  BoxSummary,
  FullLetter,
  PublicEnvelope,
} from "../types";
import { sfx } from "../audio/sfx";

interface AdminDashboardPageProps {
  onNavigatePublic: () => void;
}

export function AdminDashboardPage({ onNavigatePublic }: AdminDashboardPageProps) {
  const [authChecked, setAuthChecked] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginShaking, setLoginShaking] = useState(false);
  const [loggingIn, setLoggingIn] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<PostboxScene | null>(null);

  const [tab, setTab] = useState<"inbox" | "boxes" | "activity">("inbox");
  const [storageMode, setStorageMode] = useState<"postgres" | "local-json">("local-json");
  const [stats, setStats] = useState<AdminOverviewStats>({
    totalLetters: 0,
    unreadLetters: 0,
    totalPages: 0,
    totalBoxes: 1,
    totalViews: 0,
    totalShares: 0,
  });
  const [boxes, setBoxes] = useState<BoxSummary[]>([]);
  const [selectedBoxSlug, setSelectedBoxSlug] = useState<string>("all");
  const [letters, setLetters] = useState<FullLetter[]>([]);
  const [activity, setActivity] = useState<ActivityLog[]>([]);
  const [boxOpen, setBoxOpen] = useState(false);
  const [muted, setMuted] = useState(false);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "unread" | "read">("all");
  const [selectedLetter, setSelectedLetter] = useState<FullLetter | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [currentPw, setCurrentPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [resetKeyResult, setResetKeyResult] = useState<{ slug: string; key: string } | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3800);
  }, []);

  useEffect(() => {
    fetch("/api/admin/session")
      .then((r) => r.json())
      .then((d) => setAuthenticated(Boolean(d.authenticated)))
      .catch(() => setAuthenticated(false))
      .finally(() => setAuthChecked(true));
  }, []);

  const syncSceneForBox = useCallback((slug: string, allLetters: FullLetter[]) => {
    if (!sceneRef.current) return;
    const target = slug === "all" ? "main" : slug;
    const envs: PublicEnvelope[] = allLetters
      .filter((l) => l.boxSlug === target)
      .map((l) => ({
        id: l.id,
        boxSlug: l.boxSlug,
        pageCount: l.pageCount,
        stamp: l.stamp,
        inkColor: l.inkColor,
        paperTint: l.paperTint,
        dropSeed: l.dropSeed,
        createdAt: l.createdAt,
      }));
    sceneRef.current.replaceLetters(envs);
  }, []);

  const fetchOverview = useCallback(async () => {
    try {
      const resp = await fetch("/api/admin/overview");
      if (resp.status === 401) {
        setAuthenticated(false);
        return null;
      }
      if (!resp.ok) {
        showToast("Failed to load dashboard data.");
        return null;
      }
      const data = await resp.json();
      setStorageMode(data.storageMode || "local-json");
      setStats(data.stats);
      setBoxes(data.boxes || []);
      setLetters(data.letters || []);
      setActivity(data.activity || []);
      return (data.letters || []) as FullLetter[];
    } catch {
      showToast("Network error while refreshing.");
      return null;
    }
  }, [showToast]);

  // Boot 3D scene
  useEffect(() => {
    if (!authenticated || !containerRef.current) return;
    let active = true;
    let scene: PostboxScene | null = null;
    let evtSource: EventSource | null = null;

    const boot = async () => {
      const all = (await fetchOverview()) || [];
      if (!active || !containerRef.current) return;

      const envelopes: PublicEnvelope[] = all
        .filter((l) => l.boxSlug === "main")
        .map((l) => ({
          id: l.id,
          boxSlug: l.boxSlug,
          pageCount: l.pageCount,
          stamp: l.stamp,
          inkColor: l.inkColor,
          paperTint: l.paperTint,
          dropSeed: l.dropSeed,
          createdAt: l.createdAt,
        }));

      scene = new PostboxScene({
        container: containerRef.current,
        mode: "admin",
        onLockedClick: () => {
          showToast("Opening post box with your Admin key…");
        },
        onSelectLetter: (letterId) => {
          openLetterById(letterId);
        },
        onBoxDoorChanged: (open) => setBoxOpen(open),
      });
      sceneRef.current = scene;
      await scene.init(envelopes);

      evtSource = new EventSource("/api/events?box=main");
      evtSource.addEventListener("new-letter", async (ev) => {
        try {
          const env: PublicEnvelope = JSON.parse((ev as MessageEvent).data);
          await fetchOverview();
          if (env.boxSlug === "main") scene?.addRemoteLetter(env);
          showToast("New letter just arrived!");
        } catch {
          // ignore
        }
      });
      evtSource.addEventListener("letter-removed", async (ev) => {
        try {
          const { id } = JSON.parse((ev as MessageEvent).data);
          if (id) scene?.removeLetter(id);
          await fetchOverview();
        } catch {
          // ignore
        }
      });
    };

    boot();

    return () => {
      active = false;
      evtSource?.close();
      scene?.dispose();
      sceneRef.current = null;
    };
  }, [authenticated, fetchOverview, showToast]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep 3D glass container synced cleanly whenever box filter changes
  useEffect(() => {
    syncSceneForBox(selectedBoxSlug, letters);
  }, [selectedBoxSlug, letters.length, syncSceneForBox]); // eslint-disable-line react-hooks/exhaustive-deps

  const openLetterById = async (id: string) => {
    try {
      if (!sceneRef.current?.isBoxOpen()) {
        sceneRef.current?.setBoxOpen(true);
      }
      const resp = await fetch(`/api/admin/letters/${encodeURIComponent(id)}`);
      if (!resp.ok) {
        showToast("Could not open this letter.");
        return;
      }
      const { letter }: { letter: FullLetter } = await resp.json();
      setSelectedLetter(letter);
      sceneRef.current?.setHighlightedLetter(letter.id);
      sfx.paperRustle(0.3, 0.09);
      if (!letter.isRead) {
        await toggleReadState(letter, true, false);
      }
    } catch {
      showToast("Error reading letter.");
    }
  };

  const toggleReadState = async (letter: FullLetter, readValue: boolean, notify = true) => {
    try {
      const resp = await fetch(`/api/admin/letters/${encodeURIComponent(letter.id)}/read`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isRead: readValue }),
      });
      if (!resp.ok) {
        showToast("Could not update read status.");
        return;
      }
      const { letter: updated }: { letter: FullLetter } = await resp.json();
      setSelectedLetter((cur) => (cur?.id === updated.id ? updated : cur));
      await fetchOverview();
      if (notify) showToast(readValue ? "Marked as read." : "Marked as unread.");
    } catch {
      showToast("Network error.");
    }
  };

  const deleteLetter = async (letter: FullLetter) => {
    if (!window.confirm(`Permanently delete this letter from ${letter.senderName}?`)) return;
    try {
      const resp = await fetch(`/api/admin/letters/${encodeURIComponent(letter.id)}`, { method: "DELETE" });
      if (!resp.ok) {
        showToast("Failed to delete letter.");
        return;
      }
      sceneRef.current?.removeLetter(letter.id);
      if (selectedLetter?.id === letter.id) setSelectedLetter(null);
      await fetchOverview();
      showToast("Letter deleted.");
    } catch {
      showToast("Network error.");
    }
  };

  const togglePublicReveal = async (box: BoxSummary) => {
    try {
      const resp = await fetch(`/api/admin/boxes/${encodeURIComponent(box.slug)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revealPubliclyOnUnlock: !box.revealPubliclyOnUnlock }),
      });
      if (!resp.ok) {
        showToast("Failed to update privacy mode.");
        return;
      }
      await fetchOverview();
      showToast(
        box.revealPubliclyOnUnlock
          ? `"${box.title}" set to Private (Owner Key required).`
          : `"${box.title}" set to Public reveal on unlock.`,
      );
    } catch {
      showToast("Network error.");
    }
  };

  const toggleUnlockTime = async (box: BoxSummary) => {
    try {
      const nextUnlockAt = box.timeReached
        ? "2026-12-31T18:30:00.000Z"
        : new Date(Date.now() - 60_000).toISOString();
      const resp = await fetch(`/api/admin/boxes/${encodeURIComponent(box.slug)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ unlockAt: nextUnlockAt }),
      });
      if (!resp.ok) {
        showToast("Failed to update unlock schedule.");
        return;
      }
      await fetchOverview();
      showToast(
        box.timeReached
          ? `"${box.title}" re-sealed until Jan 1, 2027.`
          : `"${box.title}" unlock time opened now.`,
      );
    } catch {
      showToast("Network error.");
    }
  };

  const handleResetOwnerKey = async (box: BoxSummary) => {
    if (!window.confirm(`Generate a new Secret Owner Key for "${box.title}"? The previous key will stop working.`)) return;
    try {
      const resp = await fetch(`/api/admin/boxes/${encodeURIComponent(box.slug)}/reset-owner-key`, {
        method: "POST",
      });
      if (!resp.ok) {
        showToast("Could not reset Owner Key.");
        return;
      }
      const data = await resp.json();
      setResetKeyResult({ slug: box.slug, key: data.newOwnerKey });
      await fetchOverview();
      showToast(`Generated new Owner Key for "${box.title}"!`);
    } catch {
      showToast("Network error.");
    }
  };

  const deleteBox = async (box: BoxSummary) => {
    if (box.slug === "main") return;
    if (!window.confirm(`Delete "${box.title}" and all ${box.letterCount} letters inside it?`)) return;
    try {
      const resp = await fetch(`/api/admin/boxes/${encodeURIComponent(box.slug)}`, { method: "DELETE" });
      if (!resp.ok) {
        showToast("Failed to delete box.");
        return;
      }
      if (selectedBoxSlug === box.slug) setSelectedBoxSlug("all");
      await fetchOverview();
      showToast(`Deleted "${box.title}".`);
    } catch {
      showToast("Network error.");
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setLoggingIn(true);
    try {
      const resp = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setLoginError(data.error || "Invalid password.");
        setLoginShaking(true);
        sfx.lockRattle();
        window.setTimeout(() => setLoginShaking(false), 420);
        return;
      }
      sfx.unlockDoor();
      setPassword("");
      setAuthenticated(true);
    } catch {
      setLoginError("Could not reach the server.");
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await fetch("/api/admin/logout", { method: "POST" });
    setSelectedLetter(null);
    setBoxOpen(false);
    setAuthenticated(false);
    setLetters([]);
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMsg(null);
    try {
      const resp = await fetch("/api/admin/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword: currentPw, newPassword: newPw }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setPwMsg({ ok: false, text: data.error || "Failed to update password." });
        return;
      }
      setCurrentPw("");
      setNewPw("");
      setPwMsg({ ok: true, text: "Admin password updated!" });
    } catch {
      setPwMsg({ ok: false, text: "Network error." });
    }
  };

  const handleExportAll = () => {
    const blob = new Blob([JSON.stringify({ boxes, letters, activity }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `postbox-admin-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("Backup JSON downloaded.");
  };

  const filteredLetters = useMemo(() => {
    const q = search.trim().toLowerCase();
    return letters.filter((l) => {
      if (selectedBoxSlug !== "all" && l.boxSlug !== selectedBoxSlug) return false;
      if (filter === "unread" && l.isRead) return false;
      if (filter === "read" && !l.isRead) return false;
      if (!q) return true;
      return (
        l.senderName.toLowerCase().includes(q) ||
        l.stamp.label.toLowerCase().includes(q) ||
        l.boxSlug.toLowerCase().includes(q) ||
        l.pages.some((p) => p.toLowerCase().includes(q))
      );
    });
  }, [letters, selectedBoxSlug, filter, search]);

  if (!authChecked) {
    return (
      <div className="splash-curtain" role="status" aria-label="Loading Admin Vault">
        <img src="/splash-2027.jpg" alt="Happy New Year 2027" className="splash-art" />
      </div>
    );
  }

  if (!authenticated) {
    return (
      <div className="admin-login-screen">
        <div className={`admin-login-card ${loginShaking ? "shake-error" : ""}`}>
          <button type="button" className="login-back-link" onClick={onNavigatePublic}>
            <ArrowLeft size={15} /> Back to Post Box
          </button>
          <div className="login-seal">
            <Lock size={26} />
          </div>
          <h1>Admin Vault Login</h1>
          <p className="login-subtitle">
            Private control center to inspect all boxes, read letters early, reset Owner Keys, and monitor visitor access.
          </p>
          <form onSubmit={handleLogin} className="login-form">
            <label htmlFor="admin-pw">Admin Password</label>
            <div className="pw-input-wrap">
              <input
                id="admin-pw"
                type={showPw ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter admin password"
                autoFocus
                required
              />
              <button
                type="button"
                className="pw-toggle"
                onClick={() => setShowPw((s) => !s)}
                aria-label={showPw ? "Hide password" : "Show password"}
              >
                {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
            {loginError && <p className="login-error">{loginError}</p>}
            <button type="submit" className="btn-primary login-submit" disabled={loggingIn}>
              <KeyRound size={16} />
              <span>{loggingIn ? "Unlocking…" : "Enter Admin Dashboard"}</span>
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="admin-layout">
      <div className="admin-stage-wrap">
        <div ref={containerRef} className="admin-canvas-stage" />

        <div className="admin-stage-top">
          <div className="admin-badge-pill">
            <span className={`vault-status-dot ${boxOpen ? "open" : "locked"}`} />
            <strong>{boxOpen ? "DOOR OPEN" : "DOOR LOCKED"}</strong>
            <span className="storage-chip">
              <Database size={11} />
              {storageMode === "postgres" ? "Cloud Postgres" : "Local JSON"}
            </span>
          </div>

          <div className="admin-stage-controls">
            <button
              type="button"
              className="icon-pill"
              onClick={() => {
                sfx.muted = !muted;
                setMuted(!muted);
              }}
              aria-label="Toggle sound"
            >
              {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
            </button>
            <button
              type="button"
              className="icon-pill"
              onClick={() => sceneRef.current?.goToHeroView(false)}
              title="Reset view"
              aria-label="Reset camera"
            >
              <RotateCcw size={15} />
            </button>
            <a href="/" target="_blank" rel="noreferrer" className="icon-pill public-link-pill" style={{ textDecoration: "none" }}>
              <ExternalLink size={14} />
              <span>User View</span>
            </a>
          </div>
        </div>

        <div className="admin-door-cta">
          <button
            type="button"
            className={`btn-unlock-box ${boxOpen ? "is-open" : ""}`}
            onClick={() => {
              sfx.unlock();
              const next = !boxOpen;
              sceneRef.current?.setBoxOpen(next);
              if (!next) {
                setSelectedLetter(null);
                sceneRef.current?.setHighlightedLetter(null);
              }
            }}
          >
            {boxOpen ? <Lock size={17} /> : <LockOpen size={17} />}
            <span>{boxOpen ? "Close & Lock Post Box" : "Unlock & Open Post Box"}</span>
          </button>
          <p className="admin-door-hint">
            Viewing 3D jar: <strong>{selectedBoxSlug === "all" ? "main" : selectedBoxSlug}</strong> · Tap any letter to inspect.
          </p>
        </div>

        {toast && <div className="admin-toast">{toast}</div>}

        {selectedLetter && (
          <LetterReaderModal
            letter={selectedLetter}
            isAdmin
            onClose={() => {
              setSelectedLetter(null);
              sceneRef.current?.setHighlightedLetter(null);
            }}
            onToggleRead={() => toggleReadState(selectedLetter, !selectedLetter.isRead)}
            onDelete={() => deleteLetter(selectedLetter)}
          />
        )}
      </div>

      <aside className="admin-sidebar">
        <div className="sidebar-header">
          <div>
            <h2>Admin Control</h2>
            <p>Open On 2027 · Private Vault</p>
          </div>
          <div className="sidebar-header-icons">
            <button
              type="button"
              className="icon-btn-sm"
              onClick={async () => {
                await fetchOverview();
                showToast("Synced latest data.");
              }}
              title="Refresh data"
              aria-label="Refresh"
            >
              <RotateCcw size={15} />
            </button>
            <button type="button" className="icon-btn-sm" onClick={handleExportAll} title="Export JSON backup" aria-label="Export">
              <Download size={15} />
            </button>
            <button
              type="button"
              className="icon-btn-sm"
              onClick={() => {
                setPwMsg(null);
                setShowSettings((s) => !s);
              }}
              title="Settings"
              aria-label="Settings"
            >
              <Settings size={15} />
            </button>
            <button type="button" className="icon-btn-sm" onClick={handleLogout} title="Logout" aria-label="Logout">
              <LogOut size={15} />
            </button>
          </div>
        </div>

        <div className="stats-strip stats-4">
          <div className="stat-box">
            <strong>{stats.totalLetters}</strong>
            <span>Letters</span>
          </div>
          <div className="stat-box accent">
            <strong>{stats.unreadLetters}</strong>
            <span>Unread</span>
          </div>
          <div className="stat-box">
            <strong>{stats.totalBoxes}</strong>
            <span>Boxes</span>
          </div>
          <div className="stat-box">
            <strong>{stats.totalViews}</strong>
            <span>Visits</span>
          </div>
        </div>

        {showSettings && (
          <form className="settings-drawer" onSubmit={handleChangePassword}>
            <h3>Change Admin Password</h3>
            <input
              type="password"
              placeholder="Current password"
              value={currentPw}
              onChange={(e) => setCurrentPw(e.target.value)}
              required
            />
            <input
              type="password"
              placeholder="New password (min 6 chars)"
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              required
              minLength={6}
            />
            {pwMsg && <p className={`settings-msg ${pwMsg.ok ? "ok" : "err"}`}>{pwMsg.text}</p>}
            <div className="settings-actions">
              <button type="button" className="btn-ghost-sm" onClick={() => setShowSettings(false)}>
                Close
              </button>
              <button type="submit" className="btn-primary btn-sm">
                Update
              </button>
            </div>
          </form>
        )}

        {resetKeyResult && (
          <div className="settings-drawer" style={{ background: "#fffaf0" }}>
            <h3>New Owner Key for #{resetKeyResult.slug}</h3>
            <div className="copy-link-row">
              <input type="text" readOnly value={resetKeyResult.key} className="owner-key-value" />
              <button
                type="button"
                className="btn-primary btn-sm"
                onClick={() => {
                  navigator.clipboard?.writeText(resetKeyResult.key);
                  showToast("Copied new Owner Key!");
                }}
              >
                <Copy size={12} /> Copy
              </button>
            </div>
            <button type="button" className="btn-ghost-sm" onClick={() => setResetKeyResult(null)}>
              Done
            </button>
          </div>
        )}

        <div className="admin-nav-tabs">
          <button type="button" className={`admin-nav-tab ${tab === "inbox" ? "active" : ""}`} onClick={() => setTab("inbox")}>
            <Mail size={13} /> Inbox
          </button>
          <button type="button" className={`admin-nav-tab ${tab === "boxes" ? "active" : ""}`} onClick={() => setTab("boxes")}>
            <Box size={13} /> Boxes ({boxes.length})
          </button>
          <button type="button" className={`admin-nav-tab ${tab === "activity" ? "active" : ""}`} onClick={() => setTab("activity")}>
            <Activity size={13} /> Activity
          </button>
        </div>

        {tab === "inbox" && (
          <>
            <div className="inbox-controls">
              <div className="search-wrap">
                <Search size={14} />
                <input
                  type="text"
                  placeholder="Search sender, stamp, box, text…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <div className="filter-pills">
                <select
                  className="box-filter-select"
                  value={selectedBoxSlug}
                  onChange={(e) => setSelectedBoxSlug(e.target.value)}
                >
                  <option value="all">All Boxes</option>
                  {boxes.map((b) => (
                    <option key={b.slug} value={b.slug}>
                      {b.slug} ({b.letterCount})
                    </option>
                  ))}
                </select>
                {(["all", "unread", "read"] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    className={`filter-pill ${filter === f ? "active" : ""}`}
                    onClick={() => setFilter(f)}
                  >
                    {f === "all" ? "All" : f === "unread" ? "Unread" : "Read"}
                  </button>
                ))}
              </div>
            </div>

            <div className="inbox-list">
              {filteredLetters.length === 0 ? (
                <div className="inbox-empty">
                  <Mail size={26} />
                  <p>No letters found for this filter.</p>
                </div>
              ) : (
                filteredLetters.map((letter) => {
                  const snippet = (letter.pages[0] || "").replace(/\s+/g, " ").trim().slice(0, 68);
                  const hasDraw = (letter.drawings || []).some(Boolean);
                  return (
                    <button
                      key={letter.id}
                      type="button"
                      className={`inbox-card ${!letter.isRead ? "unread" : ""} ${selectedLetter?.id === letter.id ? "selected" : ""}`}
                      onClick={() => openLetterById(letter.id)}
                    >
                      <img className="inbox-card-stamp" src={getStampDataUrl(letter.stamp)} alt={letter.stamp.label} />
                      <div className="inbox-card-body">
                        <div className="inbox-card-top">
                          <strong>{letter.senderName}</strong>
                          {!letter.isRead && <span className="unread-dot" />}
                        </div>
                        <p className="inbox-snippet">
                          {snippet || (hasDraw ? "Hand-drawn artwork" : "(blank)")}
                        </p>
                        <div className="inbox-meta">
                          <span>#{letter.boxSlug}</span>
                          <span>·</span>
                          <span>{letter.pageCount} pg</span>
                          {hasDraw && <span>· Art</span>}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </>
        )}

        {tab === "boxes" && (
          <div className="inbox-list">
            {boxes.map((b) => {
              const url = b.slug === "main" ? `${window.location.origin}/` : `${window.location.origin}/b/${b.slug}`;
              return (
                <div key={b.slug} className="box-admin-card">
                  <div className="box-admin-top">
                    <div>
                      <strong>{b.title}</strong>
                      <span className="box-admin-slug">
                        /{b.slug === "main" ? "" : `b/${b.slug}`} · Key: {b.ownerKeyHint || "Admin"}
                      </span>
                    </div>
                    <span className={`box-status-badge ${b.timeReached ? "open" : "sealed"}`}>
                      {b.revealPubliclyOnUnlock ? "Public" : "Key Private"}
                    </span>
                  </div>
                  <div className="box-admin-metrics">
                    <span>{b.letterCount} letters</span>
                    <span>·</span>
                    <span>{b.viewsCount} visits</span>
                    <span>·</span>
                    <span>{b.sharesCount} shares</span>
                  </div>
                  <div className="box-admin-actions">
                    <button
                      type="button"
                      className="btn-ghost-sm"
                      onClick={() => {
                        navigator.clipboard?.writeText(url);
                        showToast(`Copied link for "${b.title}"`);
                      }}
                    >
                      <Copy size={12} /> Link
                    </button>
                    <button type="button" className="btn-ghost-sm" onClick={() => handleResetOwnerKey(b)}>
                      <KeyRound size={12} /> New Key
                    </button>
                    <button type="button" className="btn-ghost-sm" onClick={() => toggleUnlockTime(b)}>
                      {b.timeReached ? <Lock size={12} /> : <LockOpen size={12} />}
                      {b.timeReached ? "Re-seal" : "Open Time"}
                    </button>
                    <button type="button" className="btn-ghost-sm" onClick={() => togglePublicReveal(b)}>
                      <Globe size={12} />
                      {b.revealPubliclyOnUnlock ? "Make Private" : "Make Public"}
                    </button>
                    <button
                      type="button"
                      className="btn-ghost-sm"
                      onClick={() => {
                        setSelectedBoxSlug(b.slug);
                        setTab("inbox");
                      }}
                    >
                      Inbox
                    </button>
                    {b.slug !== "main" && (
                      <button type="button" className="btn-ghost-sm danger" onClick={() => deleteBox(b)} title="Delete box">
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {tab === "activity" && (
          <div className="inbox-list">
            {activity.length === 0 ? (
              <div className="inbox-empty">
                <Activity size={26} />
                <p>No visitor activity recorded yet.</p>
              </div>
            ) : (
              activity.map((ev) => (
                <div key={ev.id} className="activity-row">
                  <div className="activity-top">
                    <strong className={`ev-tag ev-${ev.eventType}`}>{ev.eventType.replace("_", " ")}</strong>
                    <span className="activity-time">
                      {new Date(ev.createdAt).toLocaleString("en-IN", {
                        hour: "2-digit",
                        minute: "2-digit",
                        day: "2-digit",
                        month: "short",
                      })}
                    </span>
                  </div>
                  <p className="activity-detail">{ev.detail || ev.path}</p>
                  <span className="activity-meta">
                    Box: #{ev.boxSlug || "main"} · {ev.device || "Browser"} · Visitor: {ev.visitorId?.slice(0, 6)}
                    {ev.refCode ? ` · ref=${ev.refCode}` : ""}
                  </span>
                </div>
              ))
            )}
          </div>
        )}
      </aside>
    </div>
  );
}
