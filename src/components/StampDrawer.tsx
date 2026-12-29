import { useMemo, useRef, useState } from "react";
import { Check, Search, Sparkles, Stamp, Upload } from "lucide-react";
import type { StampSpec } from "../types";
import { getStampDataUrl, PRESET_STAMPS } from "../stamps/stamps";
import { SCRAP_CATALOG, type ScrapStampItem } from "../stamps/scrapCatalog";

interface StampDrawerProps {
  selectedStamp: StampSpec | null;
  onSelectStamp: (stamp: StampSpec) => void;
}

type CategoryFilter = "all" | "space" | "travel" | "anime" | "vintage" | "classic";

const CUSTOM_ICONS = ["🕊", "🌸", "✨", "🎉", "💌", "🪔", "🌺", "🦚", "⭐", "❤️", "🌙", "🏔"];
const ACCENT_SWATCHES = ["#c82e1e", "#1d4f91", "#1c7c48", "#752c7a", "#9c6d21", "#b82d4f", "#232528"];
const BG_SWATCHES = ["#f7ecda", "#e6eef8", "#fceaf1", "#e4f2ea", "#f3e6f4", "#f9e3e8", "#faf5e9"];

const CATEGORY_META: Record<ScrapStampItem["category"], { accent: string; bg: string; postmark: string; denom: string }> = {
  space: { accent: "#1d3557", bg: "#f4efe4", postmark: "COSMOS • 2027", denom: "2027" },
  travel: { accent: "#9c4a26", bg: "#f7ecda", postmark: "AIR MAIL • 27", denom: "₹20" },
  anime: { accent: "#225c6b", bg: "#eef4f0", postmark: "POST • 2027", denom: "15" },
  vintage: { accent: "#6e4e2d", bg: "#f6efe2", postmark: "HERITAGE • 27", denom: "10" },
};

function scrapItemToSpec(item: ScrapStampItem): StampSpec {
  const m = CATEGORY_META[item.category];
  return {
    id: item.id,
    label: item.label,
    denomination: m.denom,
    kind: "scrap",
    accentColor: m.accent,
    bgColor: m.bg,
    postmark: m.postmark,
    imageSrc: item.src,
  };
}

