// 지금 있는 기능에 움직임만 얹는다. 자료와 저장은 건드리지 않고, 이 파일이 없어도 프로그램은 그대로 돈다.
// index.html의 끝에서 그리는 함수들을 받아, 앞뒤에 움직임을 붙여 돌려준다. 하는 일은 docs/MOTION.md에 있다.
window.plainMotion = app => {
  const out = { ...app.draw };
  if (!window.PlainKit) return out;
  const K = window.PlainKit, KEY = 'work-dash-still', root = document.documentElement;

  /* 끄기: 화면 설정의 칸 하나. 윈도우에서 애니메이션을 꺼 두면 저절로 꺼진다 */
  let still = false;
  try { still = localStorage.getItem(KEY) === '1'; } catch {}
  const apply = () => { K.setStill(still); root.classList.toggle('stillMotion', still); };
  apply();
  const spot = document.getElementById('resumeMenu')?.closest('label');
  if (spot) {
    const label = document.createElement('label');
    label.className = 'tick'; label.style.minHeight = '44px';
    label.innerHTML = '<input type="checkbox" id="stillMotion"> 화면 움직임 끄기';
    label.firstChild.checked = still;
    label.firstChild.onchange = e => { still = e.target.checked; apply(); try { localStorage.setItem(KEY, still ? '1' : ''); } catch {} };
    spot.after(label);
  }

  /* 사람이 방금 누르거나 친 뒤에만 움직인다. 뒤에서 맞추거나 저절로 바뀔 때는 바로 바뀐다 */
  let touched = 0;
  for (const type of ['pointerdown', 'keydown', 'click', 'drop']) addEventListener(type, e => { if (e.isTrusted) touched = Date.now(); }, true);
  const quiet = () => K.still() || document.hidden || Date.now() - touched > 1200;

  /* 접고 펴기: 열림과 닫힘은 바로 바뀌고 높이만 따라온다. 0.3초 뒤에는 어떤 경우든 원래 모양으로 돌아온다 */
  const content = d => d.getBoundingClientRect().height - d.querySelector(':scope>summary').getBoundingClientRect().height;
  addEventListener('click', e => {
    const d = e.isTrusted && !e.defaultPrevented && e.target.closest?.('summary')?.parentElement;
    if (!d || d.tagName !== 'DETAILS' || quiet()) return;
    const was = d.open, from = was ? content(d) : 0;
    setTimeout(() => {
      if (d.open === was || !d.isConnected) return;
      d.folding?.cancel();
      const to = d.open ? content(d) : 0, both = v => [v, v];
      const run = d.folding = d.animate(
        { height: [Math.max(0, from) + 'px', Math.max(0, to) + 'px'], overflow: both('clip'), contentVisibility: both('visible') },
        { duration: 220, easing: 'cubic-bezier(.4,0,.1,1)', pseudoElement: '::details-content' });
      setTimeout(() => run.cancel(), 300);
    });
  });

  /* 다시 그린 뒤에도 같은 줄과 같은 칸은 있던 자리에서 새 자리로 옮겨 간다 */
  const rowOf = x => x.closest('.moveDue') || x.closest('.tk') || x;
  const items = box => {
    const m = new Map();
    for (const x of box.querySelectorAll('[data-hk]')) m.set('칸 ' + x.dataset.hk, x);
    for (const x of box.querySelectorAll('[data-done],[data-ck]')) {
      const id = x.dataset.done || x.dataset.ck + '|' + x.dataset.ci2, area = x.closest('[data-hk]')?.dataset.hk || '';
      const key = '줄 ' + area + ' ' + id;
      if (!m.has(key)) m.set(key, rowOf(x));
    }
    return m;
  };
  const glide = (name, id) => {
    const draw = out[name];
    out[name] = (...args) => {
      const box = document.getElementById(id);
      if (quiet() || !box?.offsetParent) return draw(...args);
      const before = K.spots(items(box)), done = draw(...args);
      if (box.offsetParent) K.glide(before, items(box));
      return done;
    };
  };
  glide('renderHome', 'homeX'); glide('drawTodo', 'todo'); glide('drawMapp', 'mapp');

  /* 예산: 돈을 적거나 고치면 남은 돈이 세어지듯 바뀐다 */
  const drawMoney = out.drawBudget, last = new Map();
  out.drawBudget = (...args) => {
    const done = drawMoney(...args);
    const boxes = [...document.querySelectorAll('#balanceTop .amount')].map(x => ['위 ' + x.firstChild.textContent.trim(), x.querySelector('strong')])
      .concat([...document.querySelectorAll('#bview .bpart')].map(x => ['칸 ' + x.className, x.querySelector('.kpi.r .big')]));
    for (const [key, el] of boxes) {
      if (!el) continue;
      const to = Number(el.textContent.replace(/[^\d-]/g, '')), from = last.get(key);
      last.set(key, to);
      if (from !== undefined && from !== to && el.offsetParent && !quiet()) K.count(el, to, app.won, from);
    }
    return done;
  };

  /* 찾기: 짧은 이름은 '예사'나 'ㅇㅅ'처럼 덜 친 글자로도 찾는다. 긴 글은 지금처럼 그대로 견준다 */
  const hit = out.textHit, CHO = /^[ㄱ-ㅎ]+$/, memo = new Map();
  const loose = (t, how) => {
    const k = how + t;
    if (!memo.has(k)) { if (memo.size > 6000) memo.clear(); memo.set(k, K[how](app.compactQuery(t))); }
    return memo.get(k);
  };
  out.textHit = (q, ...fields) => {
    if (hit(q, ...fields)) return true;
    const key = app.compactQuery(q);
    if (key.length < 2 || !/[가-힣ㄱ-ㅎ]/.test(key)) return false;
    const how = CHO.test(key) ? 'initials' : 'jamo', want = K[how](key);
    return fields.some(t => t && String(t).length <= 60 && loose(String(t), how).includes(want));
  };

  /* 찾기: 메뉴 이름도 함께 찾아 맨 위에 둔다. Enter를 누르면 첫 메뉴로 간다 */
  const box = document.getElementById('gsearch'), res = document.getElementById('sres'), old = box.oninput;
  box.oninput = function (e) {
    old.call(this, e);
    const found = K.search(app.menus(), box.value, x => x.name).slice(0, 3), head = res.querySelector('.ph');
    if (!found.length || !head) return;
    const state = head.nextElementSibling, empty = state.textContent.trim() === '찾은 것이 없어요.';
    state.textContent = ['메뉴 ' + found.length, empty ? '' : state.textContent.trim()].filter(Boolean).join(' · ');
    state.after(...found.map(x => {
      const a = document.createElement('a'), s = document.createElement('small');
      a.className = 'sheetJump'; a.href = '#' + x.id; a.dataset.menuhit = x.id; a.textContent = x.name;
      s.textContent = x.group + ' 메뉴로 가기';
      a.append(s); return a;
    }));
  };
  box.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
    const a = res.querySelector('[data-menuhit]');
    if (a) { e.preventDefault(); a.click(); }
  });
  return out;
};
