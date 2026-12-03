import { validBid } from './public/rules.js';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomInt, randomUUID } from 'node:crypto';

const port = Number(process.env.PORT || 3000);
const rooms = new Map();
const root = fileURLToPath(new URL('./public/', import.meta.url)).replace(/\/$/, '');
const json = (res, status, data) => {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(JSON.stringify(data));
};
const fail = (res, message, status = 400) => json(res, status, { error: message });
const code = () => Array.from({ length: 6 }, () => String(randomInt(1, 10))).join('');
const roll = (n) => Array.from({ length: n }, () => randomInt(1, 7));
const active = (room) => room.players.filter((p) => p.dice.length);
const next = (room, id) => {
  const start = room.players.findIndex((p) => p.id === id);
  for (let offset = 1; offset <= room.players.length; offset++) {
    const p = room.players[(start + offset) % room.players.length];
    if (p.dice.length) return p.id;
  }
};
export const view = (room, id) => ({
  code: room.code,
  diceCount: room.diceCount,
  maxPlayers: room.maxPlayers,
  wildOnes: room.wildOnes,
  round: room.round || 1,
  specialRemaining: Math.max(0, 1 - (room.specialUsed || 0)),
  specialRound: !!room.specialRound,
  status: room.status,
  host: room.host === id,
  players: room.players.map((p) => ({
    id: p.id,
    name: p.name,
    count: p.dice.length,
    online: Date.now() - p.seen < 15000,
  })),
  me: id,
  hand: room.players.find((p) => p.id === id)?.dice || [],
  turn: room.turn,
  bid: room.bid,
  log: room.log.slice(-8),
  reveal: room.reveal,
  winner: room.winner,
});
async function body(req) {
  let s = '';
  for await (const c of req) {
    s += c;
    if (s.length > 10000) throw Error('Слишком большой запрос');
  }
  return JSON.parse(s || '{}');
}
function update(room) {
  room.updated = Date.now();
}
export function authenticate(room, id, token) {
  return (
    typeof token === 'string' &&
    token.length > 0 &&
    room.players.some((p) => p.id === id && p.token === token)
  );
}
export function handle(room, id, action, data) {
  const player = room.players.find((p) => p.id === id);
  if (!player) throw Error('Игрок не найден');
  player.seen = Date.now();
  if (action === 'state') return;
  if (action === 'settings') {
    if (room.host !== id || room.status !== 'waiting')
      throw Error('Настройки меняет капитан до начала игры');
    const diceCount = Number(data.diceCount),
      maxPlayers = Number(data.maxPlayers);
    if (
      !Number.isInteger(diceCount) ||
      diceCount < 1 ||
      diceCount > 10 ||
      !Number.isInteger(maxPlayers) ||
      maxPlayers < 2 ||
      maxPlayers > 8 ||
      maxPlayers < room.players.length ||
      typeof data.wildOnes !== 'boolean'
    )
      throw Error('Проверьте настройки лобби');
    room.diceCount = diceCount;
    room.maxPlayers = maxPlayers;
    room.wildOnes = data.wildOnes;
    room.log.push('Капитан обновил настройки');
    update(room);
    return;
  }
  if (action === 'start') {
    if (room.host !== id || room.status !== 'waiting' || room.players.length < 2)
      throw Error('Начать игру может капитан, когда игроков не меньше двух');
    room.round = 1;
    room.specialRound = false;
    room.status = 'playing';
    room.players.forEach((p) => (p.dice = roll(room.diceCount)));
    room.turn = room.host;
    room.bid = null;
    room.reveal = null;
    room.log.push('Игра началась');
  } else if (action === 'special') {
    if (
      room.status !== 'playing' ||
      room.bid ||
      room.specialRound ||
      !player.dice.length
    )
      throw Error('Спецраунд можно объявить только до первой ставки');
    if ((room.specialUsed || 0) >= 1) throw Error('Общий спецраунд уже использован');
    room.specialUsed = (room.specialUsed || 0) + 1;
    room.specialRound = true;
    room.log.push(`${player.name} объявил спецраунд. Единицы — обычная грань.`);
  } else if (action === 'bid') {
    if (room.status !== 'playing' || room.turn !== id) throw Error('Сейчас не ваш ход');
    const count = Number(data.count),
      face = Number(data.face);
    const total = active(room).reduce((n, p) => n + p.dice.length, 0);
    if (!validBid(room.bid, count, face, room.wildOnes && !room.specialRound, total))
      throw Error(
        'Недопустимая ставка: количество и грань нельзя понижать. Исключение для джокеров: на единицы — половина с округлением вверх; с единиц — 2n + 1.',
      );
    room.bid = { count, face, by: id };
    room.turn = next(room, id);
    room.log.push(`${player.name}: ${count} × ${face}`);
    room.reveal = null;
  } else if (action === 'challenge') {
    if (room.status !== 'playing' || room.turn !== id || !room.bid)
      throw Error('Сейчас нельзя проверить ставку');
    const actual = room.players.reduce(
      (n, p) =>
        n +
        p.dice.filter(
          (v) =>
            v === room.bid.face || (room.wildOnes && !room.specialRound && v === 1),
        ).length,
      0,
    );
    const loser = room.players.find(
      (p) => p.id === (actual >= room.bid.count ? id : room.bid.by),
    );
    const hands = room.players.map((p) => ({ name: p.name, dice: [...p.dice] }));
    loser.dice.pop();
    room.reveal = { actual, bid: room.bid, hands, loser: loser.name };
    room.log.push(
      `${player.name} не верит. Найдено ${actual}; ${loser.name} теряет кость.`,
    );
    if (active(room).length === 1) {
      room.status = 'finished';
      room.winner = active(room)[0].name;
      room.turn = null;
    } else {
      room.turn = loser.dice.length ? loser.id : next(room, loser.id);
      room.bid = null;
      room.status = 'reveal';
    }
  } else if (action === 'next') {
    if (room.status !== 'reveal' || room.turn !== id)
      throw Error('Следующий раунд начинает проигравший');
    room.players.forEach((p) => {
      if (p.dice.length) p.dice = roll(p.dice.length);
    });
    room.round = (room.round || 1) + 1;
    room.specialRound = false;
    room.status = 'playing';
    room.reveal = null;
    room.log.push(
      room.specialRound ? 'Спецраунд: единицы — обычная грань' : 'Новый раунд',
    );
  } else throw Error('Неизвестное действие');
  update(room);
}
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/healthz') {
      return json(res, 200, { status: 'ok' });
    }
    if (url.pathname.startsWith('/api/')) {
      if (req.method !== 'POST') return fail(res, 'Метод не поддерживается', 405);
      const data = await body(req),
        action = url.pathname.slice(5);
      if (action === 'create') {
        const name = String(data.name || '')
            .trim()
            .slice(0, 20),
          diceCount = Number(data.diceCount),
          maxPlayers = Number(data.maxPlayers ?? 8),
          wildOnes = data.wildOnes !== false;
        if (
          !name ||
          !Number.isInteger(diceCount) ||
          diceCount < 1 ||
          diceCount > 10 ||
          !Number.isInteger(maxPlayers) ||
          maxPlayers < 2 ||
          maxPlayers > 8
        )
          return fail(res, 'Проверьте имя и настройки лобби');
        let c;
        do c = code();
        while (rooms.has(c));
        const id = randomUUID();
        const token = randomUUID();
        const room = {
          code: c,
          diceCount,
          maxPlayers,
          wildOnes,
          specialUsed: 0,
          round: 1,
          specialRound: false,
          host: id,
          status: 'waiting',
          players: [{ id, token, name, dice: [], seen: Date.now() }],
          turn: null,
          bid: null,
          log: [`${name} создал лобби`],
          updated: Date.now(),
        };
        rooms.set(c, room);
        return json(res, 200, { id, token, ...view(room, id) });
      }
      if (action === 'join') {
        const c = String(data.code || '');
        const room = rooms.get(c),
          name = String(data.name || '')
            .trim()
            .slice(0, 20);
        if (!/^[1-9]{6}$/.test(c) || !room) return fail(res, 'Лобби не найдено');
        if (room.status !== 'waiting') return fail(res, 'Игра уже началась');
        if (room.players.length >= room.maxPlayers) return fail(res, 'Лобби заполнено');
        if (!name) return fail(res, 'Введите имя');
        const id = randomUUID();
        const token = randomUUID();
        room.players.push({ id, token, name, dice: [], seen: Date.now() });
        room.log.push(`${name} присоединился`);
        update(room);
        return json(res, 200, { id, token, ...view(room, id) });
      }
      const room = rooms.get(String(data.code || ''));
      if (!room) return fail(res, 'Лобби не найдено', 404);
      if (!authenticate(room, data.id, data.token))
        return fail(res, 'Сессия игрока недействительна. Войдите в лобби заново.', 401);
      handle(room, String(data.id || ''), action, data);
      return json(res, 200, view(room, data.id));
    }
    const requested =
      url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
    const file = path.resolve(root, requested);
    if (!file.startsWith(root + path.sep)) return fail(res, 'Не найдено', 404);
    const types = {
      '.html': 'text/html; charset=utf-8',
      '.png': 'image/png',
      '.webp': 'image/webp',
      '.jpg': 'image/jpeg',
      '.svg': 'image/svg+xml',
      '.css': 'text/css; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8',
    };
    fs.readFile(file, (err, bytes) => {
      if (err) return fail(res, 'Не найдено', 404);
      res.writeHead(200, {
        'content-type': types[path.extname(file)] || 'application/octet-stream',
      });
      res.end(bytes);
    });
  } catch (e) {
    fail(res, e.message || 'Ошибка сервера');
  }
});
setInterval(() => {
  for (const [c, r] of rooms)
    if (Date.now() - r.updated > 24 * 60 * 60 * 1000) rooms.delete(c);
}, 60000).unref();
if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1])
) {
  server.listen(port, () => console.log(`Кости: http://localhost:${port}`));
}
