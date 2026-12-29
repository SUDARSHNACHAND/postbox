export interface StampSpec {
  id: string;
  label: string;
  denomination: string;
  kind: "preset" | "custom" | "upload" | "scrap";
  accentColor: string;
  bgColor: string;
  icon?: string;
  caption?: string;
  postmark?: string;
  customDataUrl?: string;
  imageSrc?: string;
}

export interface BoxInfo {
  slug: string;
  title: string;
  creatorName: string;
  greeting: string;
  refCode: string;
  unlockAt: string;
  revealPubliclyOnUnlock: boolean;
  requiresOwnerKey?: boolean;
  hasOwnerKey?: boolean;
  ownerKeyHint?: string | null;
  createdAt: string;
}

export interface BoxSummary extends BoxInfo {
  viewsCount: number;
  sharesCount: number;
  isUnlockedForPublic: boolean;
  timeReached?: boolean;
  letterCount: number;
  unreadCount: number;
}

/** Public-only envelope metadata visible while box is sealed before Jan 1, 2027 */
export interface PublicEnvelope {
  id: string;
  boxSlug?: string;
  pageCount: number;
  stamp: StampSpec;
  inkColor: string;
  paperTint: string;
  dropSeed: number;
  createdAt: string;
  // Included ONLY when server confirms box is unlocked (Jan 1, 2027+) or Admin auth
  pages?: string[];
  drawings?: string[];
  senderName?: string;
}

/** Full letter object — returned ONLY to Admin OR after unlock time */
export interface FullLetter extends PublicEnvelope {
  boxSlug: string;
  pages: string[];
  drawings: string[];
  senderName: string;
  isRead: boolean;
}

export interface ActivityLog {
  id: string;
  eventType: string;
  boxSlug?: string;
  visitorId?: string;
  refCode?: string;
  device?: string;
  path?: string;
  detail?: string;
  createdAt: string;
}

export type DrawTool = "type" | "pen" | "crayon" | "eraser";

export type AppPhase =
  | "idle"
  | "writing"
  | "folding"
  | "stamping"
  | "posting"
  | "posted";

export interface AdminOverviewStats {
  totalLetters: number;
  unreadLetters: number;
  totalPages: number;
  totalBoxes: number;
  totalViews: number;
  totalShares: number;
}
