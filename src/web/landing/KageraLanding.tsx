import { motion, useScroll, useSpring } from "framer-motion";
import { useCallback, useState } from "react";
import { ArsenalChapters } from "./components/ArsenalChapters";
import { ClosingFinale } from "./components/ClosingFinale";
import { CollectorShowcase } from "./components/CollectorShowcase";
import { CommandAtlas } from "./components/CommandAtlas";
import { HeroActivate } from "./components/HeroActivate";
import { IdentityManifesto } from "./components/IdentityManifesto";
import { InviteModal } from "./components/InviteModal";
import { KageraIntroSequence } from "./components/KageraIntroSequence";
import { Navbar } from "./components/Navbar";
import { SakugaDivider } from "./components/SakugaDivider";
import { SakugaVfxOverlay } from "./components/SakugaVfxOverlay";
import { ScrollSpine } from "./components/ScrollSpine";
import { SignatureCarousel3D } from "./components/SignatureCarousel3D";
import { FrameVaultGallery } from "./components/FrameVaultGallery";

export function KageraLanding() {
  const [inviteOpen, setInviteOpen] = useState(false);
  const [introOpen, setIntroOpen] = useState(true);
  const [heroRevealKey, setHeroRevealKey] = useState(0);

  const handleIntroComplete = useCallback(() => {
    setIntroOpen(false);
    setHeroRevealKey((k) => k + 1);
  }, []);

  const handleReplayIntro = useCallback(() => {
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "instant" as ScrollBehavior });
    }
    setIntroOpen(true);
  }, []);

  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, {
    stiffness: 200,
    damping: 32,
    restDelta: 0.001,
  });

  return (
    <div className="relative min-h-screen bg-[#EFECE4] text-[#0B0B0D]">
      {/* Global Hand-Inked Sakuga Click/Strike Impact Canvas */}
      <SakugaVfxOverlay />

      {/* Full-Screen Grunge-Brutalism x Sakuga Opening Sequence */}
      <KageraIntroSequence open={introOpen} onComplete={handleIntroComplete} />

      {/* Razor Vermilion Scroll Progress Edge */}
      <motion.div
        aria-hidden="true"
        style={{ scaleX }}
        className="fixed inset-x-0 top-0 z-[70] h-[3px] origin-left bg-[#D91B24]"
      />

      {/* Right-Edge Architectural Katana Scroll Spine */}
      <ScrollSpine />

      <Navbar onOpenInvite={() => setInviteOpen(true)} />

      <main>
        {/* CHAPTER 00: Bone Paper + Diagonal Crimson Z-Slash Hero */}
        <HeroActivate
          revealKey={heroRevealKey}
          onOpenInvite={() => setInviteOpen(true)}
          onReplayIntro={handleReplayIntro}
        />

        {/* NON-STATIC DIVIDER 01: Scroll-Scrubbed Crimson Slash + Manga Smoke Trail */}
        <SakugaDivider
          variant="crimson-slash"
          topBg="bone"
          bottomBg="ink"
          label="// RIFT.01 · 斬撃境界"
        />

        {/* CHAPTER 01: Abyssal Sumi-Obsidian Collector Code */}
        <IdentityManifesto onOpenInvite={() => setInviteOpen(true)} />

        {/* NON-STATIC DIVIDER 02: Hand-Inked Prismatic Sakuga Dimensional Lance */}
        <SakugaDivider
          variant="dimensional-lance"
          topBg="ink"
          bottomBg="bone"
          label="// RIFT.02 · 空間槍"
        />

        {/* CHAPTER 02: Bone Paper Live 3-Card Drop Arena */}
        <CollectorShowcase />

        {/* NON-STATIC DIVIDER 03: Twin Opposed Ink-Star Impact & Smoke Shockwave */}
        <SakugaDivider
          variant="impact-burst"
          topBg="bone"
          bottomBg="ink"
          label="// IMPACT.03 · 衝波断裂"
        />

        {/* CHAPTER 02.5: True GPU 3D Perspective Collector Carousel + 1080p60 Promo Lightbox */}
        <SignatureCarousel3D />

        {/* NON-STATIC DIVIDER 03A: Transition into Complete Frame Vault Archive */}
        <SakugaDivider
          variant="crimson-slash"
          topBg="ink"
          bottomBg="ink"
          label="// RIFT.03A · 額縁書庫"
        />

        {/* CHAPTER 02.8: Complete Interactive Frame Vault (All 66 Common -> 1/1 Sovereign Frames) */}
        <FrameVaultGallery />

        {/* NON-STATIC DIVIDER 03B: Crimson Slash Transition into Arsenal Theater */}
        <SakugaDivider
          variant="dimensional-lance"
          topBg="ink"
          bottomBg="ink"
          label="// RIFT.03B · 立体回転"
        />

        {/* CHAPTER 03: Abyssal Sumi-Obsidian Collector Arsenal Theater */}
        <ArsenalChapters />

        {/* NON-STATIC DIVIDER 04: Speeding Prismatic Tear -> Billowing Ink Smoke Horizon */}
        <SakugaDivider
          variant="smoke-horizon"
          topBg="ink"
          bottomBg="bone"
          label="// RIFT.04 · 墨煙地平"
        />

        {/* CHAPTER 04: Bone Paper Japanese Print Specimen Command Atlas */}
        <CommandAtlas />

        {/* NON-STATIC DIVIDER 05: Closing Sakuga Dimensional Lance into Final Summon */}
        <SakugaDivider
          variant="dimensional-lance"
          topBg="bone"
          bottomBg="ink"
          label="// RIFT.05 · 最終召喚"
        />
      </main>

      {/* CHAPTER 05: Abyssal Sumi-Obsidian Closing Finale */}
      <ClosingFinale onOpenInvite={() => setInviteOpen(true)} />

      <InviteModal open={inviteOpen} onClose={() => setInviteOpen(false)} />
    </div>
  );
}

export default KageraLanding;
