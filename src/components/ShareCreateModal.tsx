import { useState } from "react";
import { Check, Copy, ExternalLink, KeyRound, Lock, PlusCircle, Share2, X } from "lucide-react";
import type { BoxInfo } from "../types";

interface ShareCreateModalProps {
  currentBox: BoxInfo;
  onClose: () => void;
  onOpenBox: (slug: string) => void;
  onShared?: (detail: string) => void;
}

export function ShareCreateModal({ currentBox, onClose, onOpenBox, onShared }: ShareCreateModalProps) {
  const [tab, setTab] = useState<"share" | "create">("share");
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);

  const [title, setTitle] = useState("");
  const [creatorName, setCreatorName] = useState("");
  const [customOwnerKey, setCustomOwnerKey] = useState("");
  const [greeting, setGreeting] = useState(
    "Drop a sealed letter or colorful drawing anytime! Only I can open it with my secret key on Jan 1, 2027.",
  );
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdResult, setCreatedResult] = useState<{
    box: BoxInfo;
    shareUrl: string;
    ownerKey: string;
  } | null>(null);

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const shareUrl =
    currentBox.slug === "main"
      ? `${origin}/?ref=${currentBox.refCode}`
      : `${origin}/b/${currentBox.slug}?ref=${currentBox.refCode}`;

  const copyText = async (text: string, type: "url" | "key", label?: string) => {
    try {
      await navigator.clipboard.writeText(text);
      if (type === "url") {
        setCopiedUrl(true);
        onShared?.(label || "link");
        window.setTimeout(() => setCopiedUrl(false), 2200);
      } else {
        setCopiedKey(true);
        window.setTimeout(() => setCopiedKey(false), 2200);
      }
    } catch {
      window.prompt("Copy this:", text);
    }
  };

  const shareWhatsApp = (url: string, boxTitle: string) => {
    const text = encodeURIComponent(
      `Drop a sealed letter or colorful drawing inside "${boxTitle}"! Private & locked until Jan 1, 2027: ${url}`,
    );
    window.open(`https://wa.me/?text=${text}`, "_blank", "noopener,noreferrer");
    onShared?.("WhatsApp share");
  };

  const nativeShare = async (url: string, boxTitle: string) => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: boxTitle,
          text: `Write a private wish for 2027 inside "${boxTitle}"!`,
          url,
        });
        onShared?.("Native share");
      } catch {
        // cancelled
      }
    } else {
      copyText(url, "url", "Link copied");
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setCreating(true);
    try {
      const resp = await fetch("/api/boxes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          creatorName: creatorName.trim() || "Friend",
          greeting,
          customOwnerKey: customOwnerKey.trim() || undefined,
          unlockAt: "2026-12-31T18:30:00.000Z", // Jan 1, 2027 12:00 AM IST sharply!
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setError(data.error || "Could not create post box.");
        return;
      }
      const newUrl = `${origin}${data.sharePath}`;
      setCreatedResult({ box: data.box, shareUrl: newUrl, ownerKey: data.ownerKey });
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="share-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Share or create private post box">
        <header className="share-modal-head">
          <div>
            <h2>Share &amp; Create Private Box</h2>
            <p>Only the box creator with the Secret Key can unlock &amp; read</p>
          </div>
          <button type="button" className="reader-close" onClick={onClose} aria-label="Close modal">
            <X size={16} />
          </button>
        </header>

        <div className="stamp-tabs">
          <button
            type="button"
            className={`stamp-tab ${tab === "share" ? "active" : ""}`}
            onClick={() => setTab("share")}
          >
            <Share2 size={13} /> Share This Box
          </button>
          <button
            type="button"
            className={`stamp-tab ${tab === "create" ? "active" : ""}`}
            onClick={() => setTab("create")}
          >
            <PlusCircle size={13} /> Create My Own Box
          </button>
        </div>

        {tab === "share" ? (
          <div className="share-body">
            <div className="share-box-badge">
              <strong>{currentBox.title}</strong>
              <span>
                <Lock size={11} style={{ display: "inline", verticalAlign: "-1px", marginRight: 4 }} />
                Private · No closing date to send · Opens Jan 1, 2027 (Owner Key only)
              </span>
            </div>

            <label className="stamp-field">
              <span>Shareable Link (for friends to drop letters)</span>
              <div className="copy-link-row">
                <input type="text" readOnly value={shareUrl} onFocus={(e) => e.target.select()} />
                <button
                  type="button"
                  className="btn-primary btn-sm"
                  onClick={() => copyText(shareUrl, "url", currentBox.refCode)}
                >
                  {copiedUrl ? <Check size={14} /> : <Copy size={14} />}
                  <span>{copiedUrl ? "Copied" : "Copy"}</span>
                </button>
              </div>
            </label>

            <div className="share-actions-row">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => shareWhatsApp(shareUrl, currentBox.title)}
              >
                WhatsApp Share
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => nativeShare(shareUrl, currentBox.title)}
              >
                <Share2 size={14} /> More Options
              </button>
            </div>

            <div className="rule-callout">
              <strong>Privacy Rule:</strong> Anyone who opens this link can drop letters &amp; drawings inside and
              see only what <em>they</em> personally sent. Nobody else can open the box or read others' messages —
              only the creator with the Secret Owner Key can unlock it on Jan 1, 2027!
            </div>
          </div>
        ) : createdResult ? (
          <div className="share-body">
            <div className="created-banner">
              <strong>Your Private Post Box is Ready!</strong>
              <p>Save your Secret Owner Key right now — it is shown only once!</p>
            </div>

            <div className="owner-key-card">
              <span className="owner-key-label">
                <KeyRound size={13} /> YOUR SECRET OWNER KEY (Do NOT share!)
              </span>
              <div className="copy-link-row">
                <input
                  type="text"
                  readOnly
                  value={createdResult.ownerKey}
                  className="owner-key-value"
                  onFocus={(e) => e.target.select()}
                />
                <button
                  type="button"
                  className="btn-primary btn-sm"
                  onClick={() => copyText(createdResult.ownerKey, "key")}
                >
                  {copiedKey ? <Check size={14} /> : <Copy size={14} />}
                  <span>{copiedKey ? "Saved" : "Copy Key"}</span>
                </button>
              </div>
            </div>

            <label className="stamp-field">
              <span>Share Link (send this to friends)</span>
              <div className="copy-link-row">
                <input type="text" readOnly value={createdResult.shareUrl} />
                <button
                  type="button"
                  className="btn-secondary btn-sm"
                  onClick={() => copyText(createdResult.shareUrl, "url", createdResult.box.refCode)}
                >
                  {copiedUrl ? <Check size={14} /> : <Copy size={14} />}
                  <span>{copiedUrl ? "Copied" : "Copy"}</span>
                </button>
              </div>
            </label>

            <div className="share-actions-row">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => shareWhatsApp(createdResult.shareUrl, createdResult.box.title)}
              >
                Share on WhatsApp
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  onOpenBox(createdResult.box.slug);
                  onClose();
                }}
              >
                <ExternalLink size={14} /> Open My Box
              </button>
            </div>
          </div>
        ) : (
          <form className="share-body" onSubmit={handleCreate}>
            <label className="stamp-field">
              <span>Post Box Name</span>
              <input
                type="text"
                maxLength={60}
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Priya's 2027 Secret Box"
              />
            </label>
            <div className="stamp-field-row">
              <label className="stamp-field">
                <span>Your Name</span>
                <input
                  type="text"
                  maxLength={40}
                  value={creatorName}
                  onChange={(e) => setCreatorName(e.target.value)}
                  placeholder="Optional"
                />
              </label>
              <label className="stamp-field">
                <span>Custom Secret Key (optional)</span>
                <input
                  type="text"
                  maxLength={32}
                  value={customOwnerKey}
                  onChange={(e) => setCustomOwnerKey(e.target.value)}
                  placeholder="Auto-generate"
                />
              </label>
            </div>
            <label className="stamp-field">
              <span>Greeting Note</span>
              <textarea
                rows={2}
                maxLength={180}
                value={greeting}
                onChange={(e) => setGreeting(e.target.value)}
                className="share-greeting-input"
              />
            </label>
            <div className="rule-callout">
              You'll get a unique <strong>Secret Owner Key</strong>. Only YOU can unlock &amp; read messages on
              <strong> Jan 1, 2027 · 12:00 AM IST</strong>. Posting stays open forever with no deadline!
            </div>
            {error && <p className="stamp-error">{error}</p>}
            <button type="submit" className="btn-primary" disabled={creating}>
              <PlusCircle size={15} />
              <span>{creating ? "Creating…" : "Create Private Post Box"}</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
