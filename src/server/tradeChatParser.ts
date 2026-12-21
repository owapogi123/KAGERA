import { type ItemSlug } from "../web/engine/economy";

export type TradeChatAction =
  | { kind: "add_card"; code: string }
  | { kind: "remove_card"; code: string }
  | { kind: "set_item"; slug: ItemSlug; quantity: number }
  | { kind: "delta_item"; slug: ItemSlug; delta: number };

export interface ParsedTradeChatResult {
  matched: boolean;
  actions: TradeChatAction[];
  errors: string[];
}

export interface TradeChatParseContext {
  ownedCardCodes: ReadonlySet<string>;
  offeredCardCodes: ReadonlySet<string>;
}

/**
 * Exact alias map for inventory items when paired with a quantity (e.g. "250g", "3 tickets", "2 pass").
 */
const ITEM_ALIASES: Readonly<Record<string, ItemSlug>> = {
  // Currencies
  g: "gold",
  gold: "gold",
  coin: "gold",
  coins: "gold",
  t: "tickets",
  ticket: "tickets",
  tickets: "tickets",
  "drop ticket": "tickets",
  "drop tickets": "tickets",
  gem: "gems",
  gems: "gems",

  // Materials
  ink: "ink_essence",
  essence: "ink_essence",
  "ink essence": "ink_essence",
  ink_essence: "ink_essence",

  dust1: "dust_1",
  dust_1: "dust_1",
  "1* dust": "dust_1",
  "1★ dust": "dust_1",
  "1 star dust": "dust_1",
  "1star dust": "dust_1",
  "1s dust": "dust_1",

  dust2: "dust_2",
  dust_2: "dust_2",
  "2* dust": "dust_2",
  "2★ dust": "dust_2",
  "2 star dust": "dust_2",
  "2star dust": "dust_2",
  "2s dust": "dust_2",

  dust3: "dust_3",
  dust_3: "dust_3",
  "3* dust": "dust_3",
  "3★ dust": "dust_3",
  "3 star dust": "dust_3",
  "3star dust": "dust_3",
  "3s dust": "dust_3",

  dust4: "dust_4",
  dust_4: "dust_4",
  "4* dust": "dust_4",
  "4★ dust": "dust_4",
  "4 star dust": "dust_4",
  "4star dust": "dust_4",
  "4s dust": "dust_4",

  dust5: "dust_5",
  dust_5: "dust_5",
  "5* dust": "dust_5",
  "5★ dust": "dust_5",
  "5 star dust": "dust_5",
  "5star dust": "dust_5",
  "5s dust": "dust_5",

  // Consumables
  glass_star_entity: "glass_star_entity",
  "glass star entity": "glass_star_entity",
  "glass star entities": "glass_star_entity",
  "glass star": "glass_star_entity",
  "glass stars": "glass_star_entity",
  glassstar: "glass_star_entity",
  gse: "glass_star_entity",

  morph_vial_standard: "morph_vial_standard",
  "standard morph vial": "morph_vial_standard",
  "standard morph vials": "morph_vial_standard",
  "std morph vial": "morph_vial_standard",
  "std morph vials": "morph_vial_standard",
  "std vial": "morph_vial_standard",
  "std vials": "morph_vial_standard",
  "standard vial": "morph_vial_standard",
  "standard vials": "morph_vial_standard",
  "morph vial": "morph_vial_standard",
  "morph vials": "morph_vial_standard",

  morph_vial_mystic: "morph_vial_mystic",
  "mystic morph vial": "morph_vial_mystic",
  "mystic morph vials": "morph_vial_mystic",
  "mystic vial": "morph_vial_mystic",
  "mystic vials": "morph_vial_mystic",

  mystic_dye: "mystic_dye",
  mysticdye: "mystic_dye",
  "mystic dye": "mystic_dye",
  "mystic dyes": "mystic_dye",
  dye: "mystic_dye",
  dyes: "mystic_dye",
  mdye: "mystic_dye",

  aura_scroll: "aura_scroll",
  "aura scroll": "aura_scroll",
  "aura scrolls": "aura_scroll",
  scroll: "aura_scroll",
  scrolls: "aura_scroll",

  swap_orb: "swap_orb",
  "swap orb": "swap_orb",
  "swap orbs": "swap_orb",
  orb: "swap_orb",
  orbs: "swap_orb",

  // Boosters
  drop_pass: "drop_pass",
  "drop pass": "drop_pass",
  "drop passes": "drop_pass",
  pass: "drop_pass",
  passes: "drop_pass",

  wishlist_charm: "wishlist_charm",
  "wishlist charm": "wishlist_charm",
  "wishlist charms": "wishlist_charm",
  charm: "wishlist_charm",
  charms: "wishlist_charm",
};

/**
 * Unambiguous item names that can safely default to quantity 1 even when typed bare without a number
 * (e.g. "drop pass", "swap orb", "aura scroll", "mystic vial", "4* dust").
 * Single everyday English words like "pass", "orb", "gold", "scroll", "charm" require a number or
 * explicit remove prefix so normal conversation never triggers false offers.
 */
