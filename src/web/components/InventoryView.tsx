import {
  Clock,
  Coins,
  Flame,
  Frame,
  Gift,
  Heart,
  Package,
  ShoppingBag,
  Sliders,
  Sparkles,
  Ticket,
  Wand2,
} from "lucide-react";
import { useEffect, useState } from "react";
import { AURAS, FRAMES } from "../data/cosmetics";
import {
  DAILY_COOLDOWN_MS,
  DAILY_REWARD,
  ITEM_CATALOG,
  type ItemCatalogEntry,
  formatCountdown,
} from "../engine/economy";
import type { GachaState } from "../engine/gacha";

interface InventoryViewProps {
  state: GachaState;
  serverTimeOffsetMs: number;
  busyAction: string | null;
  onClaimDaily: () => Promise<void>;
  onActivateWishlistCharm: () => Promise<void>;
  onOpenWorkshop: (cardCode: string) => void;
  onGoToShop: () => void;
  onGoToDrop: () => void;
}

const FRAME_NAME_MAP = Object.fromEntries(FRAMES.map((f) => [f.id, f.name]));
const AURA_NAME_MAP = Object.fromEntries(AURAS.map((a) => [a.id, a.name]));

export function InventoryView({
  state,
  serverTimeOffsetMs,
  busyAction,
  onClaimDaily,
  onActivateWishlistCharm,
  onOpenWorkshop,
  onGoToShop,
  onGoToDrop,
}: InventoryViewProps) {
  const [tickNow, setTickNow] = useState(() => Date.now() + serverTimeOffsetMs);

  useEffect(() => {
    setTickNow(Date.now() + serverTimeOffsetMs);
    const id = window.setInterval(() => {
      setTickNow(Date.now() + serverTimeOffsetMs);
    }, 1000);
    return () => window.clearInterval(id);
  }, [serverTimeOffsetMs]);

  const dailyRemainingMs =
    state.lastDailyAt !== null
      ? Math.max(0, state.lastDailyAt + DAILY_COOLDOWN_MS - tickNow)
      : 0;
  const dailyReady = dailyRemainingMs === 0;

  const charmRemainingMs =
    state.wishlistCharmUntil !== null
      ? Math.max(0, state.wishlistCharmUntil - tickNow)
      : 0;
  const charmActive = charmRemainingMs > 0;

  const currencies = ITEM_CATALOG.filter((item) => item.category === "currency");
  const materials = ITEM_CATALOG.filter((item) => item.category === "material");
  const consumables = ITEM_CATALOG.filter((item) => item.category === "consumable");
  const boosters = ITEM_CATALOG.filter((item) => item.category === "booster");

  const ownedFrames = state.cosmeticInstances.filter((c) => c.type === "frame");
  const ownedAuras = state.cosmeticInstances.filter((c) => c.type === "aura");

  const totalStackableCount = Object.values(state.inventory).reduce((sum, n) => sum + n, 0);

  const renderItemCard = (entry: ItemCatalogEntry) => {
    const qty = state.inventory[entry.slug] ?? 0;
    return (
      <article
        key={entry.slug}
        data-testid={`inv-item-${entry.slug}`}
        className="flex flex-col justify-between gap-3 rounded-xl border border-[#1E2330] bg-[#12151E] p-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              aria-hidden="true"
              style={{ backgroundColor: entry.accentHex }}
              className="h-2.5 w-2.5 shrink-0 rounded-full"
            />
            <h3 className="truncate text-sm font-semibold text-[#F5F7FB]">{entry.name}</h3>
          </div>
          <span
            className={`font-mono text-lg font-bold tabular-nums shrink-0 ${
              qty > 0 ? "text-[#F5F7FB]" : "text-[#5E677A]"
            }`}
          >
            {qty.toLocaleString()}
          </span>
        </div>
        <p className="text-xs leading-relaxed text-[#8F99AC]">{entry.description}</p>
      </article>
    );
  };

  return (
    <div className="flex flex-col gap-8">
      {/* Header */}
      <section className="flex flex-col gap-4 border-b border-[#1E2330] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-[#F5F7FB] sm:text-3xl">
            Inventory
          </h1>
          <p className="text-sm text-[#9AA3B5] tabular-nums">
            {totalStackableCount.toLocaleString()} total units · {state.cosmeticInstances.length}{" "}
            physical cosmetic instance{state.cosmeticInstances.length === 1 ? "" : "s"} · Live
            SQLite balances
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onGoToShop}
            className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-[#E04F5F] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#EE5D6D] whitespace-nowrap cursor-pointer"
          >
            <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Open Shop &amp; Craft</span>
          </button>
          <button
            type="button"
            onClick={onGoToDrop}
            className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg border border-[#2B3245] bg-[#151924] px-4 py-2 text-xs font-semibold text-[#EEF1F6] transition-colors hover:border-[#495572] hover:bg-[#1B2030] whitespace-nowrap cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5 text-[#E8C568]" aria-hidden="true" />
            <span>Go to Drop</span>
          </button>
        </div>
      </section>

      {/* Section 1: Currencies + Real 24h Daily Claim */}
      <section aria-labelledby="inv-currencies-heading" className="space-y-4">
        <div className="flex items-center gap-2">
          <Coins className="h-4 w-4 text-[#E8C568]" aria-hidden="true" />
          <h2 id="inv-currencies-heading" className="text-base font-semibold text-[#F5F7FB]">
            1. Currencies &amp; Daily Claim
          </h2>
        </div>

        {/* Real 24-Hour Daily Claim Bar */}
        <div className="flex flex-col gap-4 rounded-xl border border-[#282E40] bg-[#131722] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#3B2A30] bg-[#24151B]">
              <Gift className="h-5 w-5 text-[#E04F5F]" aria-hidden="true" />
            </div>
            <div className="space-y-0.5">
              <h3 className="text-sm font-semibold text-[#F5F7FB]">Daily Collector Stipend</h3>
              <p className="text-xs text-[#9AA3B5] tabular-nums">
                Grants +{DAILY_REWARD.gold} Gold, +{DAILY_REWARD.tickets} Drop Tickets, and +
                {DAILY_REWARD.ink_essence} Ink Essence once every 24 hours.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={!dailyReady || busyAction === "daily"}
            onClick={() => void onClaimDaily()}
            className={`inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              dailyReady
                ? "bg-[#E04F5F] text-white hover:bg-[#EE5D6D] cursor-pointer"
                : "border border-[#252B3B] bg-[#0F121A] text-[#8F99AC] cursor-not-allowed"
            }`}
          >
            {dailyReady ? (
              <>
                <Gift className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{busyAction === "daily" ? "Claiming..." : "Claim Daily Reward"}</span>
              </>
            ) : (
              <>
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="font-mono tabular-nums">
                  Next in {formatCountdown(dailyRemainingMs)}
                </span>
              </>
            )}
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {currencies.map(renderItemCard)}
        </div>
      </section>

      {/* Section 2: Upgrade Materials */}
      <section aria-labelledby="inv-materials-heading" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-center gap-2">
            <Flame className="h-4 w-4 text-[#E04F5F]" aria-hidden="true" />
            <h2 id="inv-materials-heading" className="text-base font-semibold text-[#F5F7FB]">
              2. Upgrade Materials
            </h2>
          </div>
          <span className="text-xs text-[#8F99AC]">
            Burn cards in Collection to extract Star Dust &amp; Ink Essence
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {materials.map(renderItemCard)}
        </div>
      </section>

      {/* Section 3: Cosmetics & Consumables */}
      <section aria-labelledby="inv-cosmetics-heading" className="space-y-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-center gap-2">
            <Wand2 className="h-4 w-4 text-[#62C8F5]" aria-hidden="true" />
            <h2 id="inv-cosmetics-heading" className="text-base font-semibold text-[#F5F7FB]">
              3. Cosmetics &amp; Consumables
            </h2>
          </div>
          <span className="text-xs text-[#8F99AC]">
            Physical Frames &amp; Auras are individual items; Vials &amp; Scrolls are consumed on
            apply
          </span>
        </div>

        {/* Physical Cosmetic Instances */}
        <div className="rounded-xl border border-[#1E2330] bg-[#11141C] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-[#F5F7FB]">
              <Frame className="h-4 w-4 text-[#E8C568]" aria-hidden="true" />
              <span>
                Owned Physical Frames ({ownedFrames.length}) &amp; Auras ({ownedAuras.length})
              </span>
            </h3>
            <button
              type="button"
              onClick={onGoToShop}
              className="text-xs font-medium text-[#E8828E] hover:text-white cursor-pointer"
            >
              Craft more in Shop →
            </button>
          </div>

          {state.cosmeticInstances.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[#242B3C] bg-[#0D1017] px-4 py-8 text-center">
              <Package className="mb-2 h-6 w-6 text-[#5E677A]" aria-hidden="true" />
              <p className="text-sm font-medium text-[#D6DCE8]">
                No owned Frame or Aura instances yet
              </p>
              <p className="mt-1 max-w-md text-xs text-[#858FA3]">
                Craft a collector Frame in the Shop or inscribe an Aura Scroll in the Workshop.
                Every crafted cosmetic is stored here as an individual equippable item.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {state.cosmeticInstances.map((inst) => {
                const label =
                  inst.type === "frame"
                    ? FRAME_NAME_MAP[inst.presetId] ?? inst.presetId
                    : AURA_NAME_MAP[inst.presetId] ?? inst.presetId;
                const equipped = inst.equippedCardCode !== null;

                return (
                  <article
                    key={inst.id}
                    data-testid={`cosmetic-instance-${inst.id}`}
                    className="flex items-center justify-between gap-3 rounded-lg border border-[#222838] bg-[#141824] px-3.5 py-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-mono uppercase tracking-wider text-[#9AA3B5]">
                          {inst.type}
                        </span>
                        <span className="font-mono text-[10px] text-[#667085]">{inst.id}</span>
                      </div>
                      <p className="truncate text-sm font-semibold text-[#F5F7FB]">{label}</p>
                      <p
                        className={`mt-0.5 font-mono text-xs ${
                          equipped ? "text-[#E8C568]" : "text-[#7CE0A6]"
                        }`}
                      >
                        {equipped
                          ? `Equipped on [${inst.equippedCardCode}]`
                          : "Unequipped · In Inventory"}
                      </p>
                    </div>

                    {equipped && inst.equippedCardCode ? (
                      <button
                        type="button"
                        onClick={() => onOpenWorkshop(inst.equippedCardCode!)}
                        className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-md border border-[#2C3347] bg-[#181D2B] px-2.5 py-1 text-xs font-medium text-[#D6DCE8] hover:border-[#E04F5F] hover:text-white cursor-pointer"
                      >
                        <Sliders className="h-3 w-3" aria-hidden="true" />
                        <span>Inspect</span>
                      </button>
                    ) : state.cards.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => onOpenWorkshop(state.cards[0].code)}
                        className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-md border border-[#28382F] bg-[#132019] px-2.5 py-1 text-xs font-medium text-[#7CE0A6] hover:border-[#7CE0A6] cursor-pointer"
                      >
                        <span>Equip</span>
                      </button>
                    ) : null}
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* Stackable Cosmetic Consumables */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {consumables.map(renderItemCard)}
        </div>
      </section>

      {/* Section 4: Drop & Wishlist Boosters */}
      <section aria-labelledby="inv-boosters-heading" className="space-y-4">
        <div className="flex items-center gap-2">
          <Ticket className="h-4 w-4 text-[#F05A76]" aria-hidden="true" />
          <h2 id="inv-boosters-heading" className="text-base font-semibold text-[#F5F7FB]">
            4. Drop &amp; Wishlist Boosters
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {boosters.map((entry) => {
            const qty = state.inventory[entry.slug] ?? 0;
            const isCharm = entry.slug === "wishlist_charm";
            return (
              <article
                key={entry.slug}
                data-testid={`inv-item-${entry.slug}`}
                className="flex flex-col justify-between gap-4 rounded-xl border border-[#1E2330] bg-[#12151E] p-4"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <span
                        aria-hidden="true"
                        style={{ backgroundColor: entry.accentHex }}
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                      />
                      <h3 className="text-sm font-semibold text-[#F5F7FB]">{entry.name}</h3>
                    </div>
                    <span
                      className={`font-mono text-lg font-bold tabular-nums ${
                        qty > 0 ? "text-[#F5F7FB]" : "text-[#5E677A]"
                      }`}
                    >
                      {qty.toLocaleString()}
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-[#8F99AC]">{entry.description}</p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1D2230] pt-3">
                  {isCharm ? (
                    <>
                      <span className="font-mono text-xs text-[#F05A76] tabular-nums">
                        {charmActive
                          ? `Active · ${formatCountdown(charmRemainingMs)} left`
                          : "Inactive"}
                      </span>
                      <button
                        type="button"
                        disabled={qty <= 0 || busyAction === "wishlist_charm"}
                        onClick={() => void onActivateWishlistCharm()}
                        className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                          qty > 0
                            ? "bg-[#E04F5F] text-white hover:bg-[#EE5D6D] cursor-pointer"
                            : "border border-[#252B3B] bg-[#0F121A] text-[#697388] cursor-not-allowed"
                        }`}
                      >
                        <Heart className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {busyAction === "wishlist_charm"
                            ? "Activating..."
                            : "Activate Charm (30m)"}
                        </span>
                      </button>
                    </>
                  ) : (
                    <>
                      <span className="text-xs text-[#8F99AC]">
                        Used on Drop tab to bypass cooldown
                      </span>
                      <button
                        type="button"
                        onClick={onGoToDrop}
                        className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#2B3245] bg-[#161A26] px-3 py-1.5 text-xs font-semibold text-[#EEF1F6] hover:border-[#E04F5F] cursor-pointer"
                      >
                        <span>Use on Drop Tab</span>
                      </button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}
