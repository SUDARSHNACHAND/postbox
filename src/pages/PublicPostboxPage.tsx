import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eraser,
  Feather,
  FoldVertical,
  Keyboard,
  Lock,
  LockOpen,
  MailOpen,
  Palette,
  PenTool,
  Plus,
  RotateCcw,
  Send,
  Share2,
  Trash2,
  Undo2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { PostboxScene } from "../scene/PostboxScene";
import { StampDrawer } from "../components/StampDrawer";
import { ShareCreateModal } from "../components/ShareCreateModal";
import { LetterReaderModal } from "../components/LetterReaderModal";
import { getStampDataUrl } from "../stamps/stamps";
import type { AppPhase, BoxInfo, DrawTool, PublicEnvelope, StampSpec } from "../types";
import { sfx } from "../audio/sfx";

const INK_OPTIONS = [
  { hex: "#1a2847", name: "Midnight Blue" },
  { hex: "#232328", name: "Charcoal" },
  { hex: "#2b2118", name: "Sepia" },
  { hex: "#5b1a2a", name: "Burgundy" },
  { hex: "#184237", name: "Forest" },
];

const DRAW_COLORS = [
  "#c42d1e", "#d97706", "#e6b800", "#c83b6d", "#1d4f91",
  "#0f766e", "#184237", "#752c7a", "#5c3d2e", "#1f2329",
];

const PAPER_OPTIONS = [
  { hex: "#fbf8f1", name: "Cotton Cream" },
  { hex: "#f6efe2", name: "Warm Parchment" },
  { hex: "#ffffff", name: "Crisp White" },
];

interface PublicPostboxPageProps {
  boxSlug: string;
  onNavigateBox: (slug: string) => void;
}