const UNAMBIGUOUS_BARE_ITEM_ALIASES = new Set<string>([
  "ink_essence",
  "ink essence",
  "dust1",
  "dust_1",
  "1* dust",
  "1★ dust",
  "1 star dust",
  "1star dust",
  "dust2",
  "dust_2",
  "2* dust",
  "2★ dust",
  "2 star dust",
  "2star dust",
  "dust3",
  "dust_3",
  "3* dust",
  "3★ dust",
  "3 star dust",
  "3star dust",
  "dust4",
  "dust_4",
  "4* dust",
  "4★ dust",
  "4 star dust",
  "4star dust",
  "dust5",
  "dust_5",
  "5* dust",
  "5★ dust",
  "5 star dust",
  "5star dust",
  "morph_vial_standard",
  "standard morph vial",
  "standard morph vials",
  "std morph vial",
  "std vial",
  "standard vial",
  "morph vial",
  "morph_vial_mystic",
  "mystic morph vial",
  "mystic morph vials",
  "mystic vial",
  "mystic_dye",
  "mystic dye",
  "mystic dyes",
  "mysticdye",
  "dye",
  "dyes",
  "aura_scroll",
  "aura scroll",
  "swap_orb",
  "swap orb",
  "drop_pass",
  "drop pass",
  "wishlist_charm",
  "wishlist charm",
]);

function normalizeItemKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

export function resolveTradeItemSlug(rawName: string): ItemSlug | null {
  const key = normalizeItemKey(rawName);
  return ITEM_ALIASES[key] ?? null;
}

function stripCodeBrackets(raw: string): string {
  return raw.trim().replace(/^\[+/, "").replace(/\]+$/, "").trim();
}

function findCodeInSet(set: ReadonlySet<string>, candidate: string): string | null {
  const lowered = candidate.toLowerCase();
  for (const code of set) {
    if (code.toLowerCase() === lowered) return code;
  }
  return null;
}

function parseSingleSegment(
  rawSegment: string,
  ctx: TradeChatParseContext
): { actions: TradeChatAction[]; error?: string } | null {
  const seg = rawSegment.trim();
  if (!seg) return null;

  // 1. Explicit "remove <target>" / "rm <target>"
  const removePrefix = /^(?:remove|rm)\s+(.+)$/i.exec(seg);
  if (removePrefix) {
    const rest = removePrefix[1].trim();
    const cleanedCode = stripCodeBrackets(rest);
    const offeredCode = findCodeInSet(ctx.offeredCardCodes, cleanedCode);
    if (offeredCode) {
      return { actions: [{ kind: "remove_card", code: offeredCode }] };
    }
    const slug = resolveTradeItemSlug(rest);
    if (slug) {
      return { actions: [{ kind: "set_item", slug, quantity: 0 }] };
    }
    return {
      actions: [],
      error: `\`${rest}\` is not in your current trade offer.`,
    };
  }

  // 2. Explicit "add <target>"
  const addPrefix = /^add\s+(.+)$/i.exec(seg);
  if (addPrefix) {
    const inner = parseSingleSegment(addPrefix[1].trim(), ctx);
    if (inner && inner.actions.length > 0) {
      return inner;
    }
    return {
      actions: [],
      error: `Could not match card or inventory item \`${addPrefix[1].trim()}\`.`,
    };
  }

  // 3. Leading "-" shorthand: "-xtg2", "-gold", "-100 gold", "-drop pass"
  if (seg.startsWith("-") && seg.length > 1) {
    const rest = seg.slice(1).trim();
    // "-100 gold" / "-100g" -> delta subtract
    const deltaMatch = /^(\d+)\s*([a-z0-9★*_ ]+)$/i.exec(rest);
    if (deltaMatch) {
      const qty = Number(deltaMatch[1]);
      const slug = resolveTradeItemSlug(deltaMatch[2]);
      if (slug && Number.isFinite(qty) && qty > 0) {
        return { actions: [{ kind: "delta_item", slug, delta: -qty }] };
      }
    }
    const cleanedCode = stripCodeBrackets(rest);
    const offeredCode = findCodeInSet(ctx.offeredCardCodes, cleanedCode);
    if (offeredCode) {
      return { actions: [{ kind: "remove_card", code: offeredCode }] };
    }
    const slug = resolveTradeItemSlug(rest);
    if (slug) {
      return { actions: [{ kind: "set_item", slug, quantity: 0 }] };
    }
    return null;
  }

  // 4. Leading "+" shorthand: "+100 gold", "+100g", "+2 drop pass"
  if (seg.startsWith("+") && seg.length > 1) {
    const rest = seg.slice(1).trim();
    const deltaMatch = /^(\d+)\s*([a-z0-9★*_ ]+)$/i.exec(rest);
    if (deltaMatch) {
      const qty = Number(deltaMatch[1]);
      const slug = resolveTradeItemSlug(deltaMatch[2]);
      if (slug && Number.isFinite(qty) && qty > 0) {
        return { actions: [{ kind: "delta_item", slug, delta: qty }] };
      }
    }
    return null;
  }

  // 5. Card code check FIRST (so a card code like "52g", "35t", or "f-y" takes priority over 52 gold / 35 tickets)
  const bareCodeCandidate = stripCodeBrackets(seg);
  if (/^[a-z0-9-]{2,16}$/i.test(bareCodeCandidate)) {
    const owned = findCodeInSet(ctx.ownedCardCodes, bareCodeCandidate);
    if (owned) {
      return { actions: [{ kind: "add_card", code: owned }] };
    }
  }

  // 6. Quantity + item: "250 gold", "250g", "3 tickets", "3t", "2 drop pass", "5 4* dust", "10x ink"
  const qtyItemMatch = /^(\d+)\s*x?\s*([a-z0-9★*_ ]+)$/i.exec(seg);
  if (qtyItemMatch) {
    const qty = Number(qtyItemMatch[1]);
    const itemText = qtyItemMatch[2];
    const slug = resolveTradeItemSlug(itemText);
    if (slug && Number.isFinite(qty) && qty >= 0) {
      return { actions: [{ kind: "set_item", slug, quantity: qty }] };
    }
  }

  // 7. Reversed item + quantity: "gold 250", "tickets 3", "drop pass 2", "4* dust 5"
  const itemQtyMatch = /^([a-z0-9★*_ ]+?)\s+(\d+)$/i.exec(seg);
  if (itemQtyMatch) {
    const itemText = itemQtyMatch[1];
    const qty = Number(itemQtyMatch[2]);
    const slug = resolveTradeItemSlug(itemText);
    if (slug && Number.isFinite(qty) && qty >= 0) {
      return { actions: [{ kind: "set_item", slug, quantity: qty }] };
    }
  }

  // 8. Bare unambiguous inventory item name (defaults to quantity 1, e.g. "drop pass", "swap orb", "4* dust")
  const normBare = normalizeItemKey(seg);
  if (UNAMBIGUOUS_BARE_ITEM_ALIASES.has(normBare)) {
    const slug = ITEM_ALIASES[normBare];
    if (slug) {
      return { actions: [{ kind: "set_item", slug, quantity: 1 }] };
    }
  }

  return null;
}

