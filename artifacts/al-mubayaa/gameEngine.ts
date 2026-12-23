export const BOX_ORDER = [
  'A3',
  'B1',
  'B2',
  'B3',
  'C3',
  'C2',
  'C1',
  'A1',
  'A2',
] as const;

export type BoxId = (typeof BOX_ORDER)[number];
export type PlayerId = 'A' | 'B' | 'C';
export type Board = Record<BoxId, number>;
export type Warehouses = Record<PlayerId, number>;
export type BoxOwners = Record<BoxId, PlayerId>;

export type LostBoxEntry = {
  box: BoxId;
  lostInRound: number;
  acquisition: 'paid' | 'free-split';
};

export type BoxLossHistory = Record<PlayerId, LostBoxEntry[]>;

export type AuctionItem = {
  box: BoxId;
  mode: 'paid' | 'free-split';
  originalOwner: PlayerId;
  reAuctionFromRound?: number;
};

export const PLAYER_ORDER: PlayerId[] = ['A', 'B', 'C'];

export const PLAYER_BOXES: Record<PlayerId, readonly BoxId[]> = {
  A: ['A1', 'A2', 'A3'],
  B: ['B1', 'B2', 'B3'],
  C: ['C1', 'C2', 'C3'],
};

export type MoveAction = {
  kind: 'pickup' | 'drop' | 'capture';
  box: BoxId;
  seeds: number;
  warehouseSeeds?: number;
  warehousePlayer?: PlayerId;
  isFinalDrop?: boolean;
};

export type MoveSimulation = {
  actions: MoveAction[];
  board: Board;
  warehouses: Warehouses;
  result: 'captured' | 'pending' | 'invalid';
  pendingBox: BoxId | null;
  lastBox: BoxId | null;
  capturedCounts: number[];
};

export function createInitialBoard(): Board {
  return Object.fromEntries(BOX_ORDER.map((box) => [box, 10])) as Board;
}

export function createEmptyBoard(): Board {
  return Object.fromEntries(BOX_ORDER.map((box) => [box, 0])) as Board;
}

export function createEmptyWarehouses(): Warehouses {
  return { A: 0, B: 0, C: 0 };
}

export function createInitialBoxOwners(): BoxOwners {
  return Object.fromEntries(
    BOX_ORDER.map((box) => [box, box[0] as PlayerId]),
  ) as BoxOwners;
}

export function createEmptyBoxLossHistory(): BoxLossHistory {
  return { A: [], B: [], C: [] };
}

export function getRoundStarter(roundNumber: number): PlayerId {
  const index =
    (Math.max(1, Math.floor(roundNumber)) - 1) % PLAYER_ORDER.length;
  return PLAYER_ORDER[index];
}

export function firstPlayerWithSeeds(
  board: Board,
  startingPlayer: PlayerId,
  owners: BoxOwners,
): PlayerId | null {
  const startIndex = PLAYER_ORDER.indexOf(startingPlayer);
  for (let offset = 0; offset < PLAYER_ORDER.length; offset += 1) {
    const candidate = PLAYER_ORDER[(startIndex + offset) % PLAYER_ORDER.length];
    if (BOX_ORDER.some((box) => owners[box] === candidate && board[box] > 0)) {
      return candidate;
    }
  }
  return null;
}

export function addEliminationBeads(
  startingWarehouses: Warehouses,
  eliminatedPlayers: readonly PlayerId[],
): Warehouses {
  const warehouses = { ...startingWarehouses };
  for (const eliminated of eliminatedPlayers) {
    for (const other of PLAYER_ORDER) {
      if (other === eliminated) continue;
      warehouses[other] -= 1;
      warehouses[eliminated] += 1;
    }
  }
  return warehouses;
}

export function findWinner(warehouses: Warehouses): PlayerId | null {
  return (
    PLAYER_ORDER.find(
      (player) =>
        warehouses[player] >= 90 &&
        PLAYER_ORDER.filter((other) => other !== player).every(
          (other) => warehouses[other] <= 0,
        ),
    ) ?? null
  );
}

/**
 * Returns the boxes that a player is allowed to fill next during round setup.
 *
 * Rules:
 * 1. The player must fill their currently-owned empty boxes first.
 * 2. Once all currently-owned boxes are filled, if they have lost boxes, they
 *    must reclaim from the earliest round in which they lost a box.
 * 3. If two boxes were lost together in the same earliest round, both are
 *    returned so the player can choose which one to reclaim.
 */
