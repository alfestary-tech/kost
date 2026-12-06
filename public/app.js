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
function numberDie(value, matches, large = false) {
  const die = document.createElement('span');
  die.className = 'cube cube-number' + (large ? ' cube-hand-number' : '') + (matches ? ' is-match' : '');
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
let chatOpen = false;
let chatRenderKey = '';
let lastReadChatId = 0;
let diceMode = localStorage.getItem('diceMode') === 'numbers' ? 'numbers' : 'dots';
let toastTimer;
function toast(message, duration = 3200) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), duration);
}
function sessionEnded(message) {
  return message === 'Вас исключили из лобби' ||
    message === 'Лобби не найдено' ||
    message.startsWith('Сессия игрока недействительна');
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
  if (!state || state.code !== result.code)
    lastReadChatId = result.chat?.at(-1)?.id || 0;
  if (chatOpen || window.innerWidth > 1100)
    lastReadChatId = result.chat?.at(-1)?.id || lastReadChatId;
  session = {
    code: result.code,
    id: result.id || session?.id,
    token: result.token || session?.token,
  };
  localStorage.setItem('liarsDiceSession', JSON.stringify(session));
  const withoutChat = ({ chat, ...gameState }) => gameState;
  const changed = !state ||
    JSON.stringify(withoutChat(state)) !== JSON.stringify(withoutChat(result));
  const showSpecial =
    result.specialRound && (!state?.specialRound || state.round !== result.round);
  state = result;
  if (changed) render();
  else renderChat();
  if (showSpecial) announceSpecial();
}
async function run(action, data = {}) {
  if (busy) return false;
  busy = true;
  try {
    save(await api(action, data));
    return true;
  } catch (e) {
    if (sessionEnded(e.message))
      clearSession(e.message);
    else toast(e.message);
    return false;
  } finally {
    busy = false;
  }
}
function clearSession(message) {
  closeChat(false);
  localStorage.removeItem('liarsDiceSession');
  session = null;
  state = null;
  chatRenderKey = '';
  lastReadChatId = 0;
  $('#game').classList.add('hidden');
  $('#home').classList.remove('hidden');
  if (message) toast(message, message === 'Вас исключили из лобби' ? 6000 : 3200);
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
$('#leaveBtn').onclick = async () => {
  if (busy || !session) return;
  busy = true;
  try {
    await api('leave');
    clearSession();
  } catch (e) {
    toast(e.message);
  } finally {
    busy = false;
  }
};
function button(label, cls, fn) {
  const b = document.createElement('button');
  b.textContent = label;
  b.className = cls;
  b.onclick = fn;
  return b;
}
function setDiceMode(mode) {
  diceMode = mode;
  localStorage.setItem('diceMode', mode);
  render();
}
$('#diceDots').onclick = () => setDiceMode('dots');
$('#diceNumbers').onclick = () => setDiceMode('numbers');
function closeChat(restoreFocus = true) {
  chatOpen = false;
  $('#chatPanel').classList.remove('is-open');
  $('#chatBackdrop').classList.remove('is-open');
  $('#chatPanel').removeAttribute('role');
  $('#chatPanel').removeAttribute('aria-modal');
  $('#chatToggle').setAttribute('aria-expanded', 'false');
  document.body.classList.remove('chat-open');
  if (restoreFocus && window.innerWidth <= 1100) $('#chatToggle').focus();
}
function openChat() {
  chatOpen = true;
  $('#chatPanel').classList.add('is-open');
  $('#chatBackdrop').classList.add('is-open');
  $('#chatPanel').setAttribute('role', 'dialog');
  $('#chatPanel').setAttribute('aria-modal', 'true');
  $('#chatToggle').setAttribute('aria-expanded', 'true');
  document.body.classList.add('chat-open');
  lastReadChatId = state?.chat?.at(-1)?.id || lastReadChatId;
  renderChat();
  $('#chatInput').focus();
}
$('#chatToggle').onclick = openChat;
$('#chatClose').onclick = () => closeChat();
$('#chatBackdrop').onclick = () => closeChat();
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && chatOpen) closeChat();
});
window.addEventListener('resize', () => {
  if (window.innerWidth > 1100 && chatOpen) closeChat(false);
});
$('#chatForm').onsubmit = async (event) => {
  event.preventDefault();
  const input = $('#chatInput');
  const message = input.value.trim();
  if (!message) return;
  if (await run('chat', { message })) input.value = '';
};
function renderChat() {
  if (!state) return;
  const messages = state.chat || [];
  const key = JSON.stringify(messages);
  if (key !== chatRenderKey) {
    const list = $('#chatMessages');
    const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 70;
    list.replaceChildren();
    if (!messages.length) {
      const empty = document.createElement('p');
      empty.className = 'chat-empty';
      empty.textContent = 'Пока тихо. Напишите первым.';
      list.append(empty);
    }
    for (const message of messages) {
      const item = document.createElement('div');
      item.className = 'chat-message' + (message.from === state.me ? ' mine' : '');
      const meta = document.createElement('div');
      meta.className = 'chat-message-meta';
      const name = document.createElement('strong');
      name.textContent = message.from === state.me ? 'Вы' : message.name;
      const time = document.createElement('time');
      time.dateTime = new Date(message.at).toISOString();
      time.textContent = new Date(message.at).toLocaleTimeString('ru-RU', {
        hour: '2-digit', minute: '2-digit',
      });
      const body = document.createElement('p');
      body.textContent = message.message;
      meta.append(name, time);
      item.append(meta, body);
      list.append(item);
    }
    if (atBottom || !chatRenderKey) list.scrollTop = list.scrollHeight;
    chatRenderKey = key;
  }
  const unread = window.innerWidth > 1100 || chatOpen
    ? 0
    : messages.filter((message) => message.id > lastReadChatId && message.from !== state.me).length;
  $('#chatUnread').textContent = String(unread);
  $('#chatUnread').classList.toggle('hidden', unread === 0);
  $('#chatToggle').setAttribute('aria-label', unread
    ? `Открыть чат, новых сообщений: ${unread}`
    : 'Открыть чат');
}
function render() {
  if (!state) return;
  $('#diceDots').setAttribute('aria-pressed', String(diceMode === 'dots'));
  $('#diceNumbers').setAttribute('aria-pressed', String(diceMode === 'numbers'));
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
    ? `СПЕЦРАУНД · ${state.specialFace ? `ГРАНЬ ${state.specialFace}` : 'ВЫБОР ГРАНИ'}`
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
      const identity = document.createElement('div');
      identity.className = 'player-identity';
      const avatar = document.createElement('span');
      avatar.className = 'player-avatar';
      avatar.setAttribute('aria-hidden', 'true');
      avatar.textContent = p.name.trim().slice(0, 1).toUpperCase() || '•';
      const n = document.createElement('div');
      n.className = 'name';
      n.textContent =
        p.name +
        (p.id === state.hostId ? ' · создатель' : '') +
        (p.id === state.me ? ' · вы' : '') +
        (p.id === state.turn ? ' · ходит' : '');
      const c = document.createElement('div');
      c.className = 'count';
      c.textContent =
        state.status === 'waiting'
          ? `${p.ready ? 'Готов' : 'Не готов'}${p.online ? '' : ' · нет связи'}`
          : `${p.count} ${wordForm(p.count, ['кость', 'кости', 'костей'])}${p.online ? '' : ' · нет связи'}`;
      identity.append(avatar, n);
      e.append(identity, c);
      if (state.host && state.status !== 'finished') {
        const controls = document.createElement('div');
        controls.className = 'player-controls';
        if (p.id === state.turn && ['playing', 'reveal'].includes(state.status)) {
          const skip = button('Пропустить', 'player-action player-turn-skip', () =>
            run('hostSkip'),
          );
          skip.setAttribute('aria-label', `Пропустить ход игрока ${p.name}`);
          skip.disabled = !state.players.some(
            (other) => other.id !== p.id && other.count > 0 && other.online,
          );
          identity.append(skip);
        }
        if (p.id !== state.me)
          controls.append(
            button('Исключить', 'player-action player-kick', () =>
              run('kick', { targetId: p.id }),
            ),
          );
        if (controls.childElementCount) e.append(controls);
      }
      return e;
    }),
  );
  const handKey = JSON.stringify([state.code, state.round, state.hand, diceMode]);
  if ($('#hand').dataset.handKey !== handKey) {
    $('#hand').dataset.handKey = handKey;
    $('#hand').classList.remove('rolling');
    $('#hand').replaceChildren(
      ...state.hand.map((v, i) => {
        const die = diceMode === 'dots' ? makeDie(v) : numberDie(v, false, true);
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
        ...hand.dice.map((value) => {
          const matches = value === r.bid.face ||
            (state.wildOnes && !state.specialRound && value === 1);
          const die = diceMode === 'dots'
            ? makeDie(value, true)
            : numberDie(value, matches);
          if (matches) die.classList.add('is-match');
          return die;
        }),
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
    const me = state.players.find((p) => p.id === state.me);
    actions.append(
      button(me?.ready ? 'Отменить готовность' : 'Я готов', me?.ready ? 'ghost' : 'primary',
        () => run('ready', { ready: !me?.ready })),
    );
    if (state.host) {
      const start = button('Начать игру', 'primary', () => run('start'));
      start.disabled =
        state.players.length < 2 || state.players.some((p) => !p.ready || !p.online);
      actions.append(start);
    }
    const hint = document.createElement('span');
    hint.className = 'hint';
    hint.textContent =
      state.players.length < 2
        ? 'Нужен хотя бы ещё один игрок'
        : state.players.some((p) => !p.ready)
          ? 'Начнём, когда все нажмут «Я готов»'
          : state.players.some((p) => !p.online)
            ? 'Ожидаем возвращения игрока'
            : 'Все готовы — можно начинать';
    actions.append(hint);
  } else if (state.status === 'playing') {
    if (state.bid) {
      const hint = document.createElement('span');
      hint.className = 'hint';
      hint.textContent = `Текущая ставка: ${state.bid.count} × ${state.bid.face}`;
      actions.append(hint);
    }
    if (myTurn) {
      actions.append(state.specialRound && !state.specialFace
        ? specialFacePicker()
        : bidPicker());
      if (state.bid)
        actions.append(button('Не верю', 'danger', () => run('challenge')));
    } else
      actions.append(
        Object.assign(document.createElement('span'), {
          className: 'hint',
          textContent: state.specialRound && !state.specialFace
            ? 'Ходящий выбирает грань спецраунда'
            : 'Ожидаем ход другого игрока',
        }),
      );
  } else if (state.status === 'reveal') {
    actions.append(
      state.hand.length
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
        const bid = t.match(/^(.+): (\d+) × ([1-6])$/);
        if (bid) {
          e.className = 'log-bid';
          e.append(document.createTextNode(`${bid[1]}: ${bid[2]} × `));
          const die = diceMode === 'dots'
            ? makeDie(Number(bid[3]), true)
            : numberDie(Number(bid[3]), false);
          die.classList.add('log-die');
          e.append(die);
        } else {
          e.textContent = t;
        }
        return e;
      }),
  );
  renderChat();
}
if (session) run('state');
setInterval(async () => {
  if (!session || busy) return;
  try {
    const result = await api('state');
    if (!busy && session?.code === result.code) save(result);
  } catch (e) {
    if (sessionEnded(e.message))
      clearSession(e.message);
  }
}, 1800);
