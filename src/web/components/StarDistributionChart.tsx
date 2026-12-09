import * as d3 from "d3";
import { BarChart3, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { OwnedCard, StarTier } from "../engine/gacha";
import { computeStarDistribution } from "../engine/starDistribution";

interface StarDistributionChartProps {
  cards: readonly OwnedCard[];
  selectedStarTier?: StarTier | null;
  onSelectStarTier?: (stars: StarTier | null) => void;
}

const DEFAULT_CHART_WIDTH = 960;
const CHART_HEIGHT = 196;
const MARGIN = { top: 24, right: 16, bottom: 40, left: 32 };
const MAX_BAR_WIDTH = 88;

export function StarDistributionChart({
  cards,
  selectedStarTier = null,
  onSelectStarTier,
}: StarDistributionChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const onSelectRef = useRef(onSelectStarTier);
  onSelectRef.current = onSelectStarTier;

  const [chartWidth, setChartWidth] = useState<number>(DEFAULT_CHART_WIDTH);
  const [hoveredStar, setHoveredStar] = useState<StarTier | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateWidth = () => {
      const measured = Math.round(el.getBoundingClientRect().width);
      if (measured >= 280) {
        setChartWidth(measured);
      }
    };

    updateWidth();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => updateWidth());
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const summary = useMemo(() => computeStarDistribution(cards), [cards]);
  const hoveredBucket =
    hoveredStar !== null
      ? summary.buckets.find((b) => b.stars === hoveredStar) ?? null
      : null;

  // Build D3 SVG structure only when underlying card distribution or container width changes
  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;

    const svg = d3.select(svgEl);
    svg.selectAll("*").remove();

    const innerWidth = Math.max(200, chartWidth - MARGIN.left - MARGIN.right);
    const innerHeight = CHART_HEIGHT - MARGIN.top - MARGIN.bottom;

    const root = svg
      .append("g")
      .attr("transform", `translate(${MARGIN.left},${MARGIN.top})`);

    const xScale = d3
      .scaleBand<string>()
      .domain(summary.buckets.map((b) => b.label))
      .range([0, innerWidth])
      .padding(0.28);

    const barWidth = Math.min(xScale.bandwidth(), MAX_BAR_WIDTH);
    const barOffset = (xScale.bandwidth() - barWidth) / 2;

    const yMax = Math.max(1, summary.maxCount);
    const yScale = d3
      .scaleLinear()
      .domain([0, yMax])
      .nice()
      .range([innerHeight, 0]);

    const yTickCount = Math.min(4, Math.max(1, yMax));
    const yTicks = yScale
      .ticks(yTickCount)
      .filter((t) => Number.isInteger(t) && t >= 0);

    // Subtle horizontal gridlines
    root
      .append("g")
      .attr("class", "grid-lines")
      .selectAll("line")
      .data(yTicks)
      .join("line")
      .attr("x1", 0)
      .attr("x2", innerWidth)
      .attr("y1", (d) => yScale(d))
      .attr("y2", (d) => yScale(d))
      .attr("stroke", "#1D2333")
      .attr("stroke-dasharray", (d) => (d === 0 ? "none" : "3,3"))
      .attr("stroke-width", 1);

    // Left Y-axis (integer card counts)
    const yAxis = d3
      .axisLeft(yScale)
      .tickValues(yTicks)
      .tickFormat((d) => String(d))
      .tickSize(0)
      .tickPadding(10);

    const yAxisGroup = root.append("g").call(yAxis);
    yAxisGroup.select(".domain").remove();
    yAxisGroup
      .selectAll("text")
      .attr("fill", "#7E889E")
      .attr("font-size", "11px")
      .attr("font-family", "ui-monospace, SFMono-Regular, Menlo, monospace");

    // Bottom X-axis (1★ .. 5★)
    const xAxis = d3.axisBottom(xScale).tickSize(0).tickPadding(10);
    const xAxisGroup = root
      .append("g")
      .attr("transform", `translate(0,${innerHeight})`)
      .call(xAxis);
    xAxisGroup.select(".domain").attr("stroke", "#252C3F");
    xAxisGroup
      .selectAll("text")
      .attr("fill", "#C8D1E3")
      .attr("font-size", "12px")
      .attr("font-weight", "600");

    // Tier sub-labels below star labels
    root
      .append("g")
      .attr("transform", `translate(0,${innerHeight + 31})`)
      .selectAll("text")
      .data(summary.buckets)
      .join("text")
      .attr("x", (d) => (xScale(d.label) ?? 0) + xScale.bandwidth() / 2)
      .attr("text-anchor", "middle")
      .attr("fill", "#6E788E")
      .attr("font-size", "10px")
      .text((d) => d.tierName);

    // Bars
    const barGroups = root
      .selectAll("g.star-bar")
      .data(summary.buckets)
      .join("g")
      .attr("class", "star-bar")
      .attr("data-star-tier", (d) => String(d.stars))
      .style("cursor", onSelectRef.current ? "pointer" : "default")
      .on("mouseenter", (_event, d) => {
        setHoveredStar(d.stars);
      })
      .on("mouseleave", () => {
        setHoveredStar(null);
      })
      .on("click", (_event, d) => {
        onSelectRef.current?.(d.stars);
      });

    // Background track for every star tier so empty tiers remain legible
    barGroups
      .append("rect")
      .attr("class", "star-bar-track")
      .attr("x", (d) => (xScale(d.label) ?? 0) + barOffset)
      .attr("y", 0)
      .attr("width", barWidth)
      .attr("height", innerHeight)
      .attr("rx", 6)
      .attr("fill", "#151924")
      .attr("stroke", "transparent")
      .attr("stroke-width", 1.5)
      .attr("opacity", 0.55);

    // Filled value bar
    barGroups
      .append("rect")
      .attr("class", "star-bar-fill")
      .attr("x", (d) => (xScale(d.label) ?? 0) + barOffset)
      .attr("y", (d) => (d.count > 0 ? yScale(d.count) : innerHeight))
      .attr("width", barWidth)
      .attr("height", (d) =>
        d.count > 0 ? Math.max(4, innerHeight - yScale(d.count)) : 0
      )
      .attr("rx", 6)
      .attr("fill", (d) => d.accentHex)
      .attr("opacity", 0.9);

    // Direct numeric count label above each bar
    barGroups
      .append("text")
      .attr("x", (d) => (xScale(d.label) ?? 0) + xScale.bandwidth() / 2)
      .attr("y", (d) => (d.count > 0 ? yScale(d.count) - 7 : innerHeight - 7))
      .attr("text-anchor", "middle")
      .attr("fill", (d) => (d.count > 0 ? "#F5F7FB" : "#555E72"))
      .attr("font-size", "11px")
      .attr("font-weight", "700")
      .attr("font-family", "ui-monospace, SFMono-Regular, Menlo, monospace")
      .text((d) => String(d.count));
  }, [summary, chartWidth]);

  // Lightweight visual highlight update on hover/selection without rebuilding SVG DOM
  useEffect(() => {
    const svgEl = svgRef.current;
    if (!svgEl) return;

    const svg = d3.select(svgEl);

    svg
      .selectAll<SVGRectElement, (typeof summary.buckets)[number]>("rect.star-bar-fill")
      .attr("opacity", (d) => {
        if (hoveredStar !== null) {
          return hoveredStar === d.stars ? 1 : 0.4;
        }
        if (selectedStarTier !== null) {
          return selectedStarTier === d.stars ? 1 : 0.35;
        }
        return 0.9;
      });

    svg
      .selectAll<SVGRectElement, (typeof summary.buckets)[number]>("rect.star-bar-track")
      .attr("stroke", (d) => {
        if (selectedStarTier === d.stars) return d.accentHex;
        if (hoveredStar === d.stars) return "#364059";
        return "transparent";
      })
      .attr("opacity", (d) =>
        selectedStarTier === d.stars || hoveredStar === d.stars ? 0.85 : 0.55
      );
  }, [summary, chartWidth, hoveredStar, selectedStarTier]);

  const fiveStarBucket = summary.buckets[4];

  return (
    <section
      aria-labelledby="star-dist-heading"
      data-testid="star-distribution-chart"
      className="rounded-xl border border-[#1E2330] bg-[#11141C] p-4"
    >
      <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#282F42] bg-[#161B28] text-[#F5D378]">
            <BarChart3 className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <h2
              id="star-dist-heading"
              className="text-sm font-semibold text-[#F5F7FB]"
            >
              Star Quality Distribution
            </h2>
            <p
              data-testid="star-distribution-readout"
              className="text-xs text-[#8F99AC] tabular-nums"
            >
              {hoveredBucket ? (
                <>
                  <span className="font-semibold text-[#F5F7FB]">
                    {hoveredBucket.label} {hoveredBucket.tierName}:
                  </span>{" "}
                  {hoveredBucket.count}{" "}
                  {hoveredBucket.count === 1 ? "card" : "cards"} (
                  {hoveredBucket.percentage}%)
                  {hoveredBucket.stars === 5 && hoveredBucket.naturalMintCount > 0
                    ? ` · ${hoveredBucket.naturalMintCount} Natural Mint`
                    : ""}
                </>
              ) : summary.totalCards === 0 ? (
                "Pull and claim cards to populate your 1★–5★ distribution"
              ) : (
                <>
                  Avg{" "}
                  <span className="font-mono font-semibold text-[#F5D378]">
                    {summary.averageStars.toFixed(2)}★
                  </span>{" "}
                  across {summary.totalCards}{" "}
                  {summary.totalCards === 1 ? "card" : "cards"}
                  {fiveStarBucket.count > 0
                    ? ` · ${fiveStarBucket.count} Mint (${fiveStarBucket.naturalMintCount} Natural)`
                    : ""}
                </>
              )}
            </p>
          </div>
        </div>

        <div
          role="group"
          aria-label="Filter collection by star tier"
          className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] tabular-nums"
        >
          {summary.buckets.map((b) => {
            const isSelected = selectedStarTier === b.stars;
            return (
              <button
                key={b.stars}
                type="button"
                onClick={() => onSelectStarTier?.(b.stars)}
                onMouseEnter={() => setHoveredStar(b.stars)}
                onMouseLeave={() => setHoveredStar(null)}
                aria-pressed={isSelected}
                aria-label={`Filter by ${b.label} ${b.tierName} (${b.count})`}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 transition-colors cursor-pointer ${
                  isSelected
                    ? "border-[#E04F5F] bg-[#261620] text-[#F5F7FB]"
                    : "border-[#1E2434] bg-[#0D1018] text-[#8F99AC] hover:border-[#343E57] hover:text-[#F5F7FB]"
                }`}
              >
                <span>{b.label}</span>
                <strong
                  className={
                    b.count > 0 || isSelected ? "text-[#F5F7FB]" : "text-[#555E72]"
                  }
                >
                  {b.count}
                </strong>
              </button>
            );
          })}

          {selectedStarTier !== null && onSelectStarTier && (
            <button
              type="button"
              onClick={() => onSelectStarTier(null)}
              aria-label="Clear star tier filter"
              className="inline-flex items-center gap-1 rounded-md border border-[#2B3245] bg-[#161B28] px-2 py-1 text-[#CFD6E3] hover:text-white cursor-pointer"
            >
              <X className="h-3 w-3" aria-hidden="true" />
              <span>Clear</span>
            </button>
          )}
        </div>
      </div>

      <div ref={containerRef} className="w-full overflow-hidden">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${chartWidth} ${CHART_HEIGHT}`}
          role="img"
          aria-label={`Bar chart showing card star distribution across ${summary.totalCards} cards: ${summary.buckets.map((b) => `${b.label} ${b.count}`).join(", ")}`}
          className="h-[196px] w-full"
        />
      </div>
    </section>
  );
}
