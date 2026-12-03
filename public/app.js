const $ = (s) => document.querySelector(s);
const faceWords = [
  null,
  ['единица', 'единицы', 'единиц'],
  ['двойка', 'двойки', 'двоек'],
  ['тройка', 'тройки', 'троек'],
  ['четвёрка', 'четвёрки', 'четвёрок'],
  ['пятёрка', 'пятёрки', 'пятёрок'],
  ['шестёрка', 'шестёрки', 'шестёрок'],
];
function wordForm(count, forms) {
  const lastTwo = count % 100;
  if (lastTwo >= 11 && lastTwo <= 14) return forms[2];
  const last = count % 10;
  if (last === 1) return forms[0];
  if (last >= 2 && last <= 4) return forms[1];
  return forms[2];
}
function numberDie(value, matches) {
  const die = document.createElement('span');
  die.className = 'cube cube-number' + (matches ? ' is-match' : '');
  die.textContent = String(value);
  die.setAttribute('role', 'img');
  die.setAttribute('aria-label', `Кость: ${value}${matches ? ' — подходит под ставку' : ''}`);
  return die;
}
let session = JSON.parse(localStorage.getItem('liarsDiceSession') || 'null');
if (session && !session.token) {
  localStorage.removeItem('liarsDiceSession');
  session = null;
}
let state = null;
let busy = false;
function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 3200);
}
async function api(action, data = {}) {
  const response = await fetch('/api/' + action, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...session, ...data }),
  });
  const result = await response.json();
  if (!response.ok) throw Error(result.error || 'Ошибка');
  return result;
}
function save(result) {
  session = {
    code: result.code,
    id: result.id || session?.id,
    token: result.token || session?.token,
  };
  localStorage.setItem('liarsDiceSession', JSON.stringify(session));
  const changed =
    JSON.stringify({
      ...state,
      players: state?.players?.map(({ online, ...p }) => p),
    }) !==
    JSON.stringify({ ...result, players: result.players.map(({ online, ...p }) => p) });
  const showSpecial =
    result.specialRound && (!state?.specialRound || state.round !== result.round);
  state = result;
  if (changed) render();
  if (showSpecial) announceSpecial();
}
async function run(action, data = {}) {
  if (busy) return;
  busy = true;
  try {
    save(await api(action, data));
  } catch (e) {
    toast(e.message);
  } finally {
    busy = false;
  }
}
document.querySelectorAll('.tab').forEach(
  (button) =>
    (button.onclick = () => {
      document
        .querySelectorAll('.tab')
        .forEach((b) => b.classList.toggle('active', b === button));
      $('#create').classList.toggle('hidden', button.dataset.tab !== 'create');
      $('#join').classList.toggle('hidden', button.dataset.tab !== 'join');
    }),
);
$('#diceCount').oninput = (e) => ($('#diceValue').textContent = e.target.value);
$('#joinCode').oninput = (e) =>
  (e.target.value = e.target.value.replace(/[^1-9]/g, '').slice(0, 6));
$('#createBtn').onclick = async () => {
  const name = $('#createName').value.trim();
  if (!name) return toast('Введите имя');
  await run('create', {
    name,
    diceCount: Number($('#diceCount').value),
    maxPlayers: Number($('#maxPlayers').value),
    wildOnes: $('#wildOnes').checked,
  });
};
$('#joinBtn').onclick = async () => {
  const name = $('#joinName').value.trim(),
    code = $('#joinCode').value;
  if (!name || !/^[1-9]{6}$/.test(code)) return toast('Введите имя и шестизначный код');
  await run('join', { name, code });
};
$('#copyBtn').onclick = async () => {
  await navigator.clipboard.writeText(state.code);
  toast('Код скопирован');
};
$('#settingsBtn').onclick = () => {
  if ($('#roomSettings').classList.contains('hidden')) {
    $('#roomDice').value = state.diceCount;
    $('#roomMax').value = state.maxPlayers;
    $('#roomWild').checked = state.wildOnes;
  }
  $('#roomSettings').classList.toggle('hidden');
};
$('#saveSettings').onclick = () =>
  run('settings', {
    diceCount: Number($('#roomDice').value),
    maxPlayers: Number($('#roomMax').value),
    wildOnes: $('#roomWild').checked,
  });
