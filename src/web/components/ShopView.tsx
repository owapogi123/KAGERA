import { CheckCircle2, Coins, Frame, Package, ShoppingBag, Sparkles, Wand2 } from "lucide-react";
import { useState } from "react";
import {
  ITEM_CATALOG_MAP,
  SHOP_CATALOG,
  type ShopItemDef,
  canAffordCosts,
} from "../engine/economy";
import type { GachaState } from "../engine/gacha";

interface ShopViewProps {
  state: GachaState;
  busyAction: string | null;
  onBuyItem: (shopItemId: string) => Promise<boolean>;
  onGoToInventory: () => void;
  onGoToWorkshop: () => void;
}

export function ShopView({
  state,
  busyAction,
  onBuyItem,
  onGoToInventory,
  onGoToWorkshop,
}: ShopViewProps) {
  const [recentPurchase, setRecentPurchase] = useState<string | null>(null);

  const frameItems = SHOP_CATALOG.filter((item) => item.section === "frames");
  const consumableItems = SHOP_CATALOG.filter((item) => item.section === "consumables");
  const boosterItems = SHOP_CATALOG.filter((item) => item.section === "boosters");

  const handlePurchase = async (item: ShopItemDef) => {
    setRecentPurchase(null);
    const ok = await onBuyItem(item.id);
    if (!ok) return;
    setRecentPurchase(
      item.reward.kind === "frame_instance"
        ? `Crafted 1× ${item.name} — stored as a physical item in your Inventory.`
        : `Purchased ${item.reward.quantity}× ${item.name}.`
    );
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
    const affordable = canAffordCosts(state.inventory, item.costs);
    const owned = getOwnedCount(item);
    const isBuying = busyAction === `shop:${item.id}`;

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
              Owned: {owned}
            </span>
          </div>
          <p className="text-xs leading-relaxed text-[#8F99AC]">{item.description}</p>
        </div>

        <div className="flex flex-col gap-3 border-t border-[#1D2230] pt-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <span className="text-[#7E889C]">Cost:</span>
            {item.costs.map((cost) => {
              const meta = ITEM_CATALOG_MAP[cost.slug];
              const have = state.inventory[cost.slug] ?? 0;
              const enough = have >= cost.quantity;
              return (
                <span
                  key={cost.slug}
                  className={`font-mono font-semibold tabular-nums ${
                    enough ? "text-[#EEF1F6]" : "text-[#FF8A96]"
                  }`}
                >
                  {cost.quantity} {meta.shortName}
                </span>
              );
            })}
          </div>

          <button
            type="button"
            disabled={!affordable || isBuying}
            onClick={() => void handlePurchase(item)}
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
                  ? "Craft Frame"
                  : "Insufficient Materials"
                : affordable
                ? "Buy Item"
                : "Insufficient Gold / Ink"}
            </span>
          </button>
        </div>
      </article>
    );
  };

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-4 border-b border-[#1E2330] pb-5 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-[#F5F7FB] sm:text-3xl">
            Shop &amp; Craft
          </h1>
          <p className="text-sm text-[#9AA3B5]">
            Spend earned Gold and Ink Essence to craft physical Collector Frames, Morph Vials, Aura
            Scrolls, Swap Orbs, and Drop Boosters.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4 rounded-xl border border-[#1E2330] bg-[#11141C] px-4 py-2.5 text-xs">
          <div className="flex items-center gap-1.5">
            <Coins className="h-3.5 w-3.5 text-[#E8C568]" aria-hidden="true" />
            <span className="text-[#9AA3B5]">Gold:</span>
            <strong className="font-mono font-semibold text-[#F5F7FB] tabular-nums">
              {state.inventory.gold.toLocaleString()}
            </strong>
          </div>
          <span aria-hidden="true" className="text-[#2B3245]">
            |
          </span>
          <div className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#A499F0]" aria-hidden="true" />
            <span className="text-[#9AA3B5]">Ink Essence:</span>
            <strong className="font-mono font-semibold text-[#F5F7FB] tabular-nums">
              {state.inventory.ink_essence.toLocaleString()}
            </strong>
          </div>
          <span aria-hidden="true" className="text-[#2B3245]">
            |
          </span>
          <div className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-[#62C8F5]" aria-hidden="true" />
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

      {/* 1. Craftable Frames */}
      <section aria-labelledby="shop-frames-heading" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-center gap-2">
            <Frame className="h-4 w-4 text-[#E8C568]" aria-hidden="true" />
            <h2 id="shop-frames-heading" className="text-base font-semibold text-[#F5F7FB]">
              1. Collector Frames (Physical Instances)
            </h2>
          </div>
          <span className="text-xs text-[#8F99AC]">
            Each craft creates 1 unique equippable Frame in your Inventory
          </span>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {frameItems.map(renderShopCard)}
        </div>
      </section>

      {/* 2. Cosmetic Consumables */}
      <section aria-labelledby="shop-consumables-heading" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-center gap-2">
            <Wand2 className="h-4 w-4 text-[#62C8F5]" aria-hidden="true" />
            <h2 id="shop-consumables-heading" className="text-base font-semibold text-[#F5F7FB]">
              2. Cosmetic Vials, Scrolls &amp; Swap Orbs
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

      {/* 3. Boosters & Tickets */}
      <section aria-labelledby="shop-boosters-heading" className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#E04F5F]" aria-hidden="true" />
            <h2 id="shop-boosters-heading" className="text-base font-semibold text-[#F5F7FB]">
              3. Drop Boosters &amp; Tickets
            </h2>
          </div>
          <span className="text-xs text-[#8F99AC]">
            Accelerate drops or boost wishlisted character spawn weights
          </span>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {boosterItems.map(renderShopCard)}
        </div>
      </section>

      <div className="flex items-center justify-between gap-3 rounded-xl border border-[#1E2330] bg-[#11141C] px-4 py-3 text-xs text-[#8F99AC]">
        <span className="flex items-center gap-2">
          <Package className="h-4 w-4 text-[#9AA3B5] shrink-0" aria-hidden="true" />
          <span>
            Need more Gold or Ink Essence? Claim your Daily Stipend in Inventory or burn duplicate
            cards in Collection.
          </span>
        </span>
        <button
          type="button"
          onClick={onGoToInventory}
          className="font-semibold text-[#E8828E] hover:text-white whitespace-nowrap cursor-pointer"
        >
          Go to Inventory →
        </button>
      </div>
    </div>
  );
}
