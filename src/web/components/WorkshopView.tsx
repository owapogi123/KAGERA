import { ClipboardPaste, Download, ImagePlus, Link2, RotateCcw, Undo2 } from "lucide-react";
import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from "react";
import { getCharacterById } from "../data/characters";
import { AURAS, FRAMES, MORPHS, type AuraId, type FrameId, type MorphId } from "../data/cosmetics";
import { isOgCode } from "../engine/codes";
import {
  DEFAULT_COSMETICS,
  type CardCosmetics,
  type GachaState,
  getPrintTier,
  getStarLabel,
  getWishlistCount,
} from "../engine/gacha";
import { loadPortraitFromUrl, prepareUploadedImageDataUrl } from "../engine/spriteCache";
import { PixelCardCanvas, exportPixelCardPng } from "./PixelCardCanvas";

interface WorkshopViewProps {
  state: GachaState;
  selectedCardCode: string | null;
  onSelectCard: (code: string) => void;
  onEquipCosmetics: (code: string, patch: Partial<CardCosmetics>) => void;
  onUpdatePortrait: (code: string, customPortraitUrl: string | undefined) => void;
  onGoToDrop: () => void;
}

export function WorkshopView({
  state,
  selectedCardCode,
  onSelectCard,
  onEquipCosmetics,
  onUpdatePortrait,
  onGoToDrop,
}: WorkshopViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [showUrlBar, setShowUrlBar] = useState(false);
  const [urlInput, setUrlInput] = useState("");
  const [portraitFeedback, setPortraitFeedback] = useState<{
    kind: "error" | "info";
    text: string;
  } | null>(null);
  const [isLoadingPortrait, setIsLoadingPortrait] = useState(false);

  const activeCard =
    state.cards.find((c) => c.code === selectedCardCode) ?? state.cards[0] ?? null;

  // Global Ctrl+V / Cmd+V listener in Workshop to paste 2D PNG/JPG/WEBP artwork or direct URLs
  useEffect(() => {
    if (!activeCard) return;

    const handleWindowPaste = async (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTypingInInput =
        target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA");

      const items = e.clipboardData?.items;
      if (!items) return;

      for (const item of Array.from(items)) {
        if (item.type.startsWith("image/")) {
          e.preventDefault();
          const blob = item.getAsFile();
          if (!blob) return;
          setIsLoadingPortrait(true);
          setPortraitFeedback(null);
          try {
            const dataUrl = await prepareUploadedImageDataUrl(blob);
            onUpdatePortrait(activeCard.code, dataUrl);
            setPortraitFeedback({
              kind: "info",
              text: "Pasted 2D artwork loaded at full resolution.",
            });
          } catch (err) {
            setPortraitFeedback({
              kind: "error",
              text: err instanceof Error ? err.message : "Could not read pasted image.",
            });
          } finally {
            setIsLoadingPortrait(false);
          }
          return;
        }
      }

      if (!isTypingInInput) {
        const text = e.clipboardData?.getData("text/plain")?.trim();
        if (text && /^https?:\/\/|^data:image\//i.test(text)) {
          e.preventDefault();
          setIsLoadingPortrait(true);
          setPortraitFeedback(null);
          try {
            const loaded = await loadPortraitFromUrl(text);
            onUpdatePortrait(activeCard.code, loaded);
            setPortraitFeedback({
              kind: "info",
              text: "Image URL applied to full-bleed card.",
            });
          } catch (err) {
            setPortraitFeedback({
              kind: "error",
              text: err instanceof Error ? err.message : "Could not load image URL.",
            });
          } finally {
            setIsLoadingPortrait(false);
          }
        }
      }
    };

    window.addEventListener("paste", handleWindowPaste);
    return () => window.removeEventListener("paste", handleWindowPaste);
  }, [activeCard, onUpdatePortrait]);

  if (!activeCard) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-[#1E2330] bg-[#11141C] px-6 py-16 text-center">
        <h1 className="text-xl font-bold text-[#F5F7FB]">Cosmetic Workshop</h1>
        <p className="mt-2 max-w-md text-sm text-[#9AA3B5]">
          Pull and claim at least one card to preview minimalist collector frames, color morphs,
          subtle auras, and custom 2D artwork.
        </p>
        <button
          type="button"
          onClick={onGoToDrop}
          className="mt-5 inline-flex min-h-[44px] items-center justify-center rounded-lg bg-[#E04F5F] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#EE5D6D] cursor-pointer"
        >
          Go to Drop Screen
        </button>
      </div>
    );
  }

  const char = getCharacterById(activeCard.characterId);
  const wlCount = getWishlistCount(char, state.wishlistedCharacterIds);
  const isWishlisted = state.wishlistedCharacterIds.includes(char.id);
  const printTier = getPrintTier(activeCard.printNumber);
  const og = isOgCode(activeCard.code);

  const handleFrame = (frame: FrameId) => onEquipCosmetics(activeCard.code, { frame });
  const handleMorph = (morph: MorphId) => onEquipCosmetics(activeCard.code, { morph });
  const handleAura = (aura: AuraId) => onEquipCosmetics(activeCard.code, { aura });

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setIsLoadingPortrait(true);
    setPortraitFeedback(null);
    try {
      const dataUrl = await prepareUploadedImageDataUrl(file);
      onUpdatePortrait(activeCard.code, dataUrl);
      setPortraitFeedback({
        kind: "info",
        text: `Loaded "${file.name}" at full 2D resolution.`,
      });
    } catch (err) {
      setPortraitFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to load selected image.",
      });
    } finally {
      setIsLoadingPortrait(false);
    }
  };

  const handleClipboardButton = async () => {
    setPortraitFeedback(null);
    if (!navigator.clipboard?.read) {
      setShowUrlBar(true);
      setPortraitFeedback({
        kind: "info",
        text: "Press Ctrl+V (or Cmd+V) anywhere here to paste an image, or enter an image URL below.",
      });
      return;
    }

    setIsLoadingPortrait(true);
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imgType = item.types.find((t) => t.startsWith("image/"));
        if (imgType) {
          const blob = await item.getType(imgType);
          const dataUrl = await prepareUploadedImageDataUrl(blob);
          onUpdatePortrait(activeCard.code, dataUrl);
          setPortraitFeedback({
            kind: "info",
            text: "Clipboard artwork loaded at full resolution.",
          });
          setIsLoadingPortrait(false);
          return;
        }
      }
      setShowUrlBar(true);
      setPortraitFeedback({
        kind: "info",
        text: "No image in clipboard. Press Ctrl+V after copying artwork, or paste a URL below.",
      });
    } catch {
      setShowUrlBar(true);
      setPortraitFeedback({
        kind: "info",
        text: "Press Ctrl+V (Cmd+V) to paste an image directly, or enter a URL below.",
      });
    } finally {
      setIsLoadingPortrait(false);
    }
  };

  const handleUrlSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setIsLoadingPortrait(true);
    setPortraitFeedback(null);
    try {
      const loaded = await loadPortraitFromUrl(urlInput);
      onUpdatePortrait(activeCard.code, loaded);
      setUrlInput("");
      setShowUrlBar(false);
      setPortraitFeedback({
        kind: "info",
        text: "Custom 2D artwork URL applied.",
      });
    } catch (err) {
      setPortraitFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Could not load artwork URL.",
      });
    } finally {
      setIsLoadingPortrait(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3 border-b border-[#1E2330] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-[#F5F7FB] sm:text-3xl">
            Cosmetic Workshop
          </h1>
          <p className="text-sm text-[#9AA3B5]">
            Full-bleed 600×840 2D illustration canvas · Matte cardstock texture · Art-first trims
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onEquipCosmetics(activeCard.code, DEFAULT_COSMETICS)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#252B3B] bg-[#12151E] px-3.5 py-2 text-xs font-semibold text-[#CBD2DF] transition-colors hover:border-[#495572] hover:text-white whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reset Cosmetics</span>
          </button>
          <button
            type="button"
            onClick={() => exportPixelCardPng(activeCard, wlCount, isWishlisted)}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#E04F5F] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#EE5D6D] whitespace-nowrap cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Export 600×840 PNG</span>
          </button>
        </div>
      </section>

      {/* Main 2-Column Full-Art Studio */}
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
        {/* Left: Live 600x840 Full-Bleed Preview + 2D Art Upload / URL */}
        <section
          aria-label="Live card canvas preview"
          className="flex flex-col items-center gap-5 rounded-xl border border-[#1E2330] bg-[#11141C] p-6 lg:col-span-5"
        >
          <div className="flex items-center justify-center py-1">
            <PixelCardCanvas
              card={activeCard}
              wishlistCount={wlCount}
              isWishlisted={isWishlisted}
              size="lg"
              className="max-w-[280px] sm:max-w-[360px]"
            />
          </div>

          <div className="w-full space-y-1 border-t border-[#1E2330] pt-4 text-center">
            <h2 className="text-lg font-bold text-[#F5F7FB]">{char.name}</h2>
            <p className="text-xs text-[#9AA3B5]">{char.series}</p>
            <p className="pt-1 font-mono text-xs text-[#A9B2C4] tabular-nums">
              <span className={og ? "text-[#FFE27A]" : "text-[#DCE3F0]"}>[{activeCard.code}]</span>
              {og ? " OG" : ""} ·{" "}
              <span
                className={
                  printTier === "gold"
                    ? "text-[#F5C445]"
                    : printTier === "silver"
                    ? "text-[#DCE4F2]"
                    : "text-[#9AA3B5]"
                }
              >
                #{activeCard.printNumber} ({printTier})
              </span>{" "}
              · {activeCard.stars}★ {getStarLabel(activeCard.stars)} · ♥ {wlCount}
            </p>
          </div>

          {/* Real 2D Art Upload & URL Controls */}
          <div className="w-full space-y-2.5 border-t border-[#1E2330] pt-4">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/webp,image/jpeg"
              onChange={handleFileChange}
              className="sr-only"
              aria-label="Upload 2D character artwork file"
              data-testid="portrait-file-input"
            />

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isLoadingPortrait}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-2 rounded-lg border border-[#343D54] bg-[#171C29] px-3.5 py-2 text-xs font-semibold text-[#F2F5FA] transition-colors hover:border-[#E04F5F] hover:bg-[#1E1722] disabled:opacity-60 cursor-pointer"
              >
                <ImagePlus className="h-4 w-4 text-[#E04F5F]" aria-hidden="true" />
                <span>{isLoadingPortrait ? "Loading..." : "Upload 2D Artwork"}</span>
              </button>

              <button
                type="button"
                disabled={isLoadingPortrait}
                onClick={handleClipboardButton}
                title="Paste image from clipboard (or press Ctrl+V)"
                aria-label="Paste artwork from clipboard"
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-[#252B3B] bg-[#12151E] px-3 py-2 text-xs font-medium text-[#CBD2DF] transition-colors hover:border-[#495572] hover:text-white cursor-pointer"
              >
                <ClipboardPaste className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Paste</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowUrlBar((v) => !v);
                  setPortraitFeedback(null);
                }}
                aria-expanded={showUrlBar}
                aria-label="Paste 2D artwork image URL"
                className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-[#252B3B] bg-[#12151E] px-3 py-2 text-xs font-medium text-[#CBD2DF] transition-colors hover:border-[#495572] hover:text-white cursor-pointer"
              >
                <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>URL</span>
              </button>
            </div>

            {showUrlBar && (
              <form onSubmit={handleUrlSubmit} className="flex items-center gap-2 pt-1">
                <input
                  type="url"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="https://... PNG, JPG, or WEBP illustration URL"
                  aria-label="2D artwork image URL"
                  className="min-h-[38px] flex-1 rounded-lg border border-[#252B3B] bg-[#0D1017] px-3 py-1.5 text-xs text-[#EEF1F6] placeholder:text-[#68738A] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#E04F5F]"
                />
                <button
                  type="submit"
                  disabled={isLoadingPortrait || !urlInput.trim()}
                  className="inline-flex min-h-[38px] items-center justify-center rounded-lg bg-[#E04F5F] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#EE5D6D] disabled:opacity-50 cursor-pointer"
                >
                  Apply
                </button>
              </form>
            )}

            <div className="flex items-center justify-between gap-2 text-[11px] text-[#848EA3]">
              <span>PNG, JPG, or WEBP at full resolution · Ctrl+V supported</span>
              {activeCard.customPortraitUrl && (
                <button
                  type="button"
                  onClick={() => {
                    onUpdatePortrait(activeCard.code, undefined);
                    setPortraitFeedback({
                      kind: "info",
                      text: "Restored default character illustration.",
                    });
                  }}
                  className="inline-flex items-center gap-1 font-medium text-[#E8828E] hover:text-white cursor-pointer shrink-0"
                >
                  <Undo2 className="h-3 w-3" aria-hidden="true" />
                  <span>Reset Art</span>
                </button>
              )}
            </div>

            {portraitFeedback && (
              <p
                role={portraitFeedback.kind === "error" ? "alert" : "status"}
                className={`text-xs ${
                  portraitFeedback.kind === "error" ? "text-[#FF8A96]" : "text-[#9AE6B4]"
                }`}
              >
                {portraitFeedback.text}
              </p>
            )}
          </div>

          {/* Card Switcher Strip */}
          {state.cards.length > 1 && (
            <div className="w-full border-t border-[#1E2330] pt-4">
              <label
                htmlFor="workshop-card-select"
                className="mb-2 block text-xs font-medium text-[#9AA3B5]"
              >
                Editing Card ({state.cards.length} owned)
              </label>
              <select
                id="workshop-card-select"
                value={activeCard.code}
                onChange={(e) => {
                  onSelectCard(e.target.value);
                  setPortraitFeedback(null);
                }}
                className="min-h-[40px] w-full rounded-lg border border-[#252B3B] bg-[#0D1017] px-3 py-2 font-mono text-xs text-[#EEF1F6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E04F5F]"
              >
                {state.cards.map((c) => {
                  const ch = getCharacterById(c.characterId);
                  return (
                    <option key={c.code} value={c.code}>
                      [{c.code}] {ch.name} — #{c.printNumber} · {c.stars}★
                    </option>
                  );
                })}
              </select>
            </div>
          )}
        </section>

        {/* Right: Minimalist Art-First Cosmetics Panel */}
        <section aria-label="Cosmetic selectors" className="flex flex-col gap-7 lg:col-span-7">
          {/* 1. Minimalist 2D Frames */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-base font-semibold text-[#F5F7FB]">1. Frame</h2>
              <span className="text-xs text-[#8F99AC]">
                Thin, non-intrusive borders that keep artwork edge-to-edge
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {FRAMES.map((frame) => {
                const active = activeCard.cosmetics.frame === frame.id;
                return (
                  <button
                    key={frame.id}
                    type="button"
                    onClick={() => handleFrame(frame.id)}
                    aria-pressed={active}
                    className={`flex flex-col items-start gap-0.5 rounded-lg border px-4 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E04F5F] cursor-pointer ${
                      active
                        ? "border-[#E04F5F] bg-[#1F151D] text-white"
                        : "border-[#222836] bg-[#12151E] text-[#D7DDE8] hover:border-[#3D4761]"
                    }`}
                  >
                    <span className="text-sm font-semibold">{frame.name}</span>
                    <span className="text-xs text-[#8F99AC]">{frame.tagline}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Color-Grading Accent Morphs */}
          <div className="space-y-3 border-t border-[#1E2330] pt-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-base font-semibold text-[#F5F7FB]">2. Color Morph</h2>
              <span className="text-xs text-[#8F99AC]">
                Tints frame pinstripes, badge trim, and subtle edge grade — preserves face colors
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {MORPHS.map((morph) => {
                const active = activeCard.cosmetics.morph === morph.id;
                const swatches = [morph.outline, morph.shadow, morph.mid, morph.highlight];
                return (
                  <button
                    key={morph.id}
                    type="button"
                    onClick={() => handleMorph(morph.id)}
                    aria-pressed={active}
                    className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E04F5F] cursor-pointer ${
                      active
                        ? "border-[#E04F5F] bg-[#1F151D] text-white"
                        : "border-[#222836] bg-[#12151E] text-[#D7DDE8] hover:border-[#3D4761]"
                    }`}
                  >
                    <span className="text-sm font-semibold whitespace-nowrap">{morph.name}</span>
                    <span className="flex items-center gap-1 shrink-0" aria-hidden="true">
                      {swatches.map((hex, i) => (
                        <span
                          key={`${morph.id}-${i}`}
                          style={{ backgroundColor: hex }}
                          className="h-3.5 w-3.5 rounded-sm border border-black/50"
                        />
                      ))}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Subtle Animated Auras */}
          <div className="space-y-3 border-t border-[#1E2330] pt-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-base font-semibold text-[#F5F7FB]">3. Subtle Aura</h2>
              <span className="text-xs text-[#8F99AC]">
                Refined collector foil sheen and ambient margin motion
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {AURAS.map((aura) => {
                const active = activeCard.cosmetics.aura === aura.id;
                return (
                  <button
                    key={aura.id}
                    type="button"
                    onClick={() => handleAura(aura.id)}
                    aria-pressed={active}
                    className={`flex flex-col items-start gap-0.5 rounded-lg border px-4 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E04F5F] cursor-pointer ${
                      active
                        ? "border-[#E04F5F] bg-[#1F151D] text-white"
                        : "border-[#222836] bg-[#12151E] text-[#D7DDE8] hover:border-[#3D4761]"
                    }`}
                  >
                    <span className="text-sm font-semibold">{aura.name}</span>
                    <span className="text-xs text-[#8F99AC]">{aura.tagline}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
