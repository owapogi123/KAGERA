import {
  CheckCircle2,
  Coins,
  CreditCard,
  Frame,
  Gem,
  Package,
  ShoppingBag,
  Sparkles,
  Ticket,
  Wand2,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import {
  GEM_STORE_PACKS,
  type GemStorePackDef,
  ITEM_CATALOG_MAP,
  SHOP_CATALOG,
  type ShopItemDef,
  canAffordCosts,
} from "../engine/economy";
import type { GachaState } from "../engine/gacha";

interface ShopViewProps {
  state: GachaState;
  busyAction: string | null;
  onBuyItem: (shopItemId: string, quantity?: number) => Promise<boolean>;
  onCheckoutGemPack: (
    packId: string
  ) => Promise<{ pack: GemStorePackDef; orderId: string } | null>;
  onGoToInventory: () => void;
  onGoToVote: () => void;
  onGoToWorkshop: () => void;
}

export function ShopView({
  state,
  busyAction,
  onBuyItem,
  onCheckoutGemPack,
  onGoToInventory,
  onGoToVote,
  onGoToWorkshop,
}: ShopViewProps) {
  const [recentPurchase, setRecentPurchase] = useState<string | null>(null);
  const [checkoutPack, setCheckoutPack] = useState<GemStorePackDef | null>(null);
  const [ticketQuantities, setTicketQuantities] = useState<Record<string, number>>({
    buy_extra_drop: 1,
    buy_extra_grab: 1,
  });

  const gemExchangeItems = SHOP_CATALOG.filter((item) => item.section === "gem_shop");
  const frameItems = SHOP_CATALOG.filter((item) => item.section === "frames");
  const consumableItems = SHOP_CATALOG.filter((item) => item.section === "consumables");
  const boosterItems = SHOP_CATALOG.filter((item) => item.section === "boosters");

  const isCheckingOut =
    checkoutPack !== null && busyAction === `gem_pack:${checkoutPack.id}`;

  useEffect(() => {
    if (!checkoutPack) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isCheckingOut) {
        setCheckoutPack(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [checkoutPack, isCheckingOut]);

  const handlePurchase = async (item: ShopItemDef, quantity: number = 1) => {
    setRecentPurchase(null);
    const safeQty = Math.max(1, Math.min(1000, Math.floor(quantity) || 1));
    const ok = await onBuyItem(item.id, safeQty);
    if (!ok) return;
    setRecentPurchase(
      item.reward.kind === "frame_instance"
        ? `Purchased ${safeQty}× ${item.name} — stored as a physical item in your Inventory.`
        : `Purchased ${(item.reward.quantity * safeQty).toLocaleString()}× ${item.name}.`
    );
  };

  const handleConfirmGemCheckout = async () => {
    if (!checkoutPack) return;
    setRecentPurchase(null);
    const res = await onCheckoutGemPack(checkoutPack.id);
    if (!res) return;
    setRecentPurchase(
      `Order ${res.orderId} complete — added +${res.pack.gems.toLocaleString()} Gems (${res.pack.priceUsdLabel} USD) to your vault.`
    );
    setCheckoutPack(null);
  };

  const getOwnedCount = (item: ShopItemDef): number => {
    const reward = item.reward;
    if (reward.kind === "frame_instance") {
      return state.cosmeticInstances.filter(
        (ci) => ci.type === "frame" && ci.presetId === reward.presetId
      ).length;
    }
    return state.inventory[reward.slug] ?? 0;
  };

  const renderShopCard = (item: ShopItemDef) => {
    const isTicketsOnly = item.costs.every((cost) => cost.slug === "tickets");
    const isGemsOnly = item.costs.every((cost) => cost.slug === "gems");
    const quantity = isTicketsOnly ? Math.max(1, ticketQuantities[item.id] ?? 1) : 1;
    const affordable = canAffordCosts(state.inventory, item.costs, quantity);
    const owned = getOwnedCount(item);
    const isBuying = busyAction === `shop:${item.id}`;

    const disabledLabel = isGemsOnly
      ? "Insufficient Gems"
      : isTicketsOnly
        ? "Insufficient Tickets"
        : "Insufficient Gold / Ink";

    const setCardQty = (next: number) => {
      const clamped = Math.max(1, Math.min(1000, Math.floor(next) || 1));
      setTicketQuantities((prev) => ({ ...prev, [item.id]: clamped }));
    };

    return (
      <article
        key={item.id}
        data-testid={`shop-item-${item.id}`}
        className="flex flex-col justify-between gap-4 rounded-xl border border-[#1E2330] bg-[#12151E] p-4"
      >
        <div className="space-y-2">
          <div className="flex items-start justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#F5F7FB]">{item.name}</h3>
            <span className="font-mono text-xs text-[#8F99AC] tabular-nums shrink-0">
              Owned: {owned.toLocaleString()}
            </span>
          </div>
          <p className="text-xs leading-relaxed text-[#8F99AC]">{item.description}</p>
        </div>

        <div className="flex flex-col gap-3 border-t border-[#1D2230] pt-3">
          {isTicketsOnly && (
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor={`qty-${item.id}`}
                className="text-xs text-[#7E889C] whitespace-nowrap"
              >
                Amount:
              </label>
              <div className="flex items-center gap-1.5">
                {[1, 3, 5].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setCardQty(preset)}
                    className={`rounded-md border px-2 py-1 font-mono text-[11px] font-semibold transition-colors cursor-pointer ${
                      quantity === preset
                        ? "border-[#62C8F5] bg-[#132531] text-[#A8E3FF]"
                        : "border-[#252B3B] bg-[#0F121A] text-[#9AA3B5] hover:border-[#3E4863] hover:text-white"
                    }`}
                  >
                    ×{preset}
                  </button>
                ))}
                <input
                  id={`qty-${item.id}`}
                  aria-label={`${item.name} amount`}
                  type="number"
                  min={1}
                  max={1000}
                  value={quantity}
                  onChange={(e) => setCardQty(Number(e.target.value))}
                  className="w-16 rounded-md border border-[#2B3245] bg-[#0D1017] px-2 py-1 text-right font-mono text-xs text-[#F5F7FB] tabular-nums focus:border-[#62C8F5] focus:outline-none"
                />
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <span className="text-[#7E889C]">Cost:</span>
            {item.costs.map((cost) => {
              const meta = ITEM_CATALOG_MAP[cost.slug];
              const totalCost = cost.quantity * quantity;
              const have = state.inventory[cost.slug] ?? 0;
              const enough = have >= totalCost;
              return (
                <span
                  key={cost.slug}
                  className={`font-mono font-semibold tabular-nums ${
                    enough
                      ? cost.slug === "gems"
                        ? "text-[#F29CB8]"
                        : cost.slug === "tickets"
                          ? "text-[#62C8F5]"
                          : "text-[#EEF1F6]"
                      : "text-[#FF8A96]"
                  }`}
                >
                  {totalCost.toLocaleString()} {meta.shortName}
                </span>
              );
            })}
          </div>

          <button
            type="button"
            disabled={!affordable || isBuying}
            onClick={() => void handlePurchase(item, quantity)}
            className={`inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors ${
              affordable
                ? "bg-[#E04F5F] text-white hover:bg-[#EE5D6D] cursor-pointer"
                : "border border-[#252B3B] bg-[#0F121A] text-[#697388] cursor-not-allowed"
            }`}
          >
            <ShoppingBag className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {isBuying
                ? "Processing..."
                : item.reward.kind === "frame_instance"
                  ? affordable
                    ? "Buy Frame with Gems"
                    : disabledLabel
                  : affordable
                    ? isGemsOnly
                      ? "Buy with Gems"
                      : isTicketsOnly
                        ? `Buy ${quantity}× with ${quantity} Ticket${quantity === 1 ? "" : "s"}`
                        : "Buy Item"
                    : disabledLabel}
            </span>
          </button>
        </div>
      </article>
    );
  };

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-4 border-b border-[#1E2330] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-1 max-w-2xl">
          <h1 className="text-2xl font-bold tracking-tight text-[#F5F7FB] sm:text-3xl">
            Shop &amp; Gem Store
          </h1>
          <p className="text-sm text-[#9AA3B5]">
            Purchase real-money Gem packs (USD), spend Gems on Collector Frames, Ink Essence, or
            Drop Tickets, and pick up Vials and Boosters.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-[#1E2330] bg-[#11141C] px-4 py-2.5 text-xs shrink-0 lg:flex-nowrap">
          <div className="flex items-center gap-1.5 whitespace-nowrap">
            <Coins className="h-3.5 w-3.5 text-[#E8C568]" aria-hidden="true" />
            <span className="text-[#9AA3B5]">Gold:</span>
            <strong className="font-mono font-semibold text-[#F5F7FB] tabular-nums">
              {state.inventory.gold.toLocaleString()}
            </strong>
          </div>
          <div className="flex items-center gap-1.5 whitespace-nowrap">
            <Gem className="h-3.5 w-3.5 text-[#E06D94]" aria-hidden="true" />
            <span className="text-[#9AA3B5]">Gems:</span>
            <strong
              data-testid="shop-gems-balance"
              className="font-mono font-semibold text-[#F6B4C8] tabular-nums"
            >
              {state.inventory.gems.toLocaleString()}
            </strong>
          </div>
          <div className="flex items-center gap-1.5 whitespace-nowrap">
            <span className="h-2 w-2 rounded-full bg-[#A499F0]" aria-hidden="true" />
            <span className="text-[#9AA3B5]">Ink:</span>
            <strong className="font-mono font-semibold text-[#F5F7FB] tabular-nums">
              {state.inventory.ink_essence.toLocaleString()}
            </strong>
          </div>
          <div className="flex items-center gap-1.5 whitespace-nowrap">
            <Ticket className="h-3.5 w-3.5 text-[#62C8F5]" aria-hidden="true" />
            <span className="text-[#9AA3B5]">Tickets:</span>
            <strong className="font-mono font-semibold text-[#F5F7FB] tabular-nums">
              {state.inventory.tickets.toLocaleString()}
            </strong>
          </div>
        </div>
      </section>

      {recentPurchase && (
        <div
          role="status"
          data-testid="shop-purchase-notice"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#273E31] bg-[#121F18] px-4 py-3 text-xs text-[#9AE6B4]"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{recentPurchase}</span>
          </span>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onGoToInventory}
              className="font-semibold text-white underline-offset-4 hover:underline cursor-pointer"
            >
              View Inventory
            </button>
            <button
              type="button"
              onClick={onGoToWorkshop}
              className="font-semibold text-white underline-offset-4 hover:underline cursor-pointer"
            >
              Open Workshop
            </button>
          </div>
        </div>
      )}

      {/* 1. Real-Money Gem Store (USD) */}
      <section
        aria-labelledby="shop-gems-heading"
        data-testid="shop-gem-store"
        className="space-y-4"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-center gap-2">
            <Gem className="h-4 w-4 text-[#E06D94]" aria-hidden="true" />
            <h2 id="shop-gems-heading" className="text-base font-semibold text-[#F5F7FB]">
              1. Gem Store (Real Money · USD)
            </h2>
          </div>
          <span className="text-xs text-[#8F99AC]">
            Premium currency — required to purchase Collector Frames, Ink Essence, and extra Drop Tickets
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {GEM_STORE_PACKS.map((pack) => {
            const isHighlighted = pack.id === "gem_pack_vault";
            return (
              <article
                key={pack.id}
                data-testid={`gem-pack-${pack.id}`}
                className={`flex flex-col justify-between gap-4 rounded-xl border p-4 transition-colors ${
                  isHighlighted
                    ? "border-[#7E3852] bg-[#19121B]"
                    : "border-[#232838] bg-[#12151E]"
                }`}
              >
                <div className="space-y-2">
                  <div className="space-y-0.5">
                    <span className="block min-h-[14px] font-mono text-[10px] font-semibold uppercase tracking-wide text-[#F29CB8]">
                      {pack.bonusLabel ?? "Standard Pack"}
                    </span>
                    <h3 className="text-sm font-semibold text-[#F5F7FB]">{pack.name}</h3>
                  </div>

                  <div className="flex items-baseline gap-1.5 pt-0.5">
                    <Gem className="h-4 w-4 shrink-0 text-[#E06D94]" aria-hidden="true" />
                    <span className="font-mono text-2xl font-bold text-[#F5F7FB] tabular-nums">
                      {pack.gems.toLocaleString()}
                    </span>
                    <span className="font-mono text-xs text-[#9AA3B5]">Gems</span>
                  </div>

                  <p className="text-xs leading-relaxed text-[#8F99AC]">{pack.description}</p>
                </div>

                <div className="border-t border-[#222738] pt-3">
                  <button
                    type="button"
                    data-testid={`gem-pack-buy-${pack.id}`}
                    onClick={() => setCheckoutPack(pack)}
                    className={`inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg px-3.5 py-2 font-mono text-xs font-semibold transition-colors cursor-pointer ${
                      isHighlighted
                        ? "bg-[#E04F5F] text-white hover:bg-[#EE5D6D]"
                        : "border border-[#3D2835] bg-[#1E141D] text-[#F7C5D6] hover:border-[#E06D94] hover:bg-[#291826] hover:text-white"
                    }`}
                  >
                    <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Buy · {pack.priceUsdLabel}</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* 2. Gem Exchange: Ink Essence & Drop Tickets (Gems Only) */}
      <section
        aria-labelledby="shop-gem-exchange-heading"
        data-testid="shop-gem-exchange"
        className="space-y-4"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-center gap-2">
            <Ticket className="h-4 w-4 text-[#62C8F5]" aria-hidden="true" />
            <h2 id="shop-gem-exchange-heading" className="text-base font-semibold text-[#F5F7FB]">
              2. Gem Exchange — Ink Essence &amp; Drop Tickets (Gems Only)
            </h2>
          </div>
          <button
            type="button"
            onClick={onGoToVote}
            className="text-xs font-semibold text-[#62C8F5] hover:text-white cursor-pointer"
          >
            Earn a Free Ticket by Voting (12h) →
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {gemExchangeItems.map(renderShopCard)}
        </div>
      </section>

      {/* 3. Collector Frames (Gems Only) */}
      <section aria-labelledby="shop-frames-heading" data-testid="shop-frames" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-center gap-2">
            <Frame className="h-4 w-4 text-[#E06D94]" aria-hidden="true" />
            <h2 id="shop-frames-heading" className="text-base font-semibold text-[#F5F7FB]">
              3. Collector Frames (Gems Only)
            </h2>
          </div>
          <span className="text-xs text-[#8F99AC]">
            Each purchase creates 1 unique equippable Frame in your Inventory · Purchased exclusively with Gems
          </span>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {frameItems.map(renderShopCard)}
        </div>
      </section>

      {/* 4. Cosmetic Consumables */}
      <section aria-labelledby="shop-consumables-heading" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-center gap-2">
            <Wand2 className="h-4 w-4 text-[#62C8F5]" aria-hidden="true" />
            <h2 id="shop-consumables-heading" className="text-base font-semibold text-[#F5F7FB]">
              4. Cosmetic Vials, Scrolls &amp; Swap Orbs
            </h2>
          </div>
          <span className="text-xs text-[#8F99AC]">
            Consumed when applying Morphs, inscribing Auras, or unbinding cosmetics
          </span>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {consumableItems.map(renderShopCard)}
        </div>
      </section>

      {/* 5. Boosters */}
      <section aria-labelledby="shop-boosters-heading" data-testid="shop-boosters" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#E04F5F]" aria-hidden="true" />
            <h2 id="shop-boosters-heading" className="text-base font-semibold text-[#F5F7FB]">
              5. Extra Drops, Extra Grabs &amp; Boosters
            </h2>
          </div>
          <span className="text-xs text-[#8F99AC]">
            Spend 1 Ticket per Extra Drop or Extra Grab (k!buy drop / k!buy grab), or Gold for Drop Passes &amp; Charms
          </span>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {boosterItems.map(renderShopCard)}
        </div>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#1E2330] bg-[#11141C] px-4 py-3 text-xs text-[#8F99AC]">
        <span className="flex items-center gap-2">
          <Package className="h-4 w-4 text-[#9AA3B5] shrink-0" aria-hidden="true" />
          <span>
            Earn Gold from Daily Stipends, Work Shifts, Trivia, and card burns. Earn free Drop
            Tickets by Voting every 12h in Inventory — or stock up on Gems above for Collector
            Frames, Ink Essence, and extra Tickets.
          </span>
        </span>
        <button
          type="button"
          onClick={onGoToInventory}
          className="font-semibold text-[#E8828E] hover:text-white whitespace-nowrap cursor-pointer"
        >
          Go to Inventory &amp; Vote →
        </button>
      </div>

      {/* Real-Money USD Gem Pack Checkout Confirmation Modal */}
      {checkoutPack && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="gem-checkout-modal-title"
          data-testid="gem-checkout-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          onClick={(event) => {
            if (event.target === event.currentTarget && !isCheckingOut) {
              setCheckoutPack(null);
            }
          }}
        >
          <div className="w-full max-w-md space-y-5 rounded-2xl border border-[#5B2A3E] bg-[#11151F] p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#6E2C47] bg-[#26131E] text-[#F29CB8]">
                  <Gem className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h2
                    id="gem-checkout-modal-title"
                    className="text-lg font-bold text-[#F5F7FB]"
                  >
                    Confirm Gem Purchase
                  </h2>
                  <p className="mt-0.5 text-xs text-[#9AA3B5]">
                    Real-money USD checkout · Credits immediately to your SQLite vault
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={isCheckingOut}
                onClick={() => setCheckoutPack(null)}
                aria-label="Close Gem checkout modal"
                className="rounded-lg p-1.5 text-[#9AA3B5] hover:bg-[#1B2130] hover:text-white disabled:opacity-50 cursor-pointer"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-2.5 rounded-xl border border-[#212738] bg-[#0D1018] p-4 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#8F99AC]">Pack</span>
                <span className="font-semibold text-[#F5F7FB]">{checkoutPack.name}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#8F99AC]">Gems Credited</span>
                <span className="font-mono font-bold text-[#F6B4C8] tabular-nums">
                  +{checkoutPack.gems.toLocaleString()} Gems
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-[#1D2333] pt-2.5">
                <span className="font-semibold text-[#D6DCE8]">Total (USD)</span>
                <span className="font-mono text-base font-bold text-[#F5F7FB] tabular-nums">
                  {checkoutPack.priceUsdLabel} USD
                </span>
              </div>
            </div>

            <p className="text-[11px] leading-relaxed text-[#8F99AC]">
              Gems are KAGERA&apos;s real-money store currency used to unlock Collector Frames, Ink
              Essence, and premium Drop Tickets. Completing checkout records a USD order receipt in
              your vault ledger.
            </p>

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                disabled={isCheckingOut}
                onClick={() => setCheckoutPack(null)}
                data-testid="gem-checkout-cancel-btn"
                className="inline-flex min-h-[42px] flex-1 items-center justify-center rounded-lg border border-[#2B3245] bg-[#151924] px-4 py-2 text-xs font-semibold text-[#D6DCE8] transition-colors hover:border-[#495572] hover:text-white disabled:opacity-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isCheckingOut}
                onClick={() => void handleConfirmGemCheckout()}
                data-testid="gem-checkout-confirm-btn"
                className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#E04F5F] px-4 py-2 font-mono text-xs font-bold text-white transition-colors hover:bg-[#EE5D6D] disabled:opacity-60 cursor-pointer"
              >
                <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {isCheckingOut
                    ? "Processing..."
                    : `Pay ${checkoutPack.priceUsdLabel}`}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
