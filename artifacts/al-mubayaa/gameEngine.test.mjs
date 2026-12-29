import assert from 'node:assert/strict';
import test from 'node:test';
import {
  completeFreeSplit,
  completePaidPurchase,
  computeAuctionItems,
  createEmptyBoard,
  createEmptyBoxLossHistory,
  createInitialBoxOwners,
  getFillableBoxesForPlayer,
  reclaimBoxDuringSetup,
  simulateFullTurn,
} from './gameEngine.ts';

test('previews the full chained turn and its final harvest', () => {
  const board = createEmptyBoard();
  board.A3 = 10;
  board.B1 = 3;
  board.C2 = 1;
  board.C1 = 2;
  const startingBoard = { ...board };
  const startingWarehouses = { A: 0, B: 0, C: 0 };

  const result = simulateFullTurn(
    board,
    startingWarehouses,
    'A3',
    'A',
    'round1',
  );

  assert.equal(result.isComplete, true);
  assert.equal(result.result, 'captured');
  assert.deepEqual(result.capturedCounts, [4]);
  assert.equal(result.warehouses.A, 4);
  assert.equal(result.board.B1, 0);
  assert.deepEqual(board, startingBoard);
  assert.deepEqual(startingWarehouses, { A: 0, B: 0, C: 0 });
});

test('reclaims boxes in the order they were first lost', () => {
  const board = createEmptyBoard();
  board.A1 = 10;
  const owners = createInitialBoxOwners();
  owners.A2 = 'B';
  owners.A3 = 'C';
  const history = createEmptyBoxLossHistory();
  history.A = [
    { box: 'A2', lostInRound: 2, acquisition: 'paid' },
    { box: 'A3', lostInRound: 1, acquisition: 'paid' },
  ];

  assert.deepEqual(
    getFillableBoxesForPlayer('A', board, owners, [], history, []),
    ['A3'],
  );
});

test('reclaims a free-split box and auctions its remaining sibling', () => {
  const board = createEmptyBoard();
  board.A1 = 10;
  for (const box of ['B1', 'B2', 'B3', 'C1', 'C2', 'C3']) {
    board[box] = 10;
  }
  const owners = createInitialBoxOwners();
  owners.A2 = 'B';
  owners.A3 = 'C';
  const history = createEmptyBoxLossHistory();
  history.A = [
    { box: 'A2', lostInRound: 2, acquisition: 'free-split' },
    { box: 'A3', lostInRound: 2, acquisition: 'free-split' },
  ];
  const warehouses = { A: 10, B: 0, C: 0 };

  assert.deepEqual(
    getFillableBoxesForPlayer(
      'A',
      board,
      owners,
      ['A2', 'A3'],
      history,
      [],
    ),
    ['A2', 'A3'],
  );

  const reclaimed = reclaimBoxDuringSetup(
    {
      board,
      boxOwners: owners,
      warehouses,
      purchasedBoxes: ['A2', 'A3'],
      boxLossHistory: history,
    },
    'A2',
    'A',
  );

  assert.equal(reclaimed.board.A2, 10);
  assert.equal(reclaimed.boxOwners.A2, 'A');
  assert.equal(reclaimed.warehouses.A, 0);
  assert.deepEqual(reclaimed.purchasedBoxes, ['A3']);
  assert.deepEqual(reclaimed.boxLossHistory.A, [
    { box: 'A3', lostInRound: 2, acquisition: 'free-split' },
  ]);

  assert.deepEqual(
    computeAuctionItems(
      reclaimed.board,
      reclaimed.boxOwners,
      reclaimed.purchasedBoxes,
      reclaimed.boxLossHistory,
    ),
    [
      {
        box: 'A3',
        mode: 'paid',
        originalOwner: 'A',
        reAuctionFromRound: 2,
      },
    ],
  );
});

test('free split assigns both boxes without moving warehouse beads', () => {
  const item = {
    box: 'A2',
    mode: 'free-split',
    originalOwner: 'A',
  };
  const sibling = {
    box: 'A3',
    mode: 'free-split',
    originalOwner: 'A',
  };
  const startingWarehouses = { A: 12, B: 7, C: 4 };
  const result = completeFreeSplit(
    {
      boxOwners: createInitialBoxOwners(),
      warehouses: startingWarehouses,
      purchasedBoxes: [],
      boxLossHistory: createEmptyBoxLossHistory(),
      auctionItems: [item, sibling],
    },
    item,
    'B',
    3,
  );

  assert.ok(result);
  assert.equal(result.boxOwners.A2, 'B');
  assert.equal(result.boxOwners.A3, 'C');
  assert.deepEqual(result.warehouses, startingWarehouses);
  assert.deepEqual(result.purchasedBoxes, ['A2', 'A3']);
  assert.deepEqual(result.boxLossHistory.A, [
    { box: 'A2', lostInRound: 3, acquisition: 'free-split' },
    { box: 'A3', lostInRound: 3, acquisition: 'free-split' },
  ]);
  assert.deepEqual(result.auctionItems, []);
});

test('paid purchase transfers ownership and the agreed beads', () => {
  const item = {
    box: 'A2',
    mode: 'paid',
    originalOwner: 'A',
  };
  const result = completePaidPurchase(
    {
      boxOwners: createInitialBoxOwners(),
      warehouses: { A: 2, B: 20, C: 3 },
      purchasedBoxes: [],
      boxLossHistory: createEmptyBoxLossHistory(),
      auctionItems: [item],
    },
    item,
    'B',
    7,
    4,
  );

  assert.ok(result);
  assert.equal(result.boxOwners.A2, 'B');
  assert.deepEqual(result.warehouses, { A: 2, B: 13, C: 10 });
  assert.deepEqual(result.purchasedBoxes, ['A2']);
  assert.deepEqual(result.boxLossHistory.A, [
    { box: 'A2', lostInRound: 4, acquisition: 'paid' },
  ]);
  assert.deepEqual(result.auctionItems, []);
});