export function getFillableBoxesForPlayer(
  player: PlayerId,
  board: Board,
  boxOwners: BoxOwners,
  purchasedBoxes: readonly BoxId[],
  boxLossHistory: BoxLossHistory,
  playersWithoutBoxesAtRoundStart: readonly PlayerId[],
): BoxId[] {
  const homeBoxes = PLAYER_BOXES[player];
  const currentEmptyBoxes = homeBoxes.filter(
    (box) =>
      boxOwners[box] === player &&
      board[box] === 0 &&
      !purchasedBoxes.includes(box),
  );

  if (currentEmptyBoxes.length > 0) {
    return currentEmptyBoxes;
  }

  const filledHomeBoxes = homeBoxes.filter(
    (box) => boxOwners[box] === player && board[box] > 0,
  ).length;

  if (
    playersWithoutBoxesAtRoundStart.includes(player) &&
    filledHomeBoxes > 0
  ) {
    return [];
  }

  const reclaimableEntries = boxLossHistory[player].filter(
    (entry) =>
      homeBoxes.includes(entry.box) &&
      boxOwners[entry.box] !== player &&
      board[entry.box] === 0,
  );

  if (reclaimableEntries.length === 0) {
    return [];
  }

  const earliestRound = Math.min(
    ...reclaimableEntries.map((entry) => entry.lostInRound),
  );

  return reclaimableEntries
    .filter((entry) => entry.lostInRound === earliestRound)
    .map((entry) => entry.box);
}

/**
 * Computes the list of auction / free-split items at the end of round setup.
 *
 * Rules:
 * 1. Newly empty boxes owned by their original player:
 *    - If an owner has exactly 2 newly empty boxes, both are split equally
 *      between the other two players with no payment ('free-split').
 *    - Otherwise, each newly empty box goes to paid auction ('paid').
 * 2. Previously 'free-split' boxes:
 *    - If one of a pair was reclaimed in setup, leaving a single 'free-split'
 *      box from that round, that remaining box must now be auctioned ('paid')
 *      since neither opponent paid for it originally.
 */
export function computeAuctionItems(
  board: Board,
  boxOwners: BoxOwners,
  purchasedBoxes: readonly BoxId[],
  boxLossHistory: BoxLossHistory,
): AuctionItem[] {
  const items: AuctionItem[] = [];

  for (const owner of PLAYER_ORDER) {
    const newlyEmpty = PLAYER_BOXES[owner].filter(
      (box) =>
        board[box] === 0 &&
        boxOwners[box] === owner &&
        !purchasedBoxes.includes(box),
    );

    if (newlyEmpty.length === 2) {
      for (const box of newlyEmpty) {
        items.push({
          box,
          mode: 'free-split',
          originalOwner: owner,
        });
      }
    } else {
      for (const box of newlyEmpty) {
        items.push({
          box,
          mode: 'paid',
          originalOwner: owner,
        });
      }
    }

    // Check for orphaned free-split boxes whose sibling was reclaimed.
    const freeSplitsByRound = new Map<number, LostBoxEntry[]>();
    for (const entry of boxLossHistory[owner]) {
      if (
        entry.acquisition === 'free-split' &&
        boxOwners[entry.box] !== owner &&
        board[entry.box] === 0
      ) {
        const list = freeSplitsByRound.get(entry.lostInRound) ?? [];
        list.push(entry);
        freeSplitsByRound.set(entry.lostInRound, list);
      }
    }

    for (const [lostRound, entries] of freeSplitsByRound.entries()) {
      if (entries.length === 1) {
        items.push({
          box: entries[0].box,
          mode: 'paid',
          originalOwner: owner,
          reAuctionFromRound: lostRound,
        });
      }
    }
  }

  return items;
}

function isCapturableEven(count: number): boolean {
  return count >= 2 && count <= 10 && count % 2 === 0;
}

function previousBox(box: BoxId): BoxId {
  const index = BOX_ORDER.indexOf(box);
  return BOX_ORDER[(index - 1 + BOX_ORDER.length) % BOX_ORDER.length];
}

function nextBox(box: BoxId): BoxId {
  const index = BOX_ORDER.indexOf(box);
  return BOX_ORDER[(index + 1) % BOX_ORDER.length];
}

function resolveCapture(
  board: Board,
  lastBox: BoxId,
): Array<{ box: BoxId; seeds: number }> | null {
  const lastCount = board[lastBox];

  if (lastCount === 1) {
    return [{ box: lastBox, seeds: 1 }];
  }

  if (!isCapturableEven(lastCount)) return null;

  const captured: Array<{ box: BoxId; seeds: number }> = [];
  let box = lastBox;

  while (isCapturableEven(board[box])) {
    captured.push({ box, seeds: board[box] });
    box = previousBox(box);
  }

  return captured;
}

