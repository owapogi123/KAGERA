import {
  CheckCircle2,
  ClipboardPaste,
  Download,
  Droplets,
  Eye,
  Heart,
  ImagePlus,
  Link2,
  PenLine,
  RotateCcw,
  ShoppingBag,
  Sparkles,
  Undo2,
  Unlink,
} from "lucide-react";
import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from "react";
import { getCharacterById } from "../data/characters";
import { AURAS, FRAMES, MORPHS, type AuraId, type FrameId, type MorphId } from "../data/cosmetics";
import {
  type ClientWorkshopAction,
  equipDyeOnCardApi,
  removeDyeFromCardApi,
  rollDyeBottleApi,
  setCardAliasApi,
} from "../engine/apiClient";
import {
  type StatGrade,
  computeCardStats,
  formatGrabSpeedText,
} from "../engine/cardStats";
import { isOgCode } from "../engine/codes";
import { CARD_ALIAS_INK_COST, getRequiredMorphVial } from "../engine/economy";
import {
  type GachaState,
  type OwnedCard,
  getPrintTier,
  getStarLabel,
  getWishlistCount,
} from "../engine/gacha";
import {
  type FrameTransitionMode,
  getFrameEffectTheme,
  getTransitionDurationMs,
} from "../engine/frameEffects";
import { ART_FINISHES, type ArtFinishId, DEFAULT_ART_FINISH } from "../engine/painterlyPost";
import { loadPortraitFromUrl, prepareUploadedImageDataUrl } from "../engine/spriteCache";
import {
  type FrameTransitionTrigger,
  PixelCardCanvas,
  exportPixelCardPng,
} from "./PixelCardCanvas";

interface WorkshopViewProps {
  state: GachaState;
  selectedCardCode: string | null;
  busyAction: string | null;
  onSyncState: (next: GachaState) => void;
  onSelectCard: (code: string) => void;
  onApplyCosmeticAction: (code: string, action: ClientWorkshopAction) => Promise<boolean>;
  onUpdatePortrait: (code: string, customPortraitUrl: string | undefined) => Promise<void>;
  onGoToDrop: () => void;
  onGoToShop: () => void;
}

