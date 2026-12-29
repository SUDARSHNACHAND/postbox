import { useState } from "react";
import { Check, Copy, ExternalLink, PlusCircle, Share2, X } from "lucide-react";
import type { BoxInfo } from "../types";

interface ShareCreateModalProps {
  currentBox: BoxInfo;
  onClose: () => void;
  onOpenBox: (slug: string) => void;
  onShared?: (detail: string) => void;
}

export function ShareCreateModal({ currentBox, onClose, onOpenBox, onShared }: ShareCreateModalProps) {
  const [tab, setTab] = useState<"share" | "create">("share");
  const [copied, setCopied] = useState(false);

  // Create box form — posting has NO closing deadline; sharply unlocks Jan 1, 2027 00:00 IST!
  const [title, setTitle] = useState("");
  const [creatorName, setCreatorName] = useState("");
  const [greeting, setGreeting] = useState(
    "Write or draw anytime — no closing deadline! Opens sharply on January 1, 2027.",
  );
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdResult, setCreatedResult] = useState<{ box: BoxInfo; shareUrl: string } | null>(null);

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const shareUrl =
    currentBox.slug === "main"
      ? `${origin}/?ref=${currentBox.refCode}`
      : `${origin}/b/${currentBox.slug}?ref=${currentBox.refCode}`;

  const copyLink = async (url: string, label: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      onShared?.(label);
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      // fallback prompt
      window.prompt("Copy this link:", url);
    }
  };

  const shareWhatsApp = (url: string, boxTitle: string) => {
    const text = encodeURIComponent(
      `Drop a sealed letter or colorful drawing in "${boxTitle}"! It unlocks on Jan 1, 2027: ${url}`,
    );
    window.open(`https://wa.me/?text=${text}`, "_blank", "noopener,noreferrer");
    onShared?.("WhatsApp share");
  };

  const nativeShare = async (url: string, boxTitle: string) => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: boxTitle,
          text: `Write a New Year 2027 wish and seal it inside "${boxTitle}"!`,
          url,
        });
        onShared?.("Native share");
      } catch {
        // cancelled
      }
    } else {
      copyLink(url, "Link copied");
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setCreating(true);
    try {
      const unlockIso = "2026-12-31T18:30:00.000Z"; // Jan 1, 2027 00:00:00 IST sharply!
      const resp = await fetch("/api/boxes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          creatorName: creatorName.trim() || "Friend",
          greeting,
          unlockAt: unlockIso,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setError(data.error || "Could not create post box.");
        return;
      }
      const newUrl = `${origin}${data.sharePath}`;
      setCreatedResult({ box: data.box, shareUrl: newUrl });
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="share-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Share or create post box">
        <header className="share-modal-head">
          <div>
            <h2>Share &amp; Create Post Box</h2>
            <p>Let friends drop wishes &amp; drawings — unlocks together on Jan 1, 2027</p>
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
            <PlusCircle size={13} /> Create Your Own Box
          </button>
        </div>

        {tab === "share" ? (
          <div className="share-body">
            <div className="share-box-badge">
              <strong>{currentBox.title}</strong>
              <span>
                Unlocks{" "}
                {new Date(currentBox.unlockAt).toLocaleString("en-IN", {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
              </span>
            </div>

            <label className="stamp-field">
              <span>Shareable Referral Link</span>
              <div className="copy-link-row">
                <input type="text" readOnly value={shareUrl} onFocus={(e) => e.target.select()} />
                <button type="button" className="btn-primary btn-sm" onClick={() => copyLink(shareUrl, currentBox.refCode)}>
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                  <span>{copied ? "Copied" : "Copy"}</span>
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

            <p className="share-note">
              Friends can keep sending letters &amp; drawings anytime. Messages stay sealed inside the glass box
              until the unlock time, then everyone with this link can open and read them together.
            </p>
          </div>
        ) : createdResult ? (
          <div className="share-body">
            <div className="created-banner">
              <strong>Your Post Box is Ready!</strong>
              <p>Share this link with friends &amp; family so they can drop letters inside.</p>
            </div>
            <div className="copy-link-row">
              <input type="text" readOnly value={createdResult.shareUrl} />
              <button
                type="button"
                className="btn-primary btn-sm"
                onClick={() => copyLink(createdResult.shareUrl, createdResult.box.refCode)}
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
                <span>{copied ? "Copied" : "Copy"}</span>
              </button>
            </div>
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
                placeholder="e.g., Priya's 2027 Wish Box"
              />
            </label>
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
            <div className="share-box-badge">
              <strong>Locked until Jan 1, 2027 · 12:00 AM IST</strong>
              <span>Posting stays open forever (no closing limit). Reading unlocks sharply on New Year!</span>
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
            {error && <p className="stamp-error">{error}</p>}
            <button type="submit" className="btn-primary" disabled={creating}>
              <PlusCircle size={15} />
              <span>{creating ? "Creating…" : "Create Shareable Post Box"}</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
