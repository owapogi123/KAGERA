import {
  Check,
  ImagePlus,
  Link2,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from "react";
import type { CharacterDef } from "../data/characters";
import {
  type AnimeArtResult,
  type MultiSourceSearchResult,
  searchAllAnimeArtSources,
} from "../engine/animeArtFinder";
import type { ArtCropConfig } from "../engine/cardLayout";
import { loadPortraitFromUrl, prepareUploadedImageDataUrl } from "../engine/spriteCache";
import { RosterFramingPreviewCanvas } from "./PixelCardCanvas";

interface ArtGalleryModalProps {
  character: CharacterDef;
  currentArtUrl: string;
  rosterArtUrls: Readonly<Record<string, string>>;
  rosterArtCrops: Readonly<Record<string, ArtCropConfig>>;
  onSelectArt: (characterId: string, artUrl: string) => void;
  onUpdateCrop: (characterId: string, patch: Partial<ArtCropConfig> | undefined) => void;
  onClose: () => void;
}

interface SourceSectionProps {
  title: string;
  subtitle: string;
  items: AnimeArtResult[];
  error?: string;
  loading: boolean;
  currentArtUrl: string;
  onPick: (item: AnimeArtResult) => void;
}

function SourceGallerySection({
  title,
  subtitle,
  items,
  error,
  loading,
  currentArtUrl,
  onPick,
}: SourceSectionProps) {
  return (
    <section className="space-y-3" aria-label={title}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#1E2330] pb-2">
        <div className="flex items-baseline gap-2.5">
          <h3 className="text-sm font-semibold text-[#F5F7FB]">{title}</h3>
          <span className="text-xs text-[#8F99AC]">{subtitle}</span>
        </div>
        <span className="font-mono text-xs text-[#9AA3B5] tabular-nums">
          {loading ? "Searching..." : `${items.length} found`}
        </span>
      </div>

      {loading ? (
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-6">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={`${title}-skel-${idx}`}
              className="aspect-[5/7] animate-pulse rounded-lg border border-[#1E2330] bg-[#161A26]"
            />
          ))}
        </div>
      ) : items.length === 0 ? (
        <p className="rounded-lg border border-[#1E2330] bg-[#0E1118] px-3.5 py-3 text-xs text-[#8F99AC]">
          {error
            ? `No results from ${title} right now (${error}). Try another search term or pick from another source.`
            : `No matching ${title.toLowerCase()} images found for this query.`}
        </p>
      ) : (
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-6">
          {items.map((item) => {
            const isSelected = currentArtUrl === item.url;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onPick(item)}
                aria-pressed={isSelected}
                aria-label={`Apply ${item.title} from ${title}`}
                className={`group relative overflow-hidden rounded-lg border text-left transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E04F5F] cursor-pointer ${
                  isSelected
                    ? "border-[#E04F5F] ring-2 ring-[#E04F5F]/40"
                    : "border-[#252B3B] hover:border-[#68789B]"
                }`}
              >
                <div className="aspect-[5/7] w-full overflow-hidden bg-[#0D1017]">
                  <img
                    src={item.thumbnailUrl}
                    alt={`${item.title} (${title})`}
                    loading="lazy"
                    className="h-full w-full object-cover object-top transition-transform duration-200 group-hover:scale-105"
                  />
                </div>
                {isSelected && (
                  <span className="absolute right-1.5 top-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#E04F5F] text-white shadow">
                    <Check className="h-3 w-3" aria-hidden="true" />
                  </span>
                )}
                <div className="bg-[#12151E] px-2 py-1.5">
                  <p className="truncate text-[11px] font-medium text-[#E4E8F0]">{item.title}</p>
                  {item.subtitle && (
                    <p className="truncate text-[10px] text-[#848EA3]">{item.subtitle}</p>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function ArtGalleryModal({
  character,
  currentArtUrl,
  rosterArtUrls,
  rosterArtCrops,
  onSelectArt,
  onUpdateCrop,
  onClose,
}: ArtGalleryModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [searchQuery, setSearchQuery] = useState(character.name);
  const [results, setResults] = useState<MultiSourceSearchResult | null>(null);
  const [isSearching, setIsSearching] = useState(true);
  const [urlInput, setUrlInput] = useState("");
  const [showUrlBar, setShowUrlBar] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    kind: "info" | "error";
    text: string;
  } | null>(null);
  const [isApplyingCustom, setIsApplyingCustom] = useState(false);

  const activeCrop = rosterArtCrops[character.id] ?? { panY: 0, zoom: 1 };

  const runSearch = async (query: string, forceRefresh = false) => {
    const trimmed = query.trim();
    if (!trimmed) return;
    setIsSearching(true);
    setStatusMessage(null);
    try {
      const data = await searchAllAnimeArtSources(trimmed, { forceRefresh });
      setResults(data);
    } catch (err) {
      setStatusMessage({
        kind: "error",
        text: err instanceof Error ? err.message : "Failed to search anime art sources.",
      });
    } finally {
      setIsSearching(false);
    }
  };

  useEffect(() => {
    void runSearch(character.name);
  }, [character.id, character.name]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    void runSearch(searchQuery, true);
  };

  const handlePickResult = (item: AnimeArtResult) => {
    onSelectArt(character.id, item.url);
    setStatusMessage({
      kind: "info",
      text: `Applied "${item.title}" from ${item.sourceLabel}. Adjust Vertical Pan or Zoom on the left if needed.`,
    });
  };

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setIsApplyingCustom(true);
    setStatusMessage(null);
    try {
      const dataUrl = await prepareUploadedImageDataUrl(file);
      onSelectArt(character.id, dataUrl);
      setStatusMessage({ kind: "info", text: `Uploaded "${file.name}" for ${character.name}.` });
    } catch (err) {
      setStatusMessage({
        kind: "error",
        text: err instanceof Error ? err.message : "Could not read uploaded image.",
      });
    } finally {
      setIsApplyingCustom(false);
    }
  };

  const handleUrlApply = async (e: FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim()) return;
    setIsApplyingCustom(true);
    setStatusMessage(null);
    try {
      const loaded = await loadPortraitFromUrl(urlInput);
      onSelectArt(character.id, loaded);
      setUrlInput("");
      setShowUrlBar(false);
      setStatusMessage({ kind: "info", text: `Applied direct image URL to ${character.name}.` });
    } catch (err) {
      setStatusMessage({
        kind: "error",
        text: err instanceof Error ? err.message : "Could not load that image URL.",
      });
    } finally {
      setIsApplyingCustom(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-xs sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="art-gallery-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[#262D40] bg-[#0F121A] shadow-2xl">
        {/* Modal Header */}
        <header className="flex items-start justify-between gap-4 border-b border-[#1E2330] px-5 py-4 sm:px-6">
          <div className="space-y-1">
            <h2 id="art-gallery-modal-title" className="text-lg font-bold text-[#F5F7FB]">
              Art Gallery — {character.name}
            </h2>
            <p className="flex items-center gap-1.5 text-xs text-[#9AA3B5]">
              <ShieldCheck className="h-3.5 w-3.5 text-[#7CE0A6]" aria-hidden="true" />
              <span>
                Official &amp; human-drawn sources only · AI-generated artwork strictly excluded
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Art Gallery Modal"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#252B3B] bg-[#141824] text-[#CBD2DF] transition-colors hover:border-[#495572] hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        {/* Search Bar */}
        <div className="border-b border-[#1E2330] bg-[#12151E] px-5 py-3.5 sm:px-6">
          <form onSubmit={handleSearchSubmit} className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[220px]">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7D879C]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search any character or anime series..."
                aria-label="Search anime art across MyAnimeList, AniList, and Safebooru"
                className="min-h-[40px] w-full rounded-lg border border-[#272F42] bg-[#0B0E14] pl-9 pr-3 text-sm text-[#F5F7FB] placeholder:text-[#6B7489] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#E04F5F]"
              />
            </div>

            <button
              type="submit"
              disabled={isSearching || !searchQuery.trim()}
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-[#E04F5F] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#EE5D6D] disabled:opacity-50 cursor-pointer"
            >
              {isSearching ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Search All 3 Sources</span>
            </button>

            <button
              type="button"
              onClick={() => void runSearch(searchQuery, true)}
              disabled={isSearching}
              aria-label="Refresh search results"
              className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-[#252B3B] bg-[#151924] px-3 py-2 text-xs font-medium text-[#CBD2DF] transition-colors hover:border-[#495572] hover:text-white cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Refresh</span>
            </button>
          </form>

          {statusMessage && (
            <p
              role={statusMessage.kind === "error" ? "alert" : "status"}
              className={`mt-2.5 text-xs ${
                statusMessage.kind === "error" ? "text-[#FF8A96]" : "text-[#9AE6B4]"
              }`}
            >
              {statusMessage.text}
            </p>
          )}
        </div>

        {/* Main Body: Left Framing Preview + Right Multi-Source Gallery */}
        <div className="grid flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-12">
          {/* Left Sticky Framing Inspector */}
          <aside className="flex flex-col items-center gap-4 border-b border-[#1E2330] bg-[#0D1017] p-5 lg:col-span-3 lg:border-b-0 lg:border-r">
            <RosterFramingPreviewCanvas
              characterId={character.id}
              rosterArtUrls={rosterArtUrls}
              rosterArtCrops={rosterArtCrops}
              width={168}
            />

            <div className="w-full space-y-3">
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-[#9AA3B5]">
                  <label htmlFor="modal-pan-y">Vertical Focus</label>
                  <span className="font-mono text-[#E4E8F0] tabular-nums">
                    {activeCrop.panY > 0 ? `+${activeCrop.panY}%` : `${activeCrop.panY}%`}
                  </span>
                </div>
                <input
                  id="modal-pan-y"
                  type="range"
                  min={-100}
                  max={100}
                  step={2}
                  value={activeCrop.panY}
                  onChange={(e) =>
                    onUpdateCrop(character.id, { panY: Number(e.target.value) })
                  }
                  className="w-full accent-[#E04F5F] cursor-pointer"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-[#9AA3B5]">
                  <label htmlFor="modal-zoom">Zoom</label>
                  <span className="font-mono text-[#E4E8F0] tabular-nums">
                    {activeCrop.zoom.toFixed(2)}×
                  </span>
                </div>
                <input
                  id="modal-zoom"
                  type="range"
                  min={1}
                  max={2.2}
                  step={0.05}
                  value={activeCrop.zoom}
                  onChange={(e) =>
                    onUpdateCrop(character.id, { zoom: Number(e.target.value) })
                  }
                  className="w-full accent-[#E04F5F] cursor-pointer"
                />
              </div>

              {(activeCrop.panY !== 0 || activeCrop.zoom !== 1) && (
                <button
                  type="button"
                  onClick={() => onUpdateCrop(character.id, undefined)}
                  className="w-full rounded-md border border-[#252B3B] bg-[#141824] px-2.5 py-1.5 text-[11px] font-medium text-[#CBD2DF] hover:border-[#495572] hover:text-white cursor-pointer"
                >
                  Reset Framing
                </button>
              )}
            </div>

            <div className="mt-auto w-full space-y-2 border-t border-[#1E2330] pt-3">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/webp,image/jpeg"
                onChange={handleFileUpload}
                className="sr-only"
                aria-label={`Upload local file for ${character.name}`}
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isApplyingCustom}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex min-h-[34px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#2B3347] bg-[#151A27] px-2.5 py-1.5 text-[11px] font-semibold text-[#E8ECF5] hover:border-[#E04F5F] cursor-pointer"
                >
                  <ImagePlus className="h-3.5 w-3.5 text-[#E04F5F]" aria-hidden="true" />
                  <span>Upload</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowUrlBar((v) => !v)}
                  className="inline-flex min-h-[34px] items-center justify-center gap-1 rounded-lg border border-[#252B3B] bg-[#12151E] px-2.5 py-1.5 text-[11px] font-medium text-[#CBD2DF] hover:border-[#495572] cursor-pointer"
                >
                  <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>URL</span>
                </button>
              </div>

              {showUrlBar && (
                <form onSubmit={handleUrlApply} className="flex items-center gap-1.5">
                  <input
                    type="url"
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    placeholder="https://..."
                    aria-label="Direct image URL"
                    className="min-h-[32px] min-w-0 flex-1 rounded-md border border-[#252B3B] bg-[#0B0D14] px-2 text-xs text-white placeholder:text-[#667085]"
                  />
                  <button
                    type="submit"
                    disabled={isApplyingCustom || !urlInput.trim()}
                    className="min-h-[32px] rounded-md bg-[#E04F5F] px-2.5 text-xs font-semibold text-white disabled:opacity-50 cursor-pointer"
                  >
                    Set
                  </button>
                </form>
              )}
            </div>
          </aside>

          {/* Right Grouped Multi-Source Results */}
          <div className="space-y-6 p-5 sm:p-6 lg:col-span-9">
            <SourceGallerySection
              title="MyAnimeList Official"
              subtitle="Official anime & manga portraits via Jikan"
              items={results?.jikan ?? []}
              error={results?.errors.jikan}
              loading={isSearching}
              currentArtUrl={currentArtUrl}
              onPick={handlePickResult}
            />

            <SourceGallerySection
              title="AniList"
              subtitle="High-resolution official character renders"
              items={results?.anilist ?? []}
              error={results?.errors.anilist}
              loading={isSearching}
              currentArtUrl={currentArtUrl}
              onPick={handlePickResult}
            />

            <SourceGallerySection
              title="Top Artist Illustrations"
              subtitle="Human-drawn & official art via Safebooru (AI excluded)"
              items={results?.safebooru ?? []}
              error={results?.errors.safebooru}
              loading={isSearching}
              currentArtUrl={currentArtUrl}
              onPick={handlePickResult}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