/**
 * Pure parser for Karuta-style live chat messages inside an active trade channel.
 *
 * Examples:
 * - "xtg2" -> adds owned card xtg2
 * - "xtg2 f97" or "xtg2, f97" -> adds both owned cards
 * - "250 gold, 1 drop pass" -> sets 250 Gold and 1 Drop Pass
 * - "-xtg2" or "remove xtg2" -> removes card xtg2 from offer
 * - "0 gold" or "-gold" -> clears Gold from offer
 * - "hey what do you want?" -> { matched: false, actions: [], errors: [] } (ignored silently)
 */
export function parseTradeChatInput(
  rawMessage: string,
  ctx: TradeChatParseContext
): ParsedTradeChatResult {
  const trimmed = rawMessage.trim();
  if (!trimmed || trimmed.length > 240) {
    return { matched: false, actions: [], errors: [] };
  }

  // Split by comma or newline first
  const primarySegments = trimmed
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  // If single segment with multiple space-separated tokens, check if it parses directly as one item (e.g. "250 gold" or "2 drop pass")
  // Otherwise, check if EVERY space-separated token is a card code (e.g. "xtg2 f97 -3kh")
  if (primarySegments.length === 1) {
    const singleParsed = parseSingleSegment(primarySegments[0], ctx);
    if (singleParsed) {
      return {
        matched: singleParsed.actions.length > 0 || Boolean(singleParsed.error),
        actions: singleParsed.actions,
        errors: singleParsed.error ? [singleParsed.error] : [],
      };
    }

    const spaceTokens = primarySegments[0].split(/\s+/).filter(Boolean);
    if (spaceTokens.length > 1 && spaceTokens.length <= 10) {
      const tokenActions: TradeChatAction[] = [];
      let allMatched = true;
      for (const tok of spaceTokens) {
        const res = parseSingleSegment(tok, ctx);
        if (!res || res.actions.length === 0) {
          allMatched = false;
          break;
        }
        tokenActions.push(...res.actions);
      }
      if (allMatched && tokenActions.length > 0) {
        return { matched: true, actions: tokenActions, errors: [] };
      }
    }

    return { matched: false, actions: [], errors: [] };
  }

  // Multi-segment (comma / newline separated): require at least one matched segment and no random prose
  const actions: TradeChatAction[] = [];
  const errors: string[] = [];
  let unmatchedCount = 0;

  for (const seg of primarySegments) {
    const parsed = parseSingleSegment(seg, ctx);
    if (!parsed) {
      unmatchedCount += 1;
      continue;
    }
    actions.push(...parsed.actions);
    if (parsed.error) errors.push(parsed.error);
  }

  // If more than half of comma-separated pieces are plain prose, treat as normal conversation
  if (actions.length === 0 && errors.length === 0) {
    return { matched: false, actions: [], errors: [] };
  }
  if (unmatchedCount > 0 && actions.length === 0) {
    return { matched: false, actions: [], errors: [] };
  }

  return {
    matched: actions.length > 0 || errors.length > 0,
    actions,
    errors,
  };
}