$('#leaveBtn').onclick = () => {
  localStorage.removeItem('liarsDiceSession');
  session = null;
  state = null;
  $('#game').classList.add('hidden');
  $('#home').classList.remove('hidden');
};
function button(label, cls, fn) {
  const b = document.createElement('button');
  b.textContent = label;
  b.className = cls;
  b.onclick = fn;
  return b;
}
function render() {
  if (!state) return;
  $('#home').classList.add('hidden');
  $('#game').classList.remove('hidden');
  $('#game').dataset.phase = state.status;
  $('#roomCode').textContent = state.code;
  $('#settingsHint').textContent =
    state.host && state.status === 'waiting'
      ? 'Изменения доступны до начала игры.'
      : `Костей: ${state.diceCount} · Игроков: до ${state.maxPlayers} · Единицы: ${state.wildOnes ? 'джокеры' : 'обычные'}`;
  for (const el of [$('#roomDice'), $('#roomMax'), $('#roomWild'), $('#saveSettings')])
    el.disabled = !(state.host && state.status === 'waiting');
  $('#diceBadge').textContent = state.specialRound
    ? 'СПЕЦРАУНД · ЕДИНИЦЫ БЕЗ ДЖОКЕРА'
    : `РАУНД ${state.round || 1}`;
  const myTurn = state.turn === state.me;
  const title = {
    waiting: 'Собираем команду',
    playing: myTurn ? 'Ваш ход' : 'Ждём ставку',
    reveal: 'Ставка раскрыта',
    finished: `Победитель: ${state.winner}`,
  };
  $('#phaseLabel').textContent = {
    waiting: 'ЛОББИ',
    playing: 'РАУНД ИДЁТ',
    reveal: 'ПРОВЕРКА',
    finished: 'ИГРА ОКОНЧЕНА',
  }[state.status];
  $('#phaseTitle').textContent = title[state.status];
  $('#players').replaceChildren(
    ...state.players.map((p) => {
      const e = document.createElement('div');
      e.className = 'player' + (p.id === state.turn ? ' turn' : '');
      const n = document.createElement('div');
      n.className = 'name';
      n.textContent =
        p.name +
        (p.id === state.me ? ' · вы' : '') +
        (p.id === state.turn ? ' · ходит' : '');
      const c = document.createElement('div');
      c.className = 'count';
      c.textContent =
        state.status === 'waiting'
          ? 'Готов к игре'
          : `${p.count} ${wordForm(p.count, ['кость', 'кости', 'костей'])}`;
      e.append(n, c);
      return e;
    }),
  );
  const handKey = JSON.stringify([state.code, state.round, state.hand]);
  if ($('#hand').dataset.handKey !== handKey) {
    $('#hand').dataset.handKey = handKey;
    $('#hand').classList.remove('rolling');
    $('#hand').replaceChildren(
      ...state.hand.map((v, i) => {
        const die = makeDie(v);
        die.style.setProperty('--i', i);
        return die;
      }),
    );
    void $('#hand').offsetWidth;
    if (state.status === 'playing') $('#hand').classList.add('rolling');
  }
  $('#hand').classList.toggle('hidden', !!state.reveal);
  $('#feltLabel').textContent = state.reveal
    ? 'ИТОГ ПРОВЕРКИ'
    : state.status === 'waiting'
      ? 'СКОРО БРОСИМ КОСТИ'
      : 'ВАШИ КОСТИ';
  const reveal = $('#reveal');
  reveal.replaceChildren();
  reveal.classList.toggle('hidden', !state.reveal);
  if (state.reveal) {
    const r = state.reveal;
    const summary = document.createElement('div');
    summary.className = 'reveal-summary';
    for (const [label, value] of [
      ['Ставка:', `${r.bid.count} ${wordForm(r.bid.count, faceWords[r.bid.face])}`],
      ['На столе:', `${r.actual} ${wordForm(r.actual, ['штука', 'штуки', 'штук'])}`],
    ]) {
      const stat = document.createElement('div');
      stat.className = 'reveal-stat';
      const caption = document.createElement('span');
      caption.textContent = label;
      const number = document.createElement('strong');
      number.textContent = value;
      stat.append(caption, number);
      summary.append(stat);
    }
    const loser = document.createElement('p');
    loser.className = 'reveal-loser';
    loser.textContent = `Теряет кость: ${r.loser}`;
    const hands = document.createElement('div');
    hands.className = 'reveal-hands';
    for (const hand of r.hands) {
      const row = document.createElement('div');
      row.className = 'reveal-row';
      const name = document.createElement('span');
      name.className = 'reveal-player';
      name.textContent = hand.name;
      const dice = document.createElement('div');
      dice.className = 'reveal-dice';
      dice.setAttribute('aria-label', `Кости игрока ${hand.name}`);
      dice.append(
        ...hand.dice.map((value) =>
          numberDie(
            value,
            value === r.bid.face ||
              (state.wildOnes && !state.specialRound && value === 1),
          ),
        ),
      );
      row.append(name, dice);
      hands.append(row);
    }
    reveal.append(
      summary,
      loser,
      hands,
    );
  }
  const actions = $('#actions');
  actions.replaceChildren();
  if (state.status === 'playing') {
    const special = button(
      `✦ Спецраунд · осталось ${state.specialRemaining}/1`,
      'special-button',
      () => run('special'),
    );
    special.disabled =
      !!state.bid ||
      state.specialRound ||
      state.specialRemaining <= 0 ||
      !state.hand.length;
    special.title = 'До первой ставки, один раз на всю комнату';
    actions.append(special);
  }
  if (state.status === 'waiting') {
    if (state.host) {
      const start = button('Начать игру', 'primary', () => run('start'));
      start.disabled = state.players.length < 2;
      actions.append(start);
    }
    const hint = document.createElement('span');
    hint.className = 'hint';
    hint.textContent =
      state.players.length < 2
        ? 'Нужен хотя бы ещё один игрок'
        : 'Пригласите друзей или начните игру';
    actions.append(hint);
  } else if (state.status === 'playing') {
    if (state.bid) {
      const hint = document.createElement('span');
      hint.className = 'hint';
      hint.textContent = `Текущая ставка: ${state.bid.count} × ${state.bid.face}`;
      actions.append(hint);
    }
    if (myTurn) {
      actions.append(bidPicker());
      if (state.bid)
        actions.append(button('Не верю', 'danger', () => run('challenge')));
    } else
      actions.append(
        Object.assign(document.createElement('span'), {
          className: 'hint',
          textContent: 'Ожидаем ход другого игрока',
        }),
      );
  } else if (state.status === 'reveal') {
    actions.append(
      myTurn
        ? button('Следующий раунд', 'primary', () => run('next'))
        : Object.assign(document.createElement('span'), {
            className: 'hint',
            textContent: 'Ожидаем следующий раунд',
          }),
    );
  } else
    actions.append(
      Object.assign(document.createElement('span'), {
        className: 'hint',
        textContent: 'Спасибо за игру!',
      }),
    );
  $('#log').replaceChildren(
    ...state.log
      .slice()
      .reverse()
      .map((t) => {
        const e = document.createElement('div');
        e.textContent = t;
        return e;
      }),
  );
}
if (session) run('state');
setInterval(async () => {
  if (!session || busy) return;
  try {
    const result = await api('state');
    if (!busy && session?.code === result.code) save(result);
  } catch (e) {
    if (e.message === 'Лобби не найдено') {
      localStorage.removeItem('liarsDiceSession');
      session = null;
      state = null;
      $('#game').classList.add('hidden');
      $('#home').classList.remove('hidden');
    }
  }
}, 1800);
