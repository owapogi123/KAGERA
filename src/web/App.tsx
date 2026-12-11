import { Coins, Gem, Loader2, Ticket } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { AlbumsView } from "./components/AlbumsView";
import { ArtRosterView } from "./components/ArtRosterView";
import { ClanView } from "./components/ClanView";
import { CollectionView } from "./components/CollectionView";
import { CommandsView } from "./components/CommandsView";
import { DatingView } from "./components/DatingView";
import { DropView } from "./components/DropView";
import { InventoryView } from "./components/InventoryView";
import { JobBoardView } from "./components/JobBoardView";
import { LeaderboardView } from "./components/LeaderboardView";
import { MarketView } from "./components/MarketView";
import { RemindersView } from "./components/RemindersView";
import { ShopView } from "./components/ShopView";
import { WishlistView } from "./components/WishlistView";
import { WorkshopView } from "./components/WorkshopView";
import {
  type ClientWorkshopAction,
  type DropWishlistMatchApi,
  type MinigameAnswerApiResponse,
  activateWishlistCharmApi,
  answerMinigameApi,
  applyWorkshopCosmeticApi,
  batchUpdateRosterArtApi,
  burnCardsApi,
  buyShopItemApi,
  checkoutGemPackApi,
  claimDailyApi,
  claimDropSlotApi,
  claimLimitedCardApi,
  claimVoteApi,
  fetchStateApi,
  runWorkApi,
  setAllRemindersApi,
  setCardLockApi,
  setCardTagApi,
  singlePullApi,
  startMinigameApi,
  toggleReminderApi,
  toggleWishlistApi,
  tripleDropApi,
  updateCardPortraitApi,
  updateRosterArtApi,
  updateRosterCropApi,
  upgradeCardStarApi,
} from "./engine/apiClient";
import type { ArtCropConfig } from "./engine/cardLayout";
import type {
  AggregatedBurnPayout,
  GemStorePackDef,
  ReminderKind,
  WorkPayout,
} from "./engine/economy";
import { type GachaState, type OwnedCard, createEmptyState } from "./engine/gacha";
import { playRetroSfx } from "./engine/sound";

type TabId =
  | "drop"
  | "collection"
  | "albums"
  | "jobboard"
  | "market"
  | "date"
  | "clans"
  | "leaderboards"
  | "inventory"
  | "workshop"
  | "shop"
  | "roster"
  | "wishlist"
  | "reminders"
  | "commands";

const NAV_TABS: { id: TabId; label: string }[] = [
  { id: "drop", label: "Drop" },
  { id: "collection", label: "Collection" },
  { id: "albums", label: "Albums" },
  { id: "jobboard", label: "Jobs" },
  { id: "market", label: "Market" },
  { id: "date", label: "Date" },
  { id: "clans", label: "Clans" },
  { id: "leaderboards", label: "Ranks" },
  { id: "inventory", label: "Inventory" },
  { id: "workshop", label: "Workshop" },
  { id: "shop", label: "Shop" },
  { id: "roster", label: "Roster" },
  { id: "wishlist", label: "Wishlist" },
  { id: "reminders", label: "Timers" },
  { id: "commands", label: "Commands" },
];

