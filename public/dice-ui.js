function makeDie(value, small = false) {
  const die = document.createElement('span');
  die.className = 'cube' + (small ? ' cube-small' : '');
  die.setAttribute('role', 'img');
  die.setAttribute('aria-label', `Кость: ${value}`);
  const patterns = {
    1: [5],
    2: [1, 9],
    3: [1, 5, 9],
    4: [1, 3, 7, 9],
    5: [1, 3, 5, 7, 9],
    6: [1, 3, 4, 6, 7, 9],
  };
  for (const [side, n] of [
    ['front', value],
    ['top', value === 6 ? 2 : 6],
    ['right', value === 3 ? 4 : 3],
  ]) {
    const face = document.createElement('span');
    face.className = 'cube-face cube-' + side;
    for (let i = 1; i <= 9; i++) {
      const pip = document.createElement('i');
      pip.className = patterns[n].includes(i) ? 'pip' : 'blank';
      face.append(pip);
    }
    die.append(face);
  }
  return die;
}
function bidPicker() {
  const total = state.players.reduce((sum, p) => sum + p.count, 0),
    minFace = 1;
  let count = state.bid?.count || 1,
    face = state.bid ? state.bid.face + 1 : minFace;
  if (face > 6) {
    count++;
    face = minFace;
  }
  const allowed = (n, f) =>
    window.gameRules.validBid(
      state.bid,
      n,
      f,
      state.wildOnes && !state.specialRound,
      total,
    );
  const box = document.createElement('div');
  box.className = 'bid-picker';
  const title = document.createElement('div');
  title.className = 'picker-title';
  title.textContent = 'Ваша ставка';
  const stepper = document.createElement('div');
  stepper.className = 'stepper';
  const output = document.createElement('output');
  output.setAttribute('aria-label', 'Количество костей');
  const minus = button('−', 'step-button', () => {
      count--;
      refresh();
    }),
    plus = button('+', 'step-button', () => {
      count++;
      refresh();
    });
  minus.setAttribute('aria-label', 'Уменьшить количество');
  plus.setAttribute('aria-label', 'Увеличить количество');
  stepper.append(minus, output, plus);
  const choices = document.createElement('div');
  choices.className = 'face-choices';
  choices.setAttribute('role', 'group');
  choices.setAttribute('aria-label', 'Выберите грань');
  const buttons = [];
  for (let n = minFace; n <= 6; n++) {
    const b = button('', 'face-choice', () => {
      face = n;
      if (!allowed(count, face)) {
        const minimum = Array.from({ length: total }, (_, i) => i + 1).find((v) =>
          allowed(v, face),
        );
        if (minimum) count = minimum;
      }
      refresh();
    });
    b.setAttribute('aria-label', `Выбрать грань ${n}`);
    b.append(makeDie(n, true));
    buttons.push([n, b]);
    choices.append(b);
  }
  const summary = document.createElement('p');
  summary.className = 'bid-summary';
  summary.setAttribute('aria-live', 'polite');
  const submit = button('Подтвердить ставку', 'primary', () =>
    run('bid', { count, face }),
  );
  function refresh() {
    const valid = [];
    for (let n = minFace; n <= 6; n++) if (allowed(count, n)) valid.push(n);
    if (!valid.includes(face) && valid.length) face = valid[0];
    output.value = String(count);
    output.textContent = String(count);
    minus.disabled = count <= 1;
    plus.disabled = count >= total;
    buttons.forEach(([n, b]) => {
      b.disabled = !Array.from({ length: total }, (_, i) => i + 1).some((v) =>
        allowed(v, n),
      );
      b.setAttribute('aria-pressed', String(n === face));
    });
    submit.disabled = !allowed(count, face);
    summary.textContent = submit.disabled
      ? 'Выше ставки нет — проверьте соперника.'
      : `За столом не меньше ${count} костей с гранью ${face}${state.wildOnes && !state.specialRound && face !== 1 ? ' (включая единицы)' : ''}`;
  }
  if (count > total) count = total;
  if (!allowed(count, face)) {
    outer: for (let n = 1; n <= total; n++)
      for (let f = 1; f <= 6; f++)
        if (allowed(n, f)) {
          count = n;
          face = f;
          break outer;
        }
  }
  box.append(title, stepper, choices, summary, submit);
  refresh();
  return box;
}
function announceSpecial() {
  document.querySelector('.special-announcement')?.remove();
  const overlay = document.createElement('div');
  overlay.className = 'special-announcement';
  overlay.setAttribute('role', 'status');
  overlay.setAttribute('aria-live', 'polite');
  const content = document.createElement('div');
  content.className = 'special-content';
  const symbol = document.createElement('div');
  symbol.className = 'special-emblem';
  symbol.append(makeDie(1));
  const title = document.createElement('h2');
  title.textContent = 'СПЕЦРАУНД';
  const subtitle = document.createElement('p');
  subtitle.textContent = 'Единицы играют за себя';
  const note = document.createElement('small');
  note.textContent = 'Джокеры отключены до конца раунда';
  content.append(symbol, title, subtitle, note);
  overlay.append(content);
  document.body.append(overlay);
  setTimeout(() => overlay.remove(), 2800);
}