export function StampDrawer({ selectedStamp, onSelectStamp }: StampDrawerProps) {
  const [tab, setTab] = useState<"scrap" | "custom">("scrap");
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [query, setQuery] = useState("");
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const [customCaption, setCustomCaption] = useState("OPEN ON 2027");
  const [customDenom, setCustomDenom] = useState("₹20");
  const [customLabel, setCustomLabel] = useState("CUSTOM");
  const [customIcon, setCustomIcon] = useState("✨");
  const [customAccent, setCustomAccent] = useState("#c82e1e");
  const [customBg, setCustomBg] = useState("#f7ecda");

  const scrapSpecs = useMemo(() => SCRAP_CATALOG.map((item) => ({ item, spec: scrapItemToSpec(item) })), []);
  const classicSpecs = useMemo(
    () => PRESET_STAMPS.map((spec) => ({ spec, url: getStampDataUrl(spec) })),
    [],
  );

  const visibleItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list: { id: string; label: string; url: string; spec: StampSpec; isScrap: boolean }[] = [];

    if (category === "all" || category === "classic") {
      classicSpecs.forEach(({ spec, url }) => {
        if (!q || spec.label.toLowerCase().includes(q)) {
          list.push({ id: spec.id, label: spec.label, url, spec, isScrap: false });
        }
      });
    }
    if (category !== "classic") {
      scrapSpecs.forEach(({ item, spec }) => {
        if (category !== "all" && item.category !== category) return;
        if (!q || item.label.toLowerCase().includes(q) || item.category.includes(q)) {
          list.push({ id: item.id, label: item.label, url: item.src, spec, isScrap: true });
        }
      });
    }
    return list;
  }, [category, query, classicSpecs, scrapSpecs]);

  const customStamp: StampSpec = useMemo(
    () => ({
      id: "custom-designer",
      label: customLabel.trim() || "Custom",
      caption: customCaption.trim() || "SPECIAL POST",
      denomination: customDenom.trim() || "₹20",
      kind: "custom",
      icon: customIcon,
      accentColor: customAccent,
      bgColor: customBg,
      postmark: "OPEN • 2027",
    }),
    [customLabel, customCaption, customDenom, customIcon, customAccent, customBg],
  );

  const customPreviewUrl = useMemo(() => getStampDataUrl(customStamp), [customStamp]);

  const handleUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    setUploadError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setUploadError("Please choose a PNG, JPEG, or WebP image.");
      return;
    }
    if (file.size > 1_400_000) {
      setUploadError("Image must be under 1.4 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || "");
      onSelectStamp({
        id: `upload-${Date.now()}`,
        label: file.name.replace(/\.[^.]+$/, "").slice(0, 14) || "My Stamp",
        denomination: customDenom.trim() || "₹25",
        kind: "upload",
        accentColor: customAccent,
        bgColor: customBg,
        postmark: "CUSTOM • 2027",
        customDataUrl: dataUrl,
      });
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const totalCount = PRESET_STAMPS.length + SCRAP_CATALOG.length;

  return (
    <aside className="stamp-drawer" aria-label="Stamp Scrap Book">
      <div className="stamp-drawer-header">
        <div className="stamp-drawer-title">
          <Stamp size={16} />
          <span>Stamp Scrap Book ({totalCount})</span>
        </div>
        <span className="stamp-drawer-sub">Tap any stamp to paste on top-left corner</span>
      </div>

      <div className="stamp-tabs">
        <button
          type="button"
          className={`stamp-tab ${tab === "scrap" ? "active" : ""}`}
          onClick={() => setTab("scrap")}
        >
          Scrap Collection ({totalCount})
        </button>
        <button
          type="button"
          className={`stamp-tab ${tab === "custom" ? "active" : ""}`}
          onClick={() => setTab("custom")}
        >
          <Sparkles size={13} /> Custom / Upload
        </button>
      </div>

      {tab === "scrap" ? (
        <>
          <div style={{ padding: "0 14px 7px" }}>
            <div className="search-wrap" style={{ padding: "5px 10px" }}>
              <Search size={13} />
              <input
                type="text"
                placeholder="Search Mars, Paris, Fuji, Rose…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                style={{ fontSize: "11.5px" }}
              />
            </div>
          </div>

          <div className="stamp-category-bar">
            {(
              [
                ["all", `All`],
                ["space", "Space"],
                ["travel", "Travel"],
                ["anime", "Scenic"],
                ["vintage", "Vintage"],
                ["classic", "Classic"],
              ] as const
            ).map(([cat, label]) => (
              <button
                key={cat}
                type="button"
                className={`stamp-cat-pill ${category === cat ? "active" : ""}`}
                onClick={() => setCategory(cat)}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="stamp-grid">
            {visibleItems.map((it) => {
              const active = selectedStamp?.id === it.id;
              return (
                <button
                  key={it.id}
                  type="button"
                  className={`stamp-cell ${active ? "selected" : ""}`}
                  onClick={() => onSelectStamp(it.spec)}
                  title={it.label}
                >
                  {it.isScrap ? (
                    <div className="stamp-cell-img-wrap">
                      <img src={it.url} alt={it.label} loading="lazy" draggable={false} />
                    </div>
                  ) : (
                    <img src={it.url} alt={it.label} loading="lazy" draggable={false} />
                  )}
                  <span className="stamp-cell-name">{it.label}</span>
                  {active && (
                    <span className="stamp-check" aria-hidden="true">
                      <Check size={12} strokeWidth={3} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </>
      ) : (
        <div className="stamp-custom-panel">
          <div className="stamp-custom-preview">
            <img src={customPreviewUrl} alt="Custom Stamp Preview" />
          </div>

          <div className="stamp-field-row">
            <label className="stamp-field">
              <span>Header</span>
              <input
                type="text"
                maxLength={14}
                value={customCaption}
                onChange={(e) => setCustomCaption(e.target.value)}
              />
            </label>
            <label className="stamp-field stamp-field-sm">
              <span>Value</span>
              <input
                type="text"
                maxLength={6}
                value={customDenom}
                onChange={(e) => setCustomDenom(e.target.value)}
              />
            </label>
          </div>

          <label className="stamp-field">
            <span>Footer Label</span>
            <input
              type="text"
              maxLength={12}
              value={customLabel}
              onChange={(e) => setCustomLabel(e.target.value)}
            />
          </label>

          <div className="stamp-field">
            <span>Emblem</span>
            <div className="stamp-icon-grid">
              {CUSTOM_ICONS.map((ic) => (
                <button
                  key={ic}
                  type="button"
                  className={`stamp-icon-btn ${customIcon === ic ? "active" : ""}`}
                  onClick={() => setCustomIcon(ic)}
                >
                  {ic}
                </button>
              ))}
            </div>
          </div>

          <div className="stamp-swatch-group">
            <span>Ink Accent</span>
            <div className="stamp-swatches">
              {ACCENT_SWATCHES.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  className={`swatch-dot ${customAccent === hex ? "active" : ""}`}
                  style={{ background: hex }}
                  onClick={() => setCustomAccent(hex)}
                  aria-label={`Accent ${hex}`}
                />
              ))}
            </div>
          </div>

          <div className="stamp-swatch-group">
            <span>Paper Tint</span>
            <div className="stamp-swatches">
              {BG_SWATCHES.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  className={`swatch-dot ${customBg === hex ? "active" : ""}`}
                  style={{ background: hex }}
                  onClick={() => setCustomBg(hex)}
                  aria-label={`Background ${hex}`}
                />
              ))}
            </div>
          </div>

          <button
            type="button"
            className="btn-primary stamp-apply-btn"
            onClick={() => onSelectStamp(customStamp)}
          >
            Paste Custom Stamp
          </button>

          <div className="stamp-upload-divider">
            <span>or upload your own stamp image</span>
          </div>

          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            hidden
            onChange={handleUpload}
          />
          <button
            type="button"
            className="btn-secondary stamp-upload-btn"
            onClick={() => fileRef.current?.click()}
          >
            <Upload size={15} />
            Upload Stamp Photo
          </button>
          {uploadError && <p className="stamp-error">{uploadError}</p>}
        </div>
      )}
    </aside>
  );
}
