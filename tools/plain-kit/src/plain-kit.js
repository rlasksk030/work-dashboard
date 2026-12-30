// 담백 디자인에 쓰는 움직임과 동작 묶음. React 없이 돈다. 전역 이름은 PlainKit.
import { animate } from "motion";
import { commandScore } from "../vendor/cmdk/command-score.ts";
import { acceptPropAsAcceptAttr, fileAccepted, isEvtWithFiles } from "../vendor/react-dropzone/utils.ts";

const EASE = [0.4, 0, 0.1, 1]; // motion의 배치 이동 기본값
const TIME = { fold: 0.22, move: 0.28, number: 0.5 };
const wantsStill = matchMedia("(prefers-reduced-motion: reduce)");
let off = false;
export const setStill = (v) => { off = v; };
export const still = () => off || wantsStill.matches;

/* 접고 펴기: radix 접기처럼 높이를 재서 움직이고, 끝나면 높이를 풀어 준다 */
const folds = new WeakMap();
export function fold(el, open, instant) {
  folds.get(el)?.stop();
  const from = el.hidden ? 0 : el.getBoundingClientRect().height;
  el.hidden = false;
  el.style.height = "";
  const to = open ? el.scrollHeight : 0;
  const done = () => { folds.delete(el); el.style.height = el.style.overflow = ""; el.hidden = !open; el.inert = false; };
  el.inert = !open;
  if (instant || still() || from === to) return done();
  el.style.overflow = "hidden";
  el.style.height = from + "px";
  const run = animate(el, { height: [from + "px", to + "px"] }, { duration: TIME.fold, ease: EASE });
  folds.set(el, run);
  run.then(() => { if (folds.get(el) === run) done(); });
}

/* 펼치는 메뉴의 키보드: radix accordion과 같은 키 */
export function accordionKeys(root, selector) {
  root.addEventListener("keydown", (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1, Home: "first", End: "last" }[e.key];
    if (!step || !e.target.matches(selector)) return;
    const all = [...root.querySelectorAll(selector)].filter((x) => x.offsetParent);
    const at = all.indexOf(e.target);
    e.preventDefault();
    all[step === "first" ? 0 : step === "last" ? all.length - 1 : (at + step + all.length) % all.length].focus();
  });
}

/* 자리 옮기기: 바꾸기 전 자리를 기억했다가(spots) 새 자리까지 밀어 준다(glide). 이름이 같은 것끼리 잇는다 */
export const spots = (items) => new Map([...items].filter(([, x]) => x.offsetParent).map(([k, x]) => [k, x.getBoundingClientRect()]));
// 브라우저의 애니메이션을 그대로 써서, 끝나면 요소에 아무 흔적도 남지 않는다
const slide = (x, frames) => { const run = x.animate(frames, { duration: TIME.move * 1000, easing: `cubic-bezier(${EASE})` }); setTimeout(() => run.cancel(), TIME.move * 1000 + 80); };
export function glide(before, items) {
  if (still()) return;
  const now = [...items].filter(([, x]) => x.offsetParent), name = new Map(now.map(([k, x]) => [x, k])), after = spots(now);
  const shift = (k) => { const a = before.get(k), b = after.get(k); return a && b ? [a.left - b.left, a.top - b.top] : [0, 0]; };
  for (const [k, x] of now) {
    if (!before.has(k)) { if (before.size) slide(x, { opacity: [0, 1] }); continue; }
    let up = x.parentElement;
    while (up && !name.has(up)) up = up.parentElement;
    const [px, py] = up ? shift(name.get(up)) : [0, 0], [ax, ay] = shift(k), dx = ax - px, dy = ay - py;
    if (Math.abs(dx) + Math.abs(dy) < 1) continue;
    slide(x, { transform: [`translate(${dx}px, ${dy}px)`, "none"] });
  }
}
export function move(root, change, items = () => new Map([...root.querySelectorAll("[data-move]")].map((x) => [x.dataset.move, x]))) {
  const before = spots(items());
  change();
  glide(before, items());
}

/* 숫자 세기: magicui number-ticker의 쓰임을 motion으로 옮긴 것 */
const counts = new WeakMap();
export function count(el, to, write = (n) => Math.round(n).toLocaleString("ko-KR"), start) {
  const from = start ?? counts.get(el)?.now ?? to;
  counts.get(el)?.run?.stop();
  const s = { now: from };
  counts.set(el, s);
  if (still() || from === to) { s.now = to; el.textContent = write(to); return; }
  s.run = animate(from, to, { duration: TIME.number, ease: EASE, onUpdate: (n) => { s.now = n; el.textContent = write(n); } });
}

/* 찾기: cmdk의 점수 매기기. 한글은 낱자로 풀어서 '예사'에도 '예산'이, 'ㅇㅅ'에도 '예산'이 나온다 */
const CHO = "ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ";
const JONG = ["", ..."ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ"];
const JUNG = [..."ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ"];
const each = (s, f) => [...s].map((c) => { const n = c.charCodeAt(0) - 0xac00; return n < 0 || n > 11171 ? c : f(CHO[(n / 588) | 0], JUNG[((n % 588) / 28) | 0], JONG[n % 28]); }).join("");
export const jamo = (s) => each(s, (a, b, c) => a + b + c);
export const initials = (s) => each(s, (a) => a);
export function search(list, query, text = (x) => x.name, more = () => []) {
  const q = query.trim();
  if (!q) return [];
  const onlyCho = [...q].every((c) => CHO.includes(c) || c === " ");
  const score = (s, k) => (onlyCho ? commandScore(initials(s), k, []) : commandScore(jamo(s), k, []));
  const key = onlyCho ? q : jamo(q);
  return list.map((x, i) => [x, Math.max(score(text(x), key), ...more(x).map((m) => score(m, key) * 0.8)), i])
    .filter((r) => r[1] > 0.05).sort((a, b) => b[1] - a[1] || a[2] - b[2]).map((r) => r[0]);
}

/* 파일 놓기: react-dropzone의 판별 코드. 창 어디에 놓아도 받고, 안쪽을 지날 때 깜빡이지 않는다 */
export function dropzone(root, { accept, onOver, onDrop }) {
  const attr = acceptPropAsAcceptAttr(accept);
  const sort = (files) => { const ok = [], no = []; for (const f of files) (fileAccepted(f, attr)[0] ? ok : no).push(f); onDrop(ok, no); };
  let inside = [];
  const leave = () => { inside = []; onOver(false); };
  root.addEventListener("dragenter", (e) => { if (!isEvtWithFiles(e)) return; e.preventDefault(); inside.push(e.target); if (inside.length === 1) onOver(true); });
  root.addEventListener("dragover", (e) => { if (!isEvtWithFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy"; });
  root.addEventListener("dragleave", (e) => {
    if (!inside.length) return;
    inside = inside.filter((x) => root.contains(x));
    const i = inside.indexOf(e.target);
    if (i >= 0) inside.splice(i, 1);
    if (!inside.length) leave();
  });
  root.addEventListener("drop", (e) => { if (!isEvtWithFiles(e)) return; e.preventDefault(); leave(); sort([...e.dataTransfer.files]); });
  return { attr, take: sort };
}
