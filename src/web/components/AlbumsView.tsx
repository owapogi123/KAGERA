import {
  BookOpen,
  CheckCircle2,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { getCharacterById } from "../data/characters";
import {
  clearAlbumSlotApi,
  createAlbumApi,
  deleteAlbumApi,
  setAlbumSlotApi,
} from "../engine/apiClient";
import { type AlbumSummary, type GachaState, getWishlistCount } from "../engine/gacha";
import { PixelCardCanvas } from "./PixelCardCanvas";

interface AlbumsViewProps {
  state: GachaState;
  onSyncState: (next: GachaState) => void;
  onOpenWorkshop: (cardCode: string) => void;
  onGoToDrop: () => void;
}

const ALBUM_THEMES: {
  id: string;
  label: string;
  pageBg: string;
  slotBorder: string;
  accent: string;
}[] = [
  {
    id: "obsidian",
    label: "Obsidian",
    pageBg: "bg-[#10131C] border-[#252C3E]",
    slotBorder: "border-[#252C3E]",
    accent: "#8A98B8",
  },
  {
    id: "crimson",
    label: "Crimson",
    pageBg: "bg-[#191015] border-[#4A222E]",
    slotBorder: "border-[#4A222E]",
    accent: "#E04F5F",
  },
  {
    id: "gold",
    label: "Gilded",
    pageBg: "bg-[#19160E] border-[#4F4222]",
    slotBorder: "border-[#4F4222]",
    accent: "#E8C568",
  },
  {
    id: "jade",
    label: "Jade",
    pageBg: "bg-[#0E1815] border-[#234A3C]",
    slotBorder: "border-[#234A3C]",
    accent: "#5ED6A3",
  },
  {
    id: "cobalt",
    label: "Cobalt",
    pageBg: "bg-[#0E1420] border-[#23395B]",
    slotBorder: "border-[#23395B]",
    accent: "#62A9F5",
  },
];

function getThemeStyle(themeId: string) {
  return ALBUM_THEMES.find((t) => t.id === themeId) ?? ALBUM_THEMES[0];
}

export function AlbumsView({
  state,
  onSyncState,
  onOpenWorkshop,
  onGoToDrop,
}: AlbumsViewProps) {
  const albums: AlbumSummary[] = state.albums ?? [];
  const [selectedAlbumId, setSelectedAlbumId] = useState<string | null>(albums[0]?.id ?? null);
  const [newName, setNewName] = useState("");
  const [newTheme, setNewTheme] = useState("obsidian");
  const [editingSlot, setEditingSlot] = useState<number | null>(null);
  const [slotCardChoice, setSlotCardChoice] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (selectedAlbumId && albums.some((a) => a.id === selectedAlbumId)) return;
    setSelectedAlbumId(albums[0]?.id ?? null);
  }, [albums, selectedAlbumId]);

  const activeAlbum = useMemo(
    () => albums.find((a) => a.id === selectedAlbumId) ?? albums[0] ?? null,
    [albums, selectedAlbumId]
  );

  const cardMap = useMemo(() => {
    return new Map(state.cards.map((c) => [c.code, c]));
  }, [state.cards]);

  useEffect(() => {
    if (slotCardChoice && cardMap.has(slotCardChoice)) return;
    setSlotCardChoice(state.cards[0]?.code ?? "");
  }, [cardMap, slotCardChoice, state.cards]);

  const handleCreateAlbum = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      setError("Enter an album name (1–32 characters).");
      return;
    }
    setBusy("create");
    setError(null);
    setNotice(null);
    try {
      const res = await createAlbumApi(trimmed, newTheme);
      onSyncState(res.state);
      setSelectedAlbumId(res.album.id);
      setNewName("");
      setNotice(`Created album "${res.album.name}" (${res.album.theme}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create album.");
    } finally {
      setBusy(null);
    }
  };

  const handleDeleteAlbum = async (album: AlbumSummary) => {
    setBusy(`delete:${album.id}`);
    setError(null);
    setNotice(null);
    try {
      const res = await deleteAlbumApi(album.id);
      onSyncState(res.state);
      setEditingSlot(null);
      setNotice(`Deleted album "${res.deletedName}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete album.");
    } finally {
      setBusy(null);
    }
  };

  const handleAssignSlot = async (slotIndex: number) => {
    if (!activeAlbum || !slotCardChoice) return;
    setBusy(`slot:${slotIndex}`);
    setError(null);
    setNotice(null);
    try {
      const res = await setAlbumSlotApi(activeAlbum.id, slotIndex, slotCardChoice);
      onSyncState(res.state);
      setEditingSlot(null);
      setNotice(`Placed [${slotCardChoice}] into Slot #${slotIndex + 1} of "${res.album.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not assign card to album slot.");
    } finally {
      setBusy(null);
    }
  };

  const handleClearSlot = async (slotIndex: number) => {
    if (!activeAlbum) return;
    setBusy(`clear:${slotIndex}`);
    setError(null);
    setNotice(null);
    try {
      const res = await clearAlbumSlotApi(activeAlbum.id, slotIndex);
      onSyncState(res.state);
      setNotice(`Cleared Slot #${slotIndex + 1} of "${res.album.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not clear album slot.");
    } finally {
      setBusy(null);
    }
  };

  const theme = getThemeStyle(activeAlbum?.theme ?? "obsidian");

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-4 border-b border-[#1E2330] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-[#F5F7FB] sm:text-3xl">
            Showcase Albums
          </h1>
          <p className="text-sm text-[#9AA3B5]">
            Arrange up to 8 owned cards per 4×2 album sheet. Synced live with Discord (
            <code className="font-mono text-[#D6DCE8]">k!album</code> /{" "}
            <code className="font-mono text-[#D6DCE8]">k!ka</code>).
          </p>
        </div>

        <span className="inline-flex items-center gap-2 rounded-lg border border-[#252B3B] bg-[#12151E] px-3.5 py-2 font-mono text-xs text-[#CBD2DF] tabular-nums">
          <BookOpen className="h-3.5 w-3.5 text-[#E8C568]" aria-hidden="true" />
          <span>{albums.length} / 10 Albums</span>
        </span>
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-[#6E2632] bg-[#241117] px-4 py-3 text-sm text-[#FFB5BE]"
        >
          {error}
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-lg border border-[#273E31] bg-[#121F18] px-4 py-3 text-xs text-[#9AE6B4]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}

      {/* Create Album Bar */}
      <section
        aria-label="Create showcase album"
        className="rounded-xl border border-[#1E2330] bg-[#11141C] p-4 sm:p-5"
      >
        <form
          onSubmit={(e) => void handleCreateAlbum(e)}
          className="flex flex-col gap-3 sm:flex-row sm:items-end"
        >
          <label className="flex flex-1 flex-col gap-1 text-[11px] font-medium text-[#8F99AC]">
            <span>New Album Name</span>
            <input
              type="text"
              maxLength={32}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Low Prints, Main Squad, Mint Grails..."
              aria-label="New album name"
              data-testid="album-name-input"
              className="min-h-[40px] rounded-lg border border-[#252B3B] bg-[#0D1018] px-3 py-2 text-xs text-[#EEF1F6] placeholder:text-[#667085] focus-visible:outline-2 focus-visible:outline-[#E04F5F]"
            />
          </label>

          <label className="flex w-full flex-col gap-1 text-[11px] font-medium text-[#8F99AC] sm:w-44">
            <span>Sheet Theme</span>
            <select
              aria-label="Album sheet theme"
              value={newTheme}
              onChange={(e) => setNewTheme(e.target.value)}
              className="min-h-[40px] rounded-lg border border-[#252B3B] bg-[#0D1018] px-3 py-2 text-xs text-[#EEF1F6]"
            >
              {ALBUM_THEMES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>

          <button
            type="submit"
            data-testid="create-album-btn"
            disabled={busy === "create" || albums.length >= 10}
            className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-[#E04F5F] px-5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#EE5D6D] disabled:opacity-50 whitespace-nowrap cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{busy === "create" ? "Creating..." : "Create Album"}</span>
          </button>
        </form>
      </section>

      {albums.length === 0 ? (
        <section className="flex flex-col items-center justify-center rounded-xl border border-[#1E2330] bg-[#11141C] px-6 py-14 text-center">
          <BookOpen className="mb-3 h-7 w-7 text-[#5E6880]" aria-hidden="true" />
          <h2 className="text-base font-semibold text-[#F5F7FB]">No albums created yet</h2>
          <p className="mt-1 max-w-md text-xs text-[#8F99AC]">
            Create your first 8-slot showcase album above, or run{" "}
            <code className="font-mono text-[#D6DCE8]">k!album create &lt;name&gt;</code> in Discord
            to render a 4×2 PNG binder sheet.
          </p>
        </section>
      ) : (
        <>
          {/* Album Selector Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="tablist"
              aria-label="Owned showcase albums"
              className="flex flex-wrap items-center gap-1.5"
            >
              {albums.map((album) => {
                const isActive = activeAlbum?.id === album.id;
                const filledCount = album.slots.filter(Boolean).length;
                return (
                  <button
                    key={album.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => {
                      setSelectedAlbumId(album.id);
                      setEditingSlot(null);
                    }}
                    className={`inline-flex min-h-[36px] items-center gap-2 rounded-lg border px-3.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                      isActive
                        ? "border-[#E04F5F] bg-[#22141B] text-white"
                        : "border-[#222836] bg-[#12151E] text-[#9AA3B5] hover:border-[#3D4761] hover:text-white"
                    }`}
                  >
                    <span>{album.name}</span>
                    <span className="font-mono text-[11px] opacity-80 tabular-nums">
                      {filledCount}/8
                    </span>
                  </button>
                );
              })}
            </div>

            {activeAlbum && (
              <button
                type="button"
                disabled={busy === `delete:${activeAlbum.id}`}
                onClick={() => void handleDeleteAlbum(activeAlbum)}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#3B2630] bg-[#1A1116] px-3 py-1.5 text-xs font-medium text-[#FFB5BE] hover:border-[#E04F5F] hover:text-white cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Delete Album</span>
              </button>
            )}
          </div>

          {/* Active 4x2 Album Sheet */}
          {activeAlbum && (
            <section
              aria-label={`Album ${activeAlbum.name} slots`}
              data-testid="album-grid-sheet"
              className={`rounded-2xl border p-5 sm:p-6 ${theme.pageBg}`}
            >
              <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2 border-b border-white/10 pb-3">
                <div>
                  <h2 className="text-lg font-bold text-[#F5F7FB]">{activeAlbum.name}</h2>
                  <p className="font-mono text-[11px] text-[#8F99AC]">
                    Theme: {theme.label} · {activeAlbum.slots.filter(Boolean).length} of 8 slots
                    filled · Discord: k!album view {activeAlbum.name}
                  </p>
                </div>
                {state.cards.length === 0 && (
                  <button
                    type="button"
                    onClick={onGoToDrop}
                    className="text-xs font-semibold text-[#E04F5F] hover:underline cursor-pointer"
                  >
                    Pull cards on Drop Screen
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
                {activeAlbum.slots.map((cardCode, idx) => {
                  const card = cardCode ? cardMap.get(cardCode) ?? null : null;
                  const char = card ? getCharacterById(card.characterId) : null;
                  const isEditing = editingSlot === idx;

                  return (
                    <div
                      key={`${activeAlbum.id}-slot-${idx}`}
                      data-testid={`album-slot-${idx + 1}`}
                      className={`flex flex-col items-center justify-between gap-3 rounded-xl border bg-[#0C0F16]/85 p-3.5 ${theme.slotBorder}`}
                    >
                      <div className="flex w-full items-center justify-between text-[11px] font-mono text-[#8F99AC]">
                        <span>Slot #{idx + 1}</span>
                        {card && (
                          <button
                            type="button"
                            disabled={busy === `clear:${idx}`}
                            onClick={() => void handleClearSlot(idx)}
                            aria-label={`Clear slot ${idx + 1}`}
                            className="inline-flex items-center gap-1 text-[#9AA3B5] hover:text-[#FFB5BE] cursor-pointer"
                          >
                            <X className="h-3 w-3" aria-hidden="true" />
                            <span>Clear</span>
                          </button>
                        )}
                      </div>

                      {card && char ? (
                        <button
                          type="button"
                          onClick={() => onOpenWorkshop(card.code)}
                          className="group flex flex-col items-center gap-2 transition-transform hover:-translate-y-0.5 cursor-pointer"
                          aria-label={`Open ${char.name} (${card.code}) in Workshop`}
                        >
                          <PixelCardCanvas
                            card={card}
                            wishlistCount={getWishlistCount(char.id, state.wishlistCounts)}
                            isWishlisted={state.wishlistedCharacterIds.includes(char.id)}
                            rosterArtUrls={state.rosterArtUrls}
                            rosterArtCrops={state.rosterArtCrops}
                            size="sm"
                          />
                          <div className="text-center">
                            <p className="truncate text-xs font-semibold text-[#F5F7FB]">
                              {card.alias || char.name}
                            </p>
                            <p className="font-mono text-[11px] text-[#8F99AC]">
                              [{card.code}] · #{card.printNumber} · {card.stars}★
                            </p>
                          </div>
                        </button>
                      ) : (
                        <div className="flex h-[240px] w-full flex-col items-center justify-center rounded-lg border border-dashed border-[#2A3145] bg-[#0B0E14] px-3 text-center">
                          <span className="font-mono text-xs text-[#6B758C]">Empty Slot</span>
                          <span className="mt-1 text-[11px] text-[#555E73]">
                            Assign any card from your collection
                          </span>
                        </div>
                      )}

                      {isEditing ? (
                        <div className="flex w-full flex-col gap-2">
                          <select
                            aria-label={`Select card for slot ${idx + 1}`}
                            value={slotCardChoice}
                            onChange={(e) => setSlotCardChoice(e.target.value)}
                            className="min-h-[34px] w-full rounded-md border border-[#303952] bg-[#0E121B] px-2 text-xs text-[#EEF1F6]"
                          >
                            {state.cards.map((owned) => {
                              const c = getCharacterById(owned.characterId);
                              return (
                                <option key={owned.code} value={owned.code}>
                                  {owned.alias || c.name} [{owned.code}] #{owned.printNumber} ·{" "}
                                  {owned.stars}★
                                </option>
                              );
                            })}
                          </select>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={!slotCardChoice || busy === `slot:${idx}`}
                              onClick={() => void handleAssignSlot(idx)}
                              className="flex-1 rounded-md bg-[#E04F5F] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#EE5D6D] disabled:opacity-50 cursor-pointer"
                            >
                              {busy === `slot:${idx}` ? "Saving..." : "Place"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingSlot(null)}
                              className="rounded-md border border-[#252B3B] bg-[#141824] px-2.5 py-1.5 text-xs text-[#9AA3B5] hover:text-white cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={state.cards.length === 0}
                          onClick={() => {
                            setEditingSlot(idx);
                            setSlotCardChoice(card?.code ?? state.cards[0]?.code ?? "");
                          }}
                          className={`min-h-[34px] w-full rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                            state.cards.length > 0
                              ? "border-[#283044] bg-[#141824] text-[#D6DCE8] hover:border-[#E04F5F] hover:text-white cursor-pointer"
                              : "border-[#1E2330] bg-[#0F121A] text-[#5D667B] cursor-not-allowed"
                          }`}
                        >
                          {card ? "Change Card" : "Assign Card"}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
