export type DateTileKind =
  | "empty"
  | "start"
  | "cafe"
  | "park"
  | "shrine"
  | "gift"
  | "flower"
  | "tea"
  | "rain";

export type DateDirection = "up" | "down" | "left" | "right";

export interface DateTile {
  x: number;
  y: number;
  kind: DateTileKind;
  visited: boolean;
}

export interface DateBoardState {
  cardCode: string;
  size: number;
  tiles: DateTile[];
  playerX: number;
  playerY: number;
  stepsLeft: number;
  maxSteps: number;
  affectionEarned: number;
  events: string[];
  startedAt: number;
  updatedAt: number;
}

export const DATE_BOARD_SIZE = 5;
export const DATE_INITIAL_STEPS = 8;
export const DATE_COOLDOWN_MS = 2 * 60 * 60 * 1000; // 2 hours between visits
export const BOND_REQUIRED_AFFECTION = 100;
export const MAX_AFFECTION_EFFORT_BONUS = 35;

export interface DateTileInfo {
  kind: DateTileKind;
  label: string;
  shortCode: string;
  affectionDelta: number;
  stepDelta: number;
  description: string;
  accentHex: string;
}

export const DATE_TILE_INFO: Record<DateTileKind, DateTileInfo> = {
  empty: {
    kind: "empty",
    label: "Walkway",
    shortCode: ".",
    affectionDelta: 1,
    stepDelta: 0,
    description: "A quiet stroll together (+1 Affection).",
    accentHex: "#64748B",
  },
  start: {
    kind: "start",
    label: "Station",
    shortCode: "S",
    affectionDelta: 0,
    stepDelta: 0,
    description: "Starting meeting spot.",
    accentHex: "#94A3B8",
  },
  cafe: {
    kind: "cafe",
    label: "Cafe",
    shortCode: "C",
    affectionDelta: 6,
    stepDelta: 0,
    description: "Shared coffee and pastries (+6 Affection).",
    accentHex: "#E8C568",
  },
  park: {
    kind: "park",
    label: "Park",
    shortCode: "P",
    affectionDelta: 4,
    stepDelta: 0,
    description: "Walk under the trees (+4 Affection).",
    accentHex: "#7CE0A6",
  },
  shrine: {
    kind: "shrine",
    label: "Shrine",
    shortCode: "H",
    affectionDelta: 9,
    stepDelta: 0,
    description: "Quiet lantern shrine visit (+9 Affection).",
    accentHex: "#E04F5F",
  },
  gift: {
    kind: "gift",
    label: "Boutique",
    shortCode: "G",
    affectionDelta: 8,
    stepDelta: 0,
    description: "Picked out a keepsake gift (+8 Affection).",
    accentHex: "#C084FC",
  },
  flower: {
    kind: "flower",
    label: "Florist",
    shortCode: "F",
    affectionDelta: 5,
    stepDelta: 0,
    description: "Fresh bouquet stop (+5 Affection).",
    accentHex: "#F0A1C8",
  },
  tea: {
    kind: "tea",
    label: "Tea House",
    shortCode: "T",
    affectionDelta: 3,
    stepDelta: 2,
    description: "Rested with warm matcha (+3 Affection, +2 Steps).",
    accentHex: "#62C8F5",
  },
  rain: {
    kind: "rain",
    label: "Downpour",
    shortCode: "R",
    affectionDelta: -2,
    stepDelta: -1,
    description: "Sudden rainstorm (-2 Affection, -1 extra Step).",
    accentHex: "#475569",
  },
};