function formatCountdown(msLeft: number): string {
  if (msLeft <= 0) return "Unlocked!";
  const totalSec = Math.floor(msLeft / 1000);
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d}d ${pad(h)}h ${pad(m)}m ${pad(s)}s`;
}

export function PublicPostboxPage({ boxSlug, onNavigateBox }: PublicPostboxPageProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<PostboxScene | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const isPostingLocalRef = useRef(false);
  const localPostedIdsRef = useRef<Set<string>>(new Set());
  const toastTimerRef = useRef<number | null>(null);
  const clockOffsetRef = useRef(0); // serverNow - clientNow

  const [boxInfo, setBoxInfo] = useState<BoxInfo | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [boxDoorOpen, setBoxDoorOpen] = useState(false);
  const [countdownText, setCountdownText] = useState("");
  const [letters, setLetters] = useState<PublicEnvelope[]>([]);
  const [loading, setLoading] = useState(true);
  const [muted, setMuted] = useState(false);
  const [phase, setPhase] = useState<AppPhase>("idle");

  // Multi-page writing & drawing state
  const [pages, setPages] = useState<string[]>([""]);
  const [drawFlags, setDrawFlags] = useState<boolean[]>([false]);
  const [activePage, setActivePage] = useState(0);
  const [drawTool, setDrawTool] = useState<DrawTool>("type");
  const [drawColor, setDrawColor] = useState("#c42d1e");
  const [brushSize, setBrushSize] = useState(7);
  const [inkColor, setInkColor] = useState("#1a2847");
  const [paperTint, setPaperTint] = useState("#fbf8f1");
  const [senderName, setSenderName] = useState("");
  const [pageOverflow, setPageOverflow] = useState(false);
  const [selectedStamp, setSelectedStamp] = useState<StampSpec | null>(null);

  const [showShareModal, setShowShareModal] = useState(false);
  const [showUnlockedTray, setShowUnlockedTray] = useState(false);
  const [readingLetter, setReadingLetter] = useState<PublicEnvelope | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState<{ kind: "lock" | "info" | "success" | "error"; text: string } | null>(null);

  const refCodeParam = useMemo(() => {
    const p = new URLSearchParams(window.location.search);
    return p.get("ref") || undefined;
  }, [boxSlug]);

  const showToast = useCallback((kind: "lock" | "info" | "success" | "error", text: string, ms = 4200) => {
    setToast({ kind, text });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), ms);
  }, []);

  const trackSilent = useCallback(
    (event: string, detail?: string) => {
      fetch(`/api/boxes/${encodeURIComponent(boxSlug)}/track`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ event, refCode: refCodeParam, detail }),
      }).catch(() => {});
    },
    [boxSlug, refCodeParam],
  );

  // Live countdown ticker synced with server clock!
  useEffect(() => {
    if (!boxInfo) return;
    const tick = () => {
      const serverNow = Date.now() + clockOffsetRef.current;
      const msLeft = Date.parse(boxInfo.unlockAt) - serverNow;
      if (msLeft <= 0) {
        setCountdownText("Unlocked!");
        if (!isUnlocked && boxInfo.revealPubliclyOnUnlock) {
          // Time just hit Jan 1, 2027 00:00 IST — refresh to pull full letters from server!
          fetch(`/api/boxes/${encodeURIComponent(boxSlug)}?silent=1`)
            .then((r) => r.json())
            .then((d) => {
              if (d.isUnlocked) {
                setIsUnlocked(true);
                setLetters(d.letters || []);
                sceneRef.current?.setPublicUnlockAllowed(true);
                showToast("success", "Happy New Year 2027! The post box is now unlocked — open & read!");
                sfx.chime();
              }
            })
            .catch(() => {});
        }
      } else {
        setCountdownText(formatCountdown(msLeft));
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [boxInfo, isUnlocked, boxSlug, showToast]);

  // Boot 3D scene & fetch this box's real contents (0 letters when empty!)
  useEffect(() => {
    let active = true;
    let scene: PostboxScene | null = null;
    let evtSource: EventSource | null = null;
    let pollId: number | null = null;

    setLoading(true);
    setNotFound(false);
    setPhase("idle");
    setBoxDoorOpen(false);
    setShowUnlockedTray(false);
    setReadingLetter(null);

    const boot = async () => {
      let fetchedBox: BoxInfo | null = null;
      let fetchedLetters: PublicEnvelope[] = [];
      let unlocked = false;

      try {
        const qs = refCodeParam ? `?ref=${encodeURIComponent(refCodeParam)}` : "";
        const resp = await fetch(`/api/boxes/${encodeURIComponent(boxSlug)}${qs}`);
        if (resp.status === 404) {
          if (active) {
            setNotFound(true);
            setLoading(false);
          }
          return;
        }
        if (resp.ok) {
          const data = await resp.json();
          fetchedBox = data.box;
          fetchedLetters = Array.isArray(data.letters) ? data.letters : [];
          unlocked = Boolean(data.isUnlocked);
          if (data.serverNow) {
            clockOffsetRef.current = Date.parse(data.serverNow) - Date.now();
          }
        }
      } catch {
        // graceful offline fallback
      }

      if (!active || !containerRef.current) return;
      setBoxInfo(fetchedBox);
      setLetters(fetchedLetters);
      setIsUnlocked(unlocked);

      scene = new PostboxScene({
        container: containerRef.current,
        mode: "public",
        onPaperClick: () => {
          trackSilent("write_started");
          setPhase("writing");
        },
        onLockedClick: () => {
          if (!unlocked) {
            trackSilent("lock_clicked");
            const dateStr = fetchedBox
              ? new Date(fetchedBox.unlockAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })
              : "Jan 1, 2027";
            showToast(
              "lock",
              `Sealed until ${dateStr}! Keep dropping letters & drawings inside.`,
              4600,
            );
          }
        },
        onSelectLetter: (letterId) => {
          openUnlockedLetter(letterId);
        },
        onBoxDoorChanged: (open) => {
          setBoxDoorOpen(open);
          if (open) {
            trackSilent("unlock_opened");
            setShowUnlockedTray(true);
          } else {
            setShowUnlockedTray(false);
            setReadingLetter(null);
          }
        },
        onOverflowChange: (ov) => setPageOverflow(ov),
        onDrawingChange: (pgIdx, hasArt) => {
          setDrawFlags((prev) => {
            const next = [...prev];
            next[pgIdx] = hasArt;
            return next;
          });
        },
        onPhaseAnimDone: (nextPhase) => {
          setPhase(nextPhase);
          if (nextPhase === "posted") {
            isPostingLocalRef.current = false;
            showToast("success", "Sealed & dropped live into the transparent post box!");
            setPages([""]);
            setDrawFlags([false]);
            setActivePage(0);
            setDrawTool("type");
            setSelectedStamp(null);
            setSenderName("");
            setPageOverflow(false);
          }
        },
      });
      scene.setPublicUnlockAllowed(unlocked);
      sceneRef.current = scene;
      await scene.init(fetchedLetters);
      if (active) setLoading(false);

      // Live updates via SSE (local / persistent server)
      evtSource = new EventSource(`/api/events?box=${encodeURIComponent(boxSlug)}`);
      evtSource.addEventListener("new-letter", (ev) => {
        try {
          const env: PublicEnvelope = JSON.parse((ev as MessageEvent).data);
          if (env.boxSlug && env.boxSlug !== boxSlug) return;
          if (isPostingLocalRef.current || localPostedIdsRef.current.has(env.id)) return;
          setLetters((prev) => (prev.some((l) => l.id === env.id) ? prev : [...prev, env]));
          scene?.addRemoteLetter(env);
        } catch {
          // ignore
        }
      });
      evtSource.addEventListener("letter-removed", (ev) => {
        try {
          const { id } = JSON.parse((ev as MessageEvent).data);
          if (id) {
            scene?.removeLetter(id);
            setLetters((prev) => prev.filter((l) => l.id !== id));
          }
        } catch {
          // ignore
        }
      });

      // Gentle background poll for Vercel serverless deployments (where SSE doesn't persist)
      pollId = window.setInterval(async () => {
        if (isPostingLocalRef.current) return;
        try {
          const r = await fetch(`/api/boxes/${encodeURIComponent(boxSlug)}?silent=1`);
          if (!r.ok) return;
          const d = await r.json();
          const serverList: PublicEnvelope[] = Array.isArray(d.letters) ? d.letters : [];
          setLetters((prev) => {
            const existingIds = new Set(prev.map((x) => x.id));
            serverList.forEach((env) => {
              if (!existingIds.has(env.id) && !localPostedIdsRef.current.has(env.id)) {
                scene?.addRemoteLetter(env);
              }
            });
            return serverList;
          });
          if (d.isUnlocked && !unlocked) {
            unlocked = true;
            setIsUnlocked(true);
            scene?.setPublicUnlockAllowed(true);
          }
        } catch {
          // ignore poll failures
        }
      }, 15_000);
    };

    boot();

    return () => {
      active = false;
      evtSource?.close();
      if (pollId) window.clearInterval(pollId);
      scene?.dispose();
      sceneRef.current = null;
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, [boxSlug, refCodeParam, showToast, trackSilent]); // eslint-disable-line react-hooks/exhaustive-deps

  const openUnlockedLetter = async (letterId: string) => {
    try {
      const resp = await fetch(`/api/boxes/${encodeURIComponent(boxSlug)}/letters/${encodeURIComponent(letterId)}`);
      if (resp.status === 403) {
        showToast("lock", "This post box is still sealed until unlock time.");
        return;
      }
      if (!resp.ok) return;
      const { letter } = await resp.json();
      setReadingLetter(letter);
      sceneRef.current?.setHighlightedLetter(letter.id);
      sfx.paperRustle(0.3, 0.09);
    } catch {
      showToast("error", "Could not open letter.");
    }
  };

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    if (phase === "writing") {
      scene.setPhase("writing");
      scene.updateWritingPaper(pages[activePage] || "", activePage + 1, pages.length, inkColor, paperTint, false);
      if (drawTool === "type") window.setTimeout(() => textareaRef.current?.focus(), 200);
    } else if (phase === "idle" || phase === "posted") {
      scene.setPhase(phase);
    }
  }, [phase]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!sceneRef.current || phase !== "writing") return;
    sceneRef.current.updateWritingPaper(
      pages[activePage] || "",
      activePage + 1,
      pages.length,
      inkColor,
      paperTint,
      false,
    );
  }, [activePage, pages.length, inkColor, paperTint]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    sceneRef.current?.setDrawTool(drawTool);
    if (drawTool === "type" && phase === "writing") {
      window.setTimeout(() => textareaRef.current?.focus(), 60);
    }
  }, [drawTool, phase]);

  useEffect(() => {
    sceneRef.current?.setDrawColor(drawColor);
  }, [drawColor]);

  useEffect(() => {
    sceneRef.current?.setBrushSize(brushSize);
  }, [brushSize]);

  useEffect(() => {
    document.fonts?.ready.then(() => {
      sceneRef.current?.updateWritingPaper(
        pages[activePage] || "",
        activePage + 1,
        pages.length,
        inkColor,
        paperTint,
        false,
      );
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleTextChange = (val: string) => {
    sfx.unlock();
    const prevLen = (pages[activePage] || "").length;
    const didType = val.length > prevLen;
    setPages((prev) => {
      const next = [...prev];
      next[activePage] = val;
      return next;
    });
    sceneRef.current?.updateWritingPaper(val, activePage + 1, pages.length, inkColor, paperTint, didType);
  };

  const handleAddPage = () => {
    sfx.unlock();
    const nextIdx = pages.length;
    setPages((prev) => [...prev, ""]);
    setDrawFlags((prev) => [...prev, false]);
    setActivePage(nextIdx);
    sceneRef.current?.triggerPageFlipCue();
    if (drawTool === "type") window.setTimeout(() => textareaRef.current?.focus(), 80);
  };

  const handleRemovePage = (idx: number) => {
    if (pages.length <= 1) return;
    sceneRef.current?.removeDrawingPage(idx, pages.length - 1);
    setPages((prev) => prev.filter((_, i) => i !== idx));
    setDrawFlags((prev) => prev.filter((_, i) => i !== idx));
    setActivePage((curr) => Math.max(0, curr >= idx ? curr - 1 : curr));
    sceneRef.current?.triggerPageFlipCue();
  };

  const hasContent =
    pages.some((p) => p.trim().length > 0) || drawFlags.some((f) => f);

  const handleCompleteAndFold = () => {
    if (!hasContent) {
      showToast("error", "Write a message or draw with pen/crayons before folding!");
      return;
    }
    sfx.unlock();
    setPhase("folding");
    sceneRef.current?.triggerFold(paperTint);
  };

  const handleUnfoldToEdit = () => {
    sfx.unlock();
    sceneRef.current?.triggerUnfold();
  };

  const handleSelectStamp = (stamp: StampSpec) => {
    sfx.unlock();
    setSelectedStamp(stamp);
    sceneRef.current?.applyStamp(stamp, paperTint);
  };

  const handlePostLetter = async () => {
    if (!selectedStamp) {
      showToast("info", "Select a vintage or custom stamp on the right to paste top-left!");
      return;
    }
    if (submitting) return;
    setSubmitting(true);
    isPostingLocalRef.current = true;
    try {
      const drawings = sceneRef.current?.getDrawingDataUrls(pages.length) || [];
      const resp = await fetch(`/api/boxes/${encodeURIComponent(boxSlug)}/letters`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pages: pages.map((p) => p.trimEnd()),
          drawings,
          stamp: selectedStamp,
          senderName: senderName.trim() || "Anonymous",
          inkColor,
          paperTint,
          refCode: refCodeParam,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        isPostingLocalRef.current = false;
        showToast("error", data.error || "Could not post letter.");
        setSubmitting(false);
        return;
      }
      const env: PublicEnvelope = data.envelope;
      localPostedIdsRef.current.add(env.id);
      setLetters((prev) => [...prev, env]);
      setPhase("posting");
      await sceneRef.current?.triggerPostAnimation(env);
    } catch {
      isPostingLocalRef.current = false;
      showToast("error", "Could not reach server. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  if (notFound) {
    return (
      <div className="admin-login-screen">
        <div className="admin-login-card">
          <h1>Post Box Not Found</h1>
          <p className="login-subtitle">This shared post box link doesn't exist or was removed.</p>
          <button type="button" className="btn-primary" onClick={() => onNavigateBox("main")}>
            Go to Main 2027 Post Box
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="atelier-shell">
      <div ref={containerRef} className="canvas-stage" />

      {loading && (
        <div className="loading-curtain">
          <div className="loading-emblem">POST BOX · அஞ்சல் பெட்டி</div>
          <p>Preparing crystal-clear glass post box…</p>
        </div>
      )}

      {/* Top clean HUD — ZERO Hindi, ZERO admin controls exposed! */}
      <header className="hud-topbar">
        <div className="brand-pill">
          <span className="brand-mark" aria-hidden="true">🫙</span>
          <div className="brand-text">
            <strong>{boxInfo?.title || "POST BOX · அஞ்சல் பெட்டி"}</strong>
            <span>{boxInfo ? `அஞ்சல் பெட்டி · By ${boxInfo.creatorName}` : "New Year 2027 Capsule"}</span>
          </div>
          <span className="live-counter" title="Letters currently inside the glass container">
            <span className="live-dot" />
            {letters.length === 0 ? "Empty box" : `${letters.length} ${letters.length === 1 ? "letter" : "letters"}`}
          </span>
        </div>

        <div className="hud-actions">
          {boxInfo && (
            <div className={`countdown-pill ${isUnlocked ? "is-open" : ""}`} title="Time until everyone can open & read">
              {isUnlocked ? <LockOpen size={14} /> : <Clock size={14} />}
              <span>{isUnlocked ? "OPEN · Jan 1, 2027!" : countdownText}</span>
            </div>
          )}

          <button
            type="button"
            className="icon-pill"
            onClick={() => {
              sfx.muted = !muted;
              setMuted(!muted);
            }}
            title={muted ? "Unmute" : "Mute"}
            aria-label={muted ? "Unmute" : "Mute"}
          >
            {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>

          <button
            type="button"
            className="icon-pill"
            onClick={() => sceneRef.current?.goToHeroView(false)}
            title="Reset camera view"
            aria-label="Reset camera"
          >
            <RotateCcw size={16} />
          </button>

          {boxInfo && (
            <button
              type="button"
              className="admin-link-pill share-pill"
              onClick={() => setShowShareModal(true)}
            >
              <Share2 size={14} />
              <span>Share / Create Box</span>
            </button>
          )}
        </div>
      </header>

      {toast && (
        <div className={`toast-banner toast-${toast.kind}`} role="status">
          {toast.kind === "lock" && <Lock size={16} />}
          {toast.kind === "success" && <CheckCircle2 size={16} />}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Phase 1: Idle / Hero */}
      {(phase === "idle" || phase === "posted") && !loading && (
        <div className="hud-bottom-idle">
          <div className="idle-cta-row">
            <button
              type="button"
              className="cta-write"
              onClick={() => {
                sfx.unlock();
                trackSilent("write_started");
                setPhase("writing");
              }}
            >
              <Feather size={18} />
              <span>Write or Draw a Letter</span>
            </button>

            {isUnlocked && letters.length > 0 && (
              <button
                type="button"
                className="btn-unlock-box public-unlock-btn"
                onClick={() => {
                  sfx.unlock();
                  sceneRef.current?.setBoxOpen(!boxDoorOpen);
                }}
              >
                {boxDoorOpen ? <Lock size={16} /> : <MailOpen size={16} />}
                <span>{boxDoorOpen ? "Close Post Box" : "Open & Read Letters"}</span>
              </button>
            )}
          </div>
          <p className="hud-hint">
            {isUnlocked
              ? "Happy New Year 2027! Open the glass post box to read every letter & drawing."
              : letters.length === 0
                ? "The glass container is empty — be the first to drop a letter or drawing!"
                : "Drag to orbit 360° · Keep sending wishes anytime · Unlocks Jan 1, 2027"}
          </p>
        </div>
      )}

      {/* Unlocked letters quick drawer (Jan 1, 2027+ only!) */}
      {isUnlocked && boxDoorOpen && showUnlockedTray && letters.length > 0 && (
        <aside className="unlocked-tray">
          <div className="unlocked-tray-head">
            <strong>Letters Inside ({letters.length})</strong>
            <button type="button" className="dock-close-btn" onClick={() => setShowUnlockedTray(false)} aria-label="Hide list">
              <X size={14} />
            </button>
          </div>
          <div className="unlocked-tray-list">
            {letters.map((l) => (
              <button
                key={l.id}
                type="button"
                className="inbox-card"
                onClick={() => openUnlockedLetter(l.id)}
              >
                <img className="inbox-card-stamp" src={getStampDataUrl(l.stamp)} alt={l.stamp.label} />
                <div className="inbox-card-body">
                  <strong>{l.senderName || "Anonymous"}</strong>
                  <span className="inbox-meta">
                    {l.pageCount} {l.pageCount === 1 ? "page" : "pages"} · {l.stamp.label}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </aside>
      )}

      {/* Phase 2: Writing & Direct-on-Paper Pen/Crayon Drawing Dock */}
      {phase === "writing" && (
        <section className="writing-dock" aria-label="Letter writing and drawing controls">
          <div className="writing-dock-top">
            {/* Page Tabs */}
            <div className="page-tabs">
              {pages.map((_, idx) => (
                <div key={idx} className={`page-tab ${idx === activePage ? "active" : ""}`}>
                  <button
                    type="button"
                    className="page-tab-btn"
                    onClick={() => {
                      setActivePage(idx);
                      sceneRef.current?.triggerPageFlipCue();
                    }}
                  >
                    Pg {idx + 1}
                    {drawFlags[idx] ? " •" : ""}
                  </button>
                  {pages.length > 1 && (
                    <button
                      type="button"
                      className="page-del-btn"
                      onClick={() => handleRemovePage(idx)}
                      aria-label={`Remove Page ${idx + 1}`}
                    >
                      <Trash2 size={11} />
                    </button>
                  )}
                </div>
              ))}
              <button
                type="button"
                className={`add-page-btn ${pageOverflow ? "pulse-attention" : ""}`}
                onClick={handleAddPage}
              >
                <Plus size={14} /> Add Page
              </button>
            </div>

            {/* Tool Mode Switcher: Type / Pen Draw / Crayon / Eraser */}
            <div className="tool-switcher" role="tablist" aria-label="Writing and drawing tools">
              {(
                [
                  { id: "type", label: "Type", icon: Keyboard },
                  { id: "pen", label: "Pen Draw", icon: PenTool },
                  { id: "crayon", label: "Crayon", icon: Palette },
                  { id: "eraser", label: "Eraser", icon: Eraser },
                ] as const
              ).map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  className={`tool-btn ${drawTool === id ? "active" : ""}`}
                  onClick={() => {
                    sfx.unlock();
                    setDrawTool(id);
                  }}
                >
                  <Icon size={13} />
                  <span>{label}</span>
                </button>
              ))}

              <button
                type="button"
                className="dock-close-btn"
                onClick={() => {
                  setDrawTool("type");
                  setPhase("idle");
                }}
                aria-label="Cancel writing"
              >
                <X size={15} />
              </button>
            </div>
          </div>

          {/* Mode Body: Typing OR Drawing/Crayons Palette */}
          {drawTool === "type" ? (
            <div className="writing-input-row">
              <div className="page-nav-inline">
                <button
                  type="button"
                  disabled={activePage === 0}
                  onClick={() => setActivePage((p) => Math.max(0, p - 1))}
                  aria-label="Previous page"
                >
                  <ChevronLeft size={16} />
                </button>
                <button
                  type="button"
                  disabled={activePage >= pages.length - 1}
                  onClick={() => setActivePage((p) => Math.min(pages.length - 1, p + 1))}
                  aria-label="Next page"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
              <textarea
                ref={textareaRef}
                className="live-typing-input"
                value={pages[activePage] || ""}
                onChange={(e) => handleTextChange(e.target.value)}
                placeholder={`Type on Page ${activePage + 1} (English or தமிழ்) — watch the fountain pen write live! Or switch to Pen Draw / Crayon to sketch with your mouse or finger.`}
                rows={2}
                autoFocus
              />
            </div>
          ) : (
            <div className="draw-toolbar">
              <div className="draw-palette">
                {DRAW_COLORS.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    className={`mini-swatch ${drawColor === hex && drawTool !== "eraser" ? "active" : ""}`}
                    style={{ background: hex }}
                    onClick={() => {
                      setDrawColor(hex);
                      if (drawTool === "eraser") setDrawTool("crayon");
                    }}
                    aria-label={`Color ${hex}`}
                  />
                ))}
              </div>
              <div className="draw-controls-right">
                <label className="brush-slider">
                  <span>Size</span>
                  <input
                    type="range"
                    min={3}
                    max={22}
                    value={brushSize}
                    onChange={(e) => setBrushSize(Number(e.target.value))}
                  />
                </label>
                <button
                  type="button"
                  className="btn-ghost-sm"
                  onClick={() => sceneRef.current?.undoDrawing(activePage)}
                  title="Undo last stroke"
                >
                  <Undo2 size={13} /> Undo
                </button>
                <button
                  type="button"
                  className="btn-ghost-sm danger"
                  onClick={() => sceneRef.current?.clearDrawing(activePage)}
                  title="Clear drawings on this page"
                >
                  Clear
                </button>
              </div>
              <p className="draw-tip">
                {drawTool === "crayon"
                  ? "Crayon active — drag your mouse or finger directly on the 3D paper above!"
                  : drawTool === "eraser"
                    ? "Eraser active — drag over strokes on the paper to erase."
                    : "Pen Draw active — drag directly on the 3D paper above to sketch!"}
              </p>
            </div>
          )}

          {/* Bottom dock row */}
          <div className="writing-dock-bottom">
            <div className="dock-left-meta">
              <label className="sender-inline">
                <span>Your Name:</span>
                <input
                  type="text"
                  maxLength={80}
                  value={senderName}
                  onChange={(e) => setSenderName(e.target.value)}
                  placeholder="Anonymous"
                />
              </label>
              <div className="swatch-inline" title="Typing Ink">
                {INK_OPTIONS.map((opt) => (
                  <button
                    key={opt.hex}
                    type="button"
                    className={`mini-swatch ${inkColor === opt.hex ? "active" : ""}`}
                    style={{ background: opt.hex }}
                    onClick={() => setInkColor(opt.hex)}
                    title={opt.name}
                    aria-label={opt.name}
                  />
                ))}
              </div>
              <div className="divider-v" />
              <div className="swatch-inline" title="Paper Tint">
                {PAPER_OPTIONS.map((opt) => (
                  <button
                    key={opt.hex}
                    type="button"
                    className={`mini-swatch paper-swatch ${paperTint === opt.hex ? "active" : ""}`}
                    style={{ background: opt.hex }}
                    onClick={() => setPaperTint(opt.hex)}
                    title={opt.name}
                    aria-label={opt.name}
                  />
                ))}
              </div>
            </div>

            <div className="dock-footer-actions">
              {pageOverflow && <span className="overflow-warning">Page full — + Add Page!</span>}
              <button
                type="button"
                className="btn-primary"
                onClick={handleCompleteAndFold}
                disabled={!hasContent}
              >
                <FoldVertical size={16} />
                <span>Complete &amp; Fold</span>
              </button>
            </div>
          </div>
        </section>
      )}

      {phase === "folding" && (
        <div className="phase-pill-bottom">Folding letter — bottom up, then top down…</div>
      )}

      {phase === "stamping" && (
        <>
          <StampDrawer selectedStamp={selectedStamp} onSelectStamp={handleSelectStamp} />
          <div className="stamp-bottom-bar">
            <button type="button" className="btn-secondary" onClick={handleUnfoldToEdit}>
              <ArrowLeft size={15} />
              <span>Unfold &amp; Edit</span>
            </button>
            <div className="stamp-status-text">
              {selectedStamp ? (
                <>
                  Stamped top-left with <strong>{selectedStamp.label}</strong> ({selectedStamp.denomination})
                </>
              ) : (
                <>Choose a vintage or custom stamp on the right to paste top-left →</>
              )}
            </div>
            <button
              type="button"
              className="btn-primary btn-post"
              disabled={!selectedStamp || submitting}
              onClick={handlePostLetter}
            >
              <Send size={15} />
              <span>{submitting ? "Sealing…" : "Put in Post Box"}</span>
            </button>
          </div>
        </>
      )}

      {phase === "posting" && (
        <div className="phase-pill-bottom">
          Dropping sealed letter through the mail slot into the glass container…
        </div>
      )}

      {showShareModal && boxInfo && (
        <ShareCreateModal
          currentBox={boxInfo}
          onClose={() => setShowShareModal(false)}
          onOpenBox={(slug) => onNavigateBox(slug)}
          onShared={(detail) => trackSilent("share_copied", detail)}
        />
      )}

      {readingLetter && (
        <LetterReaderModal
          letter={readingLetter}
          onClose={() => {
            setReadingLetter(null);
            sceneRef.current?.setHighlightedLetter(null);
          }}
        />
      )}
    </div>
  );
}
