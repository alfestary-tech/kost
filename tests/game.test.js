import test from 'node:test';
import assert from 'node:assert/strict';
import {
  handle,
  view,
  authenticate,
  skipDisconnectedTurn,
} from '../server.js';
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
    { id: 'a', token: 'secret-a', name: 'A', dice: [2, 3], seen: Date.now() },
    { id: 'b', token: 'secret-b', name: 'B', dice: [1, 4], seen: Date.now() },
  ],
});
test('Game starts only after every connected player is ready', () => {
  const r = room();
  r.status = 'waiting';
  r.diceCount = 5;
  r.players.forEach((p) => (p.dice = []));
  assert.throws(() => handle(r, 'a', 'start', {}));
  handle(r, 'a', 'ready', { ready: true });
  assert.throws(() => handle(r, 'a', 'start', {}));
  handle(r, 'b', 'ready', { ready: true });
  handle(r, 'a', 'start', {});
  assert.equal(r.status, 'playing');
  assert.equal(r.players.every((p) => p.dice.length === 5), true);
});
test('Changing settings resets readiness and host can kick a player', () => {
  const r = room();
  r.status = 'waiting';
  r.players.forEach((p) => (p.ready = true));
  handle(r, 'a', 'settings', { diceCount: 5, maxPlayers: 8, wildOnes: true });
  assert.equal(r.players.some((p) => p.ready), false);
  assert.throws(() => handle(r, 'b', 'kick', { targetId: 'a' }));
  handle(r, 'a', 'kick', { targetId: 'b' });
  assert.equal(r.players.length, 1);
  assert.equal(authenticate(r, 'b', 'secret-b'), false);
  assert.equal(r.kickedSessions.get('b'), 'secret-b');
});
test('Host skips a turn to the next connected player', () => {
  const r = room();
  r.players.push({ id: 'c', name: 'C', dice: [6], seen: Date.now() });
  r.turn = 'b';
  handle(r, 'a', 'hostSkip', {});
  assert.equal(r.turn, 'c');
  assert.throws(() => handle(r, 'b', 'hostSkip', {}));
});
test('Disconnected turn is skipped after 30 seconds; session can return', () => {
  const r = room();
  const now = Date.now();
  r.players[1].seen = now - 31_000;
  r.turn = 'b';
  r.turnSince = now - 31_000;
  r.bid = { count: 1, face: 2, by: 'a' };
  assert.equal(skipDisconnectedTurn(r, now - 2_000), false);
  assert.equal(skipDisconnectedTurn(r, now), true);
  assert.equal(r.turn, 'a');
  assert.equal(r.round, 2);
  assert.equal(r.bid, null);
  assert.equal(authenticate(r, 'b', 'secret-b'), true);
});
test('Any active player can launch the next round without taking first turn', () => {
  const r = room();
  r.status = 'reveal';
  r.turn = 'b';
  handle(r, 'a', 'next', {});
  assert.equal(r.status, 'playing');
  assert.equal(r.turn, 'b');
});
test('Any active player can activate the single shared special round', () => {
  const r = room();
  handle(r, 'b', 'special', {});
  assert.equal(r.specialRound, true);
  assert.equal(view(r, 'b').specialFace, null);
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
  handle(r, 'a', 'specialFace', { face: 2 });
  handle(r, 'a', 'bid', { count: 2, face: 2 });
  handle(r, 'b', 'challenge', {});
  assert.equal(r.reveal.actual, 1);
  assert.equal(r.reveal.loser, 'A');
});
test('Current player selects one face; special bids only raise its count', () => {
  const r = room();
  handle(r, 'b', 'special', {});
  assert.throws(() => handle(r, 'a', 'bid', { count: 1, face: 4 }));
  assert.throws(() => handle(r, 'b', 'specialFace', { face: 4 }));
  assert.throws(() => handle(r, 'a', 'specialFace', { face: 7 }));
  handle(r, 'a', 'specialFace', { face: 4 });
  assert.equal(view(r, 'b').specialFace, 4);
  assert.throws(() => handle(r, 'a', 'specialFace', { face: 5 }));
  assert.throws(() => handle(r, 'a', 'bid', { count: 1, face: 5 }));
  handle(r, 'a', 'bid', { count: 1, face: 4 });
  assert.throws(() => handle(r, 'b', 'bid', { count: 2, face: 5 }));
  assert.throws(() => handle(r, 'b', 'bid', { count: 1, face: 4 }));
  handle(r, 'b', 'bid', { count: 2, face: 4 });
  assert.deepEqual([r.bid.count, r.bid.face], [2, 4]);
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
test('Room chat is shared, bounded and validates messages', () => {
  const r = room();
  r.status = 'waiting';
  assert.throws(() => handle(r, 'a', 'chat', { message: '   ' }));
  assert.throws(() => handle(r, 'a', 'chat', { message: 'x'.repeat(241) }));
  handle(r, 'a', 'chat', { message: '  Привет   всем  ' });
  assert.equal(view(r, 'b').chat[0].message, 'Привет всем');
  assert.equal(view(r, 'b').chat[0].name, 'A');
  assert.throws(() => handle(r, 'a', 'chat', { message: 'Слишком быстро' }));
  r.players[0].lastChatAt = 0;
  r.chat = Array.from({ length: 100 }, (_, index) => ({ id: index + 2 }));
  handle(r, 'a', 'chat', { message: 'Последнее' });
  assert.equal(r.chat.length, 100);
  assert.equal(r.chat.at(-1).message, 'Последнее');
});
