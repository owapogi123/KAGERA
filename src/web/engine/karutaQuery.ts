import { getCharacterById } from "../data/characters";
import { computeCardStats } from "./cardStats";
import { type OwnedCard, getCardGrabTimestamp, getWishlistCount } from "./gacha";

export type KarutaOrderField =
  | "date"
  | "print"
  | "effort"
  | "wish"
  | "quality"
  | "affection"
  | "series"
  | "character";

export interface NumericPredicate {
  op: "<" | "<=" | ">" | ">=" | "=";
  value: number;
}

export interface KarutaCollectionQuery {
  raw: string;
  orderBy: KarutaOrderField;
  orderDir: "asc" | "desc";
  characterTerms: string[];
  seriesTerms: string[];
  tagFilter: string | null; // "__none__" for t:none, "__any__" for t:any, or exact tag
  freeTextTerms: string[];
  printPredicates: NumericPredicate[];
  starPredicates: NumericPredicate[];
  effortPredicates: NumericPredicate[];
  wishPredicates: NumericPredicate[];
  affectionPredicates: NumericPredicate[];
  framed: boolean | null;
  dyed: boolean | null;
  aliased: boolean | null;
  bonded: boolean | null;
  locked: boolean | null;
  mintOnly: boolean;
  naturalMintOnly: boolean;
}

const DEFAULT_ORDER_DIR: Record<KarutaOrderField, "asc" | "desc"> = {
  date: "desc",
  print: "asc",
  effort: "desc",
  wish: "desc",
  quality: "desc",
  affection: "desc",
  series: "asc",
  character: "asc",
};

function tokenizeQuery(input: string): string[] {
  const tokens: string[] = [];
  const regex = /"([^"]+)"|'([^']+)'|(\S+)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(input)) !== null) {
    const token = (match[1] ?? match[2] ?? match[3] ?? "").trim();
    if (token) tokens.push(token);
  }
  return tokens;
}

function parseNumericComparison(
  rawOp: string,
  rawVal: string
): NumericPredicate | null {
  const value = Number(rawVal);
  if (!Number.isFinite(value)) return null;
  if (rawOp === "<" || rawOp === "<=" || rawOp === ">" || rawOp === ">=" || rawOp === "=") {
    return { op: rawOp, value };
  }
  return null;
}

function matchesNumericPredicates(
  actual: number,
  predicates: readonly NumericPredicate[]
): boolean {
  for (const pred of predicates) {
    if (pred.op === "<" && !(actual < pred.value)) return false;
    if (pred.op === "<=" && !(actual <= pred.value)) return false;
    if (pred.op === ">" && !(actual > pred.value)) return false;
    if (pred.op === ">=" && !(actual >= pred.value)) return false;
    if (pred.op === "=" && !(actual === pred.value)) return false;
  }
  return true;
}

function parseBoolToken(val: string): boolean | null {
  const v = val.toLowerCase();
  if (v === "true" || v === "yes" || v === "1" || v === "on") return true;
  if (v === "false" || v === "no" || v === "0" || v === "off" || v === "none") return false;
  return null;
}

/**
 * Parses veteran Karuta-style collection query tokens:
 *   o:p / o:print, o:e / o:effort, o:w / o:wish, o:q / o:stars, o:d / o:date, o:a / o:affection
 *   -o:p or o:-p (reverse order)
 *   c:<character>, s:<series>, t:<tag|none|any>
 *   p<10, p<=99, p>50, q=5, q>=4, e>=120, w>0, a>=100
 *   framed:true|false, dyed:true|false, aliased:true|false, bonded:true|false
 *   locked / unlocked / mint / nm
 */