export function WorkshopView({
  state,
  selectedCardCode,
  busyAction,
  onSyncState,
  onSelectCard,
  onApplyCosmeticAction,
  onUpdatePortrait,
  onGoToDrop,
  onGoToShop,
}: WorkshopViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [showUrlBar, setShowUrlBar] = useState(false);
  const [urlInput, setUrlInput] = useState("");
  const [portraitFeedback, setPortraitFeedback] = useState<{
    kind: "error" | "info";
    text: string;
  } | null>(null);
  const [cosmeticNotice, setCosmeticNotice] = useState<string | null>(null);
  const [isLoadingPortrait, setIsLoadingPortrait] = useState(false);

  const activeCard =
    state.cards.find((c) => c.code === selectedCardCode) ?? state.cards[0] ?? null;

  // Live preview state so users can preview any Frame/Morph/Aura before spending real items
  const [previewFrame, setPreviewFrame] = useState<FrameId>(
    activeCard?.cosmetics.frame ?? "common_silver"
  );
  const [previewMorph, setPreviewMorph] = useState<MorphId>(
    activeCard?.cosmetics.morph ?? "default_silver"
  );
  const [previewAura, setPreviewAura] = useState<AuraId>(activeCard?.cosmetics.aura ?? "none");
  const [aliasDraft, setAliasDraft] = useState<string>(activeCard?.alias ?? "");
  const [karutaWorkshopBusy, setKarutaWorkshopBusy] = useState<string | null>(null);
  const [karutaWorkshopError, setKarutaWorkshopError] = useState<string | null>(null);
  const transitionIdRef = useRef(0);
  const [frameTransition, setFrameTransition] = useState<FrameTransitionTrigger | null>(null);
  const [glowPulse, setGlowPulse] = useState<{ color: string; mode: FrameTransitionMode } | null>(
    null
  );
  const glowTimerRef = useRef<number | null>(null);

  const triggerFrameEffect = (
    fromFrame: FrameId,
    toFrame: FrameId,
    mode: FrameTransitionMode
  ) => {
    const nextId = ++transitionIdRef.current;
    setFrameTransition({ id: nextId, fromFrame, toFrame, mode });
    const effectFrame = mode === "remove" ? fromFrame : toFrame;
    const theme = getFrameEffectTheme(effectFrame);
    setGlowPulse({ color: theme.outerGlowColor, mode });
    if (glowTimerRef.current !== null) {
      window.clearTimeout(glowTimerRef.current);
    }
    glowTimerRef.current = window.setTimeout(() => {
      setGlowPulse(null);
      glowTimerRef.current = null;
    }, getTransitionDurationMs(mode));
  };

  useEffect(() => {
    return () => {
      if (glowTimerRef.current !== null) {
        window.clearTimeout(glowTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!activeCard) return;
    setPreviewFrame(activeCard.cosmetics.frame);
    setPreviewMorph(activeCard.cosmetics.morph);
    setPreviewAura(activeCard.cosmetics.aura);
    setAliasDraft(activeCard.alias ?? "");
  }, [
    activeCard?.code,
    activeCard?.cosmetics.frame,
    activeCard?.cosmetics.morph,
    activeCard?.cosmetics.aura,
    activeCard?.alias,
  ]);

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
            await onUpdatePortrait(activeCard.code, dataUrl);
            setPortraitFeedback({
              kind: "info",
              text: "Pasted 2D artwork saved to card.",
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
            await onUpdatePortrait(activeCard.code, loaded);
            setPortraitFeedback({
              kind: "info",
              text: "Image URL saved to card.",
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
          Pull and claim at least one card to preview collector frames, color morphs, subtle auras,
          and custom 2D artwork.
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
  const wlCount = getWishlistCount(char.id, state.wishlistCounts);
  const isWishlisted = state.wishlistedCharacterIds.includes(char.id);
  const printTier = getPrintTier(activeCard.printNumber);
  const og = isOgCode(activeCard.code);
  const currentArtFinish = activeCard.cosmetics.artFinish ?? DEFAULT_ART_FINISH;

  const isPreviewingUnsaved =
    previewFrame !== activeCard.cosmetics.frame ||
    previewMorph !== activeCard.cosmetics.morph ||
    previewAura !== activeCard.cosmetics.aura;

  const previewCard: OwnedCard = {
    ...activeCard,
    cosmetics: {
      ...activeCard.cosmetics,
      frame: previewFrame,
      morph: previewMorph,
      aura: previewAura,
    },
  };
  const cardStats = computeCardStats(previewCard);

  const gradeBadgeClass = (grade: StatGrade): string => {
    if (grade === "S+") return "border-[#6F5528] bg-[#261E11] text-[#F5D378]";
    if (grade === "S") return "border-[#5D4390] bg-[#1C152E] text-[#C99BFF]";
    if (grade === "A") return "border-[#2D5E4A] bg-[#12241D] text-[#7CE0A6]";
    if (grade === "B") return "border-[#2F4B6E] bg-[#121D2B] text-[#7DC6F7]";
    if (grade === "C") return "border-[#383E4F] bg-[#171A24] text-[#C0C8D8]";
    return "border-[#2A2F3D] bg-[#131620] text-[#8F99AC]";
  };

  // Real inventory lookups
  const swapOrbs = state.inventory.swap_orb;
  const standardVials = state.inventory.morph_vial_standard;
  const mysticVials = state.inventory.morph_vial_mystic;
  const auraScrolls = state.inventory.aura_scroll;

  const getUnequippedFrames = (presetId: FrameId) =>
    state.cosmeticInstances.filter(
      (ci) => ci.type === "frame" && ci.presetId === presetId && ci.equippedCardCode === null
    );
  const getUnequippedAuras = (presetId: AuraId) =>
    state.cosmeticInstances.filter(
      (ci) => ci.type === "aura" && ci.presetId === presetId && ci.equippedCardCode === null
    );

  const previewFrameUnequipped = getUnequippedFrames(previewFrame);
  const previewAuraUnequipped = getUnequippedAuras(previewAura);
  const previewMorphVialSlug = getRequiredMorphVial(previewMorph);
  const previewMorphVialOwned = state.inventory[previewMorphVialSlug];

  const handleArtFinish = async (artFinish: ArtFinishId) => {
    const ok = await onApplyCosmeticAction(activeCard.code, {
      action: "set_art_finish",
      artFinish,
    });
    if (ok) {
      setCosmeticNotice("Art finish updated.");
    }
  };

  const handleSelectPreviewFrame = (nextFrame: FrameId) => {
    if (nextFrame === previewFrame) return;
    const prev = previewFrame;
    setPreviewFrame(nextFrame);
    triggerFrameEffect(prev, nextFrame, nextFrame === "common_silver" ? "remove" : "preview");
  };

  const handleApplyPreviewFrame = async () => {
    setCosmeticNotice(null);
    const previousEquippedFrame = activeCard.cosmetics.frame;
    if (previewFrame === "common_silver") {
      if (!activeCard.frameInstanceId) return;
      const ok = await onApplyCosmeticAction(activeCard.code, { action: "remove_frame" });
      if (ok) {
        triggerFrameEffect(previousEquippedFrame, "common_silver", "remove");
        setCosmeticNotice("Frame unbound using 1 Swap Orb and returned to your Inventory.");
      }
      return;
    }

    const instance = previewFrameUnequipped[0];
    if (!instance) return;
    const ok = await onApplyCosmeticAction(activeCard.code, {
      action: "equip_frame",
      instanceId: instance.id,
    });
    if (ok) {
      triggerFrameEffect(previousEquippedFrame, previewFrame, "apply");
      setCosmeticNotice(
        activeCard.frameInstanceId
          ? "Swapped Frame using 1 Swap Orb. Previous Frame returned to Inventory."
          : "Equipped owned Frame instance onto this card."
      );
    }
  };

  const handleApplyPreviewMorph = async () => {
    setCosmeticNotice(null);
    if (previewMorph === activeCard.cosmetics.morph) return;
    const ok = await onApplyCosmeticAction(activeCard.code, {
      action: "apply_morph",
      morphId: previewMorph,
    });
    if (ok) {
      const label =
        previewMorphVialSlug === "morph_vial_mystic" ? "Mystic Morph Vial" : "Standard Morph Vial";
      setCosmeticNotice(`Applied Color Morph (consumed 1 ${label}).`);
    }
  };

  const handleApplyPreviewAura = async () => {
    setCosmeticNotice(null);
    if (previewAura === "none") {
      if (!activeCard.auraInstanceId) return;
      const ok = await onApplyCosmeticAction(activeCard.code, { action: "remove_aura" });
      if (ok) {
        setCosmeticNotice("Aura unbound using 1 Swap Orb and returned to your Inventory.");
      }
      return;
    }

    const ownedInstance = previewAuraUnequipped[0];
    if (ownedInstance) {
      const ok = await onApplyCosmeticAction(activeCard.code, {
        action: "equip_aura_instance",
        instanceId: ownedInstance.id,
      });
      if (ok) {
        setCosmeticNotice("Equipped owned Aura instance from your Inventory.");
      }
      return;
    }

    const ok = await onApplyCosmeticAction(activeCard.code, {
      action: "inscribe_aura",
      auraId: previewAura,
    });
    if (ok) {
      setCosmeticNotice("Inscribed Subtle Aura using 1 Aura Scroll.");
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setIsLoadingPortrait(true);
    setPortraitFeedback(null);
    try {
      const dataUrl = await prepareUploadedImageDataUrl(file);
      await onUpdatePortrait(activeCard.code, dataUrl);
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
          await onUpdatePortrait(activeCard.code, dataUrl);
          setPortraitFeedback({
            kind: "info",
            text: "Clipboard artwork saved to card.",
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
      await onUpdatePortrait(activeCard.code, loaded);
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
            Preview any cosmetic live · Equip owned Frames, Morph Vials, Aura Scrolls, and Swap Orbs
            from your Inventory
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isPreviewingUnsaved && (
            <button
              type="button"
              onClick={() => {
                if (previewFrame !== activeCard.cosmetics.frame) {
                  triggerFrameEffect(previewFrame, activeCard.cosmetics.frame, "preview");
                }
                setPreviewFrame(activeCard.cosmetics.frame);
                setPreviewMorph(activeCard.cosmetics.morph);
                setPreviewAura(activeCard.cosmetics.aura);
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[#252B3B] bg-[#12151E] px-3.5 py-2 text-xs font-semibold text-[#CBD2DF] transition-colors hover:border-[#495572] hover:text-white whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset Preview</span>
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              exportPixelCardPng(
                activeCard,
                wlCount,
                isWishlisted,
                state.rosterArtUrls,
                state.rosterArtCrops
              )
            }
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#E04F5F] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#EE5D6D] whitespace-nowrap cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Export 3x PNG</span>
          </button>
        </div>
      </section>

      {cosmeticNotice && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-[#273E31] bg-[#121F18] px-4 py-2.5 text-xs text-[#9AE6B4]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{cosmeticNotice}</span>
        </div>
      )}

      {/* Main 2-Column Full-Art Studio */}
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12">
        {/* Left: Live 600x840 Full-Bleed Preview + 2D Art Upload / URL */}
        <section
          aria-label="Live card canvas preview"
          className="flex flex-col items-center gap-5 rounded-xl border border-[#1E2330] bg-[#11141C] p-6 lg:col-span-5"
        >
          {isPreviewingUnsaved && (
            <div className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#3C3321] bg-[#1D1811] px-3 py-1.5 text-[11px] font-medium text-[#F5D378]">
              <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Live Preview Mode — apply items on the right to save to this card</span>
            </div>
          )}

          <div className="flex items-center justify-center py-1">
            <div
              className="rounded-[18px] p-1 transition-[box-shadow,transform] duration-500 ease-out"
              style={
                glowPulse
                  ? {
                      boxShadow:
                        glowPulse.mode === "apply"
                          ? `0 0 38px ${glowPulse.color}, 0 0 12px ${glowPulse.color}`
                          : `0 0 24px ${glowPulse.color}`,
                      transform: glowPulse.mode === "apply" ? "scale(1.015)" : "scale(1)",
                    }
                  : undefined
              }
            >
              <PixelCardCanvas
                card={previewCard}
                wishlistCount={wlCount}
                isWishlisted={isWishlisted}
                rosterArtUrls={state.rosterArtUrls}
                rosterArtCrops={state.rosterArtCrops}
                frameTransitionTrigger={frameTransition}
                size="lg"
                className="max-w-[280px] sm:max-w-[360px]"
              />
            </div>
          </div>

          <div className="w-full space-y-1 border-t border-[#1E2330] pt-4 text-center">
            <h2 className="text-lg font-bold text-[#F5F7FB]">{char.name}</h2>
            <p className="text-xs text-[#9AA3B5]">{char.series}</p>
            <p className="pt-1 font-mono text-xs text-[#A9B2C4] tabular-nums">
              <span className={og ? "text-[#FFE27A]" : "text-[#DCE3F0]"}>[{activeCard.code}]</span>
              {og ? " OG" : ""} ·{" "}
              {char.limitedEdition?.hideStarsAndPrint ? (
                <span className="text-[#F4CE70]">
                  {char.limitedEdition.editionLabel} · Limited Time Edition
                </span>
              ) : (
                <>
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
                  · {activeCard.stars}★ {getStarLabel(activeCard.stars, activeCard.isNaturalMint)} ·
                  ♥ {wlCount}
                </>
              )}
            </p>
          </div>

          {/* Balanced Card Stats Readout (Star Quality + Grab Time + Print) */}
          <div
            data-testid="card-stats-panel"
            className="w-full space-y-3 border-t border-[#1E2330] pt-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-[#9AA3B5]">
                  Card Stats
                </span>
                <span
                  data-testid="card-stats-rank"
                  className={`rounded border px-1.5 py-0.5 font-mono text-[11px] font-bold ${gradeBadgeClass(cardStats.overallGrade)}`}
                >
                  Rank {cardStats.overallGrade}
                </span>
              </div>
              <span
                data-testid="card-stats-effort"
                className="font-mono text-sm font-bold text-[#F5D378] tabular-nums"
              >
                {cardStats.effort} Effort
              </span>
            </div>

            <div className="space-y-2.5">
              {[
                {
                  key: "toughness",
                  label: "Toughness",
                  value: cardStats.toughness,
                  grade: cardStats.toughnessGrade,
                  detail: cardStats.qualityLabel,
                  barTone: "bg-[#E8C568]",
                },
                {
                  key: "quickness",
                  label: "Quickness",
                  value: cardStats.quickness,
                  grade: cardStats.quicknessGrade,
                  detail: `Grab ${formatGrabSpeedText(cardStats.grabDeltaMs)} · ${cardStats.grabSpeed.label}`,
                  barTone: "bg-[#62C8F5]",
                },
                {
                  key: "style",
                  label: "Style",
                  value: cardStats.style,
                  grade: cardStats.styleGrade,
                  detail: `Print #${activeCard.printNumber}${cardStats.cosmeticEffortBonus > 0 ? ` · +${cardStats.cosmeticEffortBonus} Cosmetics` : ""}`,
                  barTone: "bg-[#C084FC]",
                },
              ].map((row) => {
                const filledSteps = Math.max(1, Math.round(row.value / 10));
                return (
                  <div key={row.key} className="space-y-1">
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                      <div className="flex items-baseline gap-2 min-w-0">
                        <span className="font-semibold text-[#E5EBF5]">{row.label}</span>
                        <span className="truncate font-mono text-[11px] text-[#7E889E]">
                          {row.detail}
                        </span>
                      </div>
                      <span className="shrink-0 font-mono text-xs font-bold text-[#F5F7FB] tabular-nums">
                        {row.value}{" "}
                        <span className="font-normal text-[#8F99AC]">({row.grade})</span>
                      </span>
                    </div>
                    <div className="grid grid-cols-10 gap-1" aria-hidden="true">
                      {Array.from({ length: 10 }, (_, idx) => (
                        <span
                          key={idx}
                          className={`h-1.5 rounded-[2px] ${
                            idx < filledSteps ? row.barTone : "bg-[#1B2030]"
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Live Workshop Consumable Readout */}
          <div className="grid w-full grid-cols-2 gap-2 border-t border-[#1E2330] pt-4 text-[11px] font-mono tabular-nums">
            <div className="rounded-lg border border-[#1E2330] bg-[#0D1017] px-2.5 py-1.5 text-[#C9D2E3]">
              Std Vials: <strong className="text-white">{standardVials}</strong>
            </div>
            <div className="rounded-lg border border-[#1E2330] bg-[#0D1017] px-2.5 py-1.5 text-[#C9D2E3]">
              Mystic Vials: <strong className="text-white">{mysticVials}</strong>
            </div>
            <div className="rounded-lg border border-[#1E2330] bg-[#0D1017] px-2.5 py-1.5 text-[#C9D2E3]">
              Aura Scrolls: <strong className="text-white">{auraScrolls}</strong>
            </div>
            <div className="rounded-lg border border-[#1E2330] bg-[#0D1017] px-2.5 py-1.5 text-[#C9D2E3]">
              Swap Orbs: <strong className="text-white">{swapOrbs}</strong>
            </div>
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
              <span>PNG, JPG, or WEBP · Saved to SQLite</span>
              {activeCard.customPortraitUrl && (
                <button
                  type="button"
                  onClick={() => {
                    void onUpdatePortrait(activeCard.code, undefined).then(() =>
                      setPortraitFeedback({
                        kind: "info",
                        text: "Restored default character illustration.",
                      })
                    );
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
                  setCosmeticNotice(null);
                }}
                className="min-h-[40px] w-full rounded-lg border border-[#252B3B] bg-[#0D1017] px-3 py-2 font-mono text-xs text-[#EEF1F6] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E04F5F]"
              >
                {state.cards.map((c) => {
                  const ch = getCharacterById(c.characterId);
                  return (
                    <option key={c.code} value={c.code}>
                      {ch.limitedEdition?.hideStarsAndPrint
                        ? `[${c.code}] ${ch.name} — ${ch.limitedEdition.editionLabel} (Limited)`
                        : `[${c.code}] ${ch.name} — #${c.printNumber} · ${c.stars}★`}
                    </option>
                  );
                })}
              </select>
            </div>
          )}
        </section>

        {/* Right: Painterly Finish + Inventory-Gated Cosmetics Panel */}
        <section aria-label="Cosmetic selectors" className="flex flex-col gap-7 lg:col-span-7">
          {/* 1. Painterly Illustration Texture Pass (Free Display Style) */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-base font-semibold text-[#F5F7FB]">1. Art Finish</h2>
              <span className="text-xs text-[#8F99AC]">
                Free render pass · Paper grain &amp; editorial tone
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {ART_FINISHES.map((finish) => {
                const active = currentArtFinish === finish.id;
                return (
                  <button
                    key={finish.id}
                    type="button"
                    onClick={() => void handleArtFinish(finish.id)}
                    aria-pressed={active}
                    className={`flex flex-col items-start gap-0.5 rounded-lg border px-3.5 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E04F5F] cursor-pointer ${
                      active
                        ? "border-[#E04F5F] bg-[#1F151D] text-white"
                        : "border-[#222836] bg-[#12151E] text-[#D7DDE8] hover:border-[#3D4761]"
                    }`}
                  >
                    <span className="text-sm font-semibold">{finish.name}</span>
                    <span className="text-xs text-[#8F99AC]">{finish.tagline}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Physical Collector Frames */}
          <div className="space-y-3 border-t border-[#1E2330] pt-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-base font-semibold text-[#F5F7FB]">2. Collector Frame</h2>
              <span className="text-xs text-[#8F99AC]">
                Requires owned physical Frame instance · Replacing/unbinding consumes 1 Swap Orb
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {FRAMES.map((frame) => {
                const isEquippedHere = activeCard.cosmetics.frame === frame.id;
                const isPreviewing = previewFrame === frame.id;
                const unequippedCount = getUnequippedFrames(frame.id).length;

                return (
                  <button
                    key={frame.id}
                    type="button"
                    onClick={() => handleSelectPreviewFrame(frame.id)}
                    aria-pressed={isPreviewing}
                    className={`flex flex-col items-start gap-1 rounded-lg border px-4 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E04F5F] cursor-pointer ${
                      isPreviewing
                        ? "border-[#E04F5F] bg-[#1F151D] text-white"
                        : "border-[#222836] bg-[#12151E] text-[#D7DDE8] hover:border-[#3D4761]"
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="text-sm font-semibold">{frame.name}</span>
                      <span
                        className={`font-mono text-[11px] shrink-0 ${
                          isEquippedHere
                            ? "text-[#E8C568]"
                            : frame.id === "common_silver"
                            ? "text-[#8F99AC]"
                            : unequippedCount > 0
                            ? "text-[#7CE0A6]"
                            : "text-[#6D778B]"
                        }`}
                      >
                        {isEquippedHere
                          ? "Equipped"
                          : frame.id === "common_silver"
                          ? "Default"
                          : `${unequippedCount} owned`}
                      </span>
                    </div>
                    <span className="text-xs text-[#8F99AC]">{frame.tagline}</span>
                  </button>
                );
              })}
            </div>

            {/* Frame Action Bar */}
            {previewFrame !== activeCard.cosmetics.frame && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#282E40] bg-[#141824] px-4 py-3 text-xs">
                {previewFrame === "common_silver" ? (
                  <>
                    <span className="text-[#CBD2DF]">
                      Unbinding your Frame returns it safely to Inventory (requires 1 Swap Orb; you
                      own {swapOrbs}).
                    </span>
                    {swapOrbs > 0 ? (
                      <button
                        type="button"
                        disabled={busyAction === "cosmetic"}
                        onClick={() => void handleApplyPreviewFrame()}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#E04F5F] px-3.5 py-1.5 font-semibold text-white hover:bg-[#EE5D6D] cursor-pointer"
                      >
                        <Unlink className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Unbind Frame (1 Swap Orb)</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={onGoToShop}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#3B2A30] bg-[#24151B] px-3.5 py-1.5 font-semibold text-[#FF9EA9] hover:text-white cursor-pointer"
                      >
                        <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Buy Swap Orb in Shop</span>
                      </button>
                    )}
                  </>
                ) : previewFrameUnequipped.length > 0 ? (
                  <>
                    <span className="text-[#CBD2DF]">
                      {activeCard.frameInstanceId
                        ? `Swapping equipped Frame consumes 1 Swap Orb (owned: ${swapOrbs}).`
                        : `Ready to equip 1 of ${previewFrameUnequipped.length} unequipped instance(s).`}
                    </span>
                    {activeCard.frameInstanceId && swapOrbs <= 0 ? (
                      <button
                        type="button"
                        onClick={onGoToShop}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#3B2A30] bg-[#24151B] px-3.5 py-1.5 font-semibold text-[#FF9EA9] hover:text-white cursor-pointer"
                      >
                        <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Need Swap Orb · Open Shop</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busyAction === "cosmetic"}
                        onClick={() => void handleApplyPreviewFrame()}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#E04F5F] px-3.5 py-1.5 font-semibold text-white hover:bg-[#EE5D6D] cursor-pointer"
                      >
                        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {activeCard.frameInstanceId
                            ? "Swap Frame (1 Swap Orb)"
                            : "Equip Owned Frame"}
                        </span>
                      </button>
                    )}
                  </>
                ) : (
                  <>
                    <span className="text-[#9AA3B5]">
                      You own 0 unequipped instances of this Frame. Craft one in the Shop to equip.
                    </span>
                    <button
                      type="button"
                      onClick={onGoToShop}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#2C3347] bg-[#181D2B] px-3.5 py-1.5 font-semibold text-[#F5F7FB] hover:border-[#E04F5F] cursor-pointer"
                    >
                      <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Craft in Shop</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          {/* 3. Color Morphs (Morph Vials) */}
          <div className="space-y-3 border-t border-[#1E2330] pt-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-base font-semibold text-[#F5F7FB]">3. Color Morph</h2>
              <span className="text-xs text-[#8F99AC]">
                Consumes 1 Standard or Mystic Morph Vial on apply
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {MORPHS.map((morph) => {
                const isEquippedHere = activeCard.cosmetics.morph === morph.id;
                const isPreviewing = previewMorph === morph.id;
                const tier =
                  getRequiredMorphVial(morph.id) === "morph_vial_mystic" ? "Mystic" : "Standard";
                const swatches = [morph.outline, morph.shadow, morph.mid, morph.highlight];

                return (
                  <button
                    key={morph.id}
                    type="button"
                    onClick={() => setPreviewMorph(morph.id)}
                    aria-pressed={isPreviewing}
                    className={`flex items-center justify-between gap-3 rounded-lg border px-4 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E04F5F] cursor-pointer ${
                      isPreviewing
                        ? "border-[#E04F5F] bg-[#1F151D] text-white"
                        : "border-[#222836] bg-[#12151E] text-[#D7DDE8] hover:border-[#3D4761]"
                    }`}
                  >
                    <div className="min-w-0">
                      <span className="block text-sm font-semibold whitespace-nowrap">
                        {morph.name}
                      </span>
                      <span
                        className={`font-mono text-[11px] ${
                          isEquippedHere
                            ? "text-[#E8C568]"
                            : tier === "Mystic"
                            ? "text-[#F0A1C8]"
                            : "text-[#8F99AC]"
                        }`}
                      >
                        {isEquippedHere ? "Active" : `${tier} Vial`}
                      </span>
                    </div>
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

            {previewMorph !== activeCard.cosmetics.morph && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#282E40] bg-[#141824] px-4 py-3 text-xs">
                <span className="text-[#CBD2DF]">
                  Requires 1{" "}
                  <strong className="text-white">
                    {previewMorphVialSlug === "morph_vial_mystic"
                      ? "Mystic Morph Vial"
                      : "Standard Morph Vial"}
                  </strong>{" "}
                  (owned: {previewMorphVialOwned}).
                </span>
                {previewMorphVialOwned > 0 ? (
                  <button
                    type="button"
                    disabled={busyAction === "cosmetic"}
                    onClick={() => void handleApplyPreviewMorph()}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#E04F5F] px-3.5 py-1.5 font-semibold text-white hover:bg-[#EE5D6D] cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Apply Morph (1 Vial)</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onGoToShop}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#2C3347] bg-[#181D2B] px-3.5 py-1.5 font-semibold text-[#F5F7FB] hover:border-[#E04F5F] cursor-pointer"
                  >
                    <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Buy Vial in Shop</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 4. Subtle Auras (Owned Aura Instances / Aura Scrolls) */}
          <div className="space-y-3 border-t border-[#1E2330] pt-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-base font-semibold text-[#F5F7FB]">4. Subtle Aura</h2>
              <span className="text-xs text-[#8F99AC]">
                Equip owned Aura instance or consume 1 Aura Scroll to inscribe
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {AURAS.map((aura) => {
                const isEquippedHere = activeCard.cosmetics.aura === aura.id;
                const isPreviewing = previewAura === aura.id;
                const unequippedCount = getUnequippedAuras(aura.id).length;

                return (
                  <button
                    key={aura.id}
                    type="button"
                    onClick={() => setPreviewAura(aura.id)}
                    aria-pressed={isPreviewing}
                    className={`flex flex-col items-start gap-1 rounded-lg border px-4 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E04F5F] cursor-pointer ${
                      isPreviewing
                        ? "border-[#E04F5F] bg-[#1F151D] text-white"
                        : "border-[#222836] bg-[#12151E] text-[#D7DDE8] hover:border-[#3D4761]"
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="text-sm font-semibold">{aura.name}</span>
                      <span
                        className={`font-mono text-[11px] shrink-0 ${
                          isEquippedHere
                            ? "text-[#E8C568]"
                            : aura.id === "none"
                            ? "text-[#8F99AC]"
                            : unequippedCount > 0
                            ? "text-[#7CE0A6]"
                            : "text-[#8F99AC]"
                        }`}
                      >
                        {isEquippedHere
                          ? "Equipped"
                          : aura.id === "none"
                          ? "None"
                          : unequippedCount > 0
                          ? `${unequippedCount} owned`
                          : "1 Aura Scroll"}
                      </span>
                    </div>
                    <span className="text-xs text-[#8F99AC]">{aura.tagline}</span>
                  </button>
                );
              })}
            </div>

            {previewAura !== activeCard.cosmetics.aura && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#282E40] bg-[#141824] px-4 py-3 text-xs">
                {previewAura === "none" ? (
                  <>
                    <span className="text-[#CBD2DF]">
                      Unbinding your Aura returns it safely to Inventory (requires 1 Swap Orb;
                      owned: {swapOrbs}).
                    </span>
                    {swapOrbs > 0 ? (
                      <button
                        type="button"
                        disabled={busyAction === "cosmetic"}
                        onClick={() => void handleApplyPreviewAura()}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#E04F5F] px-3.5 py-1.5 font-semibold text-white hover:bg-[#EE5D6D] cursor-pointer"
                      >
                        <Unlink className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Unbind Aura (1 Swap Orb)</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={onGoToShop}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#3B2A30] bg-[#24151B] px-3.5 py-1.5 font-semibold text-[#FF9EA9] hover:text-white cursor-pointer"
                      >
                        <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Buy Swap Orb in Shop</span>
                      </button>
                    )}
                  </>
                ) : previewAuraUnequipped.length > 0 ? (
                  <>
                    <span className="text-[#CBD2DF]">
                      Ready to equip owned Aura instance from Inventory
                      {activeCard.auraInstanceId ? ` (requires 1 Swap Orb; owned: ${swapOrbs})` : ""}.
                    </span>
                    {activeCard.auraInstanceId && swapOrbs <= 0 ? (
                      <button
                        type="button"
                        onClick={onGoToShop}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#3B2A30] bg-[#24151B] px-3.5 py-1.5 font-semibold text-[#FF9EA9] hover:text-white cursor-pointer"
                      >
                        <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Need Swap Orb · Open Shop</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busyAction === "cosmetic"}
                        onClick={() => void handleApplyPreviewAura()}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#E04F5F] px-3.5 py-1.5 font-semibold text-white hover:bg-[#EE5D6D] cursor-pointer"
                      >
                        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Equip Owned Aura</span>
                      </button>
                    )}
                  </>
                ) : auraScrolls > 0 && (!activeCard.auraInstanceId || swapOrbs > 0) ? (
                  <>
                    <span className="text-[#CBD2DF]">
                      Inscribes a permanent Aura instance (consumes 1 Aura Scroll
                      {activeCard.auraInstanceId ? " + 1 Swap Orb" : ""}).
                    </span>
                    <button
                      type="button"
                      disabled={busyAction === "cosmetic"}
                      onClick={() => void handleApplyPreviewAura()}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#E04F5F] px-3.5 py-1.5 font-semibold text-white hover:bg-[#EE5D6D] cursor-pointer"
                    >
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Inscribe Aura (1 Scroll)</span>
                    </button>
                  </>
                ) : (
                  <>
                    <span className="text-[#9AA3B5]">
                      Requires 1 Aura Scroll (owned: {auraScrolls})
                      {activeCard.auraInstanceId ? ` and 1 Swap Orb (owned: ${swapOrbs})` : ""}.
                    </span>
                    <button
                      type="button"
                      onClick={onGoToShop}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#2C3347] bg-[#181D2B] px-3.5 py-1.5 font-semibold text-[#F5F7FB] hover:border-[#E04F5F] cursor-pointer"
                    >
                      <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Buy in Shop</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          {/* 5. Random Hex & Mystic Dyes (k!dye / k!rolldye) */}
          <div className="space-y-3 border-t border-[#1E2330] pt-6" data-testid="workshop-dyes-section">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="flex items-center gap-2 text-base font-semibold text-[#F5F7FB]">
                <Droplets className="h-4 w-4 text-[#62C8F5]" aria-hidden="true" />
                <span>5. Random Hex &amp; Mystic Dyes</span>
              </h2>
              <span className="font-mono text-xs text-[#8F99AC] tabular-nums">
                Bottles: {state.inventory.dye_bottle ?? 0} Std ·{" "}
                {state.inventory.mystic_dye_bottle ?? 0} Mystic
              </span>
            </div>

            {karutaWorkshopError && (
              <div
                role="alert"
                className="rounded-lg border border-[#6E2632] bg-[#241117] px-3 py-2 text-xs text-[#FFB5BE]"
              >
                {karutaWorkshopError}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="roll-standard-dye-btn"
                disabled={(state.inventory.dye_bottle ?? 0) <= 0 || karutaWorkshopBusy !== null}
                onClick={async () => {
                  setKarutaWorkshopBusy("roll_std");
                  setKarutaWorkshopError(null);
                  try {
                    const res = await rollDyeBottleApi("standard");
                    onSyncState(res.state);
                    setCosmeticNotice(
                      `Uncorked Standard Dye ${res.dye.name} (${res.dye.hexColor})!`
                    );
                  } catch (err) {
                    setKarutaWorkshopError(
                      err instanceof Error ? err.message : "Could not uncork Standard Dye Bottle."
                    );
                  } finally {
                    setKarutaWorkshopBusy(null);
                  }
                }}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  (state.inventory.dye_bottle ?? 0) > 0
                    ? "border-[#2B3A54] bg-[#141E30] text-[#90C8FF] hover:border-[#62C8F5] hover:text-white cursor-pointer"
                    : "border-[#222836] bg-[#0F121A] text-[#697388] cursor-not-allowed"
                }`}
              >
                <Droplets className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Uncork Standard Dye ({state.inventory.dye_bottle ?? 0})</span>
              </button>

              <button
                type="button"
                data-testid="roll-mystic-dye-btn"
                disabled={(state.inventory.mystic_dye_bottle ?? 0) <= 0 || karutaWorkshopBusy !== null}
                onClick={async () => {
                  setKarutaWorkshopBusy("roll_mystic");
                  setKarutaWorkshopError(null);
                  try {
                    const res = await rollDyeBottleApi("mystic");
                    onSyncState(res.state);
                    setCosmeticNotice(
                      `Uncorked Mystic Dye ${res.dye.name} (${res.dye.hexColor} / ${res.dye.secondaryHex ?? ""})!`
                    );
                  } catch (err) {
                    setKarutaWorkshopError(
                      err instanceof Error ? err.message : "Could not uncork Mystic Dye Bottle."
                    );
                  } finally {
                    setKarutaWorkshopBusy(null);
                  }
                }}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  (state.inventory.mystic_dye_bottle ?? 0) > 0
                    ? "border-[#5A345C] bg-[#211326] text-[#F0A1E8] hover:border-[#E879F9] hover:text-white cursor-pointer"
                    : "border-[#222836] bg-[#0F121A] text-[#697388] cursor-not-allowed"
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Uncork Mystic Dye ({state.inventory.mystic_dye_bottle ?? 0})</span>
              </button>

              {activeCard.dyeInstanceId && (
                <button
                  type="button"
                  data-testid="remove-dye-btn"
                  disabled={swapOrbs <= 0 || karutaWorkshopBusy !== null}
                  onClick={async () => {
                    setKarutaWorkshopBusy("remove_dye");
                    setKarutaWorkshopError(null);
                    try {
                      const res = await removeDyeFromCardApi(activeCard.code);
                      onSyncState(res.state);
                      setCosmeticNotice(`Unbound Dye from [${activeCard.code}] (1 Swap Orb).`);
                    } catch (err) {
                      setKarutaWorkshopError(
                        err instanceof Error ? err.message : "Could not unbind Dye."
                      );
                    } finally {
                      setKarutaWorkshopBusy(null);
                    }
                  }}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#3B2630] bg-[#1D1217] px-3 py-1.5 text-xs font-semibold text-[#FFB5BE] hover:border-[#E04F5F] hover:text-white disabled:opacity-50 cursor-pointer"
                >
                  <Unlink className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Unbind Dye (1 Swap Orb)</span>
                </button>
              )}

              <button
                type="button"
                onClick={onGoToShop}
                className="ml-auto inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#283044] bg-[#141824] px-3 py-1.5 text-xs font-medium text-[#CBD2DF] hover:border-[#E04F5F] hover:text-white cursor-pointer"
              >
                <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Buy Dye Bottles</span>
              </button>
            </div>

            {(() => {
              const allDyes = state.dyes ?? [];
              const unequippedDyes = allDyes.filter((d) => !d.equippedCardCode);
              if (allDyes.length === 0) {
                return (
                  <p className="rounded-lg border border-[#1E2434] bg-[#0D1018] px-3.5 py-2.5 text-xs text-[#8F99AC]">
                    No rolled Dyes in your vault yet. Buy a Dye Bottle in Shop and uncork it above
                    to roll a unique #RRGGBB shade (or dual-hex Mystic Dye).
                  </p>
                );
              }
              return (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {allDyes.map((dye) => {
                    const isOnThisCard = dye.equippedCardCode === activeCard.code;
                    const isOnOtherCard = Boolean(dye.equippedCardCode && !isOnThisCard);
                    return (
                      <div
                        key={dye.id}
                        className={`flex items-center justify-between gap-2.5 rounded-lg border px-3 py-2.5 ${
                          isOnThisCard
                            ? "border-[#E04F5F] bg-[#1F151D]"
                            : "border-[#222836] bg-[#12151E]"
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="h-6 w-6 shrink-0 rounded-md border border-white/25"
                            style={{
                              background: dye.secondaryHex
                                ? `linear-gradient(135deg, ${dye.hexColor}, ${dye.secondaryHex})`
                                : dye.hexColor,
                            }}
                          />
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-[#F5F7FB]">
                              {dye.name}
                            </p>
                            <p className="font-mono text-[10px] text-[#8F99AC]">
                              {dye.hexColor}
                              {dye.secondaryHex ? ` → ${dye.secondaryHex}` : ""} ·{" "}
                              {dye.tier === "mystic" ? "Mystic" : "Standard"}
                            </p>
                          </div>
                        </div>

                        {isOnThisCard ? (
                          <span className="font-mono text-[11px] font-semibold text-[#E8C568]">
                            Equipped
                          </span>
                        ) : isOnOtherCard ? (
                          <span className="font-mono text-[10px] text-[#7D879D]">
                            On [{dye.equippedCardCode}]
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={karutaWorkshopBusy !== null}
                            onClick={async () => {
                              setKarutaWorkshopBusy(`equip_dye:${dye.id}`);
                              setKarutaWorkshopError(null);
                              try {
                                const res = await equipDyeOnCardApi(activeCard.code, dye.id);
                                onSyncState(res.state);
                                setCosmeticNotice(
                                  `Applied ${res.dye.name} (${res.dye.hexColor}) to [${activeCard.code}]!`
                                );
                              } catch (err) {
                                setKarutaWorkshopError(
                                  err instanceof Error ? err.message : "Could not equip Dye."
                                );
                              } finally {
                                setKarutaWorkshopBusy(null);
                              }
                            }}
                            className="shrink-0 rounded-md bg-[#E04F5F] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#EE5D6D] disabled:opacity-50 cursor-pointer"
                          >
                            Equip
                          </button>
                        )}
                      </div>
                    );
                  })}
                  {unequippedDyes.length === 0 && !activeCard.dyeInstanceId && (
                    <p className="col-span-full text-[11px] text-[#8F99AC]">
                      All owned Dyes are currently equipped on other cards.
                    </p>
                  )}
                </div>
              );
            })()}
          </div>

          {/* 6. Custom Card Alias & Bond Status (k!alias) */}
          <div className="space-y-3 border-t border-[#1E2330] pt-6" data-testid="workshop-alias-section">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="flex items-center gap-2 text-base font-semibold text-[#F5F7FB]">
                <PenLine className="h-4 w-4 text-[#E8C568]" aria-hidden="true" />
                <span>6. Card Alias &amp; Affection</span>
              </h2>
              <span className="font-mono text-xs text-[#8F99AC] tabular-nums">
                Set costs {CARD_ALIAS_INK_COST} Ink (owned: {state.inventory.ink_essence}) · Clear
                is free
              </span>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setKarutaWorkshopBusy("alias");
                setKarutaWorkshopError(null);
                try {
                  const res = await setCardAliasApi(activeCard.code, aliasDraft.trim() || null);
                  onSyncState(res.state);
                  setCosmeticNotice(
                    res.card.alias
                      ? `Renamed [${activeCard.code}] to "${res.card.alias}" (-${res.inkSpent} Ink).`
                      : `Cleared custom alias on [${activeCard.code}].`
                  );
                } catch (err) {
                  setKarutaWorkshopError(
                    err instanceof Error ? err.message : "Could not update card alias."
                  );
                } finally {
                  setKarutaWorkshopBusy(null);
                }
              }}
              className="flex flex-wrap items-center gap-2"
            >
              <input
                type="text"
                maxLength={24}
                value={aliasDraft}
                onChange={(e) => setAliasDraft(e.target.value)}
                placeholder={`Custom nameplate alias (default: ${char.name})`}
                aria-label="Custom card alias"
                data-testid="card-alias-input"
                className="min-h-[38px] min-w-[200px] flex-1 rounded-lg border border-[#252B3B] bg-[#0D1018] px-3 text-xs text-white placeholder:text-[#667085]"
              />
              <button
                type="submit"
                data-testid="save-alias-btn"
                disabled={
                  karutaWorkshopBusy !== null ||
                  (aliasDraft.trim().length > 0 && state.inventory.ink_essence < CARD_ALIAS_INK_COST)
                }
                className="min-h-[38px] rounded-lg bg-[#E04F5F] px-4 text-xs font-semibold text-white hover:bg-[#EE5D6D] disabled:opacity-50 cursor-pointer"
              >
                {aliasDraft.trim()
                  ? `Set Alias (${CARD_ALIAS_INK_COST} Ink)`
                  : "Clear Alias (Free)"}
              </button>
              {activeCard.alias && (
                <button
                  type="button"
                  disabled={karutaWorkshopBusy !== null}
                  onClick={async () => {
                    setKarutaWorkshopBusy("alias_clear");
                    setKarutaWorkshopError(null);
                    try {
                      const res = await setCardAliasApi(activeCard.code, null);
                      onSyncState(res.state);
                      setAliasDraft("");
                      setCosmeticNotice(`Cleared custom alias on [${activeCard.code}].`);
                    } catch (err) {
                      setKarutaWorkshopError(
                        err instanceof Error ? err.message : "Could not clear card alias."
                      );
                    } finally {
                      setKarutaWorkshopBusy(null);
                    }
                  }}
                  className="min-h-[38px] rounded-lg border border-[#2C3347] bg-[#161A26] px-3 text-xs font-medium text-[#CBD2DF] hover:text-white cursor-pointer"
                >
                  Reset
                </button>
              )}
            </form>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#1E2434] bg-[#0D1018] px-3.5 py-2.5 text-xs">
              <span className="inline-flex items-center gap-1.5 text-[#9AA3B5]">
                <Heart className="h-3.5 w-3.5 text-[#F05A76]" aria-hidden="true" />
                <span>
                  Affection:{" "}
                  <strong className="font-mono text-white tabular-nums">
                    {activeCard.affection ?? 0}
                  </strong>
                </span>
              </span>
              <span
                className={`font-mono text-xs font-semibold ${
                  activeCard.isBonded ? "text-[#FFE27A]" : "text-[#8F99AC]"
                }`}
              >
                {activeCard.isBonded ? "Koibito Bonded (+15 Effort)" : "Not Bonded (Visit in Date tab)"}
              </span>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
