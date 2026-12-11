import { AlertTriangle, Flame, X } from "lucide-react";
import { useEffect } from "react";
import { getCharacterById } from "../data/characters";
import { isOgCode } from "../engine/codes";
import { type AggregatedBurnPayout, ITEM_CATALOG_MAP } from "../engine/economy";
import { type OwnedCard, getStarLabel } from "../engine/gacha";

interface ConfirmBurnModalProps {
  open: boolean;
  title?: string;
  subtitle?: string;
  cards: OwnedCard[];
  payout: AggregatedBurnPayout;
  isBusy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

const MAX_PREVIEW_CARDS = 8;

export function ConfirmBurnModal({
  open,
  title = "Confirm Card Burn",
  subtitle,
  cards,
  payout,
  isBusy,
  onCancel,
  onConfirm,
}: ConfirmBurnModalProps) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isBusy) {
        onCancel();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, isBusy, onCancel]);

  if (!open || cards.length === 0) return null;

  const hasValuableCard = cards.some(
    (card) => card.printNumber <= 9 || card.stars === 5 || isOgCode(card.code)
  );
  const previewCards = cards.slice(0, MAX_PREVIEW_CARDS);
  const hiddenCount = Math.max(0, cards.length - previewCards.length);
  const dustEntries = Object.entries(payout.dust);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-burn-modal-title"
      data-testid="confirm-burn-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      onClick={(event) => {
        if (event.target === event.currentTarget && !isBusy) {
          onCancel();
        }
      }}
    >
      <div className="w-full max-w-md space-y-5 rounded-2xl border border-[#5B2530] bg-[#11151F] p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#6E2632] bg-[#29131B] text-[#FF7A89]">
              <Flame className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 id="confirm-burn-modal-title" className="text-lg font-bold text-[#F5F7FB]">
                {title}
              </h2>
              <p className="mt-0.5 text-xs text-[#9AA3B5]">
                {subtitle ??
                  `Permanently burn ${cards.length} card${cards.length === 1 ? "" : "s"}? This action cannot be undone.`}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isBusy}
            onClick={onCancel}
            aria-label="Cancel card burn"
            className="rounded-lg p-1.5 text-[#9AA3B5] hover:bg-[#1B2130] hover:text-white disabled:opacity-50 cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {hasValuableCard && (
          <div className="flex items-start gap-2.5 rounded-xl border border-[#6A4A20] bg-[#241A0E] px-3.5 py-2.5 text-xs text-[#F7D78C]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#F5C445]" aria-hidden="true" />
            <span>
              Warning: Your selection includes a valuable low-print, 5★, or OG 3-char card that
              cannot be recovered once burned.
            </span>
          </div>
        )}

        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[#D6DCE8]">
              Cards to Burn ({cards.length})
            </span>
            <span className="font-mono text-[11px] text-[#8F99AC]">Permanent</span>
          </div>
          <ul className="max-h-44 space-y-1.5 overflow-y-auto rounded-xl border border-[#1E2434] bg-[#0D1018] p-2.5 text-xs">
            {previewCards.map((card) => {
              const char = getCharacterById(card.characterId);
              return (
                <li
                  key={card.code}
                  className="flex items-center justify-between gap-2 rounded-lg bg-[#131824] px-2.5 py-1.5"
                >
                  <div className="min-w-0">
                    <span className="block truncate font-semibold text-[#F5F7FB]">{char.name}</span>
                    <span className="block truncate text-[11px] text-[#8F99AC]">{char.series}</span>
                  </div>
                  <div className="shrink-0 text-right font-mono text-[11px] tabular-nums">
                    <span className="text-[#CFD6E3]">[{card.code}]</span>{" "}
                    <span className="text-[#9AA3B5]">#{card.printNumber}</span>
                    <div className="text-[#F5D378]">
                      {card.stars}★ {getStarLabel(card.stars, card.isNaturalMint)}
                    </div>
                  </div>
                </li>
              );
            })}
            {hiddenCount > 0 && (
              <li className="px-2 py-1 text-center font-mono text-[11px] text-[#8F99AC]">
                +{hiddenCount} more card{hiddenCount === 1 ? "" : "s"}
              </li>
            )}
          </ul>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-semibold text-[#D6DCE8]">Guaranteed Payout</p>
          <div className="space-y-1.5 rounded-xl border border-[#1E2434] bg-[#0D1018] p-3 font-mono text-xs tabular-nums">
            <div className="flex items-center justify-between">
              <span className="text-[#9AA3B5]">Gold</span>
              <span className="font-semibold text-[#FFE27A]">+{payout.gold.toLocaleString()}</span>
            </div>
            {payout.inkEssence > 0 && (
              <div className="flex items-center justify-between">
                <span className="text-[#9AA3B5]">Ink Essence</span>
                <span className="font-semibold text-[#C2B8FF]">
                  +{payout.inkEssence.toLocaleString()}
                </span>
              </div>
            )}
            {dustEntries.map(([slug, qty]) => (
              <div key={slug} className="flex items-center justify-between">
                <span className="text-[#9AA3B5]">
                  {ITEM_CATALOG_MAP[slug as keyof typeof ITEM_CATALOG_MAP].name}
                </span>
                <span className="font-semibold text-[#9EE7C2]">+{qty}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2.5 pt-1">
          <button
            type="button"
            disabled={isBusy}
            onClick={onCancel}
            data-testid="confirm-burn-cancel-btn"
            className="inline-flex min-h-[42px] flex-1 items-center justify-center rounded-lg border border-[#2B3245] bg-[#151924] px-4 py-2 text-xs font-semibold text-[#D6DCE8] transition-colors hover:border-[#495572] hover:text-white disabled:opacity-50 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={onConfirm}
            data-testid="confirm-burn-submit-btn"
            className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#C92A3E] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#DF374C] disabled:opacity-60 cursor-pointer"
          >
            <Flame className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {isBusy
                ? "Burning..."
                : cards.length === 1
                  ? "Burn Card"
                  : `Burn ${cards.length} Cards`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
