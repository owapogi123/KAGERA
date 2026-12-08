import { useEffect, useState } from "react";
import { CollectionView } from "./components/CollectionView";
import { DropView } from "./components/DropView";
import { WishlistView } from "./components/WishlistView";
import { WorkshopView } from "./components/WorkshopView";
import {
  CLAIM_GEMS_AMOUNT,
  type CardCosmetics,
  type GachaState,
  boostPrintCounters,
  claimDropSlot,
  performSinglePull,
  performThreeCardDrop,
  toggleCharacterWishlist,
  updateCardCosmetics,
  updateCardPortrait,
} from "./engine/gacha";
import { playRetroSfx } from "./engine/sound";
import { clearGachaState, loadGachaState, saveGachaState } from "./engine/storage";

type TabId = "drop" | "collection" | "workshop" | "wishlist";

const NAV_TABS: { id: TabId; label: string }[] = [
  { id: "drop", label: "Drop" },
  { id: "collection", label: "Collection" },
  { id: "workshop", label: "Workshop" },
  { id: "wishlist", label: "Wishlist" },
];

export function App() {
  const [state, setState] = useState<GachaState>(() => loadGachaState());
  const [activeTab, setActiveTab] = useState<TabId>("drop");
  const [selectedCardCode, setSelectedCardCode] = useState<string | null>(
    () => loadGachaState().cards[0]?.code ?? null
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);

  useEffect(() => {
    saveGachaState(state);
  }, [state]);

  const handleClaimGems = () => {
    setErrorMessage(null);
    setState((prev) => ({ ...prev, gems: prev.gems + CLAIM_GEMS_AMOUNT }));
    playRetroSfx("gems", soundEnabled);
  };

  const handleSinglePull = () => {
    const result = performSinglePull(state);
    if ("error" in result) {
      setErrorMessage(result.error);
      return;
    }
    setErrorMessage(null);
    setState(result.state);
    setSelectedCardCode(result.pulledCard.code);
    playRetroSfx(result.pulledCard.stars === 5 ? "mint" : "drop", soundEnabled);
  };

  const handleThreeCardDrop = () => {
    const result = performThreeCardDrop(state);
    if ("error" in result) {
      setErrorMessage(result.error);
      return;
    }
    setErrorMessage(null);
    setState(result.state);
    const hasMint = result.drop.some((s) => s.card.stars === 5);
    playRetroSfx(hasMint ? "mint" : "drop", soundEnabled);
  };

  const handleClaimSlot = (slotIndex: number) => {
    const target = state.activeDrop?.find((s) => s.slotIndex === slotIndex);
    if (!target || target.claimed) return;
    setState((prev) => claimDropSlot(prev, slotIndex));
    setSelectedCardCode(target.card.code);
    playRetroSfx(target.card.stars === 5 ? "mint" : "claim", soundEnabled);
  };

  const handleOpenWorkshop = (cardCode: string) => {
    setSelectedCardCode(cardCode);
    setActiveTab("workshop");
  };

  const handleEquipCosmetics = (code: string, patch: Partial<CardCosmetics>) => {
    setState((prev) => updateCardCosmetics(prev, code, patch));
    playRetroSfx("equip", soundEnabled);
  };

  const handleUpdatePortrait = (code: string, customPortraitUrl: string | undefined) => {
    setState((prev) => updateCardPortrait(prev, code, customPortraitUrl));
    playRetroSfx("equip", soundEnabled);
  };

  const handleToggleWishlist = (characterId: string) => {
    setState((prev) => toggleCharacterWishlist(prev, characterId));
    playRetroSfx("equip", soundEnabled);
  };

  const handleBoostPrints = (delta: number) => {
    setState((prev) => boostPrintCounters(prev, delta));
  };

  const handleResetSave = () => {
    const fresh = clearGachaState();
    setState(fresh);
    setSelectedCardCode(fresh.cards[0]?.code ?? null);
    setErrorMessage(null);
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#0C0E13] text-[#EEF1F6]">
      {/* Strict 1-Row, 3-Zone Top Bar on Desktop; Clean 2-Row Fit on Mobile */}
      <header className="sticky top-0 z-20 border-b border-[#1E2330] bg-[#0C0E13]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5 md:flex-nowrap md:gap-8 md:px-6 md:py-3.5">
          <a
            href="#drop"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab("drop");
            }}
            className="order-1 font-display text-lg font-bold tracking-wider text-[#F5F7FB] whitespace-nowrap shrink-0"
          >
            KAGERA
          </a>

          <nav
            aria-label="Primary navigation"
            className="order-3 grid w-full grid-cols-4 border-t border-[#1A1F2B] pt-2 md:order-2 md:flex md:w-auto md:items-center md:gap-7 md:border-t-0 md:pt-0"
          >
            {NAV_TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  aria-current={active ? "page" : undefined}
                  className={`relative py-1.5 text-center text-xs font-medium transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#E04F5F] md:py-1 md:text-sm ${
                    active ? "text-white" : "text-[#9AA3B5] hover:text-white"
                  }`}
                >
                  {tab.label}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-2 -bottom-[11px] h-[2px] bg-[#E04F5F] md:inset-x-0 md:-bottom-[15px]"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={handleClaimGems}
            className="order-2 inline-flex min-h-[36px] items-center justify-center rounded-lg bg-[#E04F5F] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#EE5D6D] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E04F5F] whitespace-nowrap shrink-0 cursor-pointer md:order-3 md:min-h-[38px] md:px-3.5 md:py-2"
          >
            Claim +{CLAIM_GEMS_AMOUNT} Gems
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-7 sm:px-6 sm:py-8">
        {activeTab === "drop" && (
          <DropView
            state={state}
            errorMessage={errorMessage}
            soundEnabled={soundEnabled}
            onToggleSound={() => setSoundEnabled((v) => !v)}
            onSinglePull={handleSinglePull}
            onThreeCardDrop={handleThreeCardDrop}
            onClaimSlot={handleClaimSlot}
            onOpenWorkshop={handleOpenWorkshop}
            onBoostPrints={handleBoostPrints}
          />
        )}

        {activeTab === "collection" && (
          <CollectionView
            state={state}
            onOpenWorkshop={handleOpenWorkshop}
            onGoToDrop={() => setActiveTab("drop")}
          />
        )}

        {activeTab === "workshop" && (
          <WorkshopView
            state={state}
            selectedCardCode={selectedCardCode}
            onSelectCard={setSelectedCardCode}
            onEquipCosmetics={handleEquipCosmetics}
            onUpdatePortrait={handleUpdatePortrait}
            onGoToDrop={() => setActiveTab("drop")}
          />
        )}

        {activeTab === "wishlist" && (
          <WishlistView state={state} onToggleWishlist={handleToggleWishlist} />
        )}
      </main>

      <footer className="border-t border-[#181C27] py-4">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-3 px-4 text-xs text-[#798296] sm:px-6">
          <span>Kagera Full-Art 2D Card Prototype · Local save active</span>
          <button
            type="button"
            onClick={handleResetSave}
            className="text-xs font-medium text-[#9AA3B5] underline-offset-4 hover:text-white hover:underline cursor-pointer"
          >
            Reset Prototype Save
          </button>
        </div>
      </footer>
    </div>
  );
}

export default App;
