import test from 'node:test';
import assert from 'node:assert/strict';
import { handle, view, authenticate } from '../server.js';
import { minimumBidCount, validBid } from '../public/rules.js';
const room = () => ({
  code: '123456',
  status: 'playing',
  turn: 'a',
  host: 'a',
  wildOnes: true,
  round: 1,
  bid: null,
  log: [],
  players: [
    { id: 'a', token: 'secret-a', name: 'A', dice: [2, 3] },
    { id: 'b', token: 'secret-b', name: 'B', dice: [1, 4] },
  ],
});
test('Any active player can activate the single shared special round', () => {
  const r = room();
  handle(r, 'b', 'special', {});
  assert.equal(r.specialRound, true);
  assert.equal(view(r, 'a').specialRemaining, 0);
  assert.throws(() => handle(r, 'a', 'special', {}));
  r.status = 'reveal';
  handle(r, 'a', 'next', {});
  assert.equal(r.specialRound, false);
  assert.throws(() => handle(r, 'a', 'special', {}));
});
test('Special round cannot be activated after a bid or by eliminated player', () => {
  const r = room();
  r.players[1].dice = [];
  assert.throws(() => handle(r, 'b', 'special', {}));
  handle(r, 'a', 'bid', { count: 1, face: 2 });
  assert.throws(() => handle(r, 'a', 'special', {}));
});
test('Special round counts ones separately', () => {
  const r = room();
  handle(r, 'a', 'special', {});
  handle(r, 'a', 'bid', { count: 2, face: 2 });
  handle(r, 'b', 'challenge', {});
  assert.equal(r.reveal.actual, 1);
  assert.equal(r.reveal.loser, 'A');
});
test('Ordinary bids cannot decrease faces; ones retain conversion rules', () => {
  const p = { count: 3, face: 4 };
  assert.equal(validBid(p, 4, 2, true, 10), false);
  assert.equal(validBid(p, 4, 4, true, 10), true);
  assert.equal(validBid(p, 3, 5, true, 10), true);
  assert.equal(validBid(p, 2, 1, true, 10), true);
  assert.equal(validBid({ count: 2, face: 1 }, 4, 2, true, 10), false);
  assert.equal(validBid({ count: 2, face: 1 }, 5, 2, true, 10), true);
});
test('Available faces and minimum counts after example bids', () => {
  const counts = (previous, wildOnes = true) =>
    [1, 2, 3, 4, 5, 6].map((face) =>
      minimumBidCount(previous, face, wildOnes, 10),
    );

  assert.deepEqual(counts({ count: 2, face: 2 }), [1, 3, 2, 2, 2, 2]);
  assert.deepEqual(counts({ count: 3, face: 4 }), [2, null, null, 4, 3, 3]);
  assert.deepEqual(counts({ count: 1, face: 6 }), [1, null, null, null, null, 2]);
  assert.deepEqual(counts({ count: 3, face: 4 }, false), [
    null,
    null,
    null,
    4,
    3,
    3,
  ]);
});
test('Public state does not expose tokens or opponent hands', () => {
  const r = room();
  const state = view(r, 'a');
  assert.ok(!JSON.stringify(state).includes('secret'));
  assert.equal(state.players[1].dice, undefined);
  assert.deepEqual(state.hand, [2, 3]);
  assert.equal(authenticate(r, 'a', 'secret-a'), true);
  assert.equal(authenticate(r, 'a', 'secret-b'), false);
  assert.equal(authenticate(r, 'a', undefined), false);
});