export function App() {
  const [state, setState] = useState<GachaState>(() => createEmptyState());
  const [serverTimeOffsetMs, setServerTimeOffsetMs] = useState(0);
  const [isLoadingState, setIsLoadingState] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabId>("drop");
  const [selectedCardCode, setSelectedCardCode] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [lastDropWishlistMatches, setLastDropWishlistMatches] = useState<DropWishlistMatchApi[]>(
    []
  );

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [activeTab]);

  const syncState = useCallback((next: GachaState) => {
    setState(next);
    setServerTimeOffsetMs(next.serverNow - Date.now());
    setSelectedCardCode((prev) => {
      if (prev && next.cards.some((c) => c.code === prev)) return prev;
      return next.cards[0]?.code ?? null;
    });
  }, []);

  useEffect(() => {
    let active = true;
    fetchStateApi()
      .then(({ state: loaded }) => {
        if (!active) return;
        syncState(loaded);
      })
      .catch((err) => {
        if (!active) return;
        setErrorMessage(err instanceof Error ? err.message : "Failed to load KAGERA database.");
      })
      .finally(() => {
        if (active) setIsLoadingState(false);
      });
    return () => {
      active = false;
    };
  }, [syncState]);

  const handleClaimDaily = async () => {
    setBusyAction("daily");
    setErrorMessage(null);
    try {
      const res = await claimDailyApi();
      syncState(res.state);
      playRetroSfx("gems", soundEnabled);
      return {
        streakPayout: res.streakPayout,
        unlockedMonthlyTiers: res.unlockedMonthlyTiers,
      };
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Could not claim daily reward.");
      return null;
    } finally {
      setBusyAction(null);
    }
  };

  const handleClaimVote = async (): Promise<{
    ticketsGranted: number;
    votesCount: number;
  } | null> => {
    setBusyAction("vote");
    setErrorMessage(null);
    try {
      const res = await claimVoteApi();
      syncState(res.state);
      playRetroSfx("gems", soundEnabled);
      return {
        ticketsGranted: res.granted.tickets ?? 1,
        votesCount: res.votesCount,
      };
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Could not claim vote ticket.");
      return null;
    } finally {
      setBusyAction(null);
    }
  };

  const handleCheckoutGemPack = async (
    packId: string
  ): Promise<{ pack: GemStorePackDef; orderId: string } | null> => {
    setBusyAction(`gem_pack:${packId}`);
    setErrorMessage(null);
    try {
      const res = await checkoutGemPackApi(packId);
      syncState(res.state);
      playRetroSfx("gems", soundEnabled);
      return {
        pack: res.pack,
        orderId: res.orderId,
      };
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Gem checkout failed.");
      return null;
    } finally {
      setBusyAction(null);
    }
  };

  const handleRefreshState = useCallback(async () => {
    try {
      const { state: loaded } = await fetchStateApi();
      syncState(loaded);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to refresh KAGERA state.");
    }
  }, [syncState]);

  const handleThreeCardDrop = async (useDropPass: boolean) => {
    setBusyAction("triple_drop");
    setErrorMessage(null);
    try {
      const res = await tripleDropApi(useDropPass);
      syncState(res.state);
      setLastDropWishlistMatches(res.wishlistMatches ?? []);
      const hasMint = res.drop.some((s) => s.card.stars === 5);
      playRetroSfx(hasMint ? "mint" : "drop", soundEnabled);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Could not execute 3-card drop.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleSinglePull = async () => {
    setBusyAction("single_pull");
    setErrorMessage(null);
    try {
      const res = await singlePullApi();
      syncState(res.state);
      setSelectedCardCode(res.pulledCard.code);
      playRetroSfx(res.pulledCard.stars === 5 ? "mint" : "drop", soundEnabled);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Could not execute 1x pull.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleClaimSlot = async (slotIndex: number) => {
    setBusyAction(`claim:${slotIndex}`);
    setErrorMessage(null);
    try {
      const res = await claimDropSlotApi(slotIndex);
      syncState(res.state);
      setSelectedCardCode(res.claimedCard.code);
      playRetroSfx(res.claimedCard.stars === 5 ? "mint" : "claim", soundEnabled);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Could not claim card.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleClaimLimitedCard = async () => {
    setBusyAction("claim_limited");
    setErrorMessage(null);
    try {
      const res = await claimLimitedCardApi();
      syncState(res.state);
      setSelectedCardCode(res.card.code);
      playRetroSfx("mint", soundEnabled);
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Could not claim December 2026 limited card."
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleActivateWishlistCharm = async () => {
    setBusyAction("wishlist_charm");
    setErrorMessage(null);
    try {
      const res = await activateWishlistCharmApi();
      syncState(res.state);
      playRetroSfx("gems", soundEnabled);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Could not activate Wishlist Charm.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleBurnCards = async (cardCodes: string[]): Promise<AggregatedBurnPayout | null> => {
    setBusyAction("burn");
    setErrorMessage(null);
    try {
      const res = await burnCardsApi(cardCodes);
      syncState(res.state);
      playRetroSfx("equip", soundEnabled);
      return res.payout;
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Could not burn selected cards.");
      return null;
    } finally {
      setBusyAction(null);
    }
  };

  const handleUpgradeCardStar = async (cardCode: string): Promise<OwnedCard | null> => {
    setBusyAction(`upgrade:${cardCode}`);
    setErrorMessage(null);
    try {
      const res = await upgradeCardStarApi(cardCode);
      syncState(res.state);
      playRetroSfx("mint", soundEnabled);
      return res.card;
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Could not polish card star tier.");
      return null;
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleCardLock = async (cardCode: string, locked: boolean): Promise<boolean> => {
    setBusyAction(`lock:${cardCode}`);
    setErrorMessage(null);
    try {
      const res = await setCardLockApi(cardCode, locked);
      syncState(res.state);
      playRetroSfx("equip", soundEnabled);
      return true;
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Could not update card lock.");
      return false;
    } finally {
      setBusyAction(null);
    }
  };

  const handleSetCardTag = async (cardCode: string, tag: string | null): Promise<boolean> => {
    setBusyAction(`tag:${cardCode}`);
    setErrorMessage(null);
    try {
      const res = await setCardTagApi(cardCode, tag);
      syncState(res.state);
      playRetroSfx("equip", soundEnabled);
      return true;
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Could not update card tag.");
      return false;
    } finally {
      setBusyAction(null);
    }
  };

  const handleBuyShopItem = async (shopItemId: string, quantity: number = 1): Promise<boolean> => {
    setBusyAction(`shop:${shopItemId}`);
    setErrorMessage(null);
    try {
      const res = await buyShopItemApi(shopItemId, quantity);
      syncState(res.state);
      playRetroSfx("gems", soundEnabled);
      return true;
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Purchase failed.");
      return false;
    } finally {
      setBusyAction(null);
    }
  };

  const handleApplyCosmeticAction = async (
    cardCode: string,
    action: ClientWorkshopAction
  ): Promise<boolean> => {
    setBusyAction("cosmetic");
    setErrorMessage(null);
    try {
      const res = await applyWorkshopCosmeticApi(cardCode, action);
      syncState(res.state);
      playRetroSfx("equip", soundEnabled);
      return true;
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Could not apply cosmetic.");
      return false;
    } finally {
      setBusyAction(null);
    }
  };

  const handleUpdatePortrait = useCallback(
    async (code: string, customPortraitUrl: string | undefined) => {
      setErrorMessage(null);
      const res = await updateCardPortraitApi(code, customPortraitUrl);
      syncState(res.state);
      playRetroSfx("equip", soundEnabled);
    },
    [soundEnabled, syncState]
  );

  const handleUpdateRosterArt = useCallback(
    (characterId: string, artUrl: string | undefined) => {
      setErrorMessage(null);
      void updateRosterArtApi(characterId, artUrl)
        .then(({ state: next }) => {
          syncState(next);
          playRetroSfx("equip", soundEnabled);
        })
        .catch((err) => {
          setErrorMessage(err instanceof Error ? err.message : "Failed to save roster art.");
        });
    },
    [soundEnabled, syncState]
  );

  const handleBatchUpdateRosterArt = useCallback(
    (updates: Record<string, string>) => {
      void batchUpdateRosterArtApi(updates)
        .then(({ state: next }) => syncState(next))
        .catch((err) => {
          setErrorMessage(err instanceof Error ? err.message : "Failed to save fetched art.");
        });
    },
    [syncState]
  );

  const handleUpdateRosterCrop = useCallback(
    (characterId: string, patch: Partial<ArtCropConfig> | undefined) => {
      void updateRosterCropApi(characterId, patch)
        .then(({ state: next }) => syncState(next))
        .catch((err) => {
          setErrorMessage(err instanceof Error ? err.message : "Failed to save crop settings.");
        });
    },
    [syncState]
  );

  const handleToggleWishlist = (characterId: string) => {
    setErrorMessage(null);
    void toggleWishlistApi(characterId)
      .then(({ state: next }) => {
        syncState(next);
        playRetroSfx("equip", soundEnabled);
      })
      .catch((err) => {
        setErrorMessage(err instanceof Error ? err.message : "Failed to update wishlist.");
      });
  };

  const handleToggleReminder = async (kind: ReminderKind) => {
    setBusyAction(`reminder:${kind}`);
    setErrorMessage(null);
    try {
      const res = await toggleReminderApi(kind);
      syncState(res.state);
      playRetroSfx("equip", soundEnabled);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to update reminder.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleSetAllReminders = async (enabled: boolean) => {
    setBusyAction("reminders_all");
    setErrorMessage(null);
    try {
      const res = await setAllRemindersApi(enabled);
      syncState(res.state);
      playRetroSfx("equip", soundEnabled);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to update reminders.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunWork = async (): Promise<WorkPayout | null> => {
    setBusyAction("work");
    setErrorMessage(null);
    try {
      const res = await runWorkApi();
      syncState(res.state);
      playRetroSfx("gems", soundEnabled);
      return res.payout;
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Could not complete work shift.");
      return null;
    } finally {
      setBusyAction(null);
    }
  };

  const handleStartMinigame = async () => {
    setBusyAction("minigame_start");
    setErrorMessage(null);
    try {
      const res = await startMinigameApi();
      syncState(res.state);
      playRetroSfx("drop", soundEnabled);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Could not start minigame.");
    } finally {
      setBusyAction(null);
    }
  };

  const handleAnswerMinigame = async (
    choiceIndex: number
  ): Promise<MinigameAnswerApiResponse | null> => {
    setBusyAction("minigame_answer");
    setErrorMessage(null);
    try {
      const res = await answerMinigameApi(choiceIndex);
      syncState(res.state);
      playRetroSfx(res.correct ? "mint" : "equip", soundEnabled);
      return res;
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Could not submit answer.");
      return null;
    } finally {
      setBusyAction(null);
    }
  };

  const handleOpenWorkshop = (cardCode: string) => {
    setSelectedCardCode(cardCode);
    setActiveTab("workshop");
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#0C0E13] text-[#EEF1F6]">
      {/* Strict 1-Row Top Bar on Desktop; Clean Scrollable Nav Strip on Mobile */}
      <header className="sticky top-0 z-20 border-b border-[#1E2330] bg-[#0C0E13]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-2.5 lg:flex-nowrap lg:gap-4 lg:px-5 lg:py-3.5">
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
            className="order-3 flex w-full items-center gap-3 overflow-x-auto border-t border-[#1A1F2B] pt-2 pb-0.5 lg:order-2 lg:w-auto lg:min-w-0 lg:gap-2.5 xl:gap-3.5 lg:border-t-0 lg:pt-0 lg:pb-0"
          >
            {NAV_TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id);
                    setErrorMessage(null);
                  }}
                  aria-current={active ? "page" : undefined}
                  className={`relative py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#E04F5F] lg:py-1 ${
                    active ? "text-white" : "text-[#9AA3B5] hover:text-white"
                  }`}
                >
                  {tab.label}
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 -bottom-[2px] h-[2px] bg-[#E04F5F] lg:-bottom-[15px]"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Live SQLite Currency Balance Readout (Click opens Inventory) */}
          <button
            type="button"
            onClick={() => {
              setActiveTab("inventory");
              setErrorMessage(null);
            }}
            aria-label={`Open Inventory — ${state.inventory.gold} Gold, ${state.inventory.gems} Gems, and ${state.inventory.tickets} Drop Tickets`}
            className="order-2 inline-flex min-h-[36px] items-center gap-2.5 rounded-lg border border-[#252B3B] bg-[#131722] px-3 py-1.5 font-mono text-xs font-semibold text-[#EEF1F6] transition-colors hover:border-[#E04F5F] whitespace-nowrap shrink-0 cursor-pointer lg:order-3"
          >
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <Coins className="h-3.5 w-3.5 text-[#E8C568]" aria-hidden="true" />
              <span>{state.inventory.gold.toLocaleString()}</span>
            </span>
            <span aria-hidden="true" className="text-[#2D3548]">
              ·
            </span>
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <Gem className="h-3.5 w-3.5 text-[#E06D94]" aria-hidden="true" />
              <span>{state.inventory.gems.toLocaleString()}</span>
            </span>
            <span aria-hidden="true" className="text-[#2D3548]">
              ·
            </span>
            <span className="inline-flex items-center gap-1.5 tabular-nums">
              <Ticket className="h-3.5 w-3.5 text-[#62C8F5]" aria-hidden="true" />
              <span>{state.inventory.tickets}</span>
            </span>
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-7 sm:px-6 sm:py-8">
        {errorMessage && activeTab !== "drop" && (
          <div
            role="alert"
            className="mb-6 rounded-lg border border-[#6E2632] bg-[#241117] px-4 py-3 text-sm text-[#FFB5BE]"
          >
            {errorMessage}
          </div>
        )}

        {isLoadingState ? (
          <div className="flex flex-col items-center justify-center py-24 text-sm text-[#9AA3B5]">
            <Loader2 className="mb-3 h-6 w-6 animate-spin text-[#E04F5F]" aria-hidden="true" />
            <span>Loading collector ledger from SQLite...</span>
          </div>
        ) : (
          <>
            {activeTab === "drop" && (
              <DropView
                state={state}
                serverTimeOffsetMs={serverTimeOffsetMs}
                errorMessage={errorMessage}
                busyAction={busyAction}
                soundEnabled={soundEnabled}
                lastDropWishlistMatches={lastDropWishlistMatches}
                onToggleSound={() => setSoundEnabled((v) => !v)}
                onSinglePull={handleSinglePull}
                onThreeCardDrop={handleThreeCardDrop}
                onClaimSlot={handleClaimSlot}
                onClaimLimitedCard={handleClaimLimitedCard}
                onRefreshState={handleRefreshState}
                onOpenWorkshop={handleOpenWorkshop}
                onGoToInventory={() => setActiveTab("inventory")}
                onGoToShop={() => setActiveTab("shop")}
              />
            )}

            {activeTab === "collection" && (
              <CollectionView
                state={state}
                busyAction={busyAction}
                onSyncState={syncState}
                onOpenWorkshop={handleOpenWorkshop}
                onBurnCards={handleBurnCards}
                onUpgradeCardStar={handleUpgradeCardStar}
                onToggleCardLock={handleToggleCardLock}
                onSetCardTag={handleSetCardTag}
                onGoToDrop={() => setActiveTab("drop")}
                onGoToInventory={() => setActiveTab("inventory")}
              />
            )}

            {activeTab === "albums" && (
              <AlbumsView
                state={state}
                onSyncState={syncState}
                onOpenWorkshop={handleOpenWorkshop}
                onGoToDrop={() => setActiveTab("drop")}
              />
            )}

            {activeTab === "jobboard" && (
              <JobBoardView
                state={state}
                serverTimeOffsetMs={serverTimeOffsetMs}
                busyAction={busyAction}
                onSyncState={syncState}
                onRunWork={handleRunWork}
                onGoToDrop={() => setActiveTab("drop")}
              />
            )}

            {activeTab === "market" && (
              <MarketView
                state={state}
                onSyncState={syncState}
                onGoToDrop={() => setActiveTab("drop")}
              />
            )}

            {activeTab === "date" && (
              <DatingView
                state={state}
                serverTimeOffsetMs={serverTimeOffsetMs}
                onSyncState={syncState}
                onGoToDrop={() => setActiveTab("drop")}
              />
            )}

            {activeTab === "clans" && <ClanView state={state} onSyncState={syncState} />}

            {activeTab === "leaderboards" && <LeaderboardView />}

            {activeTab === "inventory" && (
              <InventoryView
                state={state}
                serverTimeOffsetMs={serverTimeOffsetMs}
                busyAction={busyAction}
                onClaimDaily={handleClaimDaily}
                onClaimVote={handleClaimVote}
                onActivateWishlistCharm={handleActivateWishlistCharm}
                onBurnCards={handleBurnCards}
                onOpenWorkshop={handleOpenWorkshop}
                onGoToShop={() => setActiveTab("shop")}
                onGoToDrop={() => setActiveTab("drop")}
              />
            )}

            {activeTab === "workshop" && (
              <WorkshopView
                state={state}
                selectedCardCode={selectedCardCode}
                busyAction={busyAction}
                onSyncState={syncState}
                onSelectCard={setSelectedCardCode}
                onApplyCosmeticAction={handleApplyCosmeticAction}
                onUpdatePortrait={handleUpdatePortrait}
                onGoToDrop={() => setActiveTab("drop")}
                onGoToShop={() => setActiveTab("shop")}
              />
            )}

            {activeTab === "shop" && (
              <ShopView
                state={state}
                busyAction={busyAction}
                onBuyItem={handleBuyShopItem}
                onCheckoutGemPack={handleCheckoutGemPack}
                onGoToInventory={() => setActiveTab("inventory")}
                onGoToVote={() => setActiveTab("inventory")}
                onGoToWorkshop={() => setActiveTab("workshop")}
              />
            )}

            {activeTab === "roster" && (
              <ArtRosterView
                state={state}
                onUpdateRosterArt={handleUpdateRosterArt}
                onBatchUpdateRosterArt={handleBatchUpdateRosterArt}
                onUpdateRosterCrop={handleUpdateRosterCrop}
                onGoToDrop={() => setActiveTab("drop")}
              />
            )}

            {activeTab === "wishlist" && (
              <WishlistView state={state} onToggleWishlist={handleToggleWishlist} />
            )}

            {activeTab === "reminders" && (
              <RemindersView
                state={state}
                serverTimeOffsetMs={serverTimeOffsetMs}
                busyAction={busyAction}
                onToggleReminder={handleToggleReminder}
                onSetAllReminders={handleSetAllReminders}
                onRunWork={handleRunWork}
                onStartMinigame={handleStartMinigame}
                onAnswerMinigame={handleAnswerMinigame}
                onGoToDrop={() => setActiveTab("drop")}
                onGoToInventory={() => setActiveTab("inventory")}
              />
            )}

            {activeTab === "commands" && <CommandsView />}
          </>
        )}
      </main>

      <footer className="border-t border-[#181C27] py-4">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-3 px-4 text-xs text-[#798296] sm:px-6">
          <span>KAGERA Full-Art 2D Collector · Persistent SQLite Economy</span>
          <span className="font-mono tabular-nums">
            {state.cards.length} cards · {state.cosmeticInstances.length} cosmetics
          </span>
        </div>
      </footer>
    </div>
  );
}

export default App;
