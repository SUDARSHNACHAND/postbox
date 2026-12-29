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

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3600);
  }, []);

  useEffect(() => {
    fetch("/api/admin/session")
      .then((r) => r.json())
      .then((d) => setAuthenticated(Boolean(d.authenticated)))
      .catch(() => setAuthenticated(false))
      .finally(() => setAuthChecked(true));
  }, []);

  const fetchOverview = useCallback(async () => {
    const resp = await fetch("/api/admin/overview");
    if (resp.status === 401) {
      setAuthenticated(false);
      return null;
    }
    const data = await resp.json();
    setStorageMode(data.storageMode || "local-json");
    setStats(data.stats);
    setBoxes(data.boxes || []);
    setLetters(data.letters || []);
    setActivity(data.activity || []);
    return data.letters as FullLetter[];
  }, []);

  // Boot 3D scene showing letters for selectedBoxSlug (or main box when "all")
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
          showToast("Click 'Unlock & Open Post Box' with your brass key to read letters!");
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
          showToast("New letter just dropped in!");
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

  // Sync 3D glass container when Admin filters by a specific box!
  useEffect(() => {
    if (!sceneRef.current) return;
    const targetSlug = selectedBoxSlug === "all" ? "main" : selectedBoxSlug;
    const envs: PublicEnvelope[] = letters
      .filter((l) => l.boxSlug === targetSlug)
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
  }, [selectedBoxSlug]); // eslint-disable-line react-hooks/exhaustive-deps

  const openLetterById = async (id: string) => {
    if (!sceneRef.current?.isBoxOpen()) {
      sceneRef.current?.setBoxOpen(true);
    }
    const resp = await fetch(`/api/admin/letters/${encodeURIComponent(id)}`);
    if (!resp.ok) return;
    const { letter }: { letter: FullLetter } = await resp.json();
    setSelectedLetter(letter);
    sceneRef.current?.setHighlightedLetter(letter.id);
    sfx.paperRustle(0.3, 0.09);
    if (!letter.isRead) {
      await toggleReadState(letter, true, false);
    }
  };

  const toggleReadState = async (letter: FullLetter, readValue: boolean, notify = true) => {
    const resp = await fetch(`/api/admin/letters/${encodeURIComponent(letter.id)}/read`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isRead: readValue }),
    });
    if (!resp.ok) return;
    const { letter: updated }: { letter: FullLetter } = await resp.json();
    setSelectedLetter((cur) => (cur?.id === updated.id ? updated : cur));
    await fetchOverview();
    if (notify) showToast(readValue ? "Marked as read." : "Marked as unread.");
  };

  const deleteLetter = async (letter: FullLetter) => {
    if (!window.confirm(`Permanently delete this letter from ${letter.senderName}?`)) return;
    const resp = await fetch(`/api/admin/letters/${encodeURIComponent(letter.id)}`, { method: "DELETE" });
    if (!resp.ok) return;
    sceneRef.current?.removeLetter(letter.id);
    if (selectedLetter?.id === letter.id) setSelectedLetter(null);
    await fetchOverview();
    showToast("Letter deleted.");
  };

  const togglePublicUnlockForBox = async (box: BoxSummary) => {
    const nextUnlockAt = box.isUnlockedForPublic
      ? "2026-12-31T18:30:00.000Z" // Re-seal until Jan 1, 2027 00:00 IST
      : new Date(Date.now() - 60_000).toISOString(); // Unlock immediately for everyone
    const resp = await fetch(`/api/admin/boxes/${encodeURIComponent(box.slug)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ unlockAt: nextUnlockAt }),
    });
    if (resp.ok) {
      await fetchOverview();
      showToast(
        box.isUnlockedForPublic
          ? `"${box.title}" re-sealed until Jan 1, 2027.`
          : `"${box.title}" unlocked for everyone!`,
      );
    }
  };

  const deleteBox = async (box: BoxSummary) => {
    if (box.slug === "main") return;
    if (!window.confirm(`Delete "${box.title}" and all ${box.letterCount} letters inside it?`)) return;
    const resp = await fetch(`/api/admin/boxes/${encodeURIComponent(box.slug)}`, { method: "DELETE" });
    if (resp.ok) {
      if (selectedBoxSlug === box.slug) setSelectedBoxSlug("all");
      await fetchOverview();
      showToast(`Deleted "${box.title}".`);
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
  };

  const handleExportAll = () => {
    const blob = new Blob([JSON.stringify({ boxes, letters, activity }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `postbox-admin-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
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
      <div className="admin-login-screen">
        <div className="loading-emblem">POST BOX · Admin Vault</div>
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
            Private control center to unlock letters before Jan 1, 2027, manage shared boxes, and monitor visitor access.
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
          <p className="login-footnote">
            Default local password: <code>postbox2027</code> (set <code>ADMIN_PASSWORD</code> on Vercel).
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="admin-layout">
      {/* Left/Center 3D Transparent Post Box */}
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
              <span>Preview User View</span>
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
            Viewing 3D jar: <strong>{selectedBoxSlug === "all" ? "main" : selectedBoxSlug}</strong> · Admin can inspect all letters before Jan 1, 2027.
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

      {/* Right Sidebar: Inbox / Boxes / Visitor Activity */}
      <aside className="admin-sidebar">
        <div className="sidebar-header">
          <div>
            <h2>Admin Control</h2>
            <p>POST BOX · Private Monitoring</p>
          </div>
          <div className="sidebar-header-icons">
            <button type="button" className="icon-btn-sm" onClick={fetchOverview} title="Refresh data" aria-label="Refresh">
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

        {/* Sidebar Navigation Tabs */}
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
                  <p>No letters yet. Drop one from the public view!</p>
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
                      <span className="box-admin-slug">/{b.slug === "main" ? "" : `b/${b.slug}`} · ref: {b.refCode}</span>
                    </div>
                    <span className={`box-status-badge ${b.isUnlockedForPublic ? "open" : "sealed"}`}>
                      {b.isUnlockedForPublic ? "Open" : "Sealed"}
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
                      <Copy size={12} /> Copy
                    </button>
                    <button type="button" className="btn-ghost-sm" onClick={() => togglePublicUnlockForBox(b)}>
                      {b.isUnlockedForPublic ? <Lock size={12} /> : <LockOpen size={12} />}
                      {b.isUnlockedForPublic ? "Re-seal" : "Unlock Now"}
                    </button>
                    <button
                      type="button"
                      className="btn-ghost-sm"
                      onClick={() => {
                        setSelectedBoxSlug(b.slug);
                        setTab("inbox");
                      }}
                    >
                      View
                    </button>
                    {b.slug !== "main" && (
                      <button type="button" className="btn-ghost-sm danger" onClick={() => deleteBox(b)}>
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
