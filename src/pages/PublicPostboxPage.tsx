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
  KeyRound,
  Keyboard,
  Lock,
  LockOpen,
  MailCheck,
  MailOpen,
  Music,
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
import { bgm } from "../audio/bgm";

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

interface LocalSentReceipt {
  id: string;
  pageCount: number;
  stamp: StampSpec;
  createdAt: string;
  preview: string;
}

interface PublicPostboxPageProps {
  boxSlug: string;
  onNavigateBox: (slug: string) => void;
}

function formatCountdown(msLeft: number): string {
  if (msLeft <= 0) return "Jan 1, 2027!";
  const totalSec = Math.floor(msLeft / 1000);
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d}d ${pad(h)}h ${pad(m)}m ${pad(s)}s`;
}

function loadSentReceipts(slug: string): LocalSentReceipt[] {
  try {
    const raw = localStorage.getItem(`pb_sent_${slug}`);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveSentReceipt(slug: string, receipt: LocalSentReceipt) {
  try {
    const list = [receipt, ...loadSentReceipts(slug)].slice(0, 30);
    localStorage.setItem(`pb_sent_${slug}`, JSON.stringify(list));
  } catch {
    // ignore storage quota errors
  }
}

export function PublicPostboxPage({ boxSlug, onNavigateBox }: PublicPostboxPageProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<PostboxScene | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const isPostingLocalRef = useRef(false);
  const localPostedIdsRef = useRef<Set<string>>(new Set());
  const toastTimerRef = useRef<number | null>(null);
  const clockOffsetRef = useRef(0);
  const bgmAutoStartedRef = useRef(false);

  const [boxInfo, setBoxInfo] = useState<BoxInfo | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [timeReached, setTimeReached] = useState(false);
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [boxDoorOpen, setBoxDoorOpen] = useState(false);
  const [countdownText, setCountdownText] = useState("");
  const [letters, setLetters] = useState<PublicEnvelope[]>([]);
  const [loading, setLoading] = useState(true);
  const [splashDone, setSplashDone] = useState(false);
  const [muted, setMuted] = useState(false);
  const [musicOn, setMusicOn] = useState(false);
  const [phase, setPhase] = useState<AppPhase>("idle");
  const [kbInsetPx, setKbInsetPx] = useState(0);

  // Writing & drawing state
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

  // Modals & receipts
  const [showShareModal, setShowShareModal] = useState(false);
  const [showOwnerKeyModal, setShowOwnerKeyModal] = useState(false);
  const [ownerKeyInput, setOwnerKeyInput] = useState("");
  const [ownerKeyMsg, setOwnerKeyMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [unlockingKey, setUnlockingKey] = useState(false);

  const [sentReceipts, setSentReceipts] = useState<LocalSentReceipt[]>(() => loadSentReceipts(boxSlug));
  const [showSentDrawer, setShowSentDrawer] = useState(false);
  const [showUnlockedTray, setShowUnlockedTray] = useState(false);
  const [readingLetter, setReadingLetter] = useState<PublicEnvelope | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState<{ kind: "lock" | "info" | "success" | "error"; text: string } | null>(null);

  const refCodeParam = useMemo(() => {
    const p = new URLSearchParams(window.location.search);
    return p.get("ref") || undefined;
  }, [boxSlug]);

  const showToast = useCallback((kind: "lock" | "info" | "success" | "error", text: string, ms = 4400) => {
    setToast({ kind, text });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), ms);
  }, []);

  const ensureBgmOnce = useCallback(() => {
    sfx.unlock();
    if (!bgmAutoStartedRef.current && !muted) {
      bgmAutoStartedRef.current = true;
      if (bgm.start()) setMusicOn(true);
    }
  }, [muted]);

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

  // Mobile virtual keyboard detection via visualViewport — keeps pen & paper 100% visible above keyboard!
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const onResize = () => {
      const inset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      setKbInsetPx(inset);
      sceneRef.current?.setKeyboardInset(inset);
    };
    vv.addEventListener("resize", onResize);
    vv.addEventListener("scroll", onResize);
    return () => {
      vv.removeEventListener("resize", onResize);
      vv.removeEventListener("scroll", onResize);
    };
  }, []);

  useEffect(() => {
    setSentReceipts(loadSentReceipts(boxSlug));
  }, [boxSlug]);

  // Live countdown ticker synced with server clock
  useEffect(() => {
    if (!boxInfo) return;
    const tick = () => {
      const serverNow = Date.now() + clockOffsetRef.current;
      const msLeft = Date.parse(boxInfo.unlockAt) - serverNow;
      if (msLeft <= 0) {
        setTimeReached(true);
        setCountdownText("Jan 1, 2027!");
      } else {
        setCountdownText(formatCountdown(msLeft));
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [boxInfo]);

  // Boot 3D scene & fetch box contents (0 letters when empty!)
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
      let reached = false;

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
          reached = Boolean(data.timeReached);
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
      setTimeReached(reached);

      scene = new PostboxScene({
        container: containerRef.current,
        mode: "public",
        onPaperClick: () => {
          ensureBgmOnce();
          trackSilent("write_started");
          setPhase("writing");
        },
        onLockedClick: () => {
          ensureBgmOnce();
          if (!unlocked) {
            trackSilent("lock_clicked");
            setOwnerKeyMsg(null);
            setShowOwnerKeyModal(true);
          }
        },
        onSelectLetter: (letterId) => {
          openUnlockedLetter(letterId);
        },
        onBoxDoorChanged: (open) => {
          setBoxDoorOpen(open);
          if (open) {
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
          if (nextPhase === "posted" || (nextPhase === "idle" && isPostingLocalRef.current)) {
            isPostingLocalRef.current = false;
            showToast("success", "Sealed & dropped inside the post box! Saved in 'My Sent'.");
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
          setTimeReached(Boolean(d.timeReached));
          if (d.isUnlocked) {
            setIsUnlocked(true);
            scene?.setPublicUnlockAllowed(true);
          }
        } catch {
          // ignore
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
  }, [boxSlug, refCodeParam, showToast, trackSilent, ensureBgmOnce]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cleanly stop BGM on unmount
  useEffect(() => () => bgm.stop(), []);

  // Show the crimson Happy New Year 2027 splash screen briefly while booting seamlessly
  useEffect(() => {
    const id = window.setTimeout(() => setSplashDone(true), 1900);
    return () => window.clearTimeout(id);
  }, []);

  const openUnlockedLetter = async (letterId: string) => {
    try {
      const resp = await fetch(`/api/boxes/${encodeURIComponent(boxSlug)}/letters/${encodeURIComponent(letterId)}`);
      if (resp.status === 403) {
        const d = await resp.json();
        showToast("lock", d.error || "Locked — enter the creator's Secret Owner Key.");
        setShowOwnerKeyModal(true);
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

  const handleOwnerKeySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setOwnerKeyMsg(null);
    setUnlockingKey(true);
    try {
      const resp = await fetch(`/api/boxes/${encodeURIComponent(boxSlug)}/unlock`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ownerKey: ownerKeyInput.trim() }),
      });
      const data = await resp.json();
      if (resp.status === 401) {
        setOwnerKeyMsg({ ok: false, text: data.error || "Incorrect Owner Key." });
        sfx.lockRattle();
        return;
      }
      if (resp.status === 403 && data.keyValid) {
        setOwnerKeyMsg({ ok: true, text: data.error || "Valid key! Unlocks sharply on Jan 1, 2027, 12:00 AM IST." });
        return;
      }
      if (!resp.ok) {
        setOwnerKeyMsg({ ok: false, text: data.error || "Could not unlock box." });
        return;
      }
      // Unlocked for creator!
      setIsUnlocked(true);
      setLetters(data.letters || []);
      sceneRef.current?.setPublicUnlockAllowed(true);
      sceneRef.current?.setBoxOpen(true);
      setShowOwnerKeyModal(false);
      setOwnerKeyInput("");
      showToast("success", "Welcome back! Your box is unlocked — tap any letter to read.");
      sfx.chime();
    } catch {
      setOwnerKeyMsg({ ok: false, text: "Network error. Please try again." });
    } finally {
      setUnlockingKey(false);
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
    } else if (phase === "posting") {
      // Fail-safe reset in case the tab is backgrounded during the drop animation
      const guard = window.setTimeout(() => {
        if (isPostingLocalRef.current) {
          isPostingLocalRef.current = false;
          setPages([""]);
          setDrawFlags([false]);
          setActivePage(0);
          setDrawTool("type");
          setSelectedStamp(null);
          setSenderName("");
          setPageOverflow(false);
          setPhase("idle");
        }
      }, 3600);
      return () => window.clearTimeout(guard);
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
    ensureBgmOnce();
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
    ensureBgmOnce();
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

  const hasContent = pages.some((p) => p.trim().length > 0) || drawFlags.some((f) => f);

  const handleCompleteAndFold = () => {
    if (!hasContent) {
      showToast("error", "Write a message or draw with pen/crayons before folding!");
      return;
    }
    ensureBgmOnce();
    setPhase("folding");
    sceneRef.current?.triggerFold(paperTint);
  };

  const handleUnfoldToEdit = () => {
    sfx.unlock();
    sceneRef.current?.triggerUnfold();
  };

  const handleSelectStamp = (stamp: StampSpec) => {
    ensureBgmOnce();
    setSelectedStamp(stamp);
    sceneRef.current?.applyStamp(stamp, paperTint);
  };

  const handlePostLetter = async () => {
    if (!selectedStamp) {
      showToast("info", "Select a stamp on the right to paste on the top-left corner!");
      return;
    }
    if (submitting) return;
    setSubmitting(true);
    isPostingLocalRef.current = true;
    try {
      const drawings = sceneRef.current?.getDrawingDataUrls(pages.length) || [];
      const cleanPages = pages.map((p) => p.trimEnd());
      const resp = await fetch(`/api/boxes/${encodeURIComponent(boxSlug)}/letters`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          pages: cleanPages,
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

      // Save private receipt ONLY on this sender's own browser ("My Sent Letters")!
      const receipt: LocalSentReceipt = {
        id: env.id,
        pageCount: env.pageCount,
        stamp: env.stamp,
        createdAt: env.createdAt,
        preview: (cleanPages[0] || "").replace(/\s+/g, " ").trim().slice(0, 60) || "Hand-drawn artwork",
      };
      saveSentReceipt(boxSlug, receipt);
      setSentReceipts(loadSentReceipts(boxSlug));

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

      {(loading || !splashDone) && (
        <div className="splash-curtain" role="status" aria-label="Happy New Year 2027">
          <img src="/splash-2027.jpg" alt="Happy New Year 2027" className="splash-art" />
          <div className="splash-loader-bar" aria-hidden="true">
            <span />
          </div>
        </div>
      )}

      {/* Top minimal chrome — ZERO Admin hints */}
      <header className="hud-topbar">
        <div className="brand-pill">
          <span className="brand-mark" aria-hidden="true">🫙</span>
          <div className="brand-text">
            <strong>{boxInfo?.title || "Open On 2027"}</strong>
            <span>அஞ்சல் பெட்டி · Private Sealed Box</span>
          </div>
          <span className="live-counter">
            <span className="live-dot" />
            {letters.length === 0 ? "Empty" : `${letters.length}`}
          </span>
        </div>

        <div className="hud-actions">
          {boxInfo && (
            <div className={`countdown-pill ${timeReached ? "is-open" : ""}`}>
              {isUnlocked ? <LockOpen size={14} /> : <Clock size={14} />}
              <span>{timeReached ? (isUnlocked ? "UNLOCKED" : "Jan 1 · Key Locked") : countdownText}</span>
            </div>
          )}

          <button
            type="button"
            className={`icon-pill ${musicOn ? "music-active" : ""}`}
            onClick={() => {
              const nowOn = bgm.toggle();
              setMusicOn(nowOn);
              bgmAutoStartedRef.current = true;
            }}
            title={musicOn ? "Pause New Year 2027 music" : "Play mild New Year 2027 music"}
            aria-label="Toggle background music"
          >
            <Music size={15} />
          </button>

          <button
            type="button"
            className="icon-pill"
            onClick={() => {
              const nextMuted = !muted;
              sfx.muted = nextMuted;
              if (nextMuted) {
                bgm.stop();
                setMusicOn(false);
              }
              setMuted(nextMuted);
            }}
            title={muted ? "Unmute sound effects" : "Mute sound effects"}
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
            <RotateCcw size={15} />
          </button>

          {boxInfo && (
            <button
              type="button"
              className="admin-link-pill share-pill"
              onClick={() => {
                ensureBgmOnce();
                setShowShareModal(true);
              }}
            >
              <Share2 size={14} />
              <span>Share / Create</span>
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

      {/* Phase 1: Hero / Idle */}
      {(phase === "idle" || phase === "posted") && !loading && splashDone && (
        <div className="hud-bottom-idle">
          <div className="idle-cta-row">
            <button
              type="button"
              className="cta-write"
              onClick={() => {
                ensureBgmOnce();
                trackSilent("write_started");
                setPhase("writing");
              }}
            >
              <Feather size={18} />
              <span>Write or Draw</span>
            </button>

            {sentReceipts.length > 0 && (
              <button
                type="button"
                className="btn-secondary sent-pill-btn"
                onClick={() => setShowSentDrawer((s) => !s)}
              >
                <MailCheck size={15} />
                <span>My Sent ({sentReceipts.length})</span>
              </button>
            )}

            {/* Close Box button appears ONLY AFTER creator unlocked via padlock + 4-digit PIN on Jan 1, 2027+ */}
            {isUnlocked && boxDoorOpen && (
              <button
                type="button"
                className="btn-unlock-box public-unlock-btn"
                onClick={() => {
                  sfx.unlock();
                  sceneRef.current?.setBoxOpen(false);
                }}
              >
                <Lock size={16} />
                <span>Close Box</span>
              </button>
            )}
          </div>
          <p className="hud-hint">
            {isUnlocked
              ? "Unlocked by creator PIN — tap any letter inside to read."
              : timeReached
                ? "Drop letters anytime · Click the padlock & enter the creator's 4-digit PIN to open."
                : "Drop letters anytime · Locked until Jan 1, 2027 · Click the padlock for info."}
          </p>
        </div>
      )}

      {/* Visitor's OWN Sent Letters Receipt Drawer (NEVER shows anyone else's letters!) */}
      {showSentDrawer && sentReceipts.length > 0 && (
        <aside className="unlocked-tray">
          <div className="unlocked-tray-head">
            <strong>My Sent Letters ({sentReceipts.length})</strong>
            <button type="button" className="dock-close-btn" onClick={() => setShowSentDrawer(false)} aria-label="Close">
              <X size={14} />
            </button>
          </div>
          <div className="unlocked-tray-list">
            <p className="share-note" style={{ padding: "0 4px 4px" }}>
              Only your own dropped letters appear here. Other visitors' letters stay strictly sealed!
            </p>
            {sentReceipts.map((r) => (
              <div key={r.id} className="inbox-card" style={{ cursor: "default" }}>
                <img className="inbox-card-stamp" src={getStampDataUrl(r.stamp)} alt={r.stamp.label} />
                <div className="inbox-card-body">
                  <strong>Sealed #{r.id.slice(-4)}</strong>
                  <p className="inbox-snippet">{r.preview}</p>
                  <span className="inbox-meta">
                    {r.pageCount} pg ·{" "}
                    {new Date(r.createdAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </aside>
      )}

      {/* Unlocked letters quick drawer (Owner after Jan 1, 2027!) */}
      {isUnlocked && boxDoorOpen && showUnlockedTray && letters.length > 0 && (
        <aside className="unlocked-tray">
          <div className="unlocked-tray-head">
            <strong>Letters Inside ({letters.length})</strong>
            <button type="button" className="dock-close-btn" onClick={() => setShowUnlockedTray(false)} aria-label="Hide">
              <X size={14} />
            </button>
          </div>
          <div className="unlocked-tray-list">
            {letters.map((l) => (
              <button key={l.id} type="button" className="inbox-card" onClick={() => openUnlockedLetter(l.id)}>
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

      {/* Phase 2: Writing & Drawing Dock (floats cleanly above smartphone keyboard!) */}
      {phase === "writing" && (
        <section
          className="writing-dock"
          style={kbInsetPx > 40 ? { bottom: `${kbInsetPx + 6}px` } : undefined}
          aria-label="Letter writing and drawing controls"
        >
          <div className="writing-dock-top">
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
                    ensureBgmOnce();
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
                onFocus={() => sceneRef.current?.goToWritingView()}
                placeholder={`Type on Page ${activePage + 1} (English or தமிழ்) — watch the pen write live above!`}
                rows={kbInsetPx > 80 ? 2 : 2}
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
                      if (drawTool === "eraser") setDrawTool("pen");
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
                >
                  <Undo2 size={13} /> Undo
                </button>
                <button
                  type="button"
                  className="btn-ghost-sm danger"
                  onClick={() => sceneRef.current?.clearDrawing(activePage)}
                >
                  Clear
                </button>
              </div>
              <p className="draw-tip">
                {drawTool === "crayon"
                  ? "Crayon active — wax strokes follow your finger or mouse on the 3D paper above!"
                  : drawTool === "eraser"
                    ? "Eraser active — drag over drawn pen/crayon strokes to erase cleanly."
                    : "Pen Draw active — drag directly on the 3D paper above to draw smooth ink strokes!"}
              </p>
            </div>
          )}

          <div className="writing-dock-bottom">
            <div className="dock-left-meta">
              <label className="sender-inline">
                <span>From:</span>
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
              <span>Unfold</span>
            </button>
            <div className="stamp-status-text">
              {selectedStamp ? (
                <>
                  Stamped top-left with <strong>{selectedStamp.label}</strong>
                </>
              ) : (
                <>Choose a stamp on the right to paste top-left →</>
              )}
            </div>
            <button
              type="button"
              className="btn-primary btn-post"
              disabled={!selectedStamp || submitting}
              onClick={handlePostLetter}
            >
              <Send size={15} />
              <span>{submitting ? "Sealing…" : "Put in Box"}</span>
            </button>
          </div>
        </>
      )}

      {phase === "posting" && (
        <div className="phase-pill-bottom">
          Dropping sealed letter through the mail slot into the glass container…
        </div>
      )}

      {/* Secret Owner Key Unlock Modal + Clear Privacy Rule */}
      {showOwnerKeyModal && (
        <div className="modal-backdrop" onClick={() => setShowOwnerKeyModal(false)}>
          <div className="share-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Owner Key Unlock">
            <header className="share-modal-head">
              <div>
                <h2>Private Box — Sealed</h2>
                <p>Unlocks sharply on Jan 1, 2027 · 12:00 AM IST</p>
              </div>
              <button type="button" className="reader-close" onClick={() => setShowOwnerKeyModal(false)} aria-label="Close">
                <X size={16} />
              </button>
            </header>
            <form className="share-body" onSubmit={handleOwnerKeySubmit}>
              <div className="rule-callout">
                {timeReached ? (
                  <>
                    <strong>Creator Unlock:</strong> Only the person who created this box link can unlock it. Enter
                    your <strong>4-digit Secret PIN</strong> below to open the padlock and read messages!
                  </>
                ) : (
                  <>
                    <strong>Locked Until Jan 1, 2027 · 12:00 AM IST:</strong> Nobody can open or read this box before
                    New Year midnight. Starting January 1, 2027, only the box creator can click this padlock and enter
                    the <strong>4-digit Secret PIN</strong> to unlock!
                  </>
                )}
              </div>
              {timeReached && (
                <>
                  <label className="stamp-field">
                    <span>Creator Secret PIN</span>
                    <input
                      type="password"
                      value={ownerKeyInput}
                      onChange={(e) => setOwnerKeyInput(e.target.value)}
                      placeholder="Enter your 4-digit Secret PIN"
                      autoFocus
                      required
                    />
                  </label>
                  {ownerKeyMsg && (
                    <p className={`settings-msg ${ownerKeyMsg.ok ? "ok" : "err"}`}>{ownerKeyMsg.text}</p>
                  )}
                  <button type="submit" className="btn-primary" disabled={unlockingKey}>
                    <KeyRound size={15} />
                    <span>{unlockingKey ? "Checking PIN…" : "Unlock Padlock"}</span>
                  </button>
                </>
              )}
              {!timeReached && (
                <button type="button" className="btn-secondary" onClick={() => setShowOwnerKeyModal(false)}>
                  Got It — Keep Sealed
                </button>
              )}
            </form>
          </div>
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
