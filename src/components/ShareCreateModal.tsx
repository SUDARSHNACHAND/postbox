import { useState } from "react";
import { Check, Copy, Eye, EyeOff, Lock, PlusCircle, Share2, X } from "lucide-react";
import type { BoxInfo } from "../types";

interface ShareCreateModalProps {
  currentBox: BoxInfo;
  onClose: () => void;
  onOpenBox?: (slug: string) => void;
  onShared?: (detail: string) => void;
}

export function ShareCreateModal({ currentBox, onClose, onShared }: ShareCreateModalProps) {
  const [tab, setTab] = useState<"share" | "create">("create");
  const [copiedUrl, setCopiedUrl] = useState(false);

  const [title, setTitle] = useState("");
  const [creatorName, setCreatorName] = useState("");
  const [secretPin, setSecretPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [greeting, setGreeting] = useState(
    "Drop a sealed letter or colorful drawing anytime! Only I can open it with my Secret PIN on Jan 1, 2027.",
  );
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdResult, setCreatedResult] = useState<{
    box: BoxInfo;
    shareUrl: string;
  } | null>(null);

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const shareUrl =
    currentBox.slug === "main"
      ? `${origin}/?ref=${currentBox.refCode}`
      : `${origin}/b/${currentBox.slug}?ref=${currentBox.refCode}`;

  const copyLink = async (url: string, label?: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(true);
      onShared?.(label || "link");
      window.setTimeout(() => setCopiedUrl(false), 2200);
    } catch {
      window.prompt("Copy share link:", url);
    }
  };

  const shareWhatsApp = (url: string, boxTitle: string) => {
    const text = encodeURIComponent(
      `Drop a sealed letter or colorful drawing inside "${boxTitle}"! Private & locked until Jan 1, 2027: ${url}`,
    );
    window.open(`https://wa.me/?text=${text}`, "_blank", "noopener,noreferrer");
    onShared?.("WhatsApp share");
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedPin = secretPin.trim();
    if (trimmedPin.length < 4) {
      setError("Please enter a mandatory Secret PIN / Key (at least 4 characters).");
      return;
    }

    setCreating(true);
    try {
      const resp = await fetch("/api/boxes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          creatorName: creatorName.trim() || "Friend",
          greeting,
          customOwnerKey: trimmedPin,
          unlockAt: "2026-12-31T18:30:00.000Z", // Jan 1, 2027 12:00 AM IST sharply!
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setError(data.error || "Could not create post box.");
        return;
      }
      const newUrl = `${origin}${data.sharePath}`;
      setCreatedResult({ box: data.box, shareUrl: newUrl });
      setSecretPin(""); // clear PIN from memory/input immediately!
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
            <p>Only the creator with the Secret PIN can unlock on Jan 1, 2027</p>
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
                Locked for everyone · Creator PIN unlocks Jan 1, 2027
              </span>
            </div>

            <div className="share-actions-row">
              <button
                type="button"
                className="btn-primary"
                onClick={() => copyLink(shareUrl, currentBox.refCode)}
              >
                {copiedUrl ? <Check size={15} /> : <Copy size={15} />}
                <span>{copiedUrl ? "Link Copied!" : "Share the Link"}</span>
              </button>
              <button
                type="button"
                className="btn-secondary btn-whatsapp"
                onClick={() => shareWhatsApp(shareUrl, currentBox.title)}
              >
                <Share2 size={15} />
                <span>Share WhatsApp</span>
              </button>
            </div>

            <div className="rule-callout">
              <strong>Privacy Rule:</strong> Anyone who opens this link can drop letters &amp; drawings inside.
              Nobody can open the padlock or read anyone else's letters — only the box creator's Secret PIN
              unlocks it starting <strong>Jan 1, 2027 · 12:00 AM IST</strong>.
            </div>
          </div>
        ) : createdResult ? (
          /* EXACTLY 2 clean side-by-side share options — NO Open Box / NO Open Inbox / NO Key shown! */
          <div className="share-body">
            <div className="created-banner">
              <strong>Private Post Box Created!</strong>
              <p>
                &ldquo;{createdResult.box.title}&rdquo; is sealed with your Secret PIN. Share this link so friends can
                drop wishes inside — only you can open it on <strong>Jan 1, 2027 · 12:00 AM IST</strong>.
              </p>
            </div>

            <div className="share-actions-row">
              <button
                type="button"
                className="btn-primary"
                onClick={() => copyLink(createdResult.shareUrl, createdResult.box.refCode)}
              >
                {copiedUrl ? <Check size={15} /> : <Copy size={15} />}
                <span>{copiedUrl ? "Link Copied!" : "Share the Link"}</span>
              </button>
              <button
                type="button"
                className="btn-secondary btn-whatsapp"
                onClick={() => shareWhatsApp(createdResult.shareUrl, createdResult.box.title)}
              >
                <Share2 size={15} />
                <span>Share WhatsApp</span>
              </button>
            </div>

            <p className="share-note" style={{ textAlign: "center" }}>
              Remember your Secret PIN — do not share it with anyone!
            </p>
          </div>
        ) : (
          <form className="share-body" onSubmit={handleCreate}>
            <label className="stamp-field">
              <span>Post Box Name *</span>
              <input
                type="text"
                maxLength={60}
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Sudhan's 2027 Post Box"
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
                <span>Secret PIN (4+ chars) *</span>
                <div className="pin-input-wrap">
                  <input
                    type={showPin ? "text" : "password"}
                    required
                    minLength={4}
                    maxLength={32}
                    value={secretPin}
                    onChange={(e) => setSecretPin(e.target.value)}
                    placeholder="e.g., 2027"
                    autoComplete="new-password"
                  />
                  <button
                    type="button"
                    className="pin-eye-btn"
                    onClick={() => setShowPin((s) => !s)}
                    aria-label={showPin ? "Hide PIN" : "Show PIN"}
                  >
                    {showPin ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                </div>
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
              Your <strong>Secret PIN is mandatory</strong>. No visitor can ever unlock or read letters — only YOU can
              unlock with your PIN starting <strong>Jan 1, 2027 · 12:00 AM IST</strong>.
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