export function parseKarutaCollectionQuery(rawInput: string): KarutaCollectionQuery {
  const raw = rawInput.trim();
  const query: KarutaCollectionQuery = {
    raw,
    orderBy: "date",
    orderDir: "desc",
    characterTerms: [],
    seriesTerms: [],
    tagFilter: null,
    freeTextTerms: [],
    printPredicates: [],
    starPredicates: [],
    effortPredicates: [],
    wishPredicates: [],
    affectionPredicates: [],
    framed: null,
    dyed: null,
    aliased: null,
    bonded: null,
    locked: null,
    mintOnly: false,
    naturalMintOnly: false,
  };

  if (!raw) return query;

  const tokens = tokenizeQuery(raw);
  for (const token of tokens) {
    const lower = token.toLowerCase();

    // Order tokens: o:p, o:print, o:e, o:effort, o:w, o:wish, o:q, o:d, o:a, -o:p, o:-p
    const orderMatch = /^(-)?(?:o|order):(-)?([a-z]+)$/.exec(lower);
    if (orderMatch) {
      const reversed = Boolean(orderMatch[1] || orderMatch[2]);
      const key = orderMatch[3];
      let field: KarutaOrderField | null = null;
      if (key === "p" || key === "print") field = "print";
      else if (key === "e" || key === "eff" || key === "effort") field = "effort";
      else if (key === "w" || key === "wl" || key === "wish" || key === "wishlist") field = "wish";
      else if (key === "q" || key === "qual" || key === "quality" || key === "s" || key === "stars")
        field = "quality";
      else if (key === "d" || key === "date" || key === "new") field = "date";
      else if (key === "a" || key === "aff" || key === "affection") field = "affection";
      else if (key === "ser" || key === "series") field = "series";
      else if (key === "c" || key === "char" || key === "character" || key === "name")
        field = "character";

      if (field) {
        query.orderBy = field;
        const baseDir = DEFAULT_ORDER_DIR[field];
        query.orderDir = reversed ? (baseDir === "asc" ? "desc" : "asc") : baseDir;
        continue;
      }
    }

    // Character / Series / Tag key:value tokens
    const kvMatch = /^([a-z]+):(.+)$/.exec(lower);
    if (kvMatch) {
      const key = kvMatch[1];
      const val = kvMatch[2].trim();
      if (key === "c" || key === "char" || key === "character") {
        query.characterTerms.push(val);
        continue;
      }
      if (key === "s" || key === "series") {
        query.seriesTerms.push(val);
        continue;
      }
      if (key === "t" || key === "tag") {
        if (val === "none" || val === "untagged") query.tagFilter = "__none__";
        else if (val === "any" || val === "tagged") query.tagFilter = "__any__";
        else query.tagFilter = val;
        continue;
      }
      if (key === "f" || key === "frame" || key === "framed") {
        const b = parseBoolToken(val);
        if (b !== null) {
          query.framed = b;
          continue;
        }
      }
      if (key === "dye" || key === "dyed") {
        const b = parseBoolToken(val);
        if (b !== null) {
          query.dyed = b;
          continue;
        }
      }
      if (key === "alias" || key === "aliased") {
        const b = parseBoolToken(val);
        if (b !== null) {
          query.aliased = b;
          continue;
        }
      }
      if (key === "bond" || key === "bonded" || key === "koibito") {
        const b = parseBoolToken(val);
        if (b !== null) {
          query.bonded = b;
          continue;
        }
      }
      if (key === "lock" || key === "locked") {
        const b = parseBoolToken(val);
        if (b !== null) {
          query.locked = b;
          continue;
        }
      }
      if (key === "p" || key === "print") {
        const pred = parseNumericComparison("=", val);
        if (pred) {
          query.printPredicates.push(pred);
          continue;
        }
      }
      if (key === "q" || key === "stars" || key === "quality") {
        const pred = parseNumericComparison("=", val);
        if (pred) {
          query.starPredicates.push(pred);
          continue;
        }
      }
      if (key === "e" || key === "effort") {
        const pred = parseNumericComparison(">=", val);
        if (pred) {
          query.effortPredicates.push(pred);
          continue;
        }
      }
      if (key === "w" || key === "wish" || key === "wl") {
        const pred = parseNumericComparison(">=", val);
        if (pred) {
          query.wishPredicates.push(pred);
          continue;
        }
      }
      if (key === "a" || key === "aff" || key === "affection") {
        const pred = parseNumericComparison(">=", val);
        if (pred) {
          query.affectionPredicates.push(pred);
          continue;
        }
      }
    }

    // Numeric comparison shorthands: p<10, p<=99, q=5, e>=120, w>0, a>=50
    const cmpMatch = /^(p|print|q|stars|quality|e|effort|w|wish|wl|a|aff|affection)(<=|>=|<|>|=)(\d+)$/.exec(
      lower
    );
    if (cmpMatch) {
      const field = cmpMatch[1];
      const pred = parseNumericComparison(cmpMatch[2], cmpMatch[3]);
      if (pred) {
        if (field === "p" || field === "print") query.printPredicates.push(pred);
        else if (field === "q" || field === "stars" || field === "quality")
          query.starPredicates.push(pred);
        else if (field === "e" || field === "effort") query.effortPredicates.push(pred);
        else if (field === "w" || field === "wish" || field === "wl")
          query.wishPredicates.push(pred);
        else if (field === "a" || field === "aff" || field === "affection")
          query.affectionPredicates.push(pred);
        continue;
      }
    }

    // Standalone flags
    if (lower === "locked" || lower === "lock") {
      query.locked = true;
      continue;
    }
    if (lower === "unlocked" || lower === "unlock") {
      query.locked = false;
      continue;
    }
    if (lower === "framed") {
      query.framed = true;
      continue;
    }
    if (lower === "unframed") {
      query.framed = false;
      continue;
    }
    if (lower === "dyed") {
      query.dyed = true;
      continue;
    }
    if (lower === "aliased") {
      query.aliased = true;
      continue;
    }
    if (lower === "bonded" || lower === "koibito") {
      query.bonded = true;
      continue;
    }
    if (lower === "mint" || lower === "5s" || lower === "5*") {
      query.mintOnly = true;
      continue;
    }
    if (lower === "nm" || lower === "natural") {
      query.naturalMintOnly = true;
      continue;
    }
    if (lower === "asc") {
      query.orderDir = "asc";
      continue;
    }
    if (lower === "desc") {
      query.orderDir = "desc";
      continue;
    }

    // Otherwise treat as free text match (character name, alias, series, code, or tag)
    query.freeTextTerms.push(lower);
  }

  return query;
}

