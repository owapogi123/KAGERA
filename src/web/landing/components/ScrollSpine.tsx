import { motion, useScroll, useSpring, useTransform } from "framer-motion";
import { useEffect, useState } from "react";

const CHAPTER_MARKERS = [
  { id: "top", code: "00", label: "ORIGIN", theme: "bone" },
  { id: "identity", code: "01", label: "IDENTITY", theme: "ink" },
  { id: "collection", code: "02", label: "DROP ARENA", theme: "bone" },
  { id: "frames", code: "03", label: "FRAMES", theme: "ink" },
  { id: "arsenal", code: "04", label: "ARSENAL", theme: "ink" },
  { id: "commands", code: "05", label: "ATLAS", theme: "bone" },
  { id: "summon", code: "06", label: "SUMMON", theme: "ink" },
] as const;

/**
 * Right-edge architectural katana scroll spine — tracks active chapter
 * and moves a razor vermilion indicator cleanly with spring physics.
 */
export function ScrollSpine() {
  const [activeId, setActiveId] = useState<string>("top");
  const { scrollYProgress } = useScroll();
  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 200,
    damping: 32,
  });
  const indicatorTop = useTransform(smoothProgress, [0, 1], ["0%", "100%"]);

  useEffect(() => {
    const els = CHAPTER_MARKERS.map((m) => document.getElementById(m.id)).filter(
      Boolean
    ) as HTMLElement[];
    if (els.length === 0) return;

    const obs = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible[0]?.target.id) {
          setActiveId(visible[0].target.id);
        }
      },
      { rootMargin: "-30% 0px -45% 0px", threshold: [0.1, 0.35, 0.6] }
    );

    els.forEach((el) => obs.observe(el));
    return () => obs.disconnect();
  }, []);

  const currentMarker =
    CHAPTER_MARKERS.find((m) => m.id === activeId) ?? CHAPTER_MARKERS[0];
  const isDarkBg = currentMarker.theme === "ink";

  return (
    <aside
      aria-label="Section scroll progress"
      className="pointer-events-none fixed top-1/2 right-3.5 z-40 hidden -translate-y-1/2 flex-col items-end gap-3 2xl:flex"
    >
      <div
        className={`pointer-events-auto flex flex-col items-end gap-2.5 border-r-[1.5px] pr-2.5 transition-colors duration-300 ${
          isDarkBg ? "border-[#EFECE4]/25" : "border-[#0B0B0D]/25"
        }`}
      >
        {/* Sliding Crimson Blade Marker */}
        <div className="relative flex flex-col items-end gap-3 py-1">
          <motion.span
            aria-hidden="true"
            style={{ top: indicatorTop }}
            className="pointer-events-none absolute -right-[13px] h-5 w-[4px] -translate-y-1/2 bg-[#D91B24]"
          />

          {CHAPTER_MARKERS.map((m) => {
            const active = m.id === activeId;
            return (
              <a
                key={m.id}
                href={`#${m.id}`}
                aria-label={`${m.code} ${m.label}`}
                className={`group relative flex items-center gap-2 font-mono text-[9px] font-bold tracking-[0.22em] uppercase transition-colors ${
                  active
                    ? "text-[#D91B24]"
                    : isDarkBg
                      ? "text-[#EFECE4]/45 hover:text-[#EFECE4]"
                      : "text-[#0B0B0D]/45 hover:text-[#0B0B0D]"
                }`}
              >
                <span
                  className={`pointer-events-none absolute right-6 whitespace-nowrap border px-2 py-0.5 opacity-0 transition-opacity duration-150 group-hover:opacity-100 ${
                    isDarkBg
                      ? "border-[#EFECE4]/25 bg-[#0B0B0D] text-[#EFECE4]"
                      : "border-[#0B0B0D] bg-[#EFECE4] text-[#0B0B0D]"
                  }`}
                >
                  {m.label}
                </span>
                <span>{m.code}</span>
              </a>
            );
          })}
        </div>
      </div>
    </aside>
  );
}