export function simulateMove(
  startingBoard: Board,
  startingWarehouses: Warehouses,
  selectedBox: BoxId,
  player: PlayerId,
): MoveSimulation {
  if (startingBoard[selectedBox] <= 0) {
    return {
      actions: [],
      board: { ...startingBoard },
      warehouses: { ...startingWarehouses },
      result: 'invalid',
      pendingBox: null,
      lastBox: null,
      capturedCounts: [],
    };
  }

  const board = { ...startingBoard };
  const warehouses = { ...startingWarehouses };
  const actions: MoveAction[] = [];

  const seedsInHand = board[selectedBox];
  board[selectedBox] = 0;
  actions.push({ kind: 'pickup', box: selectedBox, seeds: -seedsInHand });

  let lastBox = selectedBox;
  for (let seed = 0; seed < seedsInHand; seed += 1) {
    lastBox = nextBox(lastBox);
    board[lastBox] += 1;
    actions.push({
      kind: 'drop',
      box: lastBox,
      seeds: 1,
      isFinalDrop: seed === seedsInHand - 1,
    });
  }

  const captured = resolveCapture(board, lastBox);
  if (captured) {
    for (const item of captured) {
      board[item.box] = 0;
      warehouses[player] += item.seeds;
      actions.push({
        kind: 'capture',
        box: item.box,
        seeds: -item.seeds,
        warehouseSeeds: item.seeds,
        warehousePlayer: player,
      });
    }

    return {
      actions,
      board,
      warehouses,
      result: 'captured',
      pendingBox: null,
      lastBox,
      capturedCounts: captured.map((item) => item.seeds),
    };
  }

  return {
    actions,
    board,
    warehouses,
    result: 'pending',
    pendingBox: lastBox,
    lastBox,
    capturedCounts: [],
  };
}

export function simulateRoundTwoMove(
  startingBoard: Board,
  startingWarehouses: Warehouses,
  selectedBox: BoxId,
  player: PlayerId,
  owners: BoxOwners,
  purchasedBoxes: readonly BoxId[],
): MoveSimulation {
  if (startingBoard[selectedBox] <= 0) {
    return {
      actions: [],
      board: { ...startingBoard },
      warehouses: { ...startingWarehouses },
      result: 'invalid',
      pendingBox: null,
      lastBox: null,
      capturedCounts: [],
    };
  }

  const board = { ...startingBoard };
  const warehouses = { ...startingWarehouses };
  const purchased = new Set(purchasedBoxes);
  const actions: MoveAction[] = [];
  const seedsInHand = board[selectedBox];
  board[selectedBox] = 0;
  actions.push({ kind: 'pickup', box: selectedBox, seeds: -seedsInHand });

  let lastBox = selectedBox;
  for (let seed = 0; seed < seedsInHand; seed += 1) {
    lastBox = nextBox(lastBox);
    const isFinalDrop = seed === seedsInHand - 1;

    if (purchased.has(lastBox)) {
      const owner = owners[lastBox];
      warehouses[owner] += 1;
      actions.push({
        kind: 'drop',
        box: lastBox,
        seeds: 0,
        warehouseSeeds: 1,
        warehousePlayer: owner,
        isFinalDrop,
      });
      continue;
    }

    board[lastBox] += 1;
    actions.push({ kind: 'drop', box: lastBox, seeds: 1, isFinalDrop });
  }

  // A seed sent directly from the purchased box to its owner's warehouse
  // ends the move without leaving a board count to capture or redistribute.
  if (purchased.has(lastBox)) {
    return {
      actions,
      board,
      warehouses,
      result: 'captured',
      pendingBox: null,
      lastBox,
      capturedCounts: [],
    };
  }

  const captured = resolveCapture(board, lastBox);
  if (captured) {
    for (const item of captured) {
      board[item.box] = 0;
      warehouses[player] += item.seeds;
      actions.push({
        kind: 'capture',
        box: item.box,
        seeds: -item.seeds,
        warehouseSeeds: item.seeds,
        warehousePlayer: player,
      });
    }

    return {
      actions,
      board,
      warehouses,
      result: 'captured',
      pendingBox: null,
      lastBox,
      capturedCounts: captured.map((item) => item.seeds),
    };
  }

  return {
    actions,
    board,
    warehouses,
    result: 'pending',
    pendingBox: lastBox,
    lastBox,
    capturedCounts: [],
  };
}

export function nextPlayerWithSeeds(
  board: Board,
  currentPlayer: PlayerId,
  owners: BoxOwners = createInitialBoxOwners(),
): PlayerId | null {
  const currentIndex = PLAYER_ORDER.indexOf(currentPlayer);

  for (let offset = 1; offset <= PLAYER_ORDER.length; offset += 1) {
    const candidate =
      PLAYER_ORDER[(currentIndex + offset) % PLAYER_ORDER.length];
    if (BOX_ORDER.some((box) => owners[box] === candidate && board[box] > 0)) {
      return candidate;
    }
  }

  return null;
}
