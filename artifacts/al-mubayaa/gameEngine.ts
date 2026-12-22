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
export type BoxLossHistory = Record<PlayerId, BoxId[]>;

export const PLAYER_ORDER: PlayerId[] = ['A', 'B', 'C'];

export const PLAYER_BOXES: Record<PlayerId, readonly BoxId[]> = {
  A: ['A1', 'A2', 'A3'],
  B: ['B1', 'B2', 'B3'],
  C: ['C1', 'C2', 'C3'],
};

export type MoveAction = {
  box: BoxId;
  seeds: number;
  warehouseSeeds?: number;
  warehousePlayer?: PlayerId;
};

export type MoveSimulation = {
  actions: MoveAction[];
  board: Board;
  warehouses: Warehouses;
  result: 'captured' | 'pending' | 'invalid';
  pendingBox: BoxId | null;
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
    };
  }

  const board = { ...startingBoard };
  const warehouses = { ...startingWarehouses };
  const actions: MoveAction[] = [];

  const seedsInHand = board[selectedBox];
  board[selectedBox] = 0;
  actions.push({ box: selectedBox, seeds: -seedsInHand });

  let lastBox = selectedBox;
  for (let seed = 0; seed < seedsInHand; seed += 1) {
    lastBox = nextBox(lastBox);
    board[lastBox] += 1;
    actions.push({ box: lastBox, seeds: 1 });
  }

  const captured = resolveCapture(board, lastBox);
  if (captured) {
    for (const item of captured) {
      board[item.box] = 0;
      warehouses[player] += item.seeds;
      actions.push({
        box: item.box,
        seeds: -item.seeds,
        warehouseSeeds: item.seeds,
      });
    }

    return {
      actions,
      board,
      warehouses,
      result: 'captured',
      pendingBox: null,
    };
  }

  return { actions, board, warehouses, result: 'pending', pendingBox: lastBox };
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
    };
  }

  const board = { ...startingBoard };
  const warehouses = { ...startingWarehouses };
  const purchased = new Set(purchasedBoxes);
  const actions: MoveAction[] = [];
  const seedsInHand = board[selectedBox];
  board[selectedBox] = 0;
  actions.push({ box: selectedBox, seeds: -seedsInHand });

  let lastBox = selectedBox;
  for (let seed = 0; seed < seedsInHand; seed += 1) {
    lastBox = nextBox(lastBox);

    if (purchased.has(lastBox)) {
      const owner = owners[lastBox];
      warehouses[owner] += 1;
      actions.push({
        box: lastBox,
        seeds: 0,
        warehouseSeeds: 1,
        warehousePlayer: owner,
      });
      continue;
    }

    board[lastBox] += 1;
    actions.push({ box: lastBox, seeds: 1 });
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
    };
  }

  const captured = resolveCapture(board, lastBox);
  if (captured) {
    for (const item of captured) {
      board[item.box] = 0;
      warehouses[player] += item.seeds;
      actions.push({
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
    };
  }

  return { actions, board, warehouses, result: 'pending', pendingBox: lastBox };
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
