import {
  CheckCircle2,
  DownloadCloud,
  ImageOff,
  ImagePlus,
  Loader2,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from "lucide-react";
import { type ChangeEvent, useCallback, useEffect, useRef, useState } from "react";
import { CHARACTERS, type CharacterDef } from "../data/characters";
import { pickBestOfficialArt, searchAllAnimeArtSources } from "../engine/animeArtFinder";
import { type ArtCropConfig, DEFAULT_ART_CROP } from "../engine/cardLayout";
import {
  type GachaState,
  resolveCharacterArtCrop,
  resolveCharacterArtUrl,
} from "../engine/gacha";
import { prepareUploadedImageDataUrl } from "../engine/spriteCache";
import { ArtGalleryModal } from "./ArtGalleryModal";
import { RosterFramingPreviewCanvas } from "./PixelCardCanvas";

interface ArtRosterViewProps {
  state: GachaState;
  onUpdateRosterArt: (characterId: string, artUrl: string | undefined) => void;
  onBatchUpdateRosterArt: (updates: Record<string, string>) => void;
  onUpdateRosterCrop: (characterId: string, patch: Partial<ArtCropConfig> | undefined) => void;
  onGoToDrop: () => void;
}

interface RosterCharacterCardProps {
  char: CharacterDef;
  rosterArtUrls: Readonly<Record<string, string>>;
  rosterArtCrops: Readonly<Record<string, ArtCropConfig>>;
  isFetchingThis: boolean;
  onOpenGallery: (char: CharacterDef) => void;
  onUpdateRosterArt: (characterId: string, artUrl: string | undefined) => void;
  onUpdateRosterCrop: (characterId: string, patch: Partial<ArtCropConfig> | undefined) => void;
}

function RosterCharacterCard({
  char,
  rosterArtUrls,
  rosterArtCrops,
  isFetchingThis,
  onOpenGallery,
  onUpdateRosterArt,
  onUpdateRosterCrop,
}: RosterCharacterCardProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [showCropControls, setShowCropControls] = useState(false);
  const [isLoadingFile, setIsLoadingFile] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "error" | "info"; text: string } | null>(null);

  const customRosterUrl = rosterArtUrls[char.id];
  const resolvedUrl = resolveCharacterArtUrl(char.id, rosterArtUrls);
  const crop = resolveCharacterArtCrop(char.id, rosterArtCrops);
  const hasCustomArt = Boolean(customRosterUrl);
  const hasAnyArt = resolvedUrl.length > 0;
  const hasCustomCrop =
    crop.panY !== DEFAULT_ART_CROP.panY || crop.zoom !== DEFAULT_ART_CROP.zoom;

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setIsLoadingFile(true);
    setFeedback(null);
    try {
      const dataUrl = await prepareUploadedImageDataUrl(file);
      onUpdateRosterArt(char.id, dataUrl);
      setFeedback({ kind: "info", text: `Uploaded "${file.name}".` });
    } catch (err) {
      setFeedback({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to load selected image.",
      });
    } finally {
      setIsLoadingFile(false);
    }
  };

  return (
    <article
      data-testid={`roster-card-${char.id}`}
      className="flex flex-col gap-3.5 rounded-xl border border-[#1E2330] bg-[#12151E] p-4"
    >
      <div className="flex items-start gap-4">
        <button
          type="button"
          onClick={() => onOpenGallery(char)}
          aria-label={`Browse official art gallery for ${char.name}`}
          className="group relative shrink-0 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E04F5F] cursor-pointer"
        >
          <RosterFramingPreviewCanvas
            characterId={char.id}
            rosterArtUrls={rosterArtUrls}
            rosterArtCrops={rosterArtCrops}
            width={92}
          />
          {isFetchingThis && (
            <span className="absolute inset-0 flex items-center justify-center rounded-lg bg-black/55">
              <Loader2 className="h-5 w-5 animate-spin text-[#E04F5F]" aria-hidden="true" />
            </span>
          )}
        </button>

        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-[#F5F7FB]">{char.name}</h2>
            <p className="truncate text-xs text-[#8F99AC]">{char.series}</p>
          </div>

          <div className="flex items-center gap-1.5 text-xs">
            {isFetchingThis ? (
              <span className="inline-flex items-center gap-1 font-medium text-[#E8C568]">
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden="true" />
                <span>Fetching official art...</span>
              </span>
            ) : hasCustomArt ? (
              <span className="inline-flex items-center gap-1 font-medium text-[#7CE0A6]">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Verified Art Active</span>
              </span>
            ) : hasAnyArt ? (
              <span className="inline-flex items-center gap-1 font-medium text-[#B8C4DA]">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#8EA2C7]" aria-hidden="true" />
                <span>Default 2D Art</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 font-medium text-[#D6A662]">
                <ImageOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Unassigned · Minimalist Back</span>
              </span>
            )}
          </div>

          <div className="mt-auto flex flex-wrap items-center gap-1.5 pt-1">
            <button
              type="button"
              onClick={() => onOpenGallery(char)}
              aria-label={`Change Art for ${char.name}`}
              className="inline-flex min-h-[34px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#E04F5F] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#EE5D6D] whitespace-nowrap cursor-pointer"
            >
              <span>Change Art</span>
            </button>

            <button
              type="button"
              onClick={() => setShowCropControls((v) => !v)}
              aria-expanded={showCropControls}
              aria-label={`Adjust crop and focus for ${char.name}`}
              className={`inline-flex min-h-[34px] items-center justify-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                showCropControls || hasCustomCrop
                  ? "border-[#E04F5F]/70 bg-[#23151C] text-white"
                  : "border-[#252B3B] bg-[#141824] text-[#CBD2DF] hover:border-[#495572] hover:text-white"
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Focus</span>
            </button>
          </div>
        </div>
      </div>

      {/* Inline Focus & Zoom Framing Controls */}
      {showCropControls && (
        <div className="space-y-2.5 rounded-lg border border-[#1E2536] bg-[#0D1017] p-3">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-medium text-[#D7DDE8]">Card Focus &amp; Zoom</span>
            {hasCustomCrop && (
              <button
                type="button"
                onClick={() => onUpdateRosterCrop(char.id, undefined)}
                className="inline-flex items-center gap-1 text-[#E8828E] hover:text-white cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>Reset</span>
              </button>
            )}
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] text-[#9AA3B5]">
              <label htmlFor={`pan-y-${char.id}`}>Vertical Pan (keep face above flex bar)</label>
              <span className="font-mono text-[#E4E8F0] tabular-nums">
                {crop.panY > 0 ? `+${crop.panY}%` : `${crop.panY}%`}
              </span>
            </div>
            <input
              id={`pan-y-${char.id}`}
              type="range"
              min={-100}
              max={100}
              step={2}
              value={crop.panY}
              onChange={(e) => onUpdateRosterCrop(char.id, { panY: Number(e.target.value) })}
              className="w-full accent-[#E04F5F] cursor-pointer"
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] text-[#9AA3B5]">
              <label htmlFor={`zoom-${char.id}`}>Zoom</label>
              <span className="font-mono text-[#E4E8F0] tabular-nums">
                {crop.zoom.toFixed(2)}×
              </span>
            </div>
            <input
              id={`zoom-${char.id}`}
              type="range"
              min={1}
              max={2.2}
              step={0.05}
              value={crop.zoom}
              onChange={(e) => onUpdateRosterCrop(char.id, { zoom: Number(e.target.value) })}
              className="w-full accent-[#E04F5F] cursor-pointer"
            />
          </div>
        </div>
      )}

      {/* Quick Upload / Reset Footer */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/webp,image/jpeg"
        onChange={handleFileChange}
        className="sr-only"
        aria-label={`Upload 2D illustration for ${char.name}`}
        data-testid={`roster-upload-input-${char.id}`}
      />

      <div className="flex items-center justify-between gap-2 border-t border-[#1C2130] pt-2.5 text-xs">
        <button
          type="button"
          disabled={isLoadingFile}
          onClick={() => fileInputRef.current?.click()}
          aria-label={`Upload local artwork for ${char.name}`}
          className="inline-flex items-center gap-1.5 font-medium text-[#9AA3B5] transition-colors hover:text-white disabled:opacity-50 cursor-pointer"
        >
          <ImagePlus className="h-3.5 w-3.5 text-[#E04F5F]" aria-hidden="true" />
          <span>{isLoadingFile ? "Uploading..." : "Upload Local PNG/JPG"}</span>
        </button>

        {hasCustomArt && (
          <button
            type="button"
            onClick={() => {
              onUpdateRosterArt(char.id, undefined);
              setFeedback(null);
            }}
            aria-label={`Reset artwork for ${char.name}`}
            className="inline-flex items-center gap-1 font-medium text-[#E8828E] transition-colors hover:text-white cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reset</span>
          </button>
        )}
      </div>

      {feedback && (
        <p
          role={feedback.kind === "error" ? "alert" : "status"}
          className={`text-xs ${feedback.kind === "error" ? "text-[#FF8A96]" : "text-[#9AE6B4]"}`}
        >
          {feedback.text}
        </p>
      )}
    </article>
  );
}

export function ArtRosterView({
  state,
  onUpdateRosterArt,
  onBatchUpdateRosterArt,
  onUpdateRosterCrop,
  onGoToDrop,
}: ArtRosterViewProps) {
  const [galleryChar, setGalleryChar] = useState<CharacterDef | null>(null);
  const [isAutoFetching, setIsAutoFetching] = useState(false);
  const [fetchingIds, setFetchingIds] = useState<Set<string>>(() => new Set());
  const [fetchSummary, setFetchSummary] = useState<string | null>(null);
  const hasAutoFetchedMissingRef = useRef(false);

  const assignedCount = CHARACTERS.filter(
    (ch) => resolveCharacterArtUrl(ch.id, state.rosterArtUrls).length > 0
  ).length;

  const runAutoFetch = useCallback(
    async (targets: CharacterDef[]) => {
      if (targets.length === 0) return;
      setIsAutoFetching(true);
      setFetchSummary(`Fetching official anime art for ${targets.length} characters...`);

      let fetchedCount = 0;
      let completedCount = 0;
      const concurrency = 2;
      let cursor = 0;

      const worker = async () => {
        while (cursor < targets.length) {
          const idx = cursor++;
          const char = targets[idx];
          setFetchingIds((prev) => {
            const next = new Set(prev);
            next.add(char.id);
            return next;
          });

          try {
            const results = await searchAllAnimeArtSources(char.name);
            const best = pickBestOfficialArt(results);
            if (best?.url) {
              onBatchUpdateRosterArt({ [char.id]: best.url });
              fetchedCount += 1;
            }
          } catch {
            // Skip failed character gracefully without blocking the rest of the roster
          } finally {
            completedCount += 1;
            setFetchingIds((prev) => {
              const next = new Set(prev);
              next.delete(char.id);
              return next;
            });
            setFetchSummary(
              `Auto-fetching official art (${completedCount}/${targets.length}) · ${fetchedCount} loaded`
            );
          }

          // Gentle stagger to respect Jikan & Safebooru rate limits
          if (cursor < targets.length) {
            await new Promise((r) => setTimeout(r, 220));
          }
        }
      };

      await Promise.all(Array.from({ length: Math.min(concurrency, targets.length) }, worker));
      setIsAutoFetching(false);
      setFetchSummary(
        fetchedCount > 0
          ? `Loaded verified official art for ${fetchedCount} of ${targets.length} characters (zero AI art).`
          : "Could not reach external art APIs right now — click Change Art to search or upload manually."
      );
    },
    [onBatchUpdateRosterArt]
  );

  // Automatically fetch official art for any character missing an image when opening Art Roster
  useEffect(() => {
    if (hasAutoFetchedMissingRef.current) return;
    hasAutoFetchedMissingRef.current = true;
    const missing = CHARACTERS.filter(
      (ch) => resolveCharacterArtUrl(ch.id, state.rosterArtUrls).length === 0
    );
    if (missing.length > 0) {
      void runAutoFetch(missing);
    }
  }, [runAutoFetch, state.rosterArtUrls]);

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-4 border-b border-[#1E2330] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-[#F5F7FB] sm:text-3xl">
            Multi-Source Anime Art Finder
          </h1>
          <p className="text-sm text-[#9AA3B5] tabular-nums">
            {assignedCount} of {CHARACTERS.length} characters ready · Official &amp; human-drawn
            artwork from MyAnimeList, AniList &amp; Safebooru (AI art excluded)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={isAutoFetching}
            onClick={() => void runAutoFetch(CHARACTERS)}
            className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-[#E04F5F] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#EE5D6D] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isAutoFetching ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <DownloadCloud className="h-4 w-4" aria-hidden="true" />
            )}
            <span>
              {isAutoFetching
                ? "Fetching Official Art..."
                : "Auto-Fetch Official Art for All Characters"}
            </span>
          </button>

          <button
            type="button"
            onClick={onGoToDrop}
            className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg border border-[#2B3245] bg-[#151924] px-4 py-2 text-xs font-semibold text-[#EEF1F6] transition-colors hover:border-[#495572] hover:bg-[#1B2030] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#E8C568]" aria-hidden="true" />
            <span>Test in 3-Card Drop</span>
          </button>
        </div>
      </section>

      {fetchSummary && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-lg border border-[#242C3F] bg-[#121622] px-4 py-2.5 text-xs text-[#C9D2E3]"
        >
          {isAutoFetching ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#E04F5F] shrink-0" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5 text-[#7CE0A6] shrink-0" aria-hidden="true" />
          )}
          <span>{fetchSummary}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {CHARACTERS.map((char) => (
          <RosterCharacterCard
            key={char.id}
            char={char}
            rosterArtUrls={state.rosterArtUrls}
            rosterArtCrops={state.rosterArtCrops}
            isFetchingThis={fetchingIds.has(char.id)}
            onOpenGallery={setGalleryChar}
            onUpdateRosterArt={onUpdateRosterArt}
            onUpdateRosterCrop={onUpdateRosterCrop}
          />
        ))}
      </div>

      {galleryChar && (
        <ArtGalleryModal
          character={galleryChar}
          currentArtUrl={resolveCharacterArtUrl(galleryChar.id, state.rosterArtUrls)}
          rosterArtUrls={state.rosterArtUrls}
          rosterArtCrops={state.rosterArtCrops}
          onSelectArt={(charId, artUrl) => onUpdateRosterArt(charId, artUrl)}
          onUpdateCrop={onUpdateRosterCrop}
          onClose={() => setGalleryChar(null)}
        />
      )}
    </div>
  );
}