export function applyKarutaCollectionQuery(
  cards: readonly OwnedCard[],
  query: KarutaCollectionQuery,
  wishlistCounts?: Readonly<Record<string, number>>
): OwnedCard[] {
  const statsCache = new Map<string, number>();
  const getEffort = (card: OwnedCard): number => {
    const cached = statsCache.get(card.code);
    if (cached !== undefined) return cached;
    const eff = computeCardStats(card).effort;
    statsCache.set(card.code, eff);
    return eff;
  };

  const filtered = cards.filter((card) => {
    const ch = getCharacterById(card.characterId);
    const nameLower = ch.name.toLowerCase();
    const aliasLower = (card.alias ?? "").toLowerCase();
    const seriesLower = ch.series.toLowerCase();
    const tagLower = (card.tag ?? "").trim().toLowerCase();
    const codeLower = card.code.toLowerCase();

    for (const term of query.characterTerms) {
      if (!nameLower.includes(term) && !aliasLower.includes(term)) return false;
    }
    for (const term of query.seriesTerms) {
      if (!seriesLower.includes(term)) return false;
    }
    if (query.tagFilter === "__none__") {
      if (tagLower.length > 0) return false;
    } else if (query.tagFilter === "__any__") {
      if (tagLower.length === 0) return false;
    } else if (query.tagFilter !== null) {
      if (tagLower !== query.tagFilter) return false;
    }

    for (const term of query.freeTextTerms) {
      if (
        !nameLower.includes(term) &&
        !aliasLower.includes(term) &&
        !seriesLower.includes(term) &&
        !codeLower.includes(term) &&
        !tagLower.includes(term)
      ) {
        return false;
      }
    }

    if (query.printPredicates.length > 0 && !matchesNumericPredicates(card.printNumber, query.printPredicates)) {
      return false;
    }
    if (query.starPredicates.length > 0 && !matchesNumericPredicates(card.stars, query.starPredicates)) {
      return false;
    }
    if (query.effortPredicates.length > 0 && !matchesNumericPredicates(getEffort(card), query.effortPredicates)) {
      return false;
    }
    if (
      query.wishPredicates.length > 0 &&
      !matchesNumericPredicates(getWishlistCount(card.characterId, wishlistCounts), query.wishPredicates)
    ) {
      return false;
    }
    if (
      query.affectionPredicates.length > 0 &&
      !matchesNumericPredicates(card.affection ?? 0, query.affectionPredicates)
    ) {
      return false;
    }

    if (query.framed !== null) {
      const hasFrame = Boolean(card.frameInstanceId || card.cosmetics.frame !== "common_silver");
      if (hasFrame !== query.framed) return false;
    }
    if (query.dyed !== null) {
      const hasDye = Boolean(card.dyeInstanceId || card.dyeHex);
      if (hasDye !== query.dyed) return false;
    }
    if (query.aliased !== null) {
      const hasAlias = Boolean(card.alias && card.alias.trim().length > 0);
      if (hasAlias !== query.aliased) return false;
    }
    if (query.bonded !== null) {
      if (Boolean(card.isBonded) !== query.bonded) return false;
    }
    if (query.locked !== null) {
      if (Boolean(card.isLocked) !== query.locked) return false;
    }
    if (query.mintOnly && card.stars !== 5) return false;
    if (query.naturalMintOnly && !(card.stars === 5 && card.isNaturalMint)) return false;

    return true;
  });

  const dir = query.orderDir === "asc" ? 1 : -1;
  return [...filtered].sort((a, b) => {
    let cmp = 0;
    switch (query.orderBy) {
      case "print":
        cmp = a.printNumber - b.printNumber;
        break;
      case "effort":
        cmp = getEffort(a) - getEffort(b);
        break;
      case "wish":
        cmp =
          getWishlistCount(a.characterId, wishlistCounts) -
          getWishlistCount(b.characterId, wishlistCounts);
        break;
      case "quality":
        cmp = a.stars - b.stars || Number(a.isNaturalMint) - Number(b.isNaturalMint);
        break;
      case "affection":
        cmp = (a.affection ?? 0) - (b.affection ?? 0);
        break;
      case "series": {
        const chA = getCharacterById(a.characterId);
        const chB = getCharacterById(b.characterId);
        cmp = chA.series.localeCompare(chB.series) || chA.name.localeCompare(chB.name);
        break;
      }
      case "character": {
        const chA = getCharacterById(a.characterId);
        const chB = getCharacterById(b.characterId);
        cmp = chA.name.localeCompare(chB.name);
        break;
      }
      case "date":
      default:
        cmp = getCardGrabTimestamp(a) - getCardGrabTimestamp(b);
        break;
    }
    if (cmp !== 0) return cmp * dir;
    return a.printNumber - b.printNumber || a.code.localeCompare(b.code);
  });
}

export function describeKarutaOrder(query: KarutaCollectionQuery): string {
  const labels: Record<KarutaOrderField, string> = {
    date: "Date",
    print: "Print",
    effort: "Effort",
    wish: "Wishlist",
    quality: "Quality",
    affection: "Affection",
    series: "Series",
    character: "Character",
  };
  return `${labels[query.orderBy]} (${query.orderDir === "asc" ? "Low-High" : "High-Low"})`;
}
