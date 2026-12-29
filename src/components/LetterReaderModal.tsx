import { useState } from "react";
import { Mail, MailOpen, Printer, Trash2, X } from "lucide-react";
import { getStampDataUrl } from "../stamps/stamps";
import type { PublicEnvelope } from "../types";

interface LetterReaderModalProps {
  letter: PublicEnvelope & { pages?: string[]; drawings?: string[]; senderName?: string; isRead?: boolean };
  onClose: () => void;
  isAdmin?: boolean;
  onToggleRead?: () => void;
  onDelete?: () => void;
}

export function LetterReaderModal({
  letter,
  onClose,
  isAdmin = false,
  onToggleRead,
  onDelete,
}: LetterReaderModalProps) {
  const [pageIdx, setPageIdx] = useState(0);
  const pages = letter.pages && letter.pages.length > 0 ? letter.pages : [""];
  const drawings = letter.drawings || [];
  const activeText = pages[pageIdx] || "";
  const activeDrawing = drawings[pageIdx] || "";

  return (
    <div className="letter-reader-overlay" onClick={onClose}>
      <article
        className="letter-reader-sheet"
        style={{ background: letter.paperTint || "#fbf8f1" }}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="reader-header">
          <div>
            <span className="reader-from">From: {letter.senderName || "Anonymous"}</span>
            <span className="reader-date">
              {new Date(letter.createdAt).toLocaleString("en-IN", {
                dateStyle: "medium",
                timeStyle: "short",
              })}
            </span>
          </div>
          <div className="reader-stamp-badge">
            <img src={getStampDataUrl(letter.stamp)} alt={letter.stamp.label} />
          </div>
          <button type="button" className="reader-close" onClick={onClose} aria-label="Close letter">
            <X size={18} />
          </button>
        </header>

        <div className="reader-ruled-body" style={{ color: letter.inkColor || "#1a2847" }}>
          <div className="reader-margin-line" />
          <div className="reader-text-content">
            {activeText.split("\n").map((line, idx) => (
              <p key={idx}>{line || "\u00A0"}</p>
            ))}
          </div>
          {activeDrawing && (
            <img
              src={activeDrawing}
              alt={`Hand-drawn artwork on page ${pageIdx + 1}`}
              className="reader-drawing-overlay"
            />
          )}
        </div>

        <footer className="reader-footer">
          <div className="reader-pager">
            {pages.length > 1 && (
              <>
                <button
                  type="button"
                  disabled={pageIdx === 0}
                  onClick={() => setPageIdx((p) => Math.max(0, p - 1))}
                >
                  ← Prev
                </button>
                <span>
                  Page {pageIdx + 1} / {pages.length}
                </span>
                <button
                  type="button"
                  disabled={pageIdx >= pages.length - 1}
                  onClick={() => setPageIdx((p) => Math.min(pages.length - 1, p + 1))}
                >
                  Next →
                </button>
              </>
            )}
          </div>

          <div className="reader-actions">
            {isAdmin && onToggleRead && (
              <button type="button" className="btn-ghost-sm" onClick={onToggleRead}>
                {letter.isRead ? <Mail size={14} /> : <MailOpen size={14} />}
                <span>{letter.isRead ? "Mark Unread" : "Mark Read"}</span>
              </button>
            )}
            <button type="button" className="btn-ghost-sm" onClick={() => window.print()}>
              <Printer size={14} />
              <span>Print</span>
            </button>
            {isAdmin && onDelete && (
              <button type="button" className="btn-ghost-sm danger" onClick={onDelete}>
                <Trash2 size={14} />
                <span>Delete</span>
              </button>
            )}
          </div>
        </footer>
      </article>
    </div>
  );
}