export function generateDateBoard(
  cardCode: string,
  now: number = Date.now(),
  randomFn: () => number = Math.random
): DateBoardState {
  const size = DATE_BOARD_SIZE;
  const startX = 2;
  const startY = 2;

  const tiles: DateTile[] = [];
  const candidates: { x: number; y: number }[] = [];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const isStart = x === startX && y === startY;
      tiles.push({
        x,
        y,
        kind: isStart ? "start" : "empty",
        visited: isStart,
      });
      if (!isStart) {
        candidates.push({ x, y });
      }
    }
  }

  // Deterministic Fisher-Yates shuffle using provided randomFn
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(Math.max(0, Math.min(0.999999, randomFn())) * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }

  // Place curated spots on the 5x5 grid
  const placements: DateTileKind[] = [
    "shrine",
    "gift",
    "cafe",
    "cafe",
    "flower",
    "flower",
    "park",
    "park",
    "tea",
    "tea",
    "rain",
    "rain",
  ];

  for (let i = 0; i < placements.length && i < candidates.length; i++) {
    const pos = candidates[i];
    const idx = pos.y * size + pos.x;
    tiles[idx].kind = placements[i];
  }

  return {
    cardCode,
    size,
    tiles,
    playerX: startX,
    playerY: startY,
    stepsLeft: DATE_INITIAL_STEPS,
    maxSteps: DATE_INITIAL_STEPS,
    affectionEarned: 0,
    events: ["Met at the Station. Choose a direction to explore."],
    startedAt: now,
    updatedAt: now,
  };
}

export interface DateMoveOutcome {
  board: DateBoardState;
  moved: boolean;
  finished: boolean;
  tileVisited: DateTileKind | null;
  affectionDelta: number;
  message: string;
}

export function applyDateMove(
  board: DateBoardState,
  direction: DateDirection,
  now: number = Date.now()
): DateMoveOutcome {
  if (board.stepsLeft <= 0) {
    return {
      board,
      moved: false,
      finished: true,
      tileVisited: null,
      affectionDelta: 0,
      message: "No steps remaining on this visit.",
    };
  }

  const dx = direction === "left" ? -1 : direction === "right" ? 1 : 0;
  const dy = direction === "up" ? -1 : direction === "down" ? 1 : 0;
  const nx = board.playerX + dx;
  const ny = board.playerY + dy;

  if (nx < 0 || nx >= board.size || ny < 0 || ny >= board.size) {
    return {
      board,
      moved: false,
      finished: false,
      tileVisited: null,
      affectionDelta: 0,
      message: "Cannot move outside the district map.",
    };
  }

  const nextTiles = board.tiles.map((t) => ({ ...t }));
  const targetIdx = ny * board.size + nx;
  const target = nextTiles[targetIdx];

  let affectionDelta = 0;
  let stepDelta = 0;
  let message = "";

  if (target.visited) {
    affectionDelta = 0;
    message = `Passed through ${DATE_TILE_INFO[target.kind].label} again (+0 Affection).`;
  } else {
    target.visited = true;
    const info = DATE_TILE_INFO[target.kind];
    affectionDelta = info.affectionDelta;
    stepDelta = info.stepDelta;
    message = `${info.label}: ${info.description}`;
  }

  const nextSteps = Math.max(0, board.stepsLeft - 1 + stepDelta);
  const nextAffection = Math.max(0, board.affectionEarned + affectionDelta);
  const nextEvents = [...board.events, message].slice(-6);

  const nextBoard: DateBoardState = {
    ...board,
    tiles: nextTiles,
    playerX: nx,
    playerY: ny,
    stepsLeft: nextSteps,
    affectionEarned: nextAffection,
    events: nextEvents,
    updatedAt: now,
  };

  return {
    board: nextBoard,
    moved: true,
    finished: nextSteps <= 0,
    tileVisited: target.kind,
    affectionDelta,
    message,
  };
}

export function computeAffectionEffortBonus(affection: number, isBonded: boolean): number {
  const safeAff = Math.max(0, Math.floor(affection || 0));
  const rawBonus = Math.min(25, Math.floor(safeAff / 4));
  const bondBonus = isBonded ? 10 : 0;
  return Math.min(MAX_AFFECTION_EFFORT_BONUS, rawBonus + bondBonus);
}

export function renderDateBoardAscii(board: DateBoardState): string {
  const rows: string[] = [];
  for (let y = 0; y < board.size; y++) {
    const cells: string[] = [];
    for (let x = 0; x < board.size; x++) {
      if (x === board.playerX && y === board.playerY) {
        cells.push("[@]");
      } else {
        const tile = board.tiles[y * board.size + x];
        if (tile.visited) {
          cells.push(" x ");
        } else {
          cells.push(` ${DATE_TILE_INFO[tile.kind].shortCode} `);
        }
      }
    }
    rows.push(cells.join(""));
  }
  return rows.join("\n");
}
