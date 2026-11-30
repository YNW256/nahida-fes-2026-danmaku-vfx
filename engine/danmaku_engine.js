'use strict';
/* 旅叶知微 · 弹幕排版、物理运动与程序化视效引擎
   时间：每条弹幕在母版里的时间 vt = w - 整体延迟 - 该场微调 + 单条挪动（新增的直接用 vt）。
   排版按 1920×1080 虚拟画面算一次（轨道不重叠、满屏挤掉），播放时只画；导出的就是这份排版。 */
const $ = s => document.querySelector(s);
const V = $('#video'), CV = $('#dm'), TL = $('#tl'), LIST = $('#list');
const VW = 1920, VH = 1080, FIX_DUR = 4;
const DEF_LOOK = {lv: 5, size: 36, speed: 9.5, opacity: .95, area: .55, stroke: 3, line: 1.22, emoji: true, delay: true,
                  preset: 'glow', merge: false, badge: false, special: true, replayTint: false, clock: true, design: 'flow', adapt: true, wall: false,
                  motion: 'pop', density: 16, themes: true, wishFx: true};
const COLORS = ['#FFFFFF', '#FFE08A', '#FFB3C7', '#9FD8FF', '#C9B8FF'];   // 不用片子里的绿，和画面拉开
const MODES = ['scroll', 'top', 'bottom'], MODE_NAME = {scroll: '滚', top: '顶', bottom: '底'};
const SRC_COLOR = {首播: '#84B403', 重播: '#E39B2E', 新增: '#3A8FD8'};
/* 字：全部用阿里妈妈方圆体 Bold Round（可变字体 wght 700、BEVL 100，boot 时用 FontFace 载入成「FYR」）；
   跟画面分开靠暗影 / 描边和颜色 */
const FY = '"FYR","PingFang SC","Apple Color Emoji",sans-serif';
const PRESETS = {
  glow:   {name: '柔光', family: FY, glow: 1},
  stroke: {name: '描边', family: FY, stroke: 1},
};
/* 特殊时段演出样式映射表 */
const SPECIAL = {
  answer:    {suffix: 'check'},                                   // 互动响应：句尾金色打勾徽章
  countdown: {},                                                  // 倒计时段落：保持常规可读大小，避免遮挡画面主体
  confetti:  {grad: ['#FFF4C2', '#FFC4D6'], parts: 'confetti'},   // 庆典祝词：暖粉渐变 + 飘散彩纸
  bounce:    {bounce: true},                                      // 韵律段落：入画轻盈弹跳
  firework:  {grad: ['#FFFDF2', '#FFC94F'], parts: 'spark'},      // 焰火高潮：金白渐变 + 拖尾火花
  cheer:     {prefix: 'heart'},                                   // 应援段落：句前粉色发光应援心
  you:       {},                                                  // 全场共振：触发暖光呼吸脉冲
  farewell:  {speedMul: 1.4, fade: true, fill: '#FFF1D6'},        // 告别寄语：放慢行进并在离开前渐隐
  chorus:    {speedMul: 1.2},                                     // 合唱段落：略微放慢流速
};
const fam = () => (PRESETS[E.look.preset] || PRESETS.glow).family;
const FONT = sz => `700 ${sz}px ${fam()}`;
const BADGE_FONT = sz => `700 ${sz}px ${FY}`;
/* 字形轮廓：pipeline/extract_glyphs.py 从方圆体取出的 Bold Round 轮廓（Safari 的画布不认 BEVL 轴，直接画轮廓哪里都一样） */
let GLY = null; const GLYP = new Map(), RUNS = new Map();
async function loadGlyphs() { try { GLY = await fetch('/glyphs_fyr.json').then(r => r.json()); } catch (e) { GLY = null; console.warn('字形表没载入，退回用字体画', e); } }
const glyphPath = ch => { let p = GLYP.get(ch); if (!p) { p = new Path2D(GLY.glyphs[ch][1]); GLYP.set(ch, p); } return p; };
// 一串字 → 合成一条路径（字体单位）；表里没有的字（emoji 等）记下位置，退回 fillText
function glyphRun(s) {
  let r = RUNS.get(s); if (r) return r;
  if (RUNS.size > 4000) RUNS.clear();
  r = {path: null, miss: [], w: 0};
  for (const ch of graphemes(s)) {
    const g = GLY && GLY.glyphs[ch];
    if (g) { if (!r.path) r.path = new Path2D(); r.path.addPath(glyphPath(ch), new DOMMatrix([1, 0, 0, 1, r.w, 0])); r.w += g[0]; }
    else { r.miss.push([ch, r.w]); r.w += measure(ch, FONT(1000)) / 1000 * (GLY ? GLY.upm : 1000); }
  }
  RUNS.set(s, r); return r;
}
const glyphW = (s, fs) => GLY ? glyphRun(s).w * fs / GLY.upm : measure(s, FONT(fs));
// 用轮廓画一串字：op 'fill' / 'stroke'；fill 可以是颜色或 [上, 下] 两色渐变
function ink(x, op, s, bx, by, fs, fill) {
  if (!GLY) {
    x.font = FONT(fs);
    if (Array.isArray(fill)) { const g = x.createLinearGradient(0, by - fs * .9, 0, by + fs * .1); g.addColorStop(0, fill[0]); g.addColorStop(1, fill[1]); x.fillStyle = g; }
    else if (fill) x.fillStyle = fill;
    return op === 'stroke' ? x.strokeText(s, bx, by) : x.fillText(s, bx, by);
  }
  const r = glyphRun(s), k = fs / GLY.upm;
  if (r.path) {
    x.save(); x.translate(bx, by); x.scale(k, k);
    if (Array.isArray(fill)) { const g = x.createLinearGradient(0, -.9 * GLY.upm, 0, .1 * GLY.upm); g.addColorStop(0, fill[0]); g.addColorStop(1, fill[1]); x.fillStyle = g; }
    else if (fill) x.fillStyle = fill;
    if (op === 'stroke') { x.lineWidth /= k; x.stroke(r.path); } else x.fill(r.path);
    x.restore();
  }
  if (r.miss.length) {
    x.font = FONT(fs); if (fill) x.fillStyle = Array.isArray(fill) ? fill[0] : fill;
    for (const [ch, u] of r.miss) op === 'stroke' ? x.strokeText(ch, bx + u * k, by) : x.fillText(ch, bx + u * k, by);
  }
}
async function loadFont() {
  try {
    const f = new FontFace('FYR', 'url(/AlimamaFangYuanTiVF.ttf)', {weight: '200 700', variationSettings: '"BEVL" 100'});
    await f.load(); document.fonts.add(f);
  } catch (e) { console.warn('方圆体没载入，先用苹方', e); }
}
const MERGE_WIN = 4;   // 同一句：头一条出现后 4 秒内的并进去计数

let D = null, E = null, ready = false;
let all = [], laid = [], laidStarts = [], dropped = 0;
let sel = null, editing = null, undoStack = [];
let tlBase = null, tlHover = null, lastListKey = '';

/* ---------- 工具 ---------- */
const fmt = (t, frac = true) => {
  const neg = t < 0; t = Math.abs(t);
  const h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
  const ss = frac ? s.toFixed(1).padStart(4, '0') : String(Math.floor(s)).padStart(2, '0');
  return (neg ? '−' : '') + (h ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + ss;
};
const clockAt = sec => { const d = new Date(2026, 9, 27, 19, 50, 0); d.setMilliseconds(sec * 1000); return d.toTimeString().slice(0, 8); };
const lowerBound = (a, x) => { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] < x) lo = m + 1; else hi = m; } return lo; };
const getPath = (o, p) => p.split('.').reduce((a, k) => a[k], o);
const setPath = (o, p, v) => { const ks = p.split('.'), last = ks.pop(); ks.reduce((a, k) => a[k], o)[last] = v; };
const round = (v, n = 3) => Math.round(v * 10 ** n) / 10 ** n;
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

/* ---------- 读入 ---------- */
/* 画面视觉密度避让（每 0.5 秒 × 12×16 网格）：
   pipeline/visual_density.py 量的：每 0.5 秒、画面 12 行 × 16 列格子（每格约 120×90），每格细节量 e 和字 / 线量 s（visual_density.py 导出之 busy.json）。
   busyAt(t, x, y)：t 时刻画面上 (x, y) 那一格有多「繁」（0–1，字和线比一般细节分量重）；
   busyNear：前后一秒、拖尾所在的两格平均（画的时候用，免得一闪一闪）；
   busyAlong：一条弹幕在画面上那段时间，拖尾经过的格子（它那一行和上面一行）平均有多繁（排版定特效时用）。特效预览里没有片子，一律当 0。 */
let BUSY = null, BUSYB = null;
async function loadBusy() {
  try { const r = await fetch('/busy.json'); if (!r.ok) return; BUSY = await r.json();
    if (BUSY.b64) { const s = atob(BUSY.b64); BUSYB = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) BUSYB[i] = s.charCodeAt(i); BUSY.b64 = null; } }
  catch (e) { BUSY = BUSYB = null; }
}
const BZ = {e0: .15, e1: .4, s0: .05, s1: .2};                      // 按整片纹理边缘占比 e 与字幕/名单硬边占比 s 的分布标定阈值
function busyAt(t, x, y) {
  if (!BUSYB || (window.LAB && LAB.on)) return 0;
  const R = BUSY.rows, C = BUSY.cols, i = Math.max(0, Math.min(BUSY.n - 1, Math.round(t * BUSY.fps)));
  const r = Math.max(0, Math.min(R - 1, Math.floor(y / (VH / R)))), c = Math.max(0, Math.min(C - 1, Math.floor(x / (VW / C))));
  const v = BUSYB[(i * R + r) * C + c], s = (v >> 4) / 15 * .3, e = (v & 15) / 15 * .5;
  return c01(.3 * smooth(BZ.e0, BZ.e1, e) + .9 * smooth(BZ.s0, BZ.s1, s));   // 字和线为主，一般纹理分量轻
}
function busyNear(t, x, y) { let s = 0; for (const d of [-1, -.5, 0, .5, 1]) s += busyAt(t + d, x, y) + busyAt(t + d, x + 120, y); return s / 10; }
function busyAlong(x) {
  const fs = x.m.fs, cy = x.y - fs * .36; let s = 0, n = 0;
  for (let t = x.t + .3; t < x.t + x.S - .3; t += .5) {
    const tx = x.X0 - (t - x.t) * x.v + x.m.w + fs * 1.5; if (tx < 0 || tx > VW) continue;   // 拖尾中段（字尾往后约一个半字）
    s += Math.max(busyAt(t, tx, cy), busyAt(t, tx, cy - fs * .9)); n++;
  }
  return n ? s / n : 0;
}
async function boot() {
  try {
    const [d, e, info] = await Promise.all(['/data/danmaku', '/api/edits', '/api/info'].map(u => fetch(u).then(r => r.json())));
    D = d; E = normalize(e); await Promise.all([loadFont(), loadGlyphs(), loadEmotes(), loadBusy()]);
    if (!info.video_ok) stageMsg('没找到本地母版视频文件：\n' + info.video + '\n\n请检查 pipeline/config.json 中的视频路径后刷新页面');
  } catch (err) { $('#saveState').textContent = '读不到数据：本地服务器未启动？'; return; }
  buildRules(); bindUI(); syncControls(); rebuild();
  ready = true; $('#saveState').textContent = '没有改动';
  requestAnimationFrame(frame);
}
// 配置版本兼容迁移
function migrateLook(l) {
  if (!l) return {};
  if (l.lv === DEF_LOOK.lv) return l;
  if (l.lv === 4) return Object.assign({}, l, {lv: DEF_LOOK.lv, badge: false});
  return {emoji: l.emoji ?? true, clock: l.clock ?? true, special: l.special ?? true, replayTint: !!l.replayTint};
}
function normalize(e) {
  const hide = {}; D.rules.forEach(r => hide[r.tag] = true);
  return {
    v: 1, lag: e.lag ?? 0,
    fine: Object.assign({首播: D.sources['首播'].default_fine || 0, 重播: D.sources['重播'].default_fine || 0}, e.fine || {}),
    srcOn: Object.assign({首播: true, 重播: true, 新增: true}, e.srcOn || {}),
    hideTags: Object.assign(hide, e.hideTags || {}),
    ov: e.ov || {}, added: e.added || [], nextAdd: e.nextAdd || 1, seen: e.seen || {},
    // 第四版换了呈现方式和字体：之前存的样式只留几个开关，其余用新默认
    look: Object.assign({}, DEF_LOOK, migrateLook(e.look)),
  };
}

/* ---------- 解析每一条 ---------- */
const BIG_K = /_|表情包|·/;
/* 表情图片预加载器：从 D.emote.size 读取尺寸并分配 PUA 映射，
   小表情在文字里换成私用区字符（每张图一个），排版时认出来画图；整条大表情（it.sticker）画成一张图，方图占两行高 */
const EMO_IMG = {}, EMO_PUA = {}, EMO_OF = {};
async function loadEmotes() {
  const files = Object.keys((D.emote || {}).size || {});
  files.forEach((f, i) => { const ch = String.fromCodePoint(0xE000 + i); EMO_PUA[f] = ch; EMO_OF[ch] = f; });
  await Promise.all(files.map(f => new Promise(res => { const im = new Image(); im.onload = () => { EMO_IMG[f] = im; res(); }; im.onerror = res; im.src = '/emote/' + f; })));
}
function emojify(text, img = false) {
  if (!E.look.emoji) return text;
  const inl = img && D.emote ? D.emote.inline : null;
  const onlyBig = /^(\s*\[[^\]]+\]\s*)+$/.test(text) && [...text.matchAll(/\[([^\]]+)\]/g)].every(m => BIG_K.test(m[1]));
  return text.replace(/\[([^\]]+)\]/g, (m, k) => {
    if (inl && inl[m] && EMO_IMG[inl[m]]) return EMO_PUA[inl[m]];
    if (D.emoji[k]) return D.emoji[k];
    if (BIG_K.test(k)) return onlyBig ? '[' + k.split(/[_·]/).pop() + ']' : '';
    return m;
  }).replace(/([!！?？~～。.…])\1{3,}/g, '$1$1$1').replace(/\s{2,}/g, ' ').trim();   // 连续标点最多留 3 个
}
function resolve(it, added) {
  const id = String(it.id), o = E.ov[id] || {}, src = added ? '新增' : it.src;
  // 强画面对齐标记（it.snap != null）直接使用目标画面时刻，不叠加全局时间偏移
  const vt = (added ? it.vt : it.snap != null ? it.snap : it.w - E.lag - (E.fine[src] || 0)) + (o.dt || 0);
  const text = o.text ?? it.text, disp = emojify(text), tags = added ? [] : it.tags;
  const stk = !added && E.look.emoji && it.sticker && EMO_IMG[it.sticker] && o.text == null ? it.sticker : null;
  const idisp = stk ? null : emojify(text, true);
  const tagHit = tags.filter(t => E.hideTags[t]);
  let show = o.hide === true ? false : o.hide === false ? true : tagHit.length === 0;
  let why = '';
  if (!show) why = o.hide === true ? '手动隐藏' : '筛掉：' + tagHit.join('、');
  if (!E.srcOn[src]) { show = false; why = '这一场关着'; }
  if (show && !disp && !stk) { show = false; why = '只有大表情'; }
  return {id, added, src, vt, text, orig: added ? null : it.text, disp, idisp, stk, tags, show, why, dropped: false,
          mode: o.mode || 'scroll', color: o.color || '#FFFFFF', ov: o, clock: it.clock || '',
          anchor: it.anchor || '', note: it.note || '', was: it.was || null, badge: it.badge || null};
}
function resolveAll() {
  const out = D.items.map(it => resolve(it, false)).concat(E.added.map(a => resolve(a, true)));
  return out.sort((a, b) => a.vt - b.vt);
}

/* ---------- 排版（1920×1080） ---------- */
const meas = document.createElement('canvas').getContext('2d');
const wcache = new Map();
function measure(t, font) {
  const key = font + '\u0001' + t; let w = wcache.get(key);
  if (w === undefined) { meas.font = font; w = meas.measureText(t).width; if (wcache.size > 30000) wcache.clear(); wcache.set(key, w); }
  return w;
}
function textW(t) { return measure(t, FONT(E.look.size)); }
// 特殊时段：每条落在哪个时段、用哪种样式
function attachSpecials() {
  for (const s of D.specials || []) if (s.匹配 && !s._re) s._re = new RegExp(s.匹配);
  for (const r of all) {
    r.sp = null; r.st = {};
    if (!E.look.special) continue;
    for (const s of D.specials || []) {
      if (r.vt < s.a || r.vt >= s.b) continue;
      if (s._re && !s._re.test(r.text)) continue;
      if (s.锚点 && !(r.anchor || '').includes(s.锚点)) continue;
      r.sp = s; r.st = SPECIAL[s.样式] || {}; break;
    }
  }
}
// 同一句：去掉表情和标点后比较；太短（如「4」）或太长的不合并
const mergeKey = t => {
  const k = t.replace(/\[[^\]]*\]/g, '').replace(/[\s!！~～。.,，?？…、()（）\u{1F000}-\u{1FAFF}☀-➿️]/gu, '');
  return k.length >= 2 && k.length <= 14 ? k : null;
};
// 一条弹幕各部分的宽度：胶囊边距 + 徽章 + 前缀 + 正文 + 后缀（打勾 / ×次数）
function metrics(r, head) {
  const L = E.look, st = r.st, fs = L.size * (st.pop ? 2.6 : 1);
  const m = {fs, textW: measure(r.disp, FONT(fs)), badgeW: 0, preW: 0, sufW: 0, padX: 0};
  if (L.badge && r.badge) m.badgeW = measure(r.badge, BADGE_FONT(fs * .5)) + fs * .9 + fs * .28;
  if (st.prefix) m.preW = fs * .95;
  if (st.suffix === 'check') m.sufW = fs * 1.05;
  if (head) m.sufW += measure('×99', FONT(fs * .72)) + fs * .3;
  if ((PRESETS[L.preset] || {}).pill) m.padX = fs * .42;
  else if (L.design === 'live' && L.badge && r.badge) m.padX = fs * .3;
  m.w = m.padX * 2 + m.badgeW + m.preW + m.textW + m.sufW;
  return m;
}
let merged = 0;
/* ---------- 旅叶模式：按内容分流，控制疏密 ----------
   祝福（生日快乐、明年见、比心…）→ 一粒半调网点的光，从画面两侧底部升起；措辞有个性的带着小字（带字祝福光）
   有分量的话（长句、主创的话）→ 左下 / 右下两个位置逐字写出来，读完再淡去（留言）
   短反应 → 仍从右往左飘，只走上部几行（飘屏）；挤不下的单字反应直接精简掉 */
const CREAM = '#FFF8E3', INK = '#0C0E06';
const WISH_RE = /生日快乐|生快|明年见|再见|再会|下次见|比心|爱你|喜欢你|天天开心|万岁|祝|永远/;
const EMO_WISH = /[🫶😍🌹👏📣💕🎂🎉🤩❤♥🍰]/u;
const PLAIN = new Set(['纳西妲生日快乐', '生日快乐', '生日快乐纳西妲', '明年见', '妲家明年见', '纳西妲宝宝生日快乐', '妲宝生日快乐', '纳西达生日快乐', '明年再见', '纳西妲明年见', '妲妲生日快乐', '纳西妲生日快乐呀']);
const plainKey = t => t.replace(/[\s!！~～。.,，?？…、()（）\u{1F000}-\u{1FAFF}☀-➿️]/gu, '');
const ROLE_NAME = {react: '飘屏', wall: '祝福弹幕墙', light: '祝福光', lantern: '带字祝福光', note: '留言（逐字写出）', pop: '倒计时弹出'};
const NOTE_FONT = sz => `${sz}px "LXGW WenKai Medium","LXGW WenKai","Noto Sans SC Medium",serif`;
const NOTE = {fs: 34, lh: 48, maxW: 640, cps: 15, x: 130, bottom: .86};
let lights = [], lightStarts = [], notes = [], noteStarts = [], thinned = 0;
const inCredits = t => D.segments.some(s => s.name === '片尾名单' && t >= s.a - 2 && t < s.b);
function roleOf(r) {
  if (r.st.pop || r.st.suffix === 'check' || r.st.bounce) return 'react';   // 对准画面的那几类保持原样
  const d = r.disp, n = plainKey(d);
  if (!n) return EMO_WISH.test(d) ? 'light' : 'react';
  if (WISH_RE.test(d) && n.length <= 16) return PLAIN.has(n) ? 'light' : 'lantern';
  if (n.length >= 13 || (r.badge && E.look.badge && n.length >= 8)) return 'note';
  return 'react';
}
function lanternText(d) { let k = 0; d = d.replace(/\p{Extended_Pictographic}️?/gu, m => (++k <= 2 ? m : '')).trim(); return [...d].length > 18 ? [...d].slice(0, 17).join('') + '…' : d; }
function wrapNote(text) {             // 按总长均分成 1–3 行，标点不放行首
  const f = NOTE_FONT(NOTE.fs), total = measure(text, f), n = Math.min(3, Math.ceil(total / NOTE.maxW));
  if (n <= 1) return [text];
  const target = total / n, lines = []; let cur = '';
  for (const ch of text) {
    if (lines.length < n - 1 && cur && measure(cur + ch, f) > target * 1.04 && !/[，。！？、,.!?…）)」』~～]/.test(ch)) { lines.push(cur); cur = ch; }
    else cur += ch;
  }
  lines.push(cur);
  const last = lines.length - 1;
  while (measure(lines[last], f) > NOTE.maxW * 1.05 && lines[last].length > 2) lines[last] = lines[last].slice(0, -2) + '…';
  return lines;
}
function layoutTour() {
  const L = E.look, fs = L.size, lh = Math.round(fs * L.line), pad = 14, gap = fs * .6;
  const nl = Math.max(1, Math.floor((VH * Math.min(L.area, .42) - pad) / lh));
  const scroll = new Array(nl).fill(null), delays = L.delay ? [0, .25, .5, .75, 1, 1.5] : [0];
  const slotEnd = [-1e9, -1e9], sideLast = [-1e9, -1e9], popN = new Map();
  attachSpecials();
  laid = []; lights = []; notes = []; dropped = 0; merged = 0; thinned = 0;
  for (const r of all) {
    r.role = null; r.mergedInto = null; r.thinned = false;
    if (!r.show) continue;
    const st = r.st, sp = r.sp ? r.sp.样式 : '';
    if (st.pop) {
      const k = popN.get(r.anchor) || 0; popN.set(r.anchor, k + 1);
      const m = metrics(r, false);
      laid.push({r, t: r.vt, lane: -1, w: m.w, m, v: 0, S: .95, y: 250, popK: k, pop: true}); r.role = 'pop'; continue;
    }
    let role = r.mode === 'scroll' ? roleOf(r) : 'react';
    if (role === 'light' || role === 'lantern') {
      let side = hash(r.id, 1) < .5 ? 0 : 1, text = null;
      if (role === 'lantern' && !inCredits(r.vt)) {     // 同一侧带字的至少隔 0.55 秒，不然字叠在一起；两侧都忙就只剩光；片尾名单期间不带字
        const gapT = sp === 'farewell' ? .45 : .55;
        if (r.vt - sideLast[side] < gapT && r.vt - sideLast[1 - side] >= gapT) side = 1 - side;
        if (r.vt - sideLast[side] >= gapT) { text = lanternText(r.disp); sideLast[side] = r.vt; }
      }
      const D = sp === 'firework' ? 3.4 : sp === 'farewell' ? 8.5 : sp === 'chorus' ? 7 : 6;
      lights.push({r, t: r.vt, side, D, text, sp, tw: text ? measure(text, FONT(28)) : 0});
      r.role = text ? 'lantern' : 'light'; continue;
    }
    if (role === 'note' && !inCredits(r.vt)) {           // 两个留言位，空出来就写；等 4 秒还没位置就改成飘屏；片尾名单期间不写（会压到小票）
      const lines = wrapNote(r.disp), n = lines.join('').length;
      const dur = n / NOTE.cps + Math.min(5.5, Math.max(2.5, 1.8 + n * .07)) + .7;
      let ok = false;
      for (const d of [0, .5, 1, 1.5, 2, 3, 4]) {
        const t = r.vt + d, s = slotEnd[0] <= slotEnd[1] ? 0 : 1;
        if (slotEnd[s] <= t) { notes.push({r, t, slot: s, dur, lines}); slotEnd[s] = t + dur + .5; ok = true; break; }
      }
      if (ok) { r.role = 'note'; continue; }
    }
    const m = metrics(r, false), w = m.w, S = L.speed * (st.speedMul || 1), v = (VW + w) / S;
    let ok = false;
    for (const d of delays) {
      const t = r.vt + d;
      for (let l = 0; l < nl && !ok; l++) {
        const p = scroll[l];
        if (p && (t < p.t + (p.w + gap) / p.v || (t < p.t + p.S && VW - (p.t + p.S - t) * v < gap))) continue;
        const e = {r, t, lane: l, w, m, v, S, y: pad + l * lh + fs * .92};
        scroll[l] = e; laid.push(e); ok = true;
      }
      if (ok) break;
    }
    if (ok) r.role = 'react';
    else if (plainKey(r.disp).length <= 2) { thinned++; r.thinned = true; }
    else { dropped++; r.dropped = true; }
  }
  laid.sort((a, b) => a.t - b.t); laidStarts = laid.map(x => x.t);
  lights.sort((a, b) => a.t - b.t); lightStarts = lights.map(x => x.t);
  notes.sort((a, b) => a.t - b.t); noteStarts = notes.map(x => x.t);
}
/* ---------- 热闹模式：全部是飘的弹幕，设计做在弹幕自己身上 ----------
   · 高潮铺满：按前后 6 秒的弹幕量调可用行数，平时只走上半屏，祝福最密的时候铺满整屏
   · 祝福弹幕墙：2.5 秒内涌来 5 条以上祝福，排成一道斜墙，每 0.1 秒进一条、逐行往下（从这一波最后一条的时刻开始，不会比发送早）
   · 祝福上色：用妲站色板（奶白、浅绿、嫩绿、金黄、粉）；普通反应是奶白
   · 主创的弹幕照样飘，带徽章和一圈细边 */
const WISH_COLORS = ['#FFF8E3', '#E2ECC6', '#FFDE63', '#FFC4D6', '#F7FCE8', '#FFE9A8'];   // 片子大多是绿的：祝福用暖色，只留一档很浅的绿
let wallN = 0;
function layoutLive() {
  const L = E.look, fs = L.size, lh = Math.round(fs * L.line), pad = 14, gap = fs * .6;
  const maxL = Math.max(1, Math.floor((VH * .95 - pad) / lh)), minL = Math.max(1, Math.min(maxL, Math.floor((VH * L.area - pad) / lh)));
  attachSpecials();
  lights = []; lightStarts = []; notes = []; noteStarts = []; thinned = 0;
  laid = []; dropped = 0; merged = 0; wallN = 0;
  for (const r of all) { r.wall = null; r.role = null; r.mergedInto = null; r.wc = null; }
  // 1. 弹幕量 → 当时能用几行
  const dur = Math.ceil(D.master.duration) + 2, pre = new Float32Array(dur + 1), cnt = new Float32Array(dur);
  for (const r of all) if (r.show) { const k = Math.floor(r.vt); if (k >= 0 && k < dur) cnt[k]++; }
  for (let k = 0; k < dur; k++) pre[k + 1] = pre[k] + cnt[k];
  const dens = t => { const k = Math.max(0, Math.min(dur - 1, Math.floor(t))); return pre[Math.min(dur, k + 7)] - pre[Math.max(0, k - 6)]; };
  const inFull = t => (D.full || []).some(w => t >= w.a && t < w.b);   // 只在庆祝时段铺满（数据/特殊时段.json 的「铺满时段」），不挡嘉宾口播、字幕和片尾小票
  const lanesAt = t => L.adapt && inFull(t) ? Math.round(minL + (maxL - minL) * Math.min(1, Math.max(0, (dens(t) - 12) / 26))) : minL;
  // 2. 祝福和弹幕墙
  const isWish = r => r.show && r.mode === 'scroll' && !r.anchor && !r.st.pop && WISH_RE.test(r.disp) && (n => n.length >= 2 && n.length <= 16)(plainKey(r.disp));
  const ws = all.filter(isWish);
  for (const r of ws) r.wc = WISH_COLORS[Math.floor(hash(r.id, 11) * WISH_COLORS.length)];
  if (L.wall) {
    let i = 0, wave = 0;
    while (i < ws.length) {
      let j = i; while (j + 1 < ws.length && ws[j + 1].vt - ws[i].vt <= 2.5) j++;
      if (j - i + 1 >= 5) {
        const t0 = ws[j].vt;
        for (let k = 0; k <= j - i; k++) { const r = ws[i + k]; r.wall = {k, n: j - i + 1, t: t0 + k * .1, wave}; r.wc = WISH_COLORS[(k + wave * 2) % WISH_COLORS.length]; }
        wave++; wallN += j - i + 1; i = j + 1;
      } else i++;
    }
  }
  // 3. 排轨道：每行存已放的弹幕，新的一条和前后几条都不能追尾
  const lanes = Array.from({length: maxL}, () => []);
  const clash = (a, b) => { if (a.t > b.t) [a, b] = [b, a]; return b.t < a.t + (a.w + gap) / a.v || (b.t < a.t + a.S && VW - (a.t + a.S - b.t) * b.v < gap); };
  const free = (l, e) => { for (const p of lanes[l]) if (Math.abs(p.t - e.t) < 16 && clash(p, e)) return false; return true; };
  const delays = L.delay ? [0, .25, .5, .75, 1] : [0], popN = new Map(), topEnd = new Array(maxL).fill(-1e9), botEnd = new Array(maxL).fill(-1e9);
  const order = all.filter(r => r.show).map(r => [r, r.wall ? r.wall.t : r.vt]).sort((a, b) => a[1] - b[1]);
  for (const [r, tt] of order) {
    const st = r.st;
    if (st.pop) {
      const k = popN.get(r.anchor) || 0; popN.set(r.anchor, k + 1);
      const m = metrics(r, false); laid.push({r, t: r.vt, lane: -1, w: m.w, m, v: 0, S: .95, y: 250, popK: k, pop: true}); r.role = 'pop'; continue;
    }
    const m = metrics(r, false), S = L.speed * (st.speedMul || 1) * (L.badge && r.badge ? 1.12 : 1), v = (VW + m.w) / S;
    let ok = false;
    if (r.mode === 'scroll') {
      const tries = r.wall ? [0, .2, .4, .6, .8, 1, 1.4, 1.8, 2.4] : delays;
      for (const d of tries) {
        const t = tt + d, nl = lanesAt(t), base = r.wall ? (r.wall.wave * 5 + r.wall.k) % nl : 0;
        for (let q = 0; q < nl && !ok; q++) {
          const l = (base + q) % nl, e = {r, t, lane: l, w: m.w, m, v, S, y: pad + l * lh + fs * .92};
          if (free(l, e)) { lanes[l].push(e); laid.push(e); ok = true; }
        }
        if (ok) break;
      }
    } else {
      const ends = r.mode === 'top' ? topEnd : botEnd;
      for (let l = 0; l < minL && !ok; l++) {
        if (ends[l] > tt) continue; ends[l] = tt + FIX_DUR;
        const y = r.mode === 'top' ? pad + l * lh + fs * .92 : VH - pad - l * lh - fs * .3;
        laid.push({r, t: tt, lane: l, w: m.w, m, v: 0, S: FIX_DUR, y}); ok = true;
      }
    }
    if (ok) r.role = r.wall ? 'wall' : 'react'; else { dropped++; r.dropped = true; }
  }
  laid.sort((a, b) => a.t - b.t); laidStarts = laid.map(x => x.t);
}
/* ---------- 「流动」模式（第四版，默认） ----------
   1. 全部是会飘的弹幕，字全用方圆体 Bold Round（wght 700、BEVL 100）。
   2. 疏密：按「同屏大约几条」限速，一条条均匀放出（只推迟、不提前）；高峰时放不下的、重复的祝福精简掉；
      轨道挑离刚放出的弹幕最远的一行，所以上下也是匀的。
   3. 出现 / 消失：每个字过入口线（离右边 120）时单独入场，过出口线（离左边 120）时单独退场；
      动作全用阻尼弹簧和缓动曲线按时间算，不用线性。 */
const FLOW_M = 120;
const MOTIONS = {
  soft:   {name: '柔', desc: '淡入、轻轻浮起；淡出。最安静，适合整场', outDur: .5},
  pop:  {name: '轻弹', desc: '字一个个弹出来，到左边浮起、缩小淡掉', outDur: .42},
  dots: {name: '网点', desc: '半调网点显影，到左边散成网点', outDur: .5},
  wind: {name: '随风', desc: '被阵风吹进来、错落着落定；到左边随风加速飘走', outDur: 1.5},
  flip:   {name: '翻牌', desc: '像翻牌器一样翻下来，碰到挡板弹两下', outDur: .25},
  warp:   {name: '疾驰', desc: '拖着速度线冲进来，加速冲出去', outDur: .4},
  pixel:  {name: '方块', desc: '一格一格长出来，退场碎成方块粒子', outDur: .8},
  decode: {name: '解码', desc: '先闪过乱码再显出字，退场像信号故障', outDur: .38},
  hit:    {name: '打击', desc: '像音符一样落下，落地有判定光', outDur: .5},
  hop:    {name: '猫跳', desc: '一个个字跳进来，落地压扁再弹回', outDur: .45},
  comet:  {name: '流星', desc: '从右上拖着彗尾划进来', outDur: .5},
  none: {name: '无', desc: '普通弹幕：从画面右边进、左边出', outDur: 0},
};
const SEGR = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('zh', {granularity: 'grapheme'}) : null;
const graphemes = s => SEGR ? Array.from(SEGR.segment(s), x => x.segment) : [...s];
// 阻尼弹簧的阶跃响应：0 → 1，w 角频率，z 阻尼比（< 1 会冲过头再回来）
function spring(t, w = 15, z = .6) {
  if (t <= 0) return 0;
  const wd = w * Math.sqrt(1 - z * z);
  return 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + z * w / wd * Math.sin(wd * t));
}
const c01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
const eOut3 = p => 1 - (1 - p) ** 3, eIn2 = p => p * p, eIn3 = p => p * p * p;
const motionKey = () => MOTIONS[E.look.motion] ? E.look.motion : 'pop';
const FX_NAME = {motes: '光尘', sparkle: '星光', hearts: '爱心', notes: '音符', fireflies: '萤火', streak: '速度线', pixels: '方块碎屑', comet: '流星尾', flipchar: '翻一个字', glitch: '闪乱码', beat: '打击', hopchar: '跳一个字',
  ribbon: '丝带', halftone: '网点拖尾', stardust: '星尘', blossoms: '小花', bubbles: '气泡', ripple: '涟漪', datarain: '数据雨', orbit: '环绕光点', burst: '小烟花', popper: '礼花', butterfly: '蝴蝶', shooting: '流星'};
const fxLabel = f => (Array.isArray(f) ? f : [f]).map(k => FX_NAME[k] || k).join('、');

// 一条弹幕拆成一个个「字」：主创小字标注、应援心、正文每个字、打勾
function flowMetrics(r) {
  const L = E.look, st = r.st || {}, fs = L.size * (st.pop ? 2.6 : 1), toks = [];
  let x = 0;
  if (L.badge && r.badge) {
    const f2 = Math.round(fs * .5), w = glyphW(r.badge, f2);
    toks.push({k: 'label', s: r.badge, fs: f2, x, w, dy: -(fs - f2) * .36}); x += w + fs * .28;
  }
  if (st.prefix === 'heart') { toks.push({k: 'heart', s: '♥', fs: Math.round(fs * .9), x, w: fs * .8, dy: 0}); x += fs * .95; }
  let span = 1;
  if (r.stk) {                                              // 整条大表情：方图占两行高，文字型的（冲鸭、赞）一行高
    const [iw, ih] = D.emote.size[r.stk], wide = iw / ih >= 1.8, h = wide ? fs * 1.3 : 2 * Math.round(fs * L.line) - fs * .22;
    toks.push({k: 'img', s: r.stk, fs, x, w: h * iw / ih, ih: h, dy: 0}); x += h * iw / ih; if (!wide) span = 2;
  } else for (const g of graphemes(r.idisp || r.disp)) {
    const f = EMO_OF[g];
    if (f) { const [iw, ih] = D.emote.size[f], h = fs * 1.12, w = h * Math.min(2.6, iw / ih); toks.push({k: 'img', s: f, fs, x: x + fs * .05, w, ih: h, dy: 0}); x += w + fs * .1; continue; }
    const w = glyphW(g, fs);
    if (g.trim()) toks.push({k: 'ch', s: g, fs, x, w, dy: 0});
    x += w;
  }
  if (st.suffix === 'check') { toks.push({k: 'check', s: '✓', fs, x: x + fs * .14, w: fs * .76, dy: 0}); x += fs * 1.05; }
  toks.forEach((t, i) => { t.i = i; t.h = hash(r.id, 60 + i); });
  return {fs, toks, w: x, textW: x, span};
}

/* 节目动效表：数据/特殊时段.json 的「节目动效」（prepare.py 带进 弹幕.json 的 themes）。「段」是对节目名的正则 */
let THEMES = [];
function buildThemes() {
  THEMES = [];
  for (const e of ((D.themes || {}).表 || [])) {
    let re; try { re = new RegExp(e.段); } catch (err) { continue; }
    for (const sg of D.segments) if (re.test(sg.name))
      THEMES.push({a: e.a ?? sg.a, b: e.b ?? sg.b, seg: sg.name, name: e.名称 || '', mo: e.出入场, fx: e.粒子 || null, give: e.给 ? new RegExp(e.给) : null, p: e.比例 ?? 1});
  }
}
const themeAt = t => { if (!E.look.themes) return null; for (const th of THEMES) if (t >= th.a && t < th.b) return th; return null; };
let flowThin = 0;
function layoutFlow() {
  const L = E.look, fs = L.size, lh = Math.round(fs * L.line), pad = 22, gap = fs * .9;
  // 出入场：开了「按节目换动效」就按 数据/特殊时段.json 的「节目动效」表，没写的节目用表里的默认（柔）；关了就整场用选中的那种
  buildThemes();
  const baseMo = L.themes ? ((D.themes || {}).默认 || 'soft') : motionKey();
  const moAt = t => { const th = themeAt(t); return th && MOTIONS[th.mo] ? th.mo : baseMo; };
  const X0of = mo => mo === 'none' ? VW : VW - FLOW_M, X1of = mo => mo === 'none' ? 0 : FLOW_M;   // 普通弹幕从画面边上进出，其他留 120 边距
  const X0 = VW, X1 = 0;
  const maxL = Math.max(1, Math.floor((VH * .9 - pad) / lh)), minL = Math.max(1, Math.min(maxL, Math.floor((VH * L.area - pad) / lh)));
  attachSpecials();
  lights = []; lightStarts = []; notes = []; noteStarts = []; thinned = 0; flowThin = 0;
  laid = []; dropped = 0; merged = 0; wallN = 0;
  for (const r of all) { r.wall = null; r.role = null; r.mergedInto = null; r.wc = null; r.thinned = false; }
  const inFull = t => (D.full || []).some(w => t >= w.a && t < w.b);       // 庆祝时段（数据/特殊时段.json 的「铺满时段」）
  const nlAt = t => L.adapt && inFull(t) ? maxL : minL;
  const stay = L.speed * (X0 - X1 + 320) / (VW + 320);                        // 一条在屏上大约待几秒
  const rateAt = t => L.density * (L.adapt && inFull(t) ? 1.5 : 1) / stay;   // 每秒最多放几条
  const isWish = r => r.show && r.mode === 'scroll' && !r.st.pop && WISH_RE.test(r.disp) && (n => n.length >= 2 && n.length <= 16)(plainKey(r.disp));
  for (const r of all) if (isWish(r)) r.wc = WISH_COLORS[Math.floor(hash(r.id, 11) * WISH_COLORS.length)];

  const lanes = Array.from({length: maxL}, () => []);
  const tailAt = (e, t) => e.X0 - (t - e.t) * e.v + e.w;
  // 同一行：后来的进场时，前一条的尾巴要让开；后来的更快的话，前一条退场完之前不能追上
  const clash = (a, b) => {
    if (b.t < a.t + (a.w + gap) / a.v) return true;
    if (b.v > a.v) { const te = a.t + (a.X0 - a.X1 + a.w) / a.v + a.od; if (te > b.t && b.X0 - (te - b.t) * b.v < tailAt(a, te) + gap) return true; }
    return false;
  };
  const free = (l, e) => { const a = lanes[l]; for (let i = a.length - 1; i >= 0; i--) { const p = a[i]; if (e.t - p.t > 25) break; if (p.t <= e.t ? clash(p, e) : clash(e, p)) return false; } return true; };
  // 挑行：离入口近的弹幕所在的行和它上下两行「挤」，挑最不挤的空行
  const pick = (e, nl) => {
    let best = -1, bs = 1e9;
    const sp = e.m.span || 1;                                             // 方的大表情占两行
    for (let l = 0; l + sp - 1 < nl; l++) {
      e.lane = l; if (!free(l, e) || (sp > 1 && !free(l + 1, e))) continue;
      const ly = pad + l * lh + fs * .92;                                 // 避让片子里的大字（数据/特殊时段.json 的「避让」）
      if ((D.avoid || []).some(z => z.a < e.t + e.S && z.b > e.t && ly + (sp - 1) * lh + fs * .3 > z.y0 && ly - fs * 1.02 < z.y1)) continue;
      let s = l * .012 + hash(e.r.id, 40 + l) * .05;
      for (let i = laid.length - 1; i >= 0 && i >= laid.length - 60; i--) {
        const p = laid[i]; if (p.lane < 0 || p.r.mode !== 'scroll') continue;
        if (e.t - p.t > 16) break;
        const tail = tailAt(p, e.t); if (tail < p.X1) continue;
        const dl = l - p.lane; s += Math.exp(-Math.max(0, p.X0 - tail) / (VW * .28)) * Math.exp(-dl * dl / 3);
      }
      if (s < bs) { bs = s; best = l; }
    }
    return best;
  };

  const order = all.filter(r => r.show).sort((a, b) => a.vt - b.vt);
  const lastKey = new Map(), popN = new Map(), topEnd = new Array(maxL).fill(-1e9), botEnd = new Array(maxL).fill(-1e9);
  let next = -1e9;
  for (const r of order) {
    const st = r.st;
    if (st.pop) {
      const k = popN.get(r.anchor) || 0; popN.set(r.anchor, k + 1);
      const m = flowMetrics(r); laid.push({r, t: r.vt, lane: -1, w: m.w, m, v: 0, S: 1.05, y: 250, popK: k, pop: true, flow: true, mo: moAt(r.vt)}); r.role = 'pop'; continue;
    }
    const m = flowMetrics(r);
    if (r.mode !== 'scroll') {
      const ends = r.mode === 'top' ? topEnd : botEnd; let ok = false;
      for (let l = 0; l < minL && !ok; l++) {
        if (ends[l] > r.vt) continue; ends[l] = r.vt + FIX_DUR;
        const y = r.mode === 'top' ? pad + l * lh + fs * .92 : VH - pad - l * lh - fs * .3;
        laid.push({r, t: r.vt, lane: -2, w: m.w, m, v: 0, S: FIX_DUR, y, flow: true, mo: moAt(r.vt)}); ok = true; r.role = 'react';
      }
      if (!ok) { dropped++; r.dropped = true; }
      continue;
    }
    const v = (VW + m.w) / (L.speed * (st.speedMul || 1));
    const exact = (r.anchor || '').startsWith('对准');                         // 对准画面的不排队
    const key = r.wc ? plainKey(r.disp) : null, dup = key && lastKey.has(key) && r.vt - lastKey.get(key) < 10;
    const maxD = exact ? .45 : dup ? 1 : r.wc ? 4.5 : 3;
    let placed = null;
    for (let t = exact ? r.vt : Math.max(r.vt, next); t <= r.vt + maxD + 1e-6; t += .15) {
      const mo = moAt(t), od = MOTIONS[mo].outDur, th = themeAt(t);
      const fxOn = th && th.fx && (!th.give || th.give.test(r.disp)) && hash(r.id, 77) < th.p;
      const fxPick = fxOn ? (Array.isArray(th.fx) ? th.fx[Math.floor(hash(r.id, 76) * th.fx.length)] : th.fx) : null;
      const ex0 = X0of(mo), ex1 = X1of(mo);
      const e = {r, t, lane: 0, w: m.w, m, v, S: (ex0 - ex1 + m.w) / v + od + .05, X0: ex0, X1: ex1, y: 0, flow: true, mo, od,
                 fx: fxPick && !MICRO_FX[fxPick] ? fxPick : null, microKind: fxPick && MICRO_FX[fxPick] ? fxPick : null};
      const l = pick(e, nlAt(t)); if (l < 0) continue;
      e.lane = l; e.y = pad + l * lh + fs * .92 + ((m.span || 1) - 1) * lh / 2; placed = e; break;
    }
    if (!placed) { r.thinned = true; r.dropped = true; flowThin++; continue; }
    lanes[placed.lane].push(placed); if ((m.span || 1) > 1) lanes[placed.lane + 1].push(placed); laid.push(placed); r.role = 'react';
    // 画面越繁，特效越少；灵蕴拖尾更要让（画面繁就换成这个节目的别的效果，留下的也降档、调暗，见 fx_nahida.js 的 lyVariant）
    const bz = busyAlong(placed); placed.busy = bz;
    if ((placed.fx || placed.microKind) && hash(r.id, 73) < .6 * smooth(.45, .9, bz)) { placed.fx = null; placed.microKind = null; }
    if (placed.fx === 'lingyun') {
      if (hash(r.id, 75) < .85 * smooth(.18, .65, bz)) {
        const th2 = themeAt(placed.t), alt = (th2 && Array.isArray(th2.fx) ? th2.fx : []).filter(k => k !== 'lingyun'), k2 = alt.length ? alt[Math.floor(hash(r.id, 72) * alt.length)] : null;
        placed.fx = k2 && !MICRO_FX[k2] ? k2 : null; placed.microKind = k2 && MICRO_FX[k2] ? k2 : null;
      } else if (window.lyVariant) placed.ly = lyVariant(r.id, bz);
    }
    let wk = L.wishFx && !placed.fx && !placed.microKind && r.wc && hash(r.id, 78) < (inFull(placed.t) ? .18 : .35) ? WISH_KINDS[Math.floor(hash(r.id, 79) * WISH_KINDS.length)] : null;
    if (wk && hash(r.id, 71) < .6 * smooth(.45, .9, bz)) wk = null;
    if (wk && WISH_FXN[wk]) placed.fx = wk;
    placed.micro = microEvents(placed, placed.microKind || (wk && !WISH_FXN[wk] ? wk : null));
    next = Math.max(next, placed.t + (.7 + .6 * hash(r.id, 5)) / rateAt(placed.t));
    if (key) lastKey.set(key, placed.t);
  }
  laid.sort((a, b) => a.t - b.t); laidStarts = laid.map(x => x.t);
}

/* ---- 画：每个字一张小图（带暗影），按 字 × 颜色 × 缩放 缓存，动的时候只变换小图 ---- */
const SPR = new Map();
function sprite(tk, fill, variant, sk) {   // variant：'' 正常｜'b' 亮底补细黑边｜'y' 暖光｜'g' 只有暗影｜'f' 只有字
  const L = E.look, fk = Array.isArray(fill) ? fill.join('>') : fill;
  const key = tk.k + '|' + tk.s + '|' + tk.fs + '|' + (tk.ih || '') + '|' + fk + '|' + variant + '|' + L.preset + L.stroke + '|' + sk.toFixed(3);
  let sp = SPR.get(key); if (sp) return sp;
  if (SPR.size > 6000) SPR.clear();
  const fs = tk.fs, p = Math.ceil(fs * (variant === 'y' ? 1.6 : variant === 'c' || variant === 'w' ? 1.1 : .62)), W = tk.w + p * 2, ih = tk.ih || 0;
  const asc = p + Math.max(fs * 1.02, fs * .36 + ih / 2), H = asc + Math.max(fs * .3, ih / 2 - fs * .36) + p;   // 图片比字高时画布跟着放大
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(W * sk)); c.height = Math.max(1, Math.ceil(H * sk));
  const x = c.getContext('2d'); x.scale(sk, sk); x.lineJoin = 'round'; x.textBaseline = 'alphabetic';
  paintTok(x, tk, p, asc, fill, variant, sk);
  sp = {c, p, asc, W: c.width / sk, H: c.height / sk}; SPR.set(key, sp); return sp;
}
function paintTok(x, tk, bx, by, fill, variant, sk) {
  const P = PRESETS[E.look.preset] || PRESETS.glow, fs = tk.fs;
  if (tk.k === 'img') {                                     // 表情图片：中心对齐字的中线，带一点暗影；光扫过、解码这些字的效果不给图片
    const im = EMO_IMG[tk.s]; if (!im || variant === 'w' || variant === 'c' || variant === 'g') return;
    if (variant === 'y') { x.shadowColor = 'rgba(255,196,90,1)'; x.shadowBlur = fs * 1.2 * sk; }
    else if (variant !== 'f') { x.shadowColor = 'rgba(0,0,0,.5)'; x.shadowBlur = fs * .16 * sk; }
    x.imageSmoothingQuality = 'high'; x.drawImage(im, bx, by - fs * .36 - tk.ih / 2, tk.w, tk.ih);   // 图片高度用 ih（h 是每个字的随机数） x.shadowColor = 'transparent';
    return;
  }
  if (tk.k === 'check') {                                   // 金色圆点里一个勾
    const cr = fs * .36, cx = bx + tk.w / 2, cy = by - fs * .36;
    if (variant === 'y') { x.shadowColor = 'rgba(255,196,90,1)'; x.shadowBlur = fs * 1.2 * sk; }
    else { x.shadowColor = 'rgba(0,0,0,.6)'; x.shadowBlur = fs * .25 * sk; }
    x.fillStyle = '#FFD45C'; x.beginPath(); x.arc(cx, cy, cr, 0, Math.PI * 2); x.fill(); x.shadowColor = 'transparent';
    x.strokeStyle = '#3B2A00'; x.lineWidth = fs * .08; x.lineCap = 'round'; x.beginPath();
    x.moveTo(cx - cr * .45, cy + cr * .02); x.lineTo(cx - cr * .1, cy + cr * .38); x.lineTo(cx + cr * .5, cy - cr * .35); x.stroke();
    return;
  }
  const s = tk.s;
  x.font = FONT(fs);
  if (tk.k === 'heart' && variant !== 'f' && variant !== 'g') {
    x.shadowColor = 'rgba(255,120,160,.9)'; x.shadowBlur = fs * .5 * sk; x.fillStyle = '#FF8FB1'; x.fillText(s, bx, by); x.shadowColor = 'transparent';
    if (variant === 'y') { x.shadowColor = 'rgba(255,196,90,1)'; x.shadowBlur = fs * 1.2 * sk; x.fillText(s, bx, by); x.shadowColor = 'transparent'; }
    return;
  }
  if (variant === 'w') {                                    // 光扫过：字外一圈暖白的光，奶白的字上也看得见
    if (tk.k !== 'ch' && tk.k !== 'label') return;
    x.shadowColor = 'rgba(255,246,214,1)'; x.shadowBlur = fs * .55 * sk; ink(x, 'fill', s, bx, by, fs, '#FFFFFF'); ink(x, 'fill', s, bx, by, fs, '#FFFFFF');
    x.shadowColor = 'transparent'; return;
  }
  if (variant === 'c') {                                    // 解码：显出来那一下的薄荷色光
    x.shadowColor = 'rgba(140,255,215,1)'; x.shadowBlur = fs * .8 * sk;
    for (let k = 0; k < 2; k++) ink(x, 'fill', s, bx, by, fs, '#E9FFF5');
    x.shadowColor = 'transparent'; return;
  }
  if (variant === 'y') {                                    // 「以及，屏幕前的你」：暖光
    x.shadowColor = 'rgba(255,196,90,1)'; x.shadowBlur = fs * 1.4 * sk;
    for (let k = 0; k < 3; k++) ink(x, 'fill', s, bx, by, fs, '#FFE2A0');
    x.shadowColor = 'transparent'; ink(x, 'fill', s, bx, by, fs, '#FFF1C9'); return;
  }
  if (variant !== 'f') {
    if (P.stroke) {
      x.lineWidth = Math.max(.5, E.look.stroke) * fs / 40 * 1.5; x.strokeStyle = 'rgba(12,14,8,.85)';
      x.shadowColor = 'rgba(0,0,0,.35)'; x.shadowBlur = 4 * sk; x.shadowOffsetY = 2 * sk; ink(x, 'stroke', s, bx, by, fs);
      x.shadowColor = 'transparent'; x.shadowOffsetY = 0;
    } else {                                                // 两层暗影：贴边一层压住亮背景，外圈一层柔化
      if (variant === 'b') { x.lineWidth = fs * .09; x.strokeStyle = 'rgba(0,0,0,.6)'; ink(x, 'stroke', s, bx, by, fs); }
      x.shadowColor = 'rgba(0,0,0,.92)'; x.shadowBlur = fs * .09 * sk; ink(x, 'fill', s, bx, by, fs, '#000');
      x.shadowColor = 'rgba(0,0,0,.7)'; x.shadowBlur = fs * .34 * sk; ink(x, 'fill', s, bx, by, fs, '#000');
      x.shadowColor = 'transparent';
    }
  }
  if (variant === 'g') return;
  ink(x, 'fill', s, bx, by, fs, fill);
}
// 一个字此刻的样子。ain / aout：这个字过入口线 / 出口线以后过了几秒（负数 = 还没到）。返回 null = 不画
function tokState(mo, ain, aout, fs, h) {
  const s = {a: 1, sc: 1, rot: 0, dx: 0, dy: 0, rev: 1, out: false};
  if (mo === 'none') return s;
  if (ain <= 0) return null;
  if (mo === 'pop') {                       // 从小弹到稍大再回落，同时从下面浮上来
    s.sc = .3 + .7 * spring(ain, 17, .5); s.a = eOut3(c01(ain / .14)); s.dy = (1 - spring(ain, 14, .78)) * fs * .34; if (ain < .4) s.pf = ain;   // pf：弹出那一下（光效用）
  } else if (mo === 'wind') {               // 从右下斜着飘进来，冲过一点再落定
    const k = spring(ain, 13, .6); s.dx = (1 - k) * fs * .75; s.dy = (1 - k) * fs * .45;
    s.rot = -(1 - spring(ain, 13, .52)) * (.2 + .1 * h); s.a = eOut3(c01(ain / .22));
  } else if (mo === 'dots') {               // 网点从小长大，把字「印」出来
    s.rev = c01(ain / .5); s.sc = .95 + .05 * spring(ain, 14, .7);
  } else if (mo === 'soft') {               // 柔：淡入，轻轻浮上来（几乎不冲过头）
    s.a = eOut3(c01(ain / .32)); s.dy = (1 - spring(ain, 10, .85)) * fs * .28;
  } else if (mo === 'flip') {               // 翻牌：像翻牌器的一片翻下来，越翻越快，碰到挡板弹两下；每片快慢差一点
    const d = h * .05, T = .17 + h * .04, u = ain - d;
    if (u <= 0) return null;
    let th;
    if (u < T) { const p = u / T; th = (1 - p * p) * Math.PI / 2; }
    else { const v = u - T; th = -.3 * Math.abs(Math.sin(v * 26)) * Math.exp(-v * 13); }
    s.sy = Math.max(.02, Math.cos(th)); s.a = .45 + .55 * Math.cos(Math.min(1.4, Math.abs(th))); s.pivotTop = true;
  } else if (mo === 'warp') {               // 疾驰：拖着速度线冲进来，急刹落定
    const p = c01(ain / .42), e = 1 - (1 - p) ** 4;
    s.dx = (1 - e) * fs * 7; s.sx = 1 + (1 - e) * 1.4; s.a = c01(p * 3.5); s.trail = (1 - e) * fs * 8 + (p < 1 ? fs * .4 : 0);
  } else if (mo === 'pixel') {              // 方块：一格一格长出来（尺寸按六分之一跳）
    const k = spring(ain, 16, .55); s.sc = Math.max(1 / 6, Math.round(k * 6) / 6); s.a = 1;
  } else if (mo === 'decode') {             // 解码：先闪过几个乱码，再显出字，显出那一下亮一亮
    if (ain < .3) { s.alt = DECODE[(Math.floor(ain / .045) * 7 + Math.floor(h * 97)) % DECODE.length]; s.a = .55 + .45 * c01(ain / .08); }
    else { const u = ain - .3; s.sc = 1 + .12 * (1 - spring(u, 22, .6)); s.flash = Math.exp(-u * 11); }
  } else if (mo === 'hit') {                // 打击：像音游的音符一样落下，落地压一下，脚下一道判定光
    const T = .2;
    if (ain < T) { const p = ain / T; s.dy = -fs * 3.2 * (1 - p * p); s.a = c01(p * 3); s.sy = 1 + .25 * (1 - p); s.sx = 1 - .1 * (1 - p); }
    else { const u = ain - T, q = Math.exp(-u * 12) * Math.sin(u * 30); s.sy = 1 - .16 * q; s.sx = 1 + .12 * q; s.ring = u; }
  } else if (mo === 'hop') {                // 猫跳：一个个字从右边跳进来，落地压扁再弹回
    const T = .36, p = c01(ain / T);
    s.dx = (1 - p) * fs * 1.7; s.dy = -4 * p * (1 - p) * fs * (.8 + .3 * h); s.a = c01(ain / .08);
    if (ain > T) { const u = ain - T, q = Math.exp(-u * 10) * Math.sin(u * 26); s.sy = 1 - .15 * q; s.sx = 1 + .1 * q; s.land = u; }   // land：落地后过了几秒（光效用）
    else { s.sy = 1 + .08 * Math.sin(p * Math.PI); s.sx = 1 - .05 * Math.sin(p * Math.PI); }
  } else if (mo === 'comet') {              // 流星：从右上拖着彗尾划进来
    const p = c01(ain / .55), e = eOut3(p);
    s.dx = (1 - e) * fs * 4.6; s.dy = -(1 - e) * fs * 2.4; s.a = c01(p * 4); s.tail = (1 - e) * fs * 6 + (1 - p) * fs * 1.2;
  }
  if (s.sy !== undefined) s.dy += s.pivotTop ? -(1 - s.sy) * fs * .5 : (1 - s.sy) * fs * .46;   // 翻牌以字顶为轴往下翻；压扁以字底为轴
  if (aout > 0) {
    if (mo === 'pop') {                     // 先轻轻胀一下，再缩小、浮起、淡掉
      const q = c01(aout / .42); if (q >= 1) return null;
      s.sc *= q < .28 ? 1 + .09 * eOut3(q / .28) : 1.09 - .72 * eIn3((q - .28) / .72);
      s.dy -= fs * .3 * eOut3(q); s.a *= 1 - eIn2(q);
    } else if (mo === 'wind') {             // 被风托起来：越走越快、往上往左飘、慢慢转
      const q = c01(aout / .85); if (q >= 1) return null;
      const g = eIn2(q);
      s.dx -= fs * (.6 + .8 * h) * g; s.dy -= fs * (1.1 + .6 * h) * g;
      s.rot += (h - .5) * 1.1 * g + Math.sin(aout * 9 + h * 6) * .1 * q; s.sc *= 1 - .2 * q; s.a *= 1 - eIn3(q);
    } else if (mo === 'dots') {             // 散成网点
      const q = c01(aout / .5); if (q >= 1) return null;
      s.rev = Math.min(s.rev, 1 - q); s.out = true; s.dy -= fs * .12 * eOut3(q);
    } else if (mo === 'soft' || mo === 'hit' || mo === 'comet') {   // 柔的退场：淡出，略往上浮
      const q = c01(aout / .5); if (q >= 1) return null;
      s.a *= 1 - smooth(0, 1, q); s.dy -= fs * .16 * eOut3(q);
    } else if (mo === 'flip') {             // 翻走：越翻越快
      const q = c01(aout / .25); if (q >= 1) return null;
      const th = q * q * Math.PI / 2; s.sy = Math.max(.02, Math.cos(th)); s.a *= Math.cos(Math.min(1.4, th)); s.dy = (s.dy || 0) + (1 - s.sy) * fs * .5;
    } else if (mo === 'warp') {             // 加速冲出去，身后拖出速度线
      const q = c01(aout / .4); if (q >= 1) return null;
      const g = eIn3(q); s.dx -= g * fs * 7; s.sx = 1 + g * 1.4; s.a *= 1 - eIn2(q); s.trailR = g * fs * 7;
    } else if (mo === 'pixel') {            // 碎成方块粒子落下
      if (aout > .8) return null;
      s.shatter = aout; if (aout > .05) s.a = 0; else s.sc *= 1 - aout * 2;
    } else if (mo === 'decode') {           // 信号故障：一跳一跳地错位、闪、拉宽、没了
      const q = c01(aout / .38); if (q >= 1) return null;
      const st = Math.floor(aout / .04); s.dx += (hashI(st, Math.floor(h * 1e4)) - .5) * fs * .55 * q;
      s.a *= (q < .7 ? (hashI(st + 99, Math.floor(h * 1e4)) > .3 ? 1 : .3) : 1 - (q - .7) / .3); s.sx = 1 + .5 * q * q;
    } else if (mo === 'hop') {              // 跳着离开，最后淡掉
      const q = c01(aout / .45); if (q >= 1) return null;
      s.dx -= q * fs * 1.6; s.dy -= 4 * q * (1 - q) * fs * .7 + q * q * fs * .3; s.a *= 1 - smooth(.55, 1, q);
    }
  }
  return s;
}
const DECODE = '01<>/#*+=ABCDEF';
/* ---- 随风：一个会变的风场，每个字是一粒被风带着走的小东西 ----
   风场（1920×1080 画面里，单位 像素/秒）：
     底风：整面往左、略往上，强弱慢慢起伏；
     阵风：大约每 1.6 秒一团，从右往左扫过，团的位置、大小、强弱、往上卷还是往下压各不相同；
     乱流：小尺度的旋涡，让相邻的字也不完全一样。
   入场：每条弹幕的「入场线」不同，每个字再错开一点；字在上风处出生，先被风带着走，
         再慢慢被自己的位置「接住」（风的影响渐弱、弹簧渐强），落定时略冲过一点。
   退场：字被风托起来——起初跟着弹幕走，被拖向风速，越走越快、往上飘、慢慢打转，最后淡掉；
         阵风扫过的地方，一片字会提早一起被吹走。
   轨迹按 120 Hz 积分一次后缓存，画的时候插值，所以拖进度条也一致。 */
const hashI = (k, j) => { let h = Math.imul(k ^ 0x9E3779B1, 0x85EBCA6B) ^ Math.imul(j + 0x632BE5AB, 0xC2B2AE35); h ^= h >>> 15; h = Math.imul(h, 0x2C1B3C6D); h ^= h >>> 12; return (h >>> 0) / 4294967296; };
const smooth = (a, b, v) => { const p = c01((v - a) / (b - a)); return p * p * (3 - 2 * p); };
const GUST_P = 1.6, GUST_LIFE = 4.2;
function windAt(x, y, t, W) {                       // W ← [风x, 风y, 这里阵风有多强]
  const b = 1 + .25 * Math.sin(t * .41 + .7) + .15 * Math.sin(t * 1.13 + 2.1);
  let wx = -300 * b, wy = -45 * b, g = 0;
  const k0 = Math.floor(t / GUST_P);
  for (let k = k0 - 3; k <= k0; k++) {
    const age = t - (k + hashI(k, 1)) * GUST_P; if (age < 0 || age > GUST_LIFE) continue;
    const cx = VW + 380 - age * 640, cy = VH * (.04 + .92 * hashI(k, 2)), R = 240 + 280 * hashI(k, 3);
    const d2 = ((x - cx) ** 2 + ((y - cy) * 1.5) ** 2) / (R * R); if (d2 > 9) continue;
    const f = Math.sin(Math.PI * age / GUST_LIFE) * Math.exp(-d2) * (200 + 340 * hashI(k, 4));
    wx -= f; wy += f * (hashI(k, 5) - .5) * 1.1; g += f;
  }
  wx += 45 * Math.sin(y * .011 + t * 1.9) * Math.cos(x * .007 - t * 1.3);
  wy += 65 * Math.sin(x * .009 + y * .004 + t * 2.3);
  W[0] = wx; W[1] = wy; W[2] = g;
}
const WDT = 1 / 120, WIN = 1.6, WOUT = 1.45, WTRAJ = new Map(), WTMP = [0, 0, 0];
function windTraj(x, tk) {
  const key = x.r.id + '|' + tk.i + '|' + x.t.toFixed(3) + '|' + x.v.toFixed(2) + '|' + x.y + '|' + tk.fs;
  let T = WTRAJ.get(key); if (T) return T;
  if (WTRAJ.size > 3000) WTRAJ.clear();
  const fs = tk.fs, h = tk.h, h2 = hash(x.r.id, 200 + tk.i), h3 = hash(x.r.id, 300 + tk.i), hI = hash(x.r.id, 7), W = WTMP, v = x.v;
  const hx0 = x.X0 + tk.x + tk.w / 2, hy = x.y + tk.dy - fs * .36;           // 这个字的「家」（字中心）在 x.t 时刻的位置
  const homeX = t => hx0 - (t - x.t) * v;
  // 入场：家过入场线时出生。入场线每条弹幕不同，每个字再错开一点
  const xb = x.X0 + (hI - .4) * 120 + (h - .45) * fs * 1.4, tb = x.t + (hx0 - xb) / v;
  windAt(xb, hy, tb, W);
  const wl = Math.hypot(W[0], W[1]) || 1;
  let px = xb + fs * (1 + 2.4 * h2), py = hy + fs * (h3 - .5) * 1.6 - W[1] / wl * fs * .9;    // 生在上风处：风往上吹就从下面来
  let vx = W[0] * (.8 + .35 * h), vy = W[1] * .5 * (.8 + .35 * h);
  let th = Math.atan2(W[1], -W[0]) * .7 + (h3 - .5) * .7, om = 0;
  const w0 = 6.5 + 2 * h2, z = .8, sEnd = .55 + .3 * h, n1 = Math.round(WIN / WDT), A = new Float32Array((n1 + 1) * 3);
  for (let i = 0; i <= n1; i++) {
    const tau = i * WDT, t = tb + tau, Hx = homeX(t);
    A[i * 3] = px - Hx; A[i * 3 + 1] = py - hy; A[i * 3 + 2] = th;
    const s = 1 - smooth(0, sEnd, tau);                                       // 风管多少（1 → 0）
    windAt(px, py, t, W);
    const ax = s * 3.2 * (W[0] - vx) + (1 - s) * (w0 * w0 * (Hx - px) + 2 * z * w0 * (-v - vx));
    const ay = s * 3.2 * (W[1] * .5 - vy) + (1 - s) * (w0 * w0 * (hy - py) + 2 * z * w0 * (-vy));   // 入场时上下的风减半，免得先被掀高再急落
    const tht = s * (Math.atan2(W[1], -W[0]) * .7 + .3 * Math.sin(t * 3.1 + h * 7));   // 被风吹时顺着风歪，落定回正
    om += (100 * (tht - th) - 2 * .5 * 10 * om) * WDT; th += om * WDT;
    vx += ax * WDT; vy += ay * WDT; px += vx * WDT; py += vy * WDT;
  }
  // 退场：家走到「退场线」时被风托走。退场线每条弹幕、每个字都不同；阵风越强越靠右（一片字一起被吹走）
  const xr0 = FLOW_M + 20 + 150 * hash(x.r.id, 9) + 110 * h2;
  let tr = x.t + (hx0 - (FLOW_M + 700)) / v;
  for (; homeX(tr) > FLOW_M; tr += 1 / 60) { windAt(homeX(tr), hy, tr, W); if (homeX(tr) <= xr0 + 320 * c01(W[2] / 380)) break; }
  const n2 = Math.round(WOUT / WDT), B = new Float32Array((n2 + 1) * 3), lift = 80 + 90 * h3, kd = 1.7 * (.85 + .3 * h), sg = h2 < .5 ? -1 : 1;
  px = homeX(tr); py = hy; vx = -v; vy = 0; th = 0; om = 0;
  for (let i = 0; i <= n2; i++) {
    const t = tr + i * WDT;
    B[i * 3] = px - homeX(t); B[i * 3 + 1] = py - hy; B[i * 3 + 2] = th;
    windAt(px, py, t, W);
    vx += kd * (W[0] - vx) * WDT; vy += kd * (W[1] - lift - vy) * WDT;
    om += (sg * Math.hypot(W[0] - vx, W[1] - vy) / 240 * 4 + 1.5 * Math.sin(t * 4.1 + h * 9) - 1.3 * om) * WDT; th += om * WDT;
    px += vx * WDT; py += vy * WDT;
  }
  T = {tb, tr, A, B, n1, n2, h, h2}; WTRAJ.set(key, T); return T;
}
function sampleTraj(arr, n, tau) {
  const f = Math.min(n, Math.max(0, tau / WDT)), i = Math.min(n - 1, Math.floor(f)), u = f - i, j = i * 3;
  return [arr[j] + (arr[j + 3] - arr[j]) * u, arr[j + 1] + (arr[j + 4] - arr[j + 1]) * u, arr[j + 2] + (arr[j + 5] - arr[j + 2]) * u];
}
function windTok(x, tk, now) {
  const T = windTraj(x, tk), fs = tk.fs;
  if (now < T.tb) return null;
  if (now < T.tr) {
    const tau = now - T.tb;
    if (tau >= WIN) return {a: 1, sc: 1, rot: 0, dx: 0, dy: 0, rev: 1};
    const [dx, dy, th] = sampleTraj(T.A, T.n1, tau), fin = 1 - smooth(WIN - .4, WIN, tau);   // 最后 0.4 秒收进家里，不跳
    return {a: smooth(0, .2, tau), sc: 1 - .16 * c01(Math.hypot(dx, dy) / (2.6 * fs)), rot: th * fin, dx: dx * fin, dy: dy * fin, rev: 1};
  }
  const tau = now - T.tr; if (tau >= WOUT) return null;
  const [dx, dy, th] = sampleTraj(T.B, T.n2, tau);
  return {a: 1 - smooth(.3 + .15 * T.h, 1.05 + .35 * T.h2, tau), sc: 1 - .16 * smooth(0, 1.3, tau), rot: th, dx, dy, rev: 1};
}
// 网点显影：在小画布上把字的填色和网点相交，网点从左往右长大（退场时从左往右缩小）
const DOTC = document.createElement('canvas'), dotx = DOTC.getContext('2d');
function dotMasked(spF, tk, rev, out, sk) {
  const cw = spF.c.width, ch = spF.c.height;
  if (DOTC.width < cw || DOTC.height < ch) { DOTC.width = Math.max(DOTC.width, cw); DOTC.height = Math.max(DOTC.height, ch); }
  dotx.setTransform(1, 0, 0, 1, 0, 0); dotx.globalCompositeOperation = 'source-over'; dotx.clearRect(0, 0, cw, ch);
  dotx.drawImage(spF.c, 0, 0);
  dotx.globalCompositeOperation = 'destination-in';
  const cell = Math.max(3, tk.fs * .17 * sk), rmax = cell * .76;
  const x0 = (spF.p - tk.fs * .06) * sk, x1 = (spF.p + tk.w + tk.fs * .06) * sk, y0 = (spF.asc - tk.fs * 1.02) * sk, y1 = (spF.asc + tk.fs * .28) * sk;
  dotx.beginPath(); let row = 0;
  for (let yy = y0; yy < y1 + cell; yy += cell * .5, row++) {
    for (let xx = x0 + (row % 2 ? cell * .5 : 0); xx < x1 + cell; xx += cell) {
      const u = c01((xx - x0) / (x1 - x0)), pp = c01(rev * 1.7 - (out ? 1 - u : u) * .7), rr = rmax * .72 * eOut3(pp);
      if (rr > .2) { dotx.moveTo(xx + rr, yy); dotx.arc(xx, yy, rr, 0, Math.PI * 2); }
    }
  }
  dotx.fillStyle = '#000'; dotx.fill(); dotx.globalCompositeOperation = 'source-over';
  return DOTC;
}
function blitTok(ctx, img, pw, ph, sp, tk, bx, by, s) {
  const left = bx - sp.p, top = by + tk.dy - sp.asc, w = pw / (sp.c.width / sp.W), h = ph / (sp.c.height / sp.H);
  const sx = s.sc * (s.sx ?? 1), sy = s.sc * (s.sy ?? 1);
  if (sx === 1 && sy === 1 && !s.rot) { ctx.drawImage(img, 0, 0, pw, ph, left + s.dx, top + s.dy, w, h); return; }
  const cx = bx + tk.w / 2, cy = by + tk.dy - tk.fs * .36;
  ctx.save(); ctx.translate(cx + s.dx, cy + s.dy); if (s.rot) ctx.rotate(s.rot); ctx.scale(sx, sy);
  ctx.drawImage(img, 0, 0, pw, ph, left - cx, top - cy, w, h); ctx.restore();
}
/* ---- 节目动效的粒子：都从弹幕本身冒出来，小、少、慢，不抢画面 ----
   motes 光尘 · sparkle 星光 · hearts 爱心
   notes 音符 · fireflies 萤火 · streak 速度线 */
const FXSPR = new Map();
function fxSprite(kind, col, sk) {               // 粒子小图：按 种类 × 颜色 × 缩放 缓存，64 像素见方（虚拟尺寸 1 = 半径）
  const key = kind + col + sk.toFixed(3); let c = FXSPR.get(key); if (c) return c;
  const N = Math.max(16, Math.ceil(64 * sk)), R = N / 2; c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d'); g.translate(R, R);
  if (kind === 'dot') {                          // 软光点
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, R);
    gr.addColorStop(0, '#FFFFFF'); gr.addColorStop(.12, col); gr.addColorStop(.26, col); gr.addColorStop(.5, col + '55'); gr.addColorStop(1, col + '00');
    g.fillStyle = gr; g.fillRect(-R, -R, N, N);
  } else if (kind === 'star') {                  // 四角星：内凹的四条弧，外面一圈光
    const r = R * .78, k = r * .12;
    g.shadowColor = col; g.shadowBlur = R * .35;
    g.beginPath(); g.moveTo(0, -r); g.quadraticCurveTo(k, -k, r, 0); g.quadraticCurveTo(k, k, 0, r); g.quadraticCurveTo(-k, k, -r, 0); g.quadraticCurveTo(-k, -k, 0, -r);
    g.fillStyle = col; g.fill(); g.shadowColor = 'transparent'; g.fillStyle = '#FFFFFF'; g.beginPath(); g.arc(0, 0, r * .12, 0, 7); g.fill();
  } else if (kind === 'heart') {                 // 爱心：底下一层暗影，上面一点高光
    const s = R * .8 / 1.1;
    const path = () => { g.beginPath(); g.moveTo(0, s * .95); g.bezierCurveTo(-s * 1.25, s * .1, -s * 1.05, -s * 1.05, 0, -s * .42); g.bezierCurveTo(s * 1.05, -s * 1.05, s * 1.25, s * .1, 0, s * .95); g.closePath(); };
    g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = R * .22; path(); g.fillStyle = col; g.fill(); g.shadowColor = 'transparent';
    g.fillStyle = 'rgba(255,255,255,.7)'; g.beginPath(); g.ellipse(-s * .45, -s * .45, s * .16, s * .1, -.7, 0, 7); g.fill();
  } else if (kind === 'note') {                  // 八分音符
    const s = R * .8;
    g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = R * .2; g.fillStyle = col; g.strokeStyle = col; g.lineCap = 'round';
    g.beginPath(); g.ellipse(-s * .28, s * .55, s * .3, s * .21, -.45, 0, 7); g.fill();
    g.lineWidth = s * .12; g.beginPath(); g.moveTo(-s * .02, s * .5); g.lineTo(-s * .02, -s * .8); g.stroke();
    g.lineWidth = s * .14; g.beginPath(); g.moveTo(-s * .02, -s * .8); g.quadraticCurveTo(s * .45, -s * .55, s * .42, -s * .08); g.stroke();
  }
  FXSPR.set(key, c); return c;
}
function fxDraw(ctx, kind, col, X, Y, r, rot, a, sk) {
  if (a <= .004 || r <= .2) return;
  const c = fxSprite(kind, col, sk); ctx.globalAlpha = a;
  if (!rot) { ctx.drawImage(c, X - r, Y - r, r * 2, r * 2); return; }
  ctx.save(); ctx.translate(X, Y); ctx.rotate(rot); ctx.drawImage(c, -r, -r, r * 2, r * 2); ctx.restore();
}
const MOTE_COL = ['#FFF6D8', '#F7FCE8', '#FFE9A8'], STAR_COL = ['#FFF4C8', '#FFFFFF', '#FFE08A'], HEART_COL = ['#FF9BB5', '#FFC4D6', '#FFB0C4'], NOTE_COL = ['#FFF8E3', '#E2ECC6', '#FFE9A8'];
const FX2 = new Set(['ribbon', 'halftone', 'stardust', 'blossoms', 'bubbles', 'ripple', 'datarain', 'orbit']);
function drawFx(ctx, x, now, sk, px, y, front, fill) {
  const fx = x.fx; if (!fx || !x.v) return;
  if (window.FXN && FXN[fx]) return FXN[fx](ctx, x, now, sk, px, y, front, fill);   // 纳西妲特效语言的新效果（fx_nahida.js）
  if (FX2.has(fx)) return drawFx2(ctx, x, now, sk, px, y, front, fill);
  const fs = x.m.fs, id = x.r.id, w = x.m.w, cy = y - fs * .36, age = now - x.t, S = x.S, A = E.look.opacity;
  const vis = smooth(.2, .8, age) * (1 - smooth(S - 1.5, S - .7, age));
  const homeL = t => x.X0 - (t - x.t) * x.v;                        // 弹幕左端在 t 时刻的位置
  if (fx === 'motes' && !front) {          // 光尘：从字上冒出来，往上飘、比字走得慢，于是拖在字后面
    const n = Math.max(2, Math.round(w / (fs * 2.6))) * 2;
    for (let k = 0; k < n; k++) {
      const ts = x.t + .6 + (S - 2.8) * (k + hash(id, 500 + k)) / n, u = now - ts, lf = 1.8 + .7 * hash(id, 530 + k);
      if (u < 0 || u > lf) continue;
      const hx = homeL(ts) + hash(id, 510 + k) * w, hy = cy + (hash(id, 520 + k) - .5) * fs * .7;
      const X = hx - x.v * .18 * u + Math.sin(u * 2.1 + k) * fs * .18, Y = hy - fs * (.45 + .35 * hash(id, 540 + k)) * u;
      fxDraw(ctx, 'dot', MOTE_COL[k % 3], X, Y, fs * (.16 + .12 * hash(id, 550 + k)), 0, A * .8 * Math.sin(Math.PI * u / lf) ** 1.4, sk);
    }
  } else if (fx === 'streak' && !front) {  // 速度线：弹幕身后三道细光，长短跟着抖
    for (let j = 0; j < 3; j++) {
      const ly = cy + (j - 1) * fs * .34 + (hash(id, 700 + j) - .5) * fs * .1, len = fs * (2.2 + 1.8 * hash(id, 710 + j)) * (.75 + .25 * Math.sin(now * 11 + j * 2));
      const x0 = px + w + fs * (.3 + .5 * hash(id, 720 + j)), g = ctx.createLinearGradient(x0, 0, x0 + len, 0);
      g.addColorStop(0, 'rgba(255,248,227,.75)'); g.addColorStop(1, 'rgba(255,248,227,0)');
      ctx.globalAlpha = A * vis * .55; ctx.fillStyle = g; ctx.fillRect(x0, ly - fs * .025, len, fs * .05);
    }
  } else if (fx === 'sparkle' && front) {  // 星光：字旁边亮起又熄的小四角星，跟着字走
    const n = w > fs * 7 ? 3 : 2;
    for (let k = 0; k < n; k++) {
      const ts = x.t + .8 + (S - 2.2) * (k + .5 + (hash(id, 600 + k) - .5) * .7) / n, u = now - ts, lf = .8;
      if (u < 0 || u > lf) continue;
      const X = px + hash(id, 610 + k) * w, Y = cy + (hash(id, 620 + k) > .5 ? -1 : 1) * fs * (.6 + .2 * hash(id, 630 + k));
      const sc = Math.sin(Math.PI * u / lf) ** .8;
      fxDraw(ctx, 'star', STAR_COL[k % 3], X, Y, fs * (.3 + .12 * hash(id, 640 + k)) * sc, u * 1.6 + hash(id, 650 + k) * 3, A * vis, sk);
    }
  } else if ((fx === 'hearts' || fx === 'notes') && front) {   // 爱心 / 音符：从字上弹出来，左右摇着往上飘
    const n = w > fs * 6 ? 3 : 2, heart = fx === 'hearts';
    for (let k = 0; k < n; k++) {
      const ts = x.t + .7 + (S - 2.6) * (k + .5 + (hash(id, 800 + k) - .5) * .6) / n, u = now - ts, lf = 1.5;
      if (u < 0 || u > lf) continue;
      const hx = homeL(ts) + (.15 + .7 * hash(id, 810 + k)) * w, sw = Math.sin(u * 4.2 + k * 2);
      const X = hx - x.v * .25 * u + sw * fs * .25, Y = cy - fs * .35 - fs * (heart ? 1.3 : 1.1) * u;
      const sc = spring(u, 14, .5) * (1 - .35 * smooth(.9, lf, u)), al = c01(u / .08) * (1 - smooth(.85, lf, u));
      fxDraw(ctx, heart ? 'heart' : 'note', (heart ? HEART_COL : NOTE_COL)[k % 3], X, Y, fs * (heart ? .34 : .4) * sc, sw * .25, A * al, sk);
    }
  } else if (fx === 'pixels' && front) {   // 方块碎屑：飞的时候不时从字上掉下一粒小方块，受重力落下（不转）
    const col = Array.isArray(fill) ? fill[0] : fill, dk = darken(col, .72), n = Math.floor((S - 1) / .45);
    for (let k = 0; k < n; k++) {
      if (hash(id, 1010 + k) > .6) continue;
      const ts = x.t + .4 + k * .45 + hash(id, 1000 + k) * .3, u = now - ts, lf = .9; if (u < 0 || u > lf) continue;
      const hx = homeL(ts) + (.1 + .8 * hash(id, 1020 + k)) * w, hy = cy + (hash(id, 1030 + k) - .2) * fs * .5;
      const X = hx - x.v * .1 * u + (hash(id, 1040 + k) - .5) * fs * 1.4 * u, Y = hy - fs * (.7 + .9 * hash(id, 1050 + k)) * u + 8 * fs * u * u;
      const sz = fs * (.11 + .07 * hash(id, 1060 + k)), al = A * vis * (1 - smooth(.45, lf, u));
      ctx.globalAlpha = al * .55; ctx.fillStyle = '#0C0E06'; ctx.fillRect(X - sz / 2 - 1.5, Y - sz / 2 - 1.5, sz + 3, sz + 3);
      ctx.globalAlpha = al; ctx.fillStyle = k % 3 === 1 ? dk : col; ctx.fillRect(X - sz / 2, Y - sz / 2, sz, sz);
    }
  } else if (fx === 'comet' && !front) {   // 流星尾：字后面一道淡蓝的尾巴，再拖几粒星尘
    const x0 = px + w + fs * .1, len = fs * (2.8 + .5 * Math.sin(now * 2 + hash(id, 1100) * 6));
    const g = ctx.createLinearGradient(x0, 0, x0 + len, 0); g.addColorStop(0, 'rgba(190,228,255,.5)'); g.addColorStop(.5, 'rgba(159,216,255,.2)'); g.addColorStop(1, 'rgba(159,216,255,0)');
    ctx.globalAlpha = A * vis; ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(x0, cy - fs * .2); ctx.lineTo(x0 + len, cy); ctx.lineTo(x0, cy + fs * .2); ctx.closePath(); ctx.fill();
    for (let k = 0; k < 6; k++) {
      const ph = (now * .9 + hash(id, 1110 + k)) % 1, X = x0 + ph * len * 1.3, Y = cy + (hash(id, 1120 + k) - .5) * fs * .5 * (1 + ph);
      fxDraw(ctx, 'dot', '#DDF0FF', X, Y, fs * .12 * (1 - ph * .6), 0, A * vis * (1 - ph) * .9, sk);
    }
  } else if (fx === 'fireflies' && front) {  // 萤火：两粒在字旁边慢慢绕、一明一暗
    for (let k = 0; k < 2; k++) {
      const h1 = hash(id, 900 + k), h2 = hash(id, 910 + k), ph = h1 * 6.28;
      const X = px + (.2 + .6 * h2) * w + Math.sin(now * (.9 + .5 * h1) + ph) * fs * .9 + Math.sin(now * 2.3 + ph * 2) * fs * .2;
      const Y = cy + (h1 - .5) * fs * 1.2 + Math.cos(now * (.7 + .4 * h2) + ph) * fs * .55;
      const fl = .3 + .7 * (.5 + .5 * Math.sin(now * (3 + 2 * h2) + ph)) ** 2;
      fxDraw(ctx, 'dot', '#EAF7A8', X, Y, fs * .34, 0, A * vis * fl * .9, sk);
      fxDraw(ctx, 'dot', '#FFFFFF', X, Y, fs * .1, 0, A * vis * fl, sk);
    }
  }
}
// 方块碎屑：字碎成七个小方块，往上崩开再受重力落下（不转，像像素游戏里的破坏粒子）
const darken = (hex, k) => '#' + [1, 3, 5].map(i => Math.round(parseInt(hex.slice(i, i + 2), 16) * k).toString(16).padStart(2, '0')).join('');
function drawShatter(ctx, cx, cy, tk, u, fill, A, seed) {
  if (window.FXShatter) return FXShatter(ctx, cx, cy, tk, u, fill, A, seed);   // 碎成发光的小方块（fx_nahida.js）
  const fs = tk.fs, g = 28 * fs, col = Array.isArray(fill) ? fill[0] : fill, dk = darken(col, .72);
  for (let j = 0; j < 7; j++) {
    const h1 = hashI(j, seed), h2 = hashI(j + 17, seed), h3 = hashI(j + 31, seed), h4 = hashI(j + 47, seed);
    const X = cx + (h1 - .5) * tk.w * .8 + (h3 - .55) * fs * 5 * u, Y = cy + (h2 - .5) * fs * .7 - (1.2 + 2.8 * h4) * fs * u + .5 * g * u * u;
    const sz = fs * (.12 + .09 * h2) * (1 - .35 * u / .8), al = A * (1 - smooth(.35, .8, u));
    if (al <= .004) continue;
    ctx.globalAlpha = al * .55; ctx.fillStyle = '#0C0E06'; ctx.fillRect(X - sz / 2 - 1.5, Y - sz / 2 - 1.5, sz + 3, sz + 3);
    ctx.globalAlpha = al; ctx.fillStyle = j % 3 === 2 ? dk : col; ctx.fillRect(X - sz / 2, Y - sz / 2, sz, sz);
  }
}
// 字身上的附加光效：速度线（疾驰）、彗尾（流星）、判定光（打击）
function drawTokExtra(ctx, s, cx, cy, tk, fill, a) {
  if (window.FXX) return FXX(ctx, s, cx, cy, tk, fill, a);   // 纳西妲光效版（fx_nahida.js）：速度线、彗尾、判定光、显字那一下的光
  const fs = tk.fs, col = Array.isArray(fill) ? fill[0] : fill;
  const len = s.trail || s.trailR || 0;
  if (len > 1) {                                        // 速度线：从字的右边拖出去
    const x0 = cx + s.dx + tk.w * .25, g = ctx.createLinearGradient(x0, 0, x0 + len, 0);
    g.addColorStop(0, col); g.addColorStop(1, 'rgba(255,248,227,0)');
    ctx.globalAlpha = a * .5; ctx.fillStyle = g; ctx.fillRect(x0, cy + s.dy - fs * .05, len, fs * .1);
  }
  if (s.tail > 1) {                                     // 彗尾：朝右上，越远越细越淡，奶白过渡到浅蓝
    const ux = .887, uy = -.462, hx = cx + s.dx, hy = cy + s.dy, ex = hx + ux * s.tail, ey = hy + uy * s.tail, wd = fs * .2;
    const g = ctx.createLinearGradient(hx, hy, ex, ey); g.addColorStop(0, 'rgba(255,248,227,.85)'); g.addColorStop(.35, 'rgba(159,216,255,.55)'); g.addColorStop(1, 'rgba(159,216,255,0)');
    ctx.globalAlpha = a; ctx.fillStyle = g; ctx.beginPath();
    ctx.moveTo(hx - uy * wd, hy + ux * wd); ctx.lineTo(ex, ey); ctx.lineTo(hx + uy * wd, hy - ux * wd); ctx.closePath(); ctx.fill();
  }
  if (s.ring !== undefined && s.ring < .32) {           // 判定光：落地那一刻脚下一道横向的光，快速变宽变淡
    const q = s.ring / .32, e = eOut3(q), bx = cx + s.dx, by = cy + fs * .5;
    const g = ctx.createRadialGradient(bx, by, 0, bx, by, fs * (.5 + 1.1 * e));
    g.addColorStop(0, 'rgba(230,255,240,.9)'); g.addColorStop(.4, 'rgba(160,240,200,.45)'); g.addColorStop(1, 'rgba(160,240,200,0)');
    ctx.save(); ctx.globalAlpha = a * (1 - q); ctx.translate(bx, by); ctx.scale(1, .18); ctx.translate(-bx, -by);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(bx, by, fs * (.5 + 1.1 * e), 0, 7); ctx.fill(); ctx.restore();
  }
}
/* ---- 伴随的小动作：弹幕飞到画面中段时，某个字或整条做一下，做完就安静 ----
   节目里的：flipchar 一个字翻一下（开场前翻牌墙）· glitch 一两个字闪一下乱码（虚空终端）
            beat 一个字被「打」一下、脚下判定光 · hopchar 一个字跳一下
   平时的生日祝福随机挑一部分：wave 人浪 · pulse 心跳两下 · hop 一个字跳一下 · glint 一道光扫过 · twinkle 旁边亮一颗星 */
const MICRO_FX = {flipchar: 1, glitch: 1, beat: 1, hopchar: 1, burst: 1, popper: 1, butterfly: 1, shooting: 1, gift: 1};
const CHAR_MICRO = {flipchar: 1, glitch: 1, beat: 1, hopchar: 1};          // 落在某个字上、每条可以做两次的
const ONCE_FX = {burst: 1, popper: 1, butterfly: 1, shooting: 1, gift: 1};          // 整条做一次的（drawBurstLike 画）
const WISH_KINDS = ['wave', 'pulse', 'hop', 'glint', 'twinkle', 'burst', 'popper', 'gift', 'hat'];
const WISH_FXN = {hat: 1};                                                  // 祝福小动画里走整条特效（FXN）的，其余是一次性的小动作
function microEvents(e, kind) {
  if (!kind) return null;
  const id = e.r.id, chars = e.m.toks.filter(t => t.k === 'ch'); if (!chars.length) return null;
  const at = xc => e.t + (e.X0 + e.w / 2 - xc) / e.v;              // 弹幕中心走到 xc 的时刻
  const pickJ = k => chars[Math.floor(hash(id, 90 + k) * chars.length)].i;
  let evs;
  if (kind === 'popper') {                                          // 礼花：喷口位于文字中段，进入画面后随运动同步触发
    const f0 = .45 + .25 * hash(id, 83);
    evs = [{k: kind, t0: at(VW - e.m.fs * (3.5 + 1.5 * hash(id, 81)) - (f0 - .5) * e.w), j: pickJ(0), j2: pickJ(1), fx0: f0}];
  } else if (kind === 'gift')                                       // 礼物盒：字整条进了画面就放
    evs = [{k: kind, t0: at(VW - e.w / 2 - e.m.fs * (2 + 3 * hash(id, 81))), j: pickJ(0), j2: pickJ(1)}];
  else if (kind === 'burst' || kind === 'shooting') {               // 小烟花、流星：单条错峰触发 2-3 次，粒子数与方向各自随机（ev.n）
    const xs = [.68 + .14 * hash(id, 81), .38 + .14 * hash(id, 84)]; if (hash(id, 85) < (kind === 'shooting' ? .6 : .4)) xs.push(.1 + .14 * hash(id, 86));
    evs = xs.map((c, i) => ({k: kind, t0: at(VW * c), j: pickJ(i * 2), j2: pickJ(i * 2 + 1)}));
  } else {
    evs = [{k: kind, t0: at(VW * (.5 + .25 * hash(id, 81))), j: pickJ(0), j2: pickJ(1)}];
    if (CHAR_MICRO[kind] && chars.length >= 4) evs.push({k: kind, t0: at(VW * (.16 + .16 * hash(id, 82))), j: pickJ(2), j2: pickJ(3)});
  }
  evs.forEach((ev, i) => { ev.n = i; });
  return evs;
}
function microTok(x, tk, now, s) {
  const fs = tk.fs, i = tk.i;
  for (const ev of x.micro) {
    const u = now - ev.t0; if (u < 0 || u > 1.2) continue;
    const k = ev.k;
    if (k === 'wave') {                                    // 人浪：一个个字依次轻轻抬起再落下
      const p = c01((u - i * .055) / .45); if (p > 0 && p < 1) s.dy -= fs * .2 * Math.sin(Math.PI * p);
    } else if (k === 'pulse') {                            // 心跳：整条轻轻胀两下，第二下弱一点
      const b = u < .32 ? Math.sin(Math.PI * u / .32) : u < .7 ? .55 * Math.sin(Math.PI * (u - .32) / .38) : 0; s.sc *= 1 + .07 * b;
    } else if ((k === 'hop' || k === 'hopchar') && i === ev.j) {   // 一个字跳起来，落地压扁再弹回
      if (u < .42) { const p = u / .42; s.dy -= fs * .55 * 4 * p * (1 - p); s.sy = 1 + .06 * Math.sin(Math.PI * p); }
      else { const v = u - .42, q = Math.exp(-v * 10) * Math.sin(v * 26); s.sy = 1 - .14 * q; s.sx = 1 + .1 * q; s.dy += .14 * q * fs * .46; s.land = v; }
    } else if (k === 'glint') {                            // 一道光从左往右扫过
      if (u < .6) { const band = -.15 + 1.3 * (u / .6), c = (tk.x + tk.w / 2) / x.m.w; s.glint = Math.max(s.glint || 0, .75 * Math.exp(-(((c - band) / .11) ** 2))); }
    } else if (k === 'flipchar' && i === ev.j) {           // 一个字像翻牌一样翻一圈，落定弹一下
      if (u < .34) { const p = u / .34, th = Math.PI * p * p * (3 - 2 * p); s.sy = Math.max(.03, Math.abs(Math.cos(th))); s.a *= .5 + .5 * Math.abs(Math.cos(th)); }
      else { const v = u - .34; s.sy = 1 - .09 * Math.abs(Math.sin(v * 30)) * Math.exp(-v * 12); }
    } else if (k === 'glitch' && (i === ev.j || i === ev.j2)) {   // 一两个字闪一下乱码，再显回来、亮一下
      if (u < .26) { s.alt = DECODE[(Math.floor(u / .045) * 7 + i * 13) % DECODE.length]; s.dx += (hashI(Math.floor(u / .04), i) - .5) * fs * .25; }
      else s.flash = Math.max(s.flash || 0, Math.exp(-(u - .26) * 10));
    } else if (k === 'beat' && i === ev.j && u < .55) {    // 被「打」一下：压扁回弹，脚下一道判定光
      const q = Math.exp(-u * 12) * Math.sin(u * 30); s.sy = 1 - .16 * q; s.sx = 1 + .12 * q; s.dy += .16 * q * fs * .46; s.ring = u;
    }
  }
}
function drawMicroFx(ctx, x, now, sk, px, y) {          // 旁边亮一颗星（平时祝福的 twinkle）；小烟花、礼花、蝴蝶、流星
  for (const ev of x.micro) {
    if (ONCE_FX[ev.k]) { drawBurstLike(ctx, x, ev, now, sk); continue; }
    if (ev.k !== 'twinkle') continue;
    const u = now - ev.t0, lf = .85; if (u < 0 || u > lf) continue;
    const fs = x.m.fs, id = x.r.id, X = px + (.2 + .6 * hash(id, 95)) * x.m.w, Y = y - fs * .36 + (hash(id, 96) > .5 ? -1 : 1) * fs * .66;
    if (window.FXN) { const p = u / lf; fxStar(fxCtx(ctx), X, Y, fs * .62 * (p < .2 ? easeBack(p / .2, 1.6) : 1 - .6 * smooth(.5, 1, p)), E.look.opacity * (1 + .6 * Math.exp(-(((p - .15) / .09) ** 2))) * (1 - smooth(.75, 1, p)), (hash(id, 97) - .5) * .3 + .3 * p, hash(id, 98)); continue; }   // 纳西妲光效版的四角星
    fxDraw(ctx, 'star', STAR_COL[Math.floor(hash(id, 97) * 3)], X, Y, fs * .34 * Math.sin(Math.PI * u / lf) ** .8, u * 1.6, E.look.opacity, sk);
  }
}
/* ---- 伴随粒子与微动效渲染分派 ----
   身后拖尾：ribbon 丝带 · stardust 星尘 · halftone 网点（宣发图的网点语言）
   往下落：blossoms 小花 · datarain 数据雨          往上升：bubbles 气泡
   向外扩：ripple 水面涟漪                        环绕：orbit 绕着弹幕转的光点
   一次性的（飞到中段时）：burst 小烟花（向四周炸开）· popper 礼花（从尾巴往右上喷）
                         butterfly 蝴蝶（从一个字上飞走）· shooting 流星（从头顶划过）
   发射出去的粒子都留在画面里（生成时的位置固定，之后按自己的物理走），弹幕继续往左，所以自然拖在后面。 */
// 带线性阻力和重力的抛体：初速 v0、阻力 k、重力 g，u 秒后的位移（闭式解，拖进度条也一致）
function proj(v0x, v0y, k, g, u) {
  const e = (1 - Math.exp(-k * u)) / k;
  return [v0x * e, v0y * e + g / k * (u - e)];
}
const FX2_COL = {
  ribbon: ['rgba(226,236,198,', 'rgba(255,233,168,'], stardust: ['#FFF6D8', '#FFE9A8', '#DDF0FF'],
  blossom: ['#FFC4D6', '#FFF3E6', '#E2ECC6'], confetti: ['#FFD45C', '#FFC4D6', '#F7FCE8', '#B5D268', '#9FD8FF'],
  burst: ['#FFE7A0', '#FFFFFF', '#FFC4D6'], data: '#BFF3DF',
};
function fx2Sprite(kind, col, sk) {                // 小花：五片圆瓣 + 金色花心；气泡：一圈细边 + 高光
  const key = 'fx2' + kind + col + sk.toFixed(3); let c = FXSPR.get(key); if (c) return c;
  const N = Math.max(16, Math.ceil(64 * sk)), R = N / 2; c = document.createElement('canvas'); c.width = c.height = N;
  const g = c.getContext('2d'); g.translate(R, R);
  if (kind === 'blossom') {
    const r = R * .78;
    g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = R * .18; g.fillStyle = col;
    g.beginPath(); for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2 - Math.PI / 2; g.moveTo(Math.cos(a) * r * .5 + r * .36, Math.sin(a) * r * .5); g.arc(Math.cos(a) * r * .5, Math.sin(a) * r * .5, r * .36, 0, 7); } g.fill();
    g.shadowColor = 'transparent'; g.fillStyle = '#FFD45C'; g.beginPath(); g.arc(0, 0, r * .2, 0, 7); g.fill();
  } else if (kind === 'bubble') {
    const r = R * .7;
    g.shadowColor = 'rgba(0,0,0,.35)'; g.shadowBlur = R * .15;
    g.strokeStyle = col; g.lineWidth = R * .12; g.beginPath(); g.arc(0, 0, r, 0, 7); g.stroke();
    g.shadowColor = 'transparent'; g.fillStyle = 'rgba(255,255,255,.12)'; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill();
    g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = R * .08; g.lineCap = 'round'; g.beginPath(); g.arc(0, 0, r * .62, -2.5, -1.7); g.stroke();
  }
  FXSPR.set(key, c); return c;
}
function fx2Draw(ctx, kind, col, X, Y, r, rot, a, sk) {
  if (a <= .004 || r <= .2) return;
  const c = fx2Sprite(kind, col, sk); ctx.globalAlpha = a;
  if (!rot) { ctx.drawImage(c, X - r, Y - r, r * 2, r * 2); return; }
  ctx.save(); ctx.translate(X, Y); ctx.rotate(rot); ctx.drawImage(c, -r, -r, r * 2, r * 2); ctx.restore();
}
// 每隔 dt 发射一粒；回调拿到第 k 粒的发射时刻 ts、已过时间 u、随机数函数 R(j)
function emit(x, now, dt, life, cb, skip = 0) {
  const t0 = x.t + .25, t1 = x.t + x.S - .9;
  const k0 = Math.max(0, Math.floor((now - life - t0) / dt)), k1 = Math.floor((Math.min(now, t1) - t0) / dt);
  for (let k = k0; k <= k1; k++) {
    const R = j => hash(x.r.id, 2000 + k * 13 + j);
    if (skip && R(0) < skip) continue;
    const ts = t0 + k * dt + (R(1) - .5) * dt * .6, u = now - ts;
    if (u < 0 || u > life) continue;
    cb(k, ts, u, R);
  }
}
function drawFx2(ctx, x, now, sk, px, y, front, fill) {
  const fx = x.fx, fs = x.m.fs, id = x.r.id, w = x.m.w, cy = y - fs * .36, age = now - x.t, S = x.S, A = E.look.opacity;
  const vis = smooth(.2, .8, age) * (1 - smooth(S - 1.5, S - .7, age));
  const homeL = t => x.X0 - (t - x.t) * x.v;
  if (fx === 'ribbon' && !front && vis > 0) {          // 丝带：从弹幕尾巴飘出两条，越往后摆得越大、越细越淡
    for (let rb = 0; rb < 2; rb++) {
      const L = fs * (4.6 - rb * 1.1), lam = fs * (3.2 + rb * .6), ph = hash(id, 1200 + rb) * 6.28, x0 = px + w + fs * .05, n = 22;
      const top = [], bot = [];
      for (let i = 0; i <= n; i++) {
        const s = i / n, X = x0 + s * L, amp = fs * (.38 - rb * .1) * s ** .8;
        const Y = cy + fs * (.05 + rb * .12) + amp * Math.sin(2 * Math.PI * (s * L / lam) - now * (3.6 + rb) + ph);
        const dY = amp * Math.cos(2 * Math.PI * (s * L / lam) - now * (3.6 + rb) + ph) * 2 * Math.PI / lam * L / n;
        const hw = fs * (.13 - rb * .04) * (1 - s) ** .7 + fs * .01, nl = Math.hypot(L / n, dY) || 1;
        top.push([X - dY / nl * hw, Y + (L / n) / nl * hw]); bot.push([X + dY / nl * hw, Y - (L / n) / nl * hw]);
      }
      const g = ctx.createLinearGradient(x0, 0, x0 + L, 0), c = FX2_COL.ribbon[rb];
      g.addColorStop(0, c + '.62)'); g.addColorStop(.55, c + '.28)'); g.addColorStop(1, c + '0)');
      ctx.globalAlpha = A * vis; ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(top[0][0], top[0][1]);
      for (const p of top) ctx.lineTo(p[0], p[1]); for (let i = bot.length - 1; i >= 0; i--) ctx.lineTo(bot[i][0], bot[i][1]);
      ctx.closePath(); ctx.fill();
    }
  } else if (fx === 'halftone' && !front) {           // 网点拖尾：尾巴后面一列列网点留在原地，越旧越小，像宣发图的网点渐变
    const cell = fs * .3, dt = cell / x.v, life = dt * 11;
    emit(x, now, dt, life, (k, ts, u) => {
      const X = homeL(ts) + w + fs * .3, q = u / life;
      for (let r = -2; r <= 2; r++) {
        const rr = cell * .42 * (1 - q) ** 1.25 * (1 - Math.abs(r) * .24) * (.88 + .12 * Math.sin(now * 5 - k * .7));
        if (rr < .4) continue;
        ctx.globalAlpha = A * vis * .6 * (1 - q * .5); ctx.fillStyle = '#FFF8E3';
        ctx.beginPath(); ctx.arc(X + (r & 1 ? cell * .5 : 0), cy + r * cell * .86, rr, 0, 7); ctx.fill();
      }
    });
  } else if (fx === 'stardust' && front) {            // 星尘：从尾巴不断撒出细小的光点，往后飘、慢慢下沉、一闪一闪地灭
    emit(x, now, .05, 1.1, (k, ts, u, R) => {
      const [dx, dy] = proj(fs * (.4 + 1.2 * R(2)), (R(3) - .55) * fs * 1.4, 3, fs * .9, u);
      const X = homeL(ts) + w + fs * .05 + dx, Y = cy + (R(4) - .5) * fs * .7 + dy, lf = .8 + .3 * R(5);
      if (u > lf) return;
      const al = A * (1 - u / lf) ** 1.3 * (.55 + .45 * Math.sin(u * 19 + R(6) * 6)), col = FX2_COL.stardust[Math.floor(R(7) * 3)];
      if (R(8) < .3) fxDraw(ctx, 'star', col, X, Y, fs * (.24 + .1 * R(9)), u * 2, al, sk);
      else fxDraw(ctx, 'dot', col, X, Y, fs * (.16 + .1 * R(9)), 0, al, sk);
    });
  } else if (fx === 'blossoms' && front) {            // 小花：不时从字上落下一朵，打着转、左右摆着往下飘
    emit(x, now, .32, 1.9, (k, ts, u, R) => {
      const X = homeL(ts) + (.1 + .8 * R(2)) * w + Math.sin(u * 2.3 + R(3) * 6) * fs * .35 + fs * .25 * u, Y = cy + fs * .1 + fs * (.55 + .35 * R(4)) * u;
      const al = A * smooth(0, .15, u) * (1 - smooth(1.4, 1.9, u));
      fx2Draw(ctx, 'blossom', FX2_COL.blossom[Math.floor(R(5) * 3)], X, Y, fs * (.28 + .1 * R(6)), u * (1.2 + R(7)) * (R(8) < .5 ? -1 : 1), al, sk);
    }, .25);
  } else if (fx === 'bubbles' && front) {             // 气泡：从字下面冒出来，晃着往上浮，最后「啵」地胀一下没了
    emit(x, now, .38, 1.5, (k, ts, u, R) => {
      const X = homeL(ts) + (.1 + .8 * R(2)) * w + Math.sin(u * 5 + R(3) * 6) * fs * .12 - x.v * .05 * u, Y = cy + fs * .2 - fs * (.8 + .4 * R(4)) * u;
      const lf = 1.2 + .3 * R(5); if (u > lf) return;
      const pop = smooth(lf - .14, lf, u), r = fs * (.16 + .12 * R(6)) * (1 + u * .25) * (1 + .5 * pop);
      fx2Draw(ctx, 'bubble', '#F7FCE8', X, Y, r, 0, A * smooth(0, .12, u) * (1 - pop), sk);
    }, .3);
  } else if (fx === 'ripple' && !front) {             // 水面涟漪：字底下一圈圈扁扁的波纹往外扩
    emit(x, now, .8, 1.3, (k, ts, u, R) => {
      const X = homeL(ts) + (.15 + .7 * R(2)) * w, Y = cy + fs * .62;
      for (let j = 0; j < 2; j++) {
        const v = u - j * .18; if (v <= 0) continue;
        const q = v / 1.1, rx = fs * (.25 + 1.4 * eOut3(Math.min(1, q))); if (q >= 1) continue;
        ctx.globalAlpha = A * vis * .55 * (1 - q) * (j ? .6 : 1); ctx.strokeStyle = '#F7FCE8'; ctx.lineWidth = fs * .045;
        ctx.beginPath(); ctx.ellipse(X, Y, rx, rx * .22, 0, 0, 7); ctx.stroke();
      }
    }, .25);
  } else if (fx === 'datarain' && front) {            // 数据雨：从字上掉下一个个薄荷色的小字符，越掉越淡
    emit(x, now, .1, 1, (k, ts, u, R) => {
      const ch = DECODE[Math.floor(R(2) * DECODE.length)], f2 = Math.round(fs * .55), tk = {k: 'ch', s: ch, fs: f2, w: glyphW(ch, f2), dy: 0, x: 0};
      const X = homeL(ts) + (.05 + .9 * R(3)) * w, Y = cy + fs * .5 + fs * (1.3 + .6 * R(4)) * u;
      const al = A * (1 - u) ** 1.4 * (Math.floor(u * 14 + R(5) * 3) % 4 ? 1 : .45);
      if (al <= .01) return;
      const sp = sprite(tk, FX2_COL.data, '', sk); ctx.globalAlpha = al; blitTok(ctx, sp.c, sp.c.width, sp.c.height, sp, tk, X - tk.w / 2, Y, {sc: 1, dx: 0, dy: 0});
    }, .45);
  } else if (fx === 'orbit') {                        // 环绕：两粒光点绕着弹幕转，转到后面时变小变暗、被字挡住
    const cx = px + w / 2, rx = w / 2 + fs * .45, ry = fs * .62, tilt = -.12;
    for (let j = 0; j < 2; j++) {
      for (let tr = 6; tr >= 0; tr--) {
        const th = (now - tr * .028) * 2.3 + j * Math.PI + hash(id, 1300) * 6.28, z = Math.sin(th);
        if ((z < 0) === front) continue;
        const ox = Math.cos(th) * rx, oy = Math.sin(th) * ry * .35;
        const X = cx + ox * Math.cos(tilt) - oy * Math.sin(tilt), Y = cy + ox * Math.sin(tilt) + oy * Math.cos(tilt), d = .7 + .3 * z;
        fxDraw(ctx, 'dot', j ? '#DDF0FF' : '#FFF6D8', X, Y, fs * .34 * d * (1 - tr * .1), 0, A * vis * d * (tr ? .35 * (1 - tr / 7) : 1), sk);
      }
    }
  }
}
// 蝴蝶：俯视的剪影，上翅大而圆、下翅小而尖，翅上一圈细边和两粒圆斑；扇翅 = 横向压扁（flap 0–1）
function drawButterfly(ctx, X, Y, s, flap, rot, al, sk) {
  ctx.save(); ctx.globalAlpha = al; ctx.translate(X, Y); ctx.rotate(rot);
  for (const side of [-1, 1]) {
    ctx.save(); ctx.scale(side * Math.max(.12, flap), 1);
    const up = () => { ctx.beginPath(); ctx.moveTo(s * .04, -s * .05); ctx.bezierCurveTo(s * .25, -s * .95, s * 1.05, -s * 1.0, s * .98, -s * .5); ctx.bezierCurveTo(s * .95, -s * .18, s * .5, -s * .02, s * .04, s * .04); ctx.closePath(); };
    const lo = () => { ctx.beginPath(); ctx.moveTo(s * .04, s * .02); ctx.bezierCurveTo(s * .55, s * .02, s * .82, s * .38, s * .62, s * .66); ctx.bezierCurveTo(s * .45, s * .88, s * .14, s * .62, s * .04, s * .18); ctx.closePath(); };
    ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = s * .35 * sk;
    ctx.fillStyle = '#FFF6D8'; up(); ctx.fill(); ctx.fillStyle = '#E2ECC6'; lo(); ctx.fill();
    ctx.shadowColor = 'transparent'; ctx.strokeStyle = 'rgba(132,180,3,.85)'; ctx.lineWidth = s * .06; up(); ctx.stroke(); lo(); ctx.stroke();
    ctx.fillStyle = '#84B403'; ctx.beginPath(); ctx.arc(s * .7, -s * .55, s * .09, 0, 7); ctx.fill(); ctx.beginPath(); ctx.arc(s * .45, s * .45, s * .065, 0, 7); ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = '#4A6402'; ctx.beginPath(); ctx.ellipse(0, s * .05, s * .06, s * .4, 0, 0, 7); ctx.fill();
  ctx.strokeStyle = '#4A6402'; ctx.lineWidth = s * .035; ctx.lineCap = 'round'; ctx.beginPath();
  ctx.moveTo(-s * .02, -s * .32); ctx.quadraticCurveTo(-s * .12, -s * .55, -s * .2, -s * .62); ctx.moveTo(s * .02, -s * .32); ctx.quadraticCurveTo(s * .12, -s * .55, s * .2, -s * .62); ctx.stroke();
  ctx.restore();
}
// 一次性的：小烟花、礼花、蝴蝶、流星（飞到画面中段时）
function drawBurstLike(ctx, x, ev, now, sk) {
  const fs = x.m.fs, id = x.r.id, u = now - ev.t0, A = E.look.opacity, homeL = t => x.X0 - (t - x.t) * x.v, cy = x.y - fs * .36;
  if (u < 0) return;
  if (window.FXM && FXM[ev.k]) return FXM[ev.k](ctx, x, ev, now, sk);   // 纳西妲光效版（fx_nahida.js）
  const tk = x.m.toks.find(t => t.i === ev.j) || x.m.toks[0];
  if (ev.k === 'burst' && u < .9) {                    // 小烟花：从一个字上炸开十二道火花，拖着短尾，受重力往下坠
    const ox = homeL(ev.t0) + tk.x + tk.w / 2, oy = cy;
    if (u < .18) fxDraw(ctx, 'dot', '#FFFFFF', ox, oy, fs * .9 * (1 - u / .18), 0, A * (1 - u / .18), sk);
    for (let i = 0; i < 12; i++) {
      const R = j => hash(id, 2500 + i * 7 + j), ang = i / 12 * Math.PI * 2 + (R(1) - .5) * .4, sp = fs * (4.8 + 2.6 * R(2));
      const lf = .65 + .25 * R(3); if (u > lf) continue;
      const [ax, ay] = proj(Math.cos(ang) * sp, Math.sin(ang) * sp, 3.4, fs * 5, u), [bx, by] = proj(Math.cos(ang) * sp, Math.sin(ang) * sp, 3.4, fs * 5, Math.max(0, u - .05));
      const al = A * (1 - u / lf) ** 1.4, col = FX2_COL.burst[i % 3];
      ctx.globalAlpha = al * .85; ctx.strokeStyle = col; ctx.lineWidth = fs * .085; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(ox + bx, oy + by); ctx.lineTo(ox + ax, oy + ay); ctx.stroke();
      fxDraw(ctx, 'dot', col, ox + ax, oy + ay, fs * .28, 0, al, sk);
    }
  } else if (ev.k === 'popper' && u < 1.5) {           // 礼花：从弹幕尾巴往右上喷出一把彩纸，翻着转着落下
    const ox = homeL(ev.t0) + x.m.w + fs * .1, oy = cy;
    for (let i = 0; i < 16; i++) {
      const R = j => hash(id, 2700 + i * 7 + j), ang = -Math.PI * (.12 + .32 * R(1)), sp = fs * (6.5 + 4.5 * R(2));
      const lf = 1.1 + .4 * R(3); if (u > lf) continue;
      const [ax, ay] = proj(Math.cos(ang) * sp, Math.sin(ang) * sp, 2.6, fs * 6, u);
      const flip = Math.cos(u * (9 + 6 * R(4)) + R(5) * 6), rot = u * (4 + 4 * R(6)) * (R(7) < .5 ? -1 : 1) + R(8) * 3;
      ctx.save(); ctx.globalAlpha = A * smooth(0, .05, u) * (1 - smooth(lf - .4, lf, u)); ctx.translate(ox + ax, oy + ay); ctx.rotate(rot); ctx.scale(1, Math.max(.08, Math.abs(flip)));
      ctx.fillStyle = 'rgba(12,14,6,.45)'; ctx.fillRect(-fs * .14 - 1.5, -fs * .07 - 1.5, fs * .28 + 3, fs * .14 + 3);
      ctx.fillStyle = FX2_COL.confetti[i % 5]; ctx.fillRect(-fs * .14, -fs * .07, fs * .28, fs * .14); ctx.restore();
    }
  } else if (ev.k === 'butterfly' && u < 2.2) {        // 蝴蝶：从一个字上起飞，扇着翅膀往右上飘走
    const ox = homeL(ev.t0) + tk.x + tk.w / 2, oy = cy - fs * .2, h = hash(id, 2900);
    const X = ox + fs * (1.1 * u + .35 * Math.sin(u * 3 + h * 6)), Y = oy - fs * (1.5 * u + .22 * Math.sin(u * 5.5 + h * 3));
    const vx = fs * (1.1 + 1.05 * Math.cos(u * 3)), vy = -fs * (1.5 + 1.2 * Math.cos(u * 5.5)), body = Math.atan2(vy, vx) + Math.PI / 2;
    const flap = .2 + .8 * Math.abs(Math.cos(u * 13 + h * 6)), s = fs * .62, al = A * smooth(0, .15, u) * (1 - smooth(1.6, 2.2, u));
    drawButterfly(ctx, X, Y, s, flap, body * .45, al, sk);
  } else if (ev.k === 'shooting' && u < .7) {          // 流星：从弹幕头顶的右上方斜着划过，拖一道细尾
    const q = u / .7, ox = homeL(ev.t0) + x.m.w * .5, oy = cy - fs * 1.1;
    const hx = ox + fs * (3 - 6 * eOut3(q)), hy = oy - fs * (1.2 - 2.4 * eOut3(q)) * .45, tl = fs * 3 * (1 - q * .5);
    const g = ctx.createLinearGradient(hx, hy, hx + tl * .9, hy - tl * .4); g.addColorStop(0, 'rgba(255,248,227,.95)'); g.addColorStop(1, 'rgba(159,216,255,0)');
    ctx.globalAlpha = A * (1 - smooth(.6, 1, q)); ctx.strokeStyle = g; ctx.lineWidth = fs * .07; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(hx + tl * .9, hy - tl * .4); ctx.stroke();
    fxDraw(ctx, 'dot', '#FFFFFF', hx, hy, fs * .22, 0, A * (1 - smooth(.6, 1, q)), sk);
  }
}
function bounceY(age, fs) {               // 落地二连回弹曲线（减速触底 + 衰减弹起）
  if (age <= 0 || age > 1.4) return 0;
  return fs * .55 * Math.abs(Math.sin(age * 10.5)) * Math.exp(-age * 3.6);
}
function drawFlow(ctx, x, now, sk, you) {
  const L = E.look, r = x.r, st = r.st || {}, m = x.m, fs = m.fs, age = now - x.t;
  if (age > x.S + (x.fx || x.micro ? 1.6 : 0) || age < -1) return;   // 带特效弹幕多保留 1.6s 生命周期，确保字尾出画后拖尾完整淡出
  const mo0 = x.mo || motionKey(), timed = x.pop || r.mode !== 'scroll', outDur = MOTIONS[mo0].outDur || .3;
  let px, y = x.y;
  if (x.pop) px = VW / 2 - m.w / 2 + [0, -1, 1, -2, 2][x.popK % 5] * (m.w + 60);
  else if (timed) px = (VW - m.w) / 2;
  else px = x.X0 - age * x.v;
  if (st.bounce) y -= bounceY(age, fs);
  const base = r.color !== '#FFFFFF' ? r.color : r.wc || CREAM;
  const fill0 = st.grad || st.fill || (L.replayTint && r.src === '重播' && r.color === '#FFFFFF' ? '#D9E7FF' : base);
  const ts = x.pop ? 1.6 : 1, jIn = (hash(r.id, 7) - .5) * 90, jOut = hash(r.id, 8) * 90;   // 入场线、退场线每条弹幕错开一点
  let tailA = 0, midA = 0;
  if (x.fx) drawFx(ctx, x, now, sk, px, y, false, fill0);
  if (age > x.S) return;                                   // 字已经退场，只剩特效
  for (const tk of m.toks) {
    const cx = px + tk.x + tk.w / 2;
    let ain, aout;
    if (timed) { ain = (age - tk.i * .035) * ts; aout = (age - (x.S - outDur / ts) - tk.i * .035) * ts; }
    else { ain = (x.X0 + jIn - cx) / x.v; aout = (FLOW_M + jOut - cx) / x.v; }
    if (mo0 === 'none' && !timed && (cx + tk.w < -10 || cx - tk.w > VW + 10)) continue;
    const mo = mo0 === 'dots' && (tk.k === 'heart' || tk.k === 'check') ? 'pop' : mo0 === 'none' && timed ? 'pop' : mo0;
    const s = mo === 'wind' && !timed ? windTok(x, tk, now) : tokState(mo, ain, aout, tk.fs, tk.h);
    if (!s) continue;
    if (x.micro) microTok(x, tk, now, s);
    if (x.fx && tk.k === 'ch' && window.FXN_TOK && FXN_TOK[x.fx]) FXN_TOK[x.fx](x, tk, now, s);   // 特效带的字的动作（fx_nahida.js，如方块碎屑：字被挖、敲一下压一下、挖掉了再弹回来）
    let a = L.opacity * s.a;
    if (st.fade) a *= c01((cx - FLOW_M * .5) / (VW * .42));
    let tfill = tk.k === 'label' ? '#F7FCE8' : fill0;
    if (x.fx && tk.k === 'ch' && window.FXN_TINT && FXN_TINT[x.fx]) tfill = FXN_TINT[x.fx](x, tk, tfill);   // 特效给字上色（fx_nahida.js，如灵蕴拖尾：越靠结尾越偏浅草绿）
    if (s.shatter !== undefined) drawShatter(ctx, cx, y - fs * .36 + tk.dy, tk, s.shatter, tfill, L.opacity, Math.floor(hash(r.id, 3) * 1e6) + tk.i * 131);
    if (a <= .003) continue;
    if (tk.k === 'label') a *= .8;
    const by = y, bright = tk.k === 'ch' ? lumAt(cx, by - fs * .35) : 0, variant = bright > .6 ? 'b' : '';
    ctx.globalAlpha = a;
    if (s.trail || s.trailR || s.tail || s.ring !== undefined || s.flash > .03 || s.glint > .05 || s.pf !== undefined || s.land !== undefined) drawTokExtra(ctx, s, cx, by - fs * .36 + tk.dy, tk, tfill, a);
    ctx.globalAlpha = a;
    if (s.alt) {                                          // 解码：先画乱码（薄荷色），居中在这个字的位置上
      const at = {k: 'ch', s: s.alt, fs: tk.fs, w: glyphW(s.alt, tk.fs), dy: tk.dy, x: tk.x}, sp = sprite(at, '#BFF3DF', '', sk);
      if (s.a > 0) blitTok(ctx, sp.c, sp.c.width, sp.c.height, sp, at, px + tk.x + (tk.w - at.w) / 2, by, s);
      continue;
    }
    if (s.a <= 0) continue;
    if (mo === 'dots' && s.rev < 1) {
      const g = sprite(tk, tfill, 'g', sk), f = sprite(tk, tfill, 'f', sk);
      ctx.globalAlpha = a * eIn2(s.rev); blitTok(ctx, g.c, g.c.width, g.c.height, g, tk, px + tk.x, by, s);
      ctx.globalAlpha = a; const mc = dotMasked(f, tk, s.rev, s.out, sk); blitTok(ctx, mc, f.c.width, f.c.height, f, tk, px + tk.x, by, s);
    } else {
      const sp = sprite(tk, tfill, variant, sk); blitTok(ctx, sp.c, sp.c.width, sp.c.height, sp, tk, px + tk.x, by, s);
      if (s.mine && window.FXMineTok) FXMineTok(ctx, sp, tk, px + tk.x, by, s, a);   // 被挖的字上长裂纹（只画在笔画上）
    }
    if (you > .02) { const sy = sprite(tk, tfill, 'y', sk); ctx.globalAlpha = a * you; blitTok(ctx, sy.c, sy.c.width, sy.c.height, sy, tk, px + tk.x, by, s); }
    if (s.glint > .02) { const sw = sprite(tk, '#FFFFFF', 'w', sk); ctx.globalAlpha = a * s.glint; blitTok(ctx, sw.c, sw.c.width, sw.c.height, sw, tk, px + tk.x, by, s); }
    if (s.flash > .02) { const sc = sprite(tk, tfill, 'c', sk); ctx.globalAlpha = a * s.flash; blitTok(ctx, sc.c, sc.c.width, sc.c.height, sc, tk, px + tk.x, by, s); }
    tailA = a; if (tk.i === Math.floor(m.toks.length / 2)) midA = a;
  }
  if (x.fx) drawFx(ctx, x, now, sk, px, y, true, fill0);
  if (x.micro) drawMicroFx(ctx, x, now, sk, px, y);
  if (st.parts && window.FXSP && FXSP[st.parts]) FXSP[st.parts](ctx, x, now, px, y, st.parts === 'spark' ? tailA : midA);   // 纳西妲光效版（fx_nahida.js）
  else if (st.parts === 'spark' && tailA > 0) {                 // 烟花：尾巴拖火花
    const tail = px + m.w;
    for (let j = 0; j < 8; j++) {
      const ph = (age * 1.5 + hash(r.id, j)) % 1, sx = tail + fs * .2 + ph * fs * 2.4, sy = y - fs * .38 + (hash(r.id, j + 20) - .5) * fs * .9 + ph * fs * .35;
      const a = (1 - ph) * (.55 + .45 * Math.sin(age * 22 + j * 1.7)), rad = fs * .085 * (1 - ph * .5);
      ctx.globalAlpha = tailA * Math.max(0, a); ctx.fillStyle = j % 2 ? '#FFE7A0' : '#FFFFFF';
      ctx.beginPath(); ctx.arc(sx, sy, rad, 0, Math.PI * 2); ctx.fill();
      ctx.fillRect(sx - rad * 2.4, sy - rad * .22, rad * 4.8, rad * .44); ctx.fillRect(sx - rad * .22, sy - rad * 2.4, rad * .44, rad * 4.8);
    }
  } else if (st.parts === 'confetti' && midA > 0) {        // 彩纸：在字周围慢慢飘落
    const cols = ['#FFD45C', '#FFC4D6', '#E2ECC6', '#FFFFFF', '#B5D268'];
    for (let j = 0; j < 12; j++) {
      const fx = px - fs * .3 + hash(r.id, j) * (m.w + fs * .6), fy = y - fs * 1.5 + ((age * fs * .5 + hash(r.id, j + 9) * fs * 2) % (fs * 2));
      ctx.save(); ctx.globalAlpha = midA; ctx.translate(fx, fy); ctx.rotate(age * 4 + j * 1.3); ctx.scale(1, .45 + .55 * Math.abs(Math.cos(age * 6 + j)));
      ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = fs * .08 * sk;
      ctx.fillStyle = cols[j % cols.length]; ctx.fillRect(-fs * .13, -fs * .065, fs * .26, fs * .13); ctx.restore();
    }
  }
  if (sel === r.id) { ctx.globalAlpha = 1; ctx.strokeStyle = '#FFC54D'; ctx.lineWidth = 3; ctx.strokeRect(px - 8, y - fs * 1.02, m.w + 16, fs * 1.38); }
  ctx.globalAlpha = 1;
}

function layout() {
  if (E.look.design === 'flow') return layoutFlow();
  if (E.look.design === 'tour') return layoutTour();
  if (E.look.design === 'live') return layoutLive();
  lights = []; lightStarts = []; notes = []; noteStarts = []; thinned = 0;
  for (const r of all) r.role = null;
  const L = E.look, fs = L.size, lh = Math.round(fs * L.line), pad = 14, gap = fs * .6;
  const nl = Math.max(1, Math.floor((VH * L.area - pad) / lh));
  const scroll = new Array(nl).fill(null), topEnd = new Array(nl).fill(-1e9), botEnd = new Array(nl).fill(-1e9);
  const delays = L.delay ? [0, .25, .5, .75, 1] : [0];
  const heads = new Map(), popN = new Map();
  attachSpecials();
  laid = []; dropped = 0; merged = 0;
  for (const r of all) {
    r.mergedInto = null;
    if (!r.show) continue;
    const st = r.st;
    // 倒计时：不走轨道，顶部中间弹出，同一个数字的几条左右错开
    if (st.pop) {
      const k = popN.get(r.anchor) || 0; popN.set(r.anchor, k + 1);
      const m = metrics(r, false);
      laid.push({r, t: r.vt, lane: -1, w: m.w, m, v: 0, S: .95, y: 250, popK: k, pop: true});
      continue;
    }
    // 同一句合并：并进 4 秒内的头一条，头一条后面挂 ×次数
    const key = L.merge && r.mode === 'scroll' && !(r.anchor || '').startsWith('对准') ? mergeKey(r.disp) : null;
    if (key) {
      const h = heads.get(key);
      if (h && r.vt >= h.t && r.vt - h.t <= MERGE_WIN) { h.adds.push(r.vt); r.mergedInto = h.r.id; merged++; continue; }
    }
    const m = metrics(r, !!key), w = m.w, S = L.speed * (st.speedMul || 1), v = (VW + w) / S;
    let ok = false;
    for (const d of delays) {
      const t = r.vt + d;
      if (r.mode === 'scroll') {
        for (let l = 0; l < nl && !ok; l++) {
          const p = scroll[l];
          if (p && (t < p.t + (p.w + gap) / p.v || (t < p.t + p.S && VW - (p.t + p.S - t) * v < gap))) continue;
          const e = {r, t, lane: l, w, m, v, S, y: pad + l * lh + fs * .92, adds: []};
          scroll[l] = e; laid.push(e); if (key) heads.set(key, e); ok = true;
        }
      } else {
        const ends = r.mode === 'top' ? topEnd : botEnd;
        for (let l = 0; l < nl && !ok; l++) {
          if (ends[l] > t) continue;
          ends[l] = t + FIX_DUR;
          const y = r.mode === 'top' ? pad + l * lh + fs * .92 : VH - pad - l * lh - fs * .3;
          laid.push({r, t, lane: l, w, m, v: 0, S: FIX_DUR, y}); ok = true;
        }
      }
      if (ok) break;
    }
    if (!ok) { dropped++; r.dropped = true; }
  }
  laid.sort((a, b) => a.t - b.t); laidStarts = laid.map(x => x.t);
}

/* ---------- 改动、撤销、保存 ---------- */
function rebuild() { all = resolveAll(); layout(); drawTLBase(); renderList(true); updateStats(); renderReview(); }
function pushUndo() { undoStack.push(JSON.stringify(E)); if (undoStack.length > 300) undoStack.shift(); }
function changed() { rebuild(); scheduleSave(); }
function doUndo() { if (!undoStack.length) return; E = JSON.parse(undoStack.pop()); syncControls(); changed(); }
function setOv(id, patch) {
  pushUndo();
  const o = Object.assign({}, E.ov[id], patch);
  for (const k of Object.keys(o)) if (o[k] === undefined || o[k] === null || (k === 'dt' && Math.abs(o[k]) < 1e-6)) delete o[k];
  if (Object.keys(o).length) E.ov[id] = o; else delete E.ov[id];
  changed();
}
let saveTimer = null, savePending = false;
function scheduleSave() { if (!ready) return; savePending = true; $('#saveState').textContent = '有改动…'; clearTimeout(saveTimer); saveTimer = setTimeout(save, 700); }
async function save() {
  try {
    const r = await fetch('/api/edits', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(E)});
    const j = await r.json(); savePending = false; $('#saveState').textContent = '已保存 ' + j.t;
  } catch (e) { $('#saveState').textContent = '保存失败（服务器没开？）'; }
}
addEventListener('pagehide', () => { if (savePending) navigator.sendBeacon('/api/edits', new Blob([JSON.stringify(E)], {type: 'application/json'})); });
async function doExport() {
  if (savePending) await save();
  const items = laid.map(x => ({t: round(x.t), vt: round(x.r.vt), text: x.r.disp, mode: x.pop ? 'pop' : x.r.mode, color: x.r.color, lane: x.lane, y: round(x.y, 1), w: round(x.w, 1), S: round(x.S),
                                src: x.r.src, id: x.r.id, special: x.r.sp ? x.r.sp.样式 : null, badge: E.look.badge ? x.r.badge || null : null, adds: x.adds && x.adds.length ? x.adds.map(t => round(t)) : undefined}));
  const body = {master: D.master, exported: new Date().toISOString(), canvas: [VW, VH], fixDur: FIX_DUR, look: E.look, lag: E.lag, fine: E.fine, dropped, items};
  try {
    const j = await (await fetch('/api/export', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)})).json();
    $('#saveState').textContent = `已导出 ${j.n} 条 → output/exported_danmaku.json`;
  } catch (e) { $('#saveState').textContent = '导出失败（服务器没开？）'; }
}

/* ---------- 画弹幕 ---------- */
let cvW = 0, cvH = 0;
function frame() {
  const now = V.currentTime || 0;
  const r = CV.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
  if (Math.round(r.width * dpr) !== cvW || Math.round(r.height * dpr) !== cvH) { cvW = CV.width = Math.round(r.width * dpr); cvH = CV.height = Math.round(r.height * dpr); }
  const ctx = CV.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cvW, cvH);
  // 画面按 contain 映射 1920×1080 逻辑坐标系
  const k = Math.min(cvW / VW, cvH / VH), ox = (cvW - VW * k) / 2, oy = (cvH - VH * k) / 2;
  ctx.setTransform(k, 0, 0, k, ox, oy);
  ctx.beginPath(); ctx.rect(0, 0, VW, VH); ctx.clip();
  if (window.LAB && LAB.on) labFrame(ctx, k);
  else if ($('#dmOn').checked && (laid.length || lights.length || notes.length)) drawAll(ctx, now, k);
  tick(now);
  requestAnimationFrame(frame);
}
/* 「以及，屏幕前的你」：这一刻全场弹幕亮一下 */
function youPulse(now) {
  if (!E.look.special) return 0;
  for (const s of D.specials || []) if (s.样式 === 'you' && now >= s.a && now < s.b) return Math.sin(Math.PI * (now - s.a) / (s.b - s.a));
  return 0;
}
/* 亮底自动加深：每帧把视频缩成 48×27 取亮度，弹幕底下亮的时候补一圈细黑边 */
const LUMC = document.createElement('canvas'); LUMC.width = 48; LUMC.height = 27;
const lumCtx = LUMC.getContext('2d', {willReadFrequently: true}); let lumData = null;
function sampleLum() { if (layerMode) { lumData = null; return; } try { lumCtx.drawImage(V, 0, 0, 48, 27); lumData = lumCtx.getImageData(0, 0, 48, 27).data; } catch (e) { lumData = null; } }
function lumAt(x, y) {
  if (!lumData) return 0;
  const i = (Math.min(26, Math.max(0, Math.floor(y / VH * 27))) * 48 + Math.min(47, Math.max(0, Math.floor(x / VW * 48)))) * 4;
  return (.2126 * lumData[i] + .7152 * lumData[i + 1] + .0722 * lumData[i + 2]) / 255;
}
const hash = (s, j) => { let h = 2166136261 ^ (j * 7919); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return ((h >>> 0) % 10007) / 10007; };
function rrect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
// 正文：按字体样式画光晕 / 描边，再填色；you>0 时外面再加一圈暖光
function drawText(ctx, s, x, y, fill, fs, sk, you, bright = 0) {
  const P = PRESETS[E.look.preset] || PRESETS.glow;
  ctx.font = FONT(fs);
  if (P.stroke) {
    ctx.lineWidth = Math.max(.5, E.look.stroke) * fs / 40 * 1.5; ctx.strokeStyle = 'rgba(12,14,8,.85)';
    ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 4 * sk; ctx.shadowOffsetY = 2 * sk;
    ctx.strokeText(s, x, y); ctx.shadowColor = 'transparent'; ctx.shadowOffsetY = 0;
  } else if (P.glow) {   // 两层暗影：贴边一层压住亮背景，外圈一层柔化
    if (bright > .6) { ctx.lineWidth = fs * .08; ctx.strokeStyle = `rgba(0,0,0,${Math.min(.75, .3 + (bright - .6) * 1.6)})`; ctx.strokeText(s, x, y); }
    ctx.fillStyle = '#000';   // 影子的不透明度会乘上填充色的，所以这里用纯黑
    ctx.shadowColor = 'rgba(0,0,0,.92)'; ctx.shadowBlur = fs * .09 * sk; ctx.fillText(s, x, y);
    ctx.shadowColor = 'rgba(0,0,0,.7)'; ctx.shadowBlur = fs * .34 * sk; ctx.fillText(s, x, y);
    ctx.shadowColor = 'transparent';
  }
  if (you > 0) { ctx.fillStyle = '#FFE2A0'; ctx.shadowColor = `rgba(255,196,90,${you})`; ctx.shadowBlur = fs * 1.4 * sk * you; for (let k = 0; k < 3; k++) ctx.fillText(s, x, y); ctx.shadowColor = 'transparent'; fill = you > .5 ? '#FFF1C9' : fill; }
  ctx.fillStyle = fill; ctx.fillText(s, x, y);
}
function drawItem(ctx, x, now, sk, you) {
  const L = E.look, P = PRESETS[L.preset] || PRESETS.glow, r = x.r, st = r.st || {}, m = x.m, fs = m.fs, age = now - x.t;
  let px, y = x.y, alpha = L.opacity, scale = 1;
  if (x.pop) {                                   // 倒计时：弹出、停一下、淡掉
    if (age > x.S) return;
    px = VW / 2 - m.w / 2 + [0, -1, 1, -2, 2][x.popK % 5] * (m.w + 60);
    scale = 1 + .45 * Math.max(0, 1 - age / .16) ** 2;
    alpha *= Math.min(1, (x.S - age) / .18);
  } else if (r.mode === 'scroll') { if (age > x.S) return; px = VW - age * x.v; }
  else { if (age > FIX_DUR) return; px = (VW - m.w) / 2; }
  if (st.bounce && age < .9) y -= fs * .5 * Math.abs(Math.sin(age * 12)) * Math.exp(-age * 4);
  if (st.fade) alpha *= Math.min(1, Math.max(0, (px + m.w * .6) / (VW * .42)));
  if (alpha <= 0) return;
  ctx.save(); ctx.globalAlpha = alpha;
  if (scale !== 1) { const cx0 = px + m.w / 2, cy0 = y - fs * .35; ctx.translate(cx0, cy0); ctx.scale(scale, scale); ctx.translate(-cx0, -cy0); }
  let cx = px;
  if (P.pill) { ctx.fillStyle = 'rgba(14,16,10,.5)'; rrect(ctx, px, y - fs * 1.0, m.w, fs * 1.34, fs * .67); ctx.fill(); cx += m.padX; }
  else if (m.padX) {                              // 热闹模式里主创的弹幕：一圈奶白细边
    ctx.fillStyle = 'rgba(12,14,6,.32)'; ctx.strokeStyle = 'rgba(247,252,232,.8)'; ctx.lineWidth = 2;
    rrect(ctx, px, y - fs * 1.0, m.w, fs * 1.34, fs * .67); ctx.fill(); ctx.stroke(); cx += m.padX;
  }
  if (m.badgeW) {                                // 主创徽章
    const bh = fs * .66, bw = m.badgeW - fs * .28, by = y - fs * .36 - bh / 2;
    ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = fs * .15 * sk;
    ctx.fillStyle = '#F7FCE8'; rrect(ctx, cx, by, bw, bh, bh / 2); ctx.fill(); ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#84B403'; ctx.beginPath(); ctx.arc(cx + bh * .45, by + bh / 2, bh * .15, 0, Math.PI * 2); ctx.fill();
    ctx.font = BADGE_FONT(fs * .5); ctx.fillStyle = '#253201'; ctx.fillText(r.badge, cx + bh * .78, by + bh * .74);
    cx += m.badgeW;
  }
  if (st.prefix === 'heart') {                   // 应援心
    ctx.font = FONT(fs * .9); ctx.shadowColor = 'rgba(255,120,160,.9)'; ctx.shadowBlur = fs * .5 * sk;
    ctx.fillStyle = '#FF8FB1'; ctx.fillText('♥', cx, y); ctx.shadowColor = 'transparent'; cx += m.preW;
  }
  const base = r.color !== '#FFFFFF' ? r.color : L.design === 'live' && r.wc ? r.wc : L.design !== 'classic' ? CREAM : r.color;
  let fill = st.fill || (L.replayTint && r.src === '重播' && r.color === '#FFFFFF' ? '#D9E7FF' : base);
  if (st.grad) { const g = ctx.createLinearGradient(0, y - fs * .9, 0, y + fs * .1); g.addColorStop(0, st.grad[0]); g.addColorStop(1, st.grad[1]); fill = g; }
  const ly = y - fs * .35, bright = Math.max(lumAt(cx, ly), lumAt(cx + m.textW / 2, ly), lumAt(cx + m.textW, ly));
  drawText(ctx, r.disp, cx, y, fill, fs, sk, you, bright);
  cx += m.textW;
  if (st.suffix === 'check') {                   // 答对打勾
    const cr = fs * .36, ccx = cx + fs * .55, ccy = y - fs * .36;
    ctx.fillStyle = '#FFD45C'; ctx.beginPath(); ctx.arc(ccx, ccy, cr, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#3B2A00'; ctx.lineWidth = fs * .08; ctx.beginPath();
    ctx.moveTo(ccx - cr * .45, ccy + cr * .02); ctx.lineTo(ccx - cr * .1, ccy + cr * .38); ctx.lineTo(ccx + cr * .5, ccy - cr * .35); ctx.stroke();
    cx += fs * 1.05;
  }
  if (x.adds && x.adds.length) {                 // ×次数：新的并进来时跳一下
    let n = 1, last = -1e9; for (const t of x.adds) if (t <= now) { n++; last = t; }
    if (n > 1) {
      const bump = 1 + .35 * Math.max(0, 1 - (now - last) / .22), f2 = fs * .72;
      ctx.save(); const bx = cx + fs * .25, by = y - fs * .05;
      ctx.translate(bx, by); ctx.scale(bump, bump);
      drawText(ctx, '×' + n, 0, 0, '#FFD45C', f2, sk, 0); ctx.restore();
    }
  }
  if (st.parts === 'spark') {                    // 烟花：尾巴拖火花
    const tail = px + m.w;
    for (let j = 0; j < 8; j++) {
      const ph = (age * 1.5 + hash(r.id, j)) % 1, sx = tail + fs * .2 + ph * fs * 2.4, sy = y - fs * .38 + (hash(r.id, j + 20) - .5) * fs * .9 + ph * fs * .35;
      const a = (1 - ph) * (.55 + .45 * Math.sin(age * 22 + j * 1.7)), rad = fs * .085 * (1 - ph * .5);
      ctx.globalAlpha = alpha * Math.max(0, a); ctx.fillStyle = j % 2 ? '#FFE7A0' : '#FFFFFF';
      ctx.beginPath(); ctx.arc(sx, sy, rad, 0, Math.PI * 2); ctx.fill();
      ctx.fillRect(sx - rad * 2.4, sy - rad * .22, rad * 4.8, rad * .44); ctx.fillRect(sx - rad * .22, sy - rad * 2.4, rad * .44, rad * 4.8);
    }
  } else if (st.parts === 'confetti') {          // 彩纸：在字周围慢慢飘落
    const cols = ['#FFD45C', '#FF9BB5', '#9FD8FF', '#FFFFFF', '#C9B8FF'];
    for (let j = 0; j < 12; j++) {
      const fx = px - fs * .3 + hash(r.id, j) * (m.w + fs * .6), fy = y - fs * 1.5 + ((age * fs * .5 + hash(r.id, j + 9) * fs * 2) % (fs * 2));
      ctx.save(); ctx.globalAlpha = alpha; ctx.translate(fx, fy); ctx.rotate(age * 4 + j * 1.3); ctx.scale(1, .45 + .55 * Math.abs(Math.cos(age * 6 + j)));
      ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = fs * .08 * sk;
      ctx.fillStyle = cols[j % cols.length]; ctx.fillRect(-fs * .13, -fs * .065, fs * .26, fs * .13); ctx.restore();
    }
  }
  if (sel === r.id) { ctx.globalAlpha = 1; ctx.strokeStyle = '#FFC54D'; ctx.lineWidth = 3; ctx.strokeRect(px - 8, y - fs * 1.02, m.w + 16, fs * 1.38); }
  ctx.restore();
}
/* 存当前帧：视频画面 + 弹幕按 1920×1080 合成，存到 output/ */
async function saveStill(name) {
  const c = document.createElement('canvas'); c.width = VW; c.height = VH;
  const ctx = c.getContext('2d'), now = V.currentTime || 0, keep = sel; sel = null;
  ctx.drawImage(V, 0, 0, VW, VH); ctx.lineJoin = 'round'; ctx.textBaseline = 'alphabetic';
  if ($('#dmOn').checked) drawAll(ctx, now, 1);
  sel = keep;
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', .9));
  name = name || `${fmt(now).replace(/[:.]/g, '-')}_${(PRESETS[E.look.preset] || {}).name || ''}`;
  const j = await (await fetch('/api/still?name=' + encodeURIComponent(name), {method: 'POST', body: blob})).json();
  $('#saveState').textContent = '已存静帧 → output/' + name + '.jpg';
  return j;
}
/* 出小样：逐帧跳到视频那一刻、合成画面 + 弹幕，存到 output/<dir>/，再用 ffmpeg 接成视频（控制台里调用） */
window.clipJob = null;
async function renderClip(t0, t1, dir, fps = 25, w = 1280) {
  const h = Math.round(w * VH / VW), c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d'), sk = w / VW, n = Math.round((t1 - t0) * fps), keep = sel; sel = null;
  clipJob = {dir, done: 0, n, stop: false};
  V.pause();
  for (let i = 0; i < n && !clipJob.stop; i++) {
    const t = t0 + i / fps;
    V.currentTime = t; await new Promise(r => V.addEventListener('seeked', r, {once: true}));
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(V, 0, 0, w, h);
    ctx.setTransform(sk, 0, 0, sk, 0, 0); drawAll(ctx, t, sk);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', .88));
    await fetch(`/api/still?dir=${encodeURIComponent(dir)}&name=${String(i).padStart(5, '0')}`, {method: 'POST', body: blob});
    clipJob.done = i + 1;
  }
  sel = keep; return clipJob;
}
/* 出透明弹幕层：不碰视频，只画弹幕（PNG 带透明），再用 ffmpeg overlay 叠到原片上。出成片也走这条路。
   亮底自动加深要知道画面亮度：lumFrames 有的话用它（按秒存的 48×27 亮度），没有就不加深 */
let lumFrames = null, layerMode = false;
async function renderLayer(t0, t1, dir, fps = 25, w = 1280) {
  const h = Math.round(w * VH / VW), c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d'), sk = w / VW, n = Math.round((t1 - t0) * fps), keep = sel; sel = null;
  clipJob = {dir, done: 0, n, stop: false}; layerMode = true;
  for (let i = 0; i < n && !clipJob.stop; i++) {
    const t = t0 + i / fps;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, w, h);
    ctx.setTransform(sk, 0, 0, sk, 0, 0); drawAll(ctx, t, sk);
    const blob = await new Promise(r => c.toBlob(r, 'image/png'));
    await fetch(`/api/still?dir=${encodeURIComponent(dir)}&name=${String(i).padStart(5, '0')}&ext=png`, {method: 'POST', body: blob});
    clipJob.done = i + 1;
  }
  layerMode = false; sel = keep; return clipJob;
}
/* 出高清片：每帧的原始像素直接交给 pipeline/raw_sink_basic.py（端口 41041），它和原片叠好边收边压成 mp4。
   不压 PNG（后台标签页里一帧要 5 秒多）、不在硬盘上存帧图。控制台里调用：await renderRaw(开始秒, 结束秒, '名字', 30, 1920, 淡入淡出秒) */
async function renderRaw(t0, t1, name, fps = 30, w = 1920, fade = 0) {
  const h = Math.round(w * VH / VW), c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d', {willReadFrequently: true}), sk = w / VW, n = Math.round((t1 - t0) * fps), keep = sel; sel = null;
  const SINK = 'http://127.0.0.1:41041', q = 'name=' + encodeURIComponent(name);
  // 含光层特效的段落额外输出一层「光」通道（帧高 2h：上半弹幕层、下半光层），交由收帧服务器做双通道物理混合
  const LS0 = window.FXN_LIGHT || new Set(['lingyun']), LM0 = window.FXN_LIGHT_MO || new Set(), light = laid.some(x => (LS0.has(x.fx) || LM0.has(x.mo) || (x.r.st && x.r.st.parts) || (x.micro && x.micro.some(ev => LS0.has(ev.k)))) && x.t < t1 && x.t + (x.S || 0) + 3 > t0);   // 走光层的特效（含一次性的）见 fx_nahida.js 的 FXN_LIGHT   // 走光层的特效见 fx_nahida.js 的 FXN_LIGHT
  const lc = light ? document.createElement('canvas') : null; if (lc) { lc.width = w; lc.height = h; }
  const lctx = lc ? lc.getContext('2d', {willReadFrequently: true}) : null;
  await fetch(`${SINK}/start?${q}&start=${t0}&dur=${n / fps}&fps=${fps}&w=${w}&h=${h}&fade=${fade}${light ? `&light=1&kt=${LIGHT_MIX.soft}&ks=${LIGHT_MIX.sharp}&add=${LIGHT_MIX.add}` : ''}`, {method: 'POST'});
  clipJob = {dir: name, done: 0, n, stop: false}; layerMode = true;
  // 每帧 deflate 压缩（大多是透明，8 MB → 约 0.2 MB，无损），攒 6 帧发一次：每帧前面 4 字节长度
  const K = 6; let parts = [];
  const flush = async () => {
    const r = await fetch(`${SINK}/zframes?${q}`, {method: 'POST', body: new Blob(parts), headers: {'Content-Type': 'text/plain'}}); parts = [];
    if (!r.ok) throw new Error(JSON.stringify(await r.json()));
  };
  try {
    for (let i = 0; i < n && !clipJob.stop; i++) {
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, w, h);
      if (lctx) { lctx.setTransform(1, 0, 0, 1, 0, 0); lctx.clearRect(0, 0, w, h); window.FX_LIGHT_CTX = lctx; }
      ctx.setTransform(sk, 0, 0, sk, 0, 0); try { drawAll(ctx, t0 + i / fps, sk); } finally { window.FX_LIGHT_CTX = null; }
      const z = await new Response(new Blob(lctx ? [ctx.getImageData(0, 0, w, h).data, lctx.getImageData(0, 0, w, h).data] : [ctx.getImageData(0, 0, w, h).data]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer();
      const len = new Uint8Array(4); new DataView(len.buffer).setUint32(0, z.byteLength, true); parts.push(len, z);
      if (parts.length >= K * 2) await flush();
      clipJob.done = i + 1;
    }
    if (parts.length) await flush();
  } finally { layerMode = false; sel = keep; }
  return (await fetch(`${SINK}/end?${q}`, {method: 'POST'})).json();
}
/* 整片 60fps 导出提速版，配合 pipeline/raw_sink_tiled.py（支持多端口并行分段渲染）。
   不 deflate 整帧（每帧 39 毫秒），只把有东西的 60×60 小块原样发过去；光层合成在收帧那边只算光所在的矩形。
   await renderRaw2(开始秒, 结束秒, '名字', 60, 1920, 41051) */
function tilePack(d, w, h, TS = 60) {
  const u = new Uint32Array(d.buffer, d.byteOffset, w * h), NX = w / TS, NY = h / TS, mark = new Uint8Array(NX * NY);
  for (let y = 0; y < h; y++) {
    const row = y * w, mrow = ((y / TS) | 0) * NX;
    for (let tx = 0; tx < NX; tx++) {
      if (mark[mrow + tx]) continue;
      for (let i = row + tx * TS, e = i + TS; i < e; i++) if (u[i] !== 0) { mark[mrow + tx] = 1; break; }
    }
  }
  let k = 0; for (let j = 0; j < mark.length; j++) k += mark[j];
  const out = new Uint8Array(4 + 2 * k + k * TS * TS * 4), dv = new DataView(out.buffer);
  dv.setUint32(0, k, true);
  let o = 4, p = 4 + 2 * k;
  for (let j = 0; j < mark.length; j++) {
    if (!mark[j]) continue;
    dv.setUint16(o, j, true); o += 2;
    const ty = (j / NX) | 0, tx = j % NX;
    for (let r = 0; r < TS; r++) { const s = ((ty * TS + r) * w + tx * TS) * 4; out.set(d.subarray(s, s + TS * 4), p); p += TS * 4; }
  }
  return out;
}
const EMPTY_TILES = new Uint8Array(4);
async function renderRaw2(t0, t1, name, fps = 60, w = 1920, port = 41051, fade = 0) {
  const h = Math.round(w * VH / VW), c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d', {willReadFrequently: true}), sk = w / VW, n = Math.round((t1 - t0) * fps), keep = sel; sel = null;
  const SINK = 'http://127.0.0.1:' + port, q = 'name=' + encodeURIComponent(name);
  // 这一段里有走光层的特效才开光层（和 renderRaw 同一个判断）
  const LS0 = window.FXN_LIGHT || new Set(['lingyun']), LM0 = window.FXN_LIGHT_MO || new Set(), light = laid.some(x => (LS0.has(x.fx) || LM0.has(x.mo) || (x.r.st && x.r.st.parts) || (x.micro && x.micro.some(ev => LS0.has(ev.k)))) && x.t < t1 && x.t + (x.S || 0) + 3 > t0);
  const lc = light ? document.createElement('canvas') : null; if (lc) { lc.width = w; lc.height = h; }
  const lctx = lc ? lc.getContext('2d', {willReadFrequently: true}) : null;
  const st = await (await fetch(`${SINK}/start?${q}&start=${t0}&dur=${n / fps}&fps=${fps}&w=${w}&h=${h}&fade=${fade}&kt=${LIGHT_MIX.soft}&ks=${LIGHT_MIX.sharp}&add=${LIGHT_MIX.add}${window.SINK_DBG ? "&dbg=1" : ""}`, {method: "POST"})).json();
  if (!st.ok) throw new Error(JSON.stringify(st));
  clipJob = {dir: name, done: 0, n, stop: false, t: {draw: 0, get: 0, pack: 0, wait: 0}}; layerMode = true;
  // 网络波动容错重试（同一批按帧号幂等去重）：
  //   每批带上第一帧的帧号 i，网络出错就隔几秒重发同一批，收帧那边按帧号去重；重发 6 次还不行才放弃（放弃时让收帧那边把这段扔掉）
  const K = 4, T = clipJob.t; let parts = [], pending = null, sent = 0;
  const send = async (body, i0) => {
    for (let a = 0; ; a++) {
      let r;
      try { r = await fetch(`${SINK}/tframes?${q}&i=${i0}&z=1`, {method: 'POST', body, headers: {'Content-Type': 'application/octet-stream'}}); }
      catch (e) { if (a >= 6) throw e; clipJob.retries = (clipJob.retries || 0) + 1; await new Promise(res => setTimeout(res, 1000 * 2 ** Math.min(a, 4))); continue; }
      if (r.ok) return;
      const j = await r.json().catch(() => ({}));
      if (r.status === 400 && a < 6) { clipJob.retries = (clipJob.retries || 0) + 1; continue; }   // 这批没传全，重发
      throw new Error(JSON.stringify(j));
    }
  };
  // 请求体直接使用单一 Uint8Array（避免高频创建 Blob 触发浏览器存储池溢出 ERR_BLOB_OUT_OF_MEMORY）
  const flush = async () => {
    let tot = 0; for (const p of parts) tot += p.byteLength;
    const b = new Uint8Array(tot); let o = 0; for (const p of parts) { b.set(p, o); o += p.byteLength; }
    const i0 = sent; sent += parts.length / 2; parts = [];
    // 对稀疏分块数据启用 deflate 流式压缩以减少本地回环传输体积（不经过 Blob 池）
    const zs = performance.now();
    const z = new Uint8Array(await new Response(new ReadableStream({start(c) { c.enqueue(b); c.close(); }}).pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
    T.z = (T.z || 0) + performance.now() - zs; T.bytes = (T.bytes || 0) + z.byteLength;
    const s = performance.now(); if (pending) await pending; T.wait += performance.now() - s; pending = send(z, i0);
  };
  try {
    for (let i = 0; i < n && !clipJob.stop; i++) {
      let s = performance.now();
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, w, h);
      if (lctx) { lctx.setTransform(1, 0, 0, 1, 0, 0); lctx.clearRect(0, 0, w, h); window.FX_LIGHT_CTX = lctx; }
      ctx.setTransform(sk, 0, 0, sk, 0, 0); try { drawAll(ctx, t0 + i / fps, sk); } finally { window.FX_LIGHT_CTX = null; }
      let s2 = performance.now(); T.draw += s2 - s;
      const d1 = ctx.getImageData(0, 0, w, h).data, d2 = lctx ? lctx.getImageData(0, 0, w, h).data : null;
      s = performance.now(); T.get += s - s2;
      parts.push(tilePack(d1, w, h), d2 ? tilePack(d2, w, h) : EMPTY_TILES);
      T.pack += performance.now() - s;
      if (parts.length >= K * 2) await flush();
      clipJob.done = i + 1;
    }
    if (parts.length) await flush();
    if (pending) await pending;
  } catch (e) {
    await fetch(`${SINK}/abort?${q}`, {method: 'POST'}).catch(() => {});
    throw e;
  } finally { layerMode = false; sel = keep; }
  return (await fetch(`${SINK}/end?${q}`, {method: 'POST'})).json();
}
/* 左下角时间印章 */
function drawClock(ctx, now, sk) {
  const s = clockAt(Math.max(0, now)).slice(0, 5), fs = 24, x = 40, y = VH - 40;
  ctx.globalAlpha = .82;
  ctx.shadowColor = 'rgba(0,0,0,.7)'; ctx.shadowBlur = 8 * sk;
  ctx.fillStyle = '#84B403'; ctx.beginPath(); ctx.arc(x + 7, y - fs * .34, 6, 0, Math.PI * 2); ctx.fill();
  ink(ctx, 'fill', s, x + 22, y, fs, CREAM); ctx.shadowColor = 'transparent';
}
/* 一帧全部画上：祝福光在最底下，飘屏居中，留言在最上面 */
function drawAll(ctx, now, sk) {
  const L = E.look, maxS = Math.max(L.speed * 1.6, FIX_DUR) + 1.6, tour = L.design === 'tour';
  ctx.lineJoin = 'round'; ctx.textBaseline = 'alphabetic';
  const you = youPulse(now); sampleLum();
  if (tour) { drawBaseGlow(ctx, now); drawLights(ctx, now, sk, you); }
  for (let i = lowerBound(laidStarts, now - maxS); i < laid.length && laid[i].t <= now + 1; i++) { const x = laid[i]; if (x.flow) drawFlow(ctx, x, now, sk, you); else if (x.t <= now) drawItem(ctx, x, now, sk, you); }
  if (tour) drawNotes(ctx, now, sk, you);
  if (L.clock) drawClock(ctx, now, sk);
  if (window.reelLabel) {                         // 出审片合集时左上角标一下是哪一段、用的什么动效
    ctx.globalAlpha = .9; ctx.fillStyle = 'rgba(12,14,6,.55)'; rrect(ctx, 32, 28, glyphW(window.reelLabel, 30) + 40, 52, 26); ctx.fill();
    ctx.globalAlpha = 1; ink(ctx, 'fill', window.reelLabel, 52, 66, 30, '#F7FCE8');
  }
  ctx.globalAlpha = 1;
}
/* 两侧底部的一团淡光：最近 3 秒升起的祝福越多越亮 */
function drawBaseGlow(ctx, now) {
  const cnt = [0, 0];
  for (let i = lowerBound(lightStarts, now - 3); i < lights.length && lights[i].t <= now; i++) cnt[lights[i].side]++;
  for (const s of [0, 1]) {
    const k = Math.min(1, cnt[s] / 14); if (k <= .02) continue;
    const cx = s ? VW - 160 : 160, cy = VH + 70, R = 460;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
    g.addColorStop(0, `rgba(247,252,232,${.30 * k})`); g.addColorStop(.45, `rgba(181,210,104,${.13 * k})`); g.addColorStop(1, 'rgba(181,210,104,0)');
    ctx.globalAlpha = 1; ctx.fillStyle = g; ctx.fillRect(cx - R, cy - R, R * 2, R);
  }
}
/* 一粒祝福光：半调网点的星（中间一颗、四角四颗小的、上下左右四颗更小的） */
const TINTS = ['#FFF8E3', '#FFF8E3', '#F7FCE8', '#E2ECC6', '#E2ECC6', '#B5D268', '#B5D268', '#FFDE63'];
function drawSpark(ctx, x, y, rr, col, a, sk, boost) {
  ctx.globalAlpha = a * .55; ctx.fillStyle = INK; ctx.shadowColor = 'rgba(12,14,6,.9)'; ctx.shadowBlur = rr * 2.2 * sk;   // 墨色底，亮背景上也跳得出来
  ctx.beginPath(); ctx.arc(x, y, rr * 1.15, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = a; ctx.fillStyle = col; ctx.shadowColor = col; ctx.shadowBlur = rr * 3.4 * sk * boost;
  ctx.beginPath(); ctx.arc(x, y, rr, 0, Math.PI * 2); ctx.fill(); ctx.shadowColor = 'transparent';
  const d1 = rr * 1.45, r1 = rr * .38, d2 = rr * 2.7, r2 = rr * .2;
  ctx.beginPath();
  for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { ctx.moveTo(x + dx * d1 + r1, y + dy * d1); ctx.arc(x + dx * d1, y + dy * d1, r1, 0, Math.PI * 2); }
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(x + dx * d2 + r2, y + dy * d2); ctx.arc(x + dx * d2, y + dy * d2, r2, 0, Math.PI * 2); }
  ctx.fill();
}
function drawLights(ctx, now, sk, you) {
  for (let i = lowerBound(lightStarts, now - 9); i < lights.length && lights[i].t <= now; i++) {
    const o = lights[i], id = o.r.id, age = now - o.t, p = age / o.D;
    if (p >= 1) continue;
    const rise = o.sp === 'farewell' ? .8 : .62, ease = 1 - (1 - p) ** 2;
    const x0 = o.side ? VW - 60 - hash(id, 2) * 230 : 60 + hash(id, 2) * 230;
    const x = x0 + Math.sin(age * 1.3 + hash(id, 3) * 6.28) * 24 * Math.min(1, p * 2);
    const y = VH + 12 - ease * VH * rise;
    const a = Math.min(1, age / .5) * (p < .62 ? 1 : 1 - (p - .62) / .38);
    const col = o.sp === 'cheer' ? '#FFC4D6' : TINTS[Math.floor(hash(id, 4) * TINTS.length)];
    const rr = (4.6 + hash(id, 5) * 4) * (1 + .7 * you), tw = .72 + .28 * Math.sin(age * 6 + hash(id, 6) * 20);
    if (o.sp === 'firework' && p > .78) {          // 烟花：升到顶炸成一圈小网点
      const q = (p - .78) / .22;
      ctx.globalAlpha = a * (1 - q); ctx.fillStyle = hash(id, 7) < .5 ? '#FFDE63' : CREAM; ctx.beginPath();
      for (let j = 0; j < 10; j++) { const an = j * Math.PI / 5 + hash(id, 8), d = 12 + q * 78, rad = 2.6 * (1 - q * .5); ctx.moveTo(x + Math.cos(an) * d + rad, y + Math.sin(an) * d); ctx.arc(x + Math.cos(an) * d, y + Math.sin(an) * d, rad, 0, Math.PI * 2); }
      ctx.fill();
    } else if (o.sp === 'cheer') {                   // 应援闪烁小心
      ctx.globalAlpha = a * tw; ctx.font = `${rr * 4.6}px "PingFang SC",sans-serif`; ctx.fillStyle = col;
      ctx.shadowColor = 'rgba(255,150,185,.9)'; ctx.shadowBlur = rr * 3 * sk; ctx.fillText('♥', x - rr * 2.2, y + rr * 1.6); ctx.shadowColor = 'transparent';
    } else {
      // 上升的拖尾：刚升起时快、尾巴长，越往上越慢越短
      const tl = 10 + 70 * (1 - p) * (o.sp === 'firework' ? 1.8 : 1), g = ctx.createLinearGradient(0, y, 0, y + tl);
      g.addColorStop(0, col); g.addColorStop(1, 'rgba(255,248,227,0)');
      ctx.globalAlpha = a * .5; ctx.strokeStyle = g; ctx.lineWidth = rr * .7; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x, y + rr * .8); ctx.lineTo(x - Math.cos(age * 1.3 + hash(id, 3) * 6.28) * 6, y + tl); ctx.stroke();
      drawSpark(ctx, x, y, rr, col, a * tw, sk, 1 + 1.5 * you);
    }
    if (o.text && a > .02) {                          // 带字的祝福光：小字跟着往上走
      const f = 28, tx = o.side ? x - 22 - o.tw : x + 22, ty = y + 10;
      const bright = Math.max(lumAt(tx, ty - 10), lumAt(tx + o.tw / 2, ty - 10), lumAt(tx + o.tw, ty - 10));
      ctx.globalAlpha = a; drawText(ctx, o.text, tx, ty, CREAM, f, sk, you, bright);
    }
  }
  ctx.globalAlpha = 1; ctx.shadowColor = 'transparent';
}
/* 留言：左边一道主绿细线，逐字写出，读完往上轻轻淡出 */
function drawNotes(ctx, now, sk, you) {
  for (let i = lowerBound(noteStarts, now - 15); i < notes.length && notes[i].t <= now; i++) {
    const n = notes[i], age = now - n.t; if (age > n.dur) continue;
    const r = n.r, f = NOTE.fs, lh = NOTE.lh, font = NOTE_FONT(f);
    const bw = Math.max(...n.lines.map(l => measure(l, font)));
    const hasBadge = E.look.badge && r.badge, badgeH = hasBadge ? 30 : 0;
    const bh = n.lines.length * lh + badgeH;
    const out = Math.max(0, (age - (n.dur - .7)) / .7), a = Math.min(1, age / .25) * (1 - out);
    const bx = n.slot ? VW - NOTE.x - bw : NOTE.x, top = VH * NOTE.bottom - bh - out * 14;
    ctx.save(); ctx.globalAlpha = a;
    const grow = Math.min(1, age / .3);               // 主绿细线先长出来
    ctx.fillStyle = '#84B403'; ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 6 * sk;
    rrect(ctx, bx - 20, top, 4, bh * grow, 2); ctx.fill(); ctx.shadowColor = 'transparent';
    if (hasBadge) {
      const bf = 19, w = measure(r.badge, BADGE_FONT(bf)) + 34, h = 26;
      ctx.fillStyle = '#F7FCE8'; rrect(ctx, bx, top, w, h, h / 2); ctx.fill();
      ctx.fillStyle = '#84B403'; ctx.beginPath(); ctx.arc(bx + 13, top + h / 2, 4, 0, Math.PI * 2); ctx.fill();
      ctx.font = BADGE_FONT(bf); ctx.fillStyle = '#253201'; ctx.fillText(r.badge, bx + 23, top + h * .73);
    }
    let left = Math.floor(Math.max(0, age - .2) * NOTE.cps);   // 逐字
    ctx.font = font;
    n.lines.forEach((line, k) => {
      if (left <= 0) return;
      const chars = [...line], s = chars.slice(0, left).join(''); left -= chars.length;
      const y = top + badgeH + (badgeH ? 8 : 0) + k * lh + f * .95;
      const bright = Math.max(lumAt(bx, y - f * .35), lumAt(bx + bw / 2, y - f * .35));
      drawText(ctx, s, bx, y, CREAM, f, sk, you, bright);
    });
    ctx.restore();
  }
}

/* ---------- 时间轴 ---------- */
function drawTLBase() {
  const dpr = devicePixelRatio || 1, w = TL.clientWidth, h = TL.clientHeight;
  TL.width = Math.round(w * dpr); TL.height = Math.round(h * dpr);
  tlBase = document.createElement('canvas'); tlBase.width = TL.width; tlBase.height = TL.height;
  const c = tlBase.getContext('2d'); c.scale(dpr, dpr);
  const dur = D.master.duration, BIN = 10, nb = Math.ceil(dur / BIN), segH = 18, histH = h - segH - 8;
  const cnt = {首播: new Float32Array(nb), 重播: new Float32Array(nb), 新增: new Float32Array(nb), hid: new Float32Array(nb)};
  for (const r of all) { const b = Math.floor(r.vt / BIN); if (b < 0 || b >= nb) continue; if (r.show && !r.dropped) cnt[r.src][b]++; else cnt.hid[b]++; }
  let mx = 1; for (let b = 0; b < nb; b++) mx = Math.max(mx, cnt.首播[b] + cnt.重播[b] + cnt.新增[b] + cnt.hid[b]);
  const bw = w / nb, sy = v => v / mx * (histH - 4);
  for (let b = 0; b < nb; b++) {
    const x = b * bw; let y = histH;
    for (const s of ['首播', '重播', '新增']) { const hh = sy(cnt[s][b]); if (hh) { c.fillStyle = SRC_COLOR[s]; c.fillRect(x, y - hh, Math.max(1, bw - .3), hh); y -= hh; } }
    const hh = sy(cnt.hid[b]); if (hh) { c.fillStyle = '#E4E6DC'; c.fillRect(x, y - hh, Math.max(1, bw - .3), hh); }
  }
  // 分段条：节目按站名交替两种绿，包装是浅灰
  let chi = -1, lastCh = '';
  for (const s of D.segments) {
    if (s.ch !== lastCh) { chi++; lastCh = s.ch; }
    const x0 = s.a / dur * w, x1 = s.b / dur * w;
    c.fillStyle = s.kind === '节目' ? (chi % 2 ? '#B5D268' : '#84B403') : '#DCE3C8';
    c.fillRect(x0, h - segH - 2, Math.max(.5, x1 - x0 - .5), segH);
    if (s.kind === '节目' && x1 - x0 > 46) {
      c.save(); c.beginPath(); c.rect(x0 + 2, h - segH - 2, x1 - x0 - 4, segH); c.clip();
      c.fillStyle = chi % 2 ? '#253201' : '#F7FCE8'; c.font = '11px "PingFang SC",sans-serif'; c.textBaseline = 'middle';
      c.fillText(s.name.replace(/[《》]/g, '').replace(/（.*?）/g, ''), x0 + 4, h - segH / 2 - 2); c.restore();
    }
  }
}
function tlTime(ev) { const r = TL.getBoundingClientRect(); return Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)) * D.master.duration; }
function segAt(t) { for (const s of D.segments) if (t >= s.a && t < s.b) return s; return null; }
function drawTL(now) {
  if (!tlBase || !tlBase.width || !tlBase.height) return;
  const c = TL.getContext('2d'), dpr = devicePixelRatio || 1, w = TL.clientWidth, h = TL.clientHeight;
  c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(tlBase, 0, 0); c.scale(dpr, dpr);
  const x = now / D.master.duration * w;
  c.fillStyle = '#C2473A'; c.fillRect(x - 1, 0, 2, h);
  if (tlHover != null) { c.fillStyle = 'rgba(37,50,1,.35)'; c.fillRect(tlHover / D.master.duration * w - .5, 0, 1, h); }
}

/* ---------- 每帧刷新的文字 ---------- */
let lastSec = -1, lastFollow = -1;
function tick(now) {
  $('#tNow').textContent = fmt(now);
  drawTL(now);
  const sec = Math.floor(now * 2) / 2;
  if (sec !== lastSec) {
    lastSec = sec;
    const s = segAt(now); $('#segName').textContent = s ? s.name : '';
    const rp = now >= 605.5 ? '　重播 ' + clockAt(5602 + (E.fine['重播'] || 0) + now) : '';
    $('#clock').textContent = '首播 ' + clockAt(now) + rp;
    $('#playBtn').textContent = V.paused ? '播放' : '暂停';
    if ($('#follow').checked && !$('#q').value.trim()) renderList(false);
    else markNow(now);
  }
}

/* ---------- 列表 ---------- */
function listItems() {
  const q = $('#q').value.trim(), f = $('#flt').value, sf = $('#sflt').value, now = V.currentTime || 0;
  let a = all;
  if (q) { let re = null; try { re = new RegExp(q, 'i'); } catch (e) {} a = a.filter(r => re ? re.test(r.text) : r.text.includes(q)); }
  else if ($('#follow').checked) a = a.filter(r => r.vt >= now - 12 && r.vt <= now + 40);
  if (sf !== 'all') a = a.filter(r => r.src === sf);
  if (f === 'shown') a = a.filter(r => r.show && !r.dropped);
  else if (f === 'hidden') a = a.filter(r => !r.show);
  else if (f === 'edited') a = a.filter(r => Object.keys(r.ov).length || r.added);
  else if (f === 'dropped') a = a.filter(r => r.dropped);
  else if (f.startsWith('tag:')) a = a.filter(r => r.tags.includes(f.slice(4)));
  return a;
}
function renderList(force) {
  if (editing) return;
  const a = listItems(), MAX = 600;
  const key = a.length + ':' + (a[0] && a[0].id) + ':' + (a[a.length - 1] && a[a.length - 1].id);
  if (!force && key === lastListKey) { markNow(V.currentTime || 0); return; }
  lastListKey = key;
  const total = all.length;
  $('#listCount').textContent = `列表 ${a.length} 条（共 ${total}）`;
  const frag = document.createDocumentFragment();
  for (const r of a.slice(0, MAX)) frag.appendChild(row(r));
  if (a.length > MAX) frag.appendChild(el('div', 'more', `只列出前 ${MAX} 条，用搜索或筛选缩小范围`));
  if (!a.length) frag.appendChild(el('div', 'more', $('#follow').checked ? '这附近没有弹幕' : '没有符合的弹幕'));
  const st = LIST.scrollTop; LIST.replaceChildren(frag); if (!force || !$('#follow').checked) LIST.scrollTop = st;
  markNow(V.currentTime || 0);
}
function row(r) {
  const d = el('div', 'row'); d.dataset.id = r.id;
  if (!r.show || r.dropped) d.classList.add('off');
  if (sel === r.id) d.classList.add('sel');
  d.appendChild(el('span', 't', fmt(r.vt)));
  d.appendChild(el('span', 's s-' + r.src, r.src[0]));
  const tx = el('span', 'tx'); tx.appendChild(el('span', 'main', r.disp || r.text));
  const notes = [];
  if (!r.show) notes.push([r.why, '']);
  else if (r.dropped) notes.push([r.thinned ? '高峰时精简掉了（放不下，或几秒内重复的祝福）' : '满屏挤掉了（可改成顶/底，或调样式）', '']);
  else if (r.mergedInto) notes.push(['并进同一句，算在「×次数」里', 'ed']);
  if (r.show && r.role) notes.push(['呈现：' + ROLE_NAME[r.role], 'ed']);
  else if (r.thinned && !r.dropped) notes.push(['精简掉了（单字反应，飘屏太挤）', '']);
  if (r.show && r.sp) notes.push(['特殊样式：' + r.sp.名称, 'ed']);
  if (r.show && r.badge && E.look.badge) notes.push(['徽章：' + r.badge, 'ed']);
  if (r.note) notes.push(['审核：' + r.note, '']);
  if (r.anchor) notes.push([r.anchor, 'ed']);
  if (r.was) notes.push(['放出（原来筛掉：' + r.was.join('、') + '）', 'ed']);
  if (r.ov.text != null) notes.push(['原文：' + r.orig, 'ed']);
  if (r.ov.dt) notes.push(['挪了 ' + (r.ov.dt > 0 ? '+' : '') + r.ov.dt.toFixed(1) + ' 秒', 'ed']);
  if (r.ov.hide === false && r.tags.some(t => E.hideTags[t])) notes.push(['手动放出（' + r.tags.join('、') + '）', 'ed']);
  if (r.added) notes.push(['新增', 'ed']);
  for (const [t, c] of notes) tx.appendChild(el('span', 'why ' + c, t));
  d.appendChild(tx);
  const ops = el('span', 'ops');
  const b = (op, text, title) => { const x = el('button', '', text); x.dataset.op = op; if (title) x.title = title; ops.appendChild(x); return x; };
  b('vis', r.show ? '隐藏' : '显示');
  b('edit', '改', '改文字');
  b('m', '−', '提前 0.5 秒（⇧ 2 秒）'); b('p', '＋', '推后 0.5 秒（⇧ 2 秒）');
  b('mode', MODE_NAME[r.mode], '滚动 / 顶部 / 底部');
  const sw = b('color', '', '换颜色'); sw.className = 'sw'; sw.style.background = r.color;
  if (r.added) b('del', '删');
  else if (Object.keys(r.ov).length) b('reset', '还原');
  d.appendChild(ops);
  return d;
}
function markNow(now) {
  const S = E.look.speed;
  for (const d of LIST.children) {
    if (!d.dataset.id) continue;
    const r = byId(d.dataset.id); if (!r) continue;
    d.classList.toggle('now', r.vt <= now && now < r.vt + (r.mode === 'scroll' ? S : FIX_DUR));
  }
}
let idMap = null, idMapFor = null;
function byId(id) { if (idMapFor !== all) { idMap = new Map(all.map(r => [r.id, r])); idMapFor = all; } return idMap.get(String(id)); }

function startEdit(d, r) {
  editing = r.id;
  const tx = d.querySelector('.tx'), inp = el('input', 'edit'); inp.value = r.text;
  tx.replaceChildren(inp); inp.focus(); inp.select();
  let done = false;
  const finish = ok => {
    if (done) return; done = true; editing = null;
    const v = inp.value.trim();
    if (ok && v !== r.text) {
      if (r.added) { pushUndo(); const a = E.added.find(x => String(x.id) === r.id); if (a) a.text = v || a.text; changed(); }
      else setOv(r.id, {text: v === r.orig || !v ? undefined : v});
    } else renderList(true);
  };
  inp.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') finish(true); if (e.key === 'Escape') finish(false); });
  inp.addEventListener('blur', () => finish(true));
  inp.addEventListener('click', e => e.stopPropagation());
}
function onListClick(ev) {
  const d = ev.target.closest('.row'); if (!d) return;
  const r = byId(d.dataset.id); if (!r) return;
  const op = ev.target.closest('button') && ev.target.closest('button').dataset.op;
  sel = r.id;
  if (!op) { V.currentTime = Math.max(0, r.vt - 1.5); renderList(true); return; }
  const step = ev.shiftKey ? 2 : .5;
  if (op === 'vis') setOv(r.id, {hide: r.show ? true : (r.tags.some(t => E.hideTags[t]) ? false : undefined)});
  else if (op === 'edit') startEdit(d, r);
  else if (op === 'm' || op === 'p') {
    const dt = (r.ov.dt || 0) + (op === 'm' ? -step : step);
    if (r.added) { pushUndo(); const a = E.added.find(x => String(x.id) === r.id); a.vt = round(a.vt + (op === 'm' ? -step : step)); changed(); }
    else setOv(r.id, {dt: round(dt)});
  }
  else if (op === 'mode') setOv(r.id, {mode: MODES[(MODES.indexOf(r.mode) + 1) % 3] === 'scroll' ? undefined : MODES[(MODES.indexOf(r.mode) + 1) % 3]});
  else if (op === 'color') { const c = COLORS[(COLORS.indexOf(r.color) + 1) % COLORS.length]; setOv(r.id, {color: c === '#FFFFFF' ? undefined : c}); }
  else if (op === 'reset') { pushUndo(); delete E.ov[r.id]; changed(); }
  else if (op === 'del') { pushUndo(); E.added = E.added.filter(x => String(x.id) !== r.id); delete E.ov[r.id]; changed(); }
}
function bulk(kind) {
  const a = listItems(); if (!a.length) return;
  const label = {hide: '隐藏', show: '显示', reset: '还原'}[kind];
  if (a.length > 30 && !confirm(`把列表里的 ${a.length} 条全部${label}？（可以撤销）`)) return;
  pushUndo();
  for (const r of a) {
    const o = Object.assign({}, E.ov[r.id]);
    if (kind === 'hide') o.hide = true;
    else if (kind === 'show') { if (r.tags.some(t => E.hideTags[t])) o.hide = false; else delete o.hide; }
    else { delete E.ov[r.id]; continue; }
    E.ov[r.id] = o;
  }
  changed();
}
function addHere() {
  pushUndo();
  const id = 'n' + E.nextAdd++;
  E.added.push({id, vt: round(V.currentTime || 0), text: '新弹幕'});
  sel = id; changed();
  const d = LIST.querySelector(`.row[data-id="${id}"]`); const r = byId(id);
  if (d && r) { d.scrollIntoView({block: 'nearest'}); startEdit(d, r); }
}

/* ---------- 审阅：逐条过一遍现在会显示的弹幕，看还有没有要隐藏的 ----------
   审过的记在 编辑.json 的 seen 里（id → 1）；隐藏走原来的「手动隐藏」，可以撤销。 */
let rItems = [], rCur = 0, rFocusId = null;
const reviewOn = () => $('#tab-review').classList.contains('on');
const isWishText = r => WISH_RE.test(r.disp) && plainKey(r.disp).length <= 18;
const isShortText = r => plainKey(r.disp).replace(/\p{Extended_Pictographic}|️/gu, '').length <= 1;
function reviewList() {
  const q = $('#rq').value.trim(), seg = $('#rseg').value, skipW = $('#rSkipWish').checked, unseen = $('#rUnseen').checked, withHidden = $('#rHidden').checked, skipS = $('#rSkipShort').checked;
  let re = null; if (q) { try { re = new RegExp(q, 'i'); } catch (e) {} }
  const sg = seg ? D.segments.find(s => s.name === seg) : null;
  let nWish = 0, nShort = 0;
  const out = [];
  for (const r of all) {
    if (!r.show && !withHidden) continue;
    if (!E.srcOn[r.src]) continue;
    if (sg && (r.vt < sg.a || r.vt >= sg.b)) continue;
    if (q && !(re ? re.test(r.text) : r.text.includes(q))) continue;
    if (skipW && r.show && isWishText(r)) { nWish++; continue; }
    if (skipS && r.show && isShortText(r)) { nShort++; continue; }
    if (unseen && E.seen[r.id] && r.id !== rFocusId) continue;
    out.push(r);
  }
  return {out, nWish, nShort};
}
function renderReview(keepFocus = true) {
  if (!D || !reviewOn()) return;
  const {out, nWish, nShort} = reviewList(), st = $('#rlist').scrollTop;
  rItems = out;
  if (keepFocus && rFocusId) { const i = rItems.findIndex(r => r.id === rFocusId); rCur = i >= 0 ? i : Math.min(rCur, rItems.length - 1); }
  rCur = Math.max(0, Math.min(rCur, rItems.length - 1));
  const seenN = Object.keys(E.seen).length, hidN = all.filter(r => r.ov.hide === true).length;
  $('#rCount').textContent = `列表 ${rItems.length} 条` + (nWish ? `（跳过祝福 ${nWish}` + (nShort ? `、单字 ${nShort}` : '') + '）' : nShort ? `（跳过单字 ${nShort}）` : '') + `　已审 ${seenN}　手动隐藏 ${hidN}`;
  const frag = document.createDocumentFragment(); let lastSeg = null;
  rItems.forEach((r, i) => {
    const sg = segAt(r.vt), sn = sg ? sg.name : '';
    if (sn !== lastSeg) { frag.appendChild(el('div', 'rv-seg', (sg ? fmt(sg.a, false) + '　' : '') + sn)); lastSeg = sn; }
    frag.appendChild(reviewRow(r, i));
  });
  if (!rItems.length) frag.appendChild(el('div', 'more', $('#rUnseen').checked ? '这个范围里都审过了 ✓' : '没有符合的弹幕'));
  $('#rlist').replaceChildren(frag); $('#rlist').scrollTop = st;
  focusReview(false);
}
function reviewRow(r, i) {
  const d = el('div', 'rv-row'); d.dataset.i = i; d.dataset.id = r.id;
  if (!r.show) d.classList.add('off'); if (E.seen[r.id]) d.classList.add('ok');
  d.appendChild(el('span', 't', fmt(r.vt)));
  d.appendChild(el('span', 's s-' + r.src, r.src[0]));
  const tx = el('span', 'tx'); tx.appendChild(el('span', 'main', r.disp || r.text));
  const notes = [];
  if (!r.show) notes.push(r.why);
  else if (r.dropped) notes.push('高峰时精简，现在不显示');
  if (r.orig && r.ov.text != null) notes.push('原文：' + r.orig);
  if (r.note) notes.push('审核：' + r.note);
  if (notes.length) tx.appendChild(el('span', 'why', notes.join('　')));
  d.appendChild(tx);
  const ops = el('span', 'ops');
  const b1 = el('button', r.show ? 'hide' : '', r.show ? '隐藏' : '恢复'); b1.dataset.op = 'hide'; ops.appendChild(b1);
  const b2 = el('button', '', E.seen[r.id] ? '✓' : '没问题'); b2.dataset.op = 'ok'; ops.appendChild(b2);
  d.appendChild(ops);
  return d;
}
function focusReview(seek) {
  const rows = $('#rlist').querySelectorAll('.rv-row');
  rows.forEach(x => x.classList.toggle('cur', +x.dataset.i === rCur));
  const r = rItems[rCur]; rFocusId = r ? r.id : null;
  const row = $('#rlist').querySelector(`.rv-row[data-i="${rCur}"]`);
  if (row) row.scrollIntoView({block: 'nearest'});
  if (r && seek) { sel = r.id; if ($('#rFollow').checked) { V.pause(); V.currentTime = Math.max(0, r.vt - .6); } }
}
function reviewMove(dlt) { if (!rItems.length) return; rCur = Math.max(0, Math.min(rItems.length - 1, rCur + dlt)); focusReview(true); }
function reviewOk(i = rCur) {
  const r = rItems[i]; if (!r) return;
  pushUndo(); if (E.seen[r.id]) delete E.seen[r.id]; else E.seen[r.id] = 1; scheduleSave();
  const row = $('#rlist').querySelector(`.rv-row[data-i="${i}"]`);
  if (row) { row.classList.toggle('ok', !!E.seen[r.id]); row.querySelector('[data-op=ok]').textContent = E.seen[r.id] ? '✓' : '没问题'; }
  if (i === rCur && E.seen[r.id]) reviewMove(1);
}
function reviewHide(i = rCur) {
  const r = rItems[i]; if (!r) return;
  const next = rItems[i + 1] || rItems[i - 1];
  rFocusId = r.show ? (next ? next.id : null) : r.id;           // 隐藏完跳到下一条；恢复的话留在原地
  if (r.show) rCur = i;
  setOv(r.id, {hide: r.show ? true : (r.tags.some(t => E.hideTags[t]) ? false : undefined)});
  E.seen[r.id] = 1; scheduleSave();                              // 记成审过（在撤销点之后记，撤销隐藏时一起撤）
}
function bindReview() {
  const segSel = $('#rseg');
  for (const s of D.segments) if (s.kind === '节目' || /结尾|片尾/.test(s.name)) { const o = el('option', '', fmt(s.a, false) + '　' + s.name); o.value = s.name; segSel.appendChild(o); }
  ['rq', 'rseg', 'rSkipWish', 'rUnseen', 'rHidden', 'rSkipShort'].forEach(id => $('#' + id).addEventListener('input', () => { rCur = 0; rFocusId = null; renderReview(false); }));
  $('#rlist').addEventListener('click', ev => {
    const d = ev.target.closest('.rv-row'); if (!d) return;
    const i = +d.dataset.i, op = ev.target.closest('button') && ev.target.closest('button').dataset.op;
    if (op === 'hide') return reviewHide(i);
    if (op === 'ok') return reviewOk(i);
    rCur = i; focusReview(true);
  });
  $('#rPageOk').onclick = () => {                               // 列表里看得到的这些都标成没问题
    const box = $('#rlist').getBoundingClientRect(); pushUndo();
    $('#rlist').querySelectorAll('.rv-row').forEach(d => { const b = d.getBoundingClientRect(); if (b.bottom > box.top && b.top < box.bottom) { const r = rItems[+d.dataset.i]; if (r && r.show) E.seen[r.id] = 1; } });
    scheduleSave(); rFocusId = null; renderReview(false);
  };
}
/* 左右宽度：右侧面板可以拖宽；审阅页默认占屏幕六成（列表一屏多看几条），其他页默认 420，两种各自记住（存在这台电脑的浏览器里） */
const splitKey = () => reviewOn() ? 'dmw_review' : 'dmw_normal';
function splitDefault() { return reviewOn() ? Math.round(innerWidth * .58) : 420; }
function applySplit() {
  let w = null; try { w = +localStorage.getItem(splitKey()) || null; } catch (e) {}
  setAsideW(w || splitDefault(), false);
}
function setAsideW(w, store) {
  w = Math.round(Math.max(320, Math.min(innerWidth - 360, w)));
  $('#aside').style.width = w + 'px';
  if (store) { try { localStorage.setItem(splitKey(), w); } catch (e) {} }
}
function bindSplit() {
  const sp = $('#split');
  sp.addEventListener('pointerdown', e => {
    e.preventDefault(); sp.setPointerCapture(e.pointerId); sp.classList.add('drag'); document.body.classList.add('dragging');
    const move = ev => setAsideW(innerWidth - ev.clientX, true);
    const up = () => { sp.removeEventListener('pointermove', move); sp.classList.remove('drag'); document.body.classList.remove('dragging'); drawTLBase(); };
    sp.addEventListener('pointermove', move); sp.addEventListener('pointerup', up, {once: true}); sp.addEventListener('pointercancel', up, {once: true});
  });
  sp.addEventListener('dblclick', () => { try { localStorage.removeItem(splitKey()); } catch (e) {} applySplit(); drawTLBase(); });   // 双击恢复默认
  addEventListener('resize', () => applySplit());
  applySplit();
}
// 键盘：↑↓/J K 选择，H 隐藏，Enter/O 没问题，P 从前 2 秒播放，U 撤销
function reviewKey(e) {
  if (!reviewOn()) return false;
  const k = e.key.toLowerCase();
  if (k === 'arrowdown' || k === 'j') { reviewMove(1); return true; }
  if (k === 'arrowup' || k === 'k') { reviewMove(-1); return true; }
  if (k === 'h' || k === 'x') { reviewHide(); return true; }
  if (k === 'enter' || k === 'o') { reviewOk(); return true; }
  if (k === 'p') { const r = rItems[rCur]; if (r) { V.currentTime = Math.max(0, r.vt - 2); V.play(); } return true; }
  if (k === 'u') { doUndo(); return true; }
  return false;
}

/* ---------- 设置面板 ---------- */
function buildRules() {
  const box = $('#rules'); box.replaceChildren();
  const cnt = {}; for (const it of D.items) for (const t of it.tags) { cnt[t] = cnt[t] || {首播: 0, 重播: 0}; cnt[t][it.src]++; }
  for (const r of D.rules) {
    const d = el('div', 'rule');
    const lab = el('label', 'tog'); const cb = el('input'); cb.type = 'checkbox'; cb.dataset.tag = r.tag;
    lab.appendChild(cb); lab.appendChild(document.createTextNode(r.tag));
    const mid = el('div'); mid.appendChild(el('div', 'd', r.desc));
    const c = cnt[r.tag] || {首播: 0, 重播: 0}; mid.appendChild(el('div', 'n', `首播 ${c.首播} · 重播 ${c.重播}`));
    const see = el('button', '', '看看'); see.dataset.see = r.tag;
    d.append(lab, mid, see); box.appendChild(d);
    const opt = el('option', '', '标签：' + r.tag); opt.value = 'tag:' + r.tag; $('#flt').appendChild(opt);
  }
  $('#outNote').textContent = `开播前、轮播时段和重播结束后的弹幕不在正片里，没有放进来。现在有首播 ${D.items.filter(x => x.src === '首播').length} 条、重播 ${D.items.filter(x => x.src === '重播').length} 条。`;
}
function syncControls() {
  document.querySelectorAll('.num').forEach(n => n.querySelector('input').value = getPath(E, n.dataset.key));
  document.querySelectorAll('[data-src]').forEach(cb => cb.checked = E.srcOn[cb.dataset.src]);
  document.querySelectorAll('[data-tag]').forEach(cb => cb.checked = !!E.hideTags[cb.dataset.tag]);
  document.querySelectorAll('[data-look]').forEach(inp => {
    const v = E.look[inp.dataset.look];
    if (inp.type === 'checkbox') inp.checked = v; else { inp.value = v; showOut(inp); }
  });
  document.querySelectorAll('[data-preset]').forEach(b => b.classList.toggle('on', b.dataset.preset === E.look.preset));
  document.querySelectorAll('[data-design]').forEach(b => b.classList.toggle('on', b.dataset.design === E.look.design));
  document.querySelectorAll('[data-motion]').forEach(b => b.classList.toggle('on', b.dataset.motion === motionKey()));
}
function showOut(inp) {
  const o = inp.parentElement.querySelector('output'); if (!o) return;
  const k = inp.dataset.look, v = +inp.value;
  o.textContent = k === 'speed' ? v + ' 秒' : k === 'density' ? '约 ' + v + ' 条' : k === 'opacity' || k === 'area' ? Math.round(v * 100) + '%' : k === 'line' ? v.toFixed(2) : v;
}
let lookTimer = null;
function bindUI() {
  V.volume = +$('#vol').value;
  $('#vol').oninput = e => V.volume = +e.target.value;
  $('#playBtn').onclick = () => V.paused ? V.play() : V.pause();
  V.addEventListener('error', () => stageMsg('无法加载本地视频文件，请检查 pipeline/config.json 中的路径配置'));
  V.addEventListener('loadedmetadata', () => { $('#tDur').textContent = fmt(V.duration, false); $('#stageMsg').hidden = true; });
  bindReview(); bindSplit();
  document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => {
    setTimeout(() => { if (b.dataset.tab === 'review') renderReview(false); applySplit(); });
    document.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('on', x === b));
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('on', t.id === 'tab-' + b.dataset.tab));
  });
  // 时间轴：点、拖
  let drag = false;
  TL.addEventListener('pointerdown', e => { drag = true; TL.setPointerCapture(e.pointerId); V.currentTime = tlTime(e); });
  TL.addEventListener('pointermove', e => {
    const t = tlTime(e); tlHover = t; if (drag) V.currentTime = t;
    const s = segAt(t), n = all.filter(r => r.show && !r.dropped && r.vt >= t - 5 && r.vt < t + 5).length;
    const tip = $('#tlTip'); tip.hidden = false; tip.style.left = (e.clientX - TL.getBoundingClientRect().left) + 'px';
    tip.textContent = `${fmt(t, false)}　${s ? s.name : ''}　前后 5 秒 ${n} 条`;
  });
  TL.addEventListener('pointerup', () => drag = false);
  TL.addEventListener('pointerleave', () => { tlHover = null; $('#tlTip').hidden = true; });
  new ResizeObserver(() => { if (D) drawTLBase(); }).observe(TL);
  // 列表
  LIST.addEventListener('click', onListClick);
  LIST.addEventListener('dblclick', ev => { const d = ev.target.closest('.row'); const r = d && byId(d.dataset.id); if (r && !ev.target.closest('button')) startEdit(d, r); });
  ['q', 'flt', 'sflt', 'follow'].forEach(id => $('#' + id).addEventListener('input', () => renderList(true)));
  $('#addBtn').onclick = addHere;
  $('#hideAll').onclick = () => bulk('hide'); $('#showAll').onclick = () => bulk('show'); $('#resetAll').onclick = () => bulk('reset');
  // 对齐
  document.querySelectorAll('.num').forEach(n => {
    const key = n.dataset.key, inp = n.querySelector('input');
    const set = v => { pushUndo(); setPath(E, key, round(v, 2)); inp.value = getPath(E, key); changed(); };
    n.querySelectorAll('button').forEach(b => b.onclick = () => set(+getPath(E, key) + +b.dataset.d));
    inp.onchange = () => { const v = parseFloat(inp.value); if (!isNaN(v)) set(v); else inp.value = getPath(E, key); };
  });
  document.querySelectorAll('[data-src]').forEach(cb => cb.onchange = () => { pushUndo(); E.srcOn[cb.dataset.src] = cb.checked; changed(); });
  document.querySelectorAll('[data-tag]').forEach(cb => cb.onchange = () => { pushUndo(); E.hideTags[cb.dataset.tag] = cb.checked; changed(); });
  document.querySelectorAll('[data-see]').forEach(b => b.onclick = () => {
    $('#flt').value = 'tag:' + b.dataset.see; $('#q').value = ''; $('#follow').checked = false;
    document.querySelector('.tabs button[data-tab=list]').click(); renderList(true);
  });
  // 样式
  document.querySelectorAll('[data-look]').forEach(inp => {
    const apply = () => {
      E.look[inp.dataset.look] = inp.type === 'checkbox' ? inp.checked : +inp.value; showOut(inp);
      clearTimeout(lookTimer); lookTimer = setTimeout(changed, 60);
    };
    inp.addEventListener('pointerdown', pushUndo); inp.addEventListener('input', apply);
  });
  $('#lookReset').onclick = () => { pushUndo(); E.look = Object.assign({}, DEF_LOOK); syncControls(); changed(); };
  // 呈现方式二选一
  for (const [k, nm, ds] of [['flow', '流动', '均匀排布 · 每个字有出场和退场'], ['live', '热闹（上一版）', '祝福弹幕墙 · 高潮铺满'], ['classic', '经典', '白字飘过']]) {
    const b = el('button'); b.dataset.design = k; b.append(nm, el('small', '', ds));
    b.onclick = () => { pushUndo(); E.look.design = k; syncControls(); changed(); };
    $('#designs').appendChild(b);
  }
  // 节目动效：每段一个按钮，点了跳到那段
  buildThemes();
  for (const th of THEMES) {
    const b = el('button', '', th.seg.replace(/[《》]/g, '').replace(/（.*?）/g, '').slice(0, 9) + ' · ' + [th.mo !== 'none' && (MOTIONS[th.mo] || {}).name, th.fx && fxLabel(th.fx)].filter(Boolean).join('＋'));
    b.title = (th.name || '') + '（' + fmt(th.a, false) + '）';
    b.onclick = () => { V.currentTime = Math.max(0, th.a + Math.min(20, (th.b - th.a) * .3)); };
    $('#themeJump').appendChild(b);
  }
  // 出现和消失（流动模式）
  for (const [k, mo] of Object.entries(MOTIONS)) {
    const b = el('button'); b.dataset.motion = k; b.append(mo.name, el('small', '', mo.desc));
    b.onclick = () => { pushUndo(); E.look.motion = k; syncControls(); changed(); };
    $('#motions').appendChild(b);
  }
  // 字体样式（都是方圆体）
  const PDESC = {glow: '柔和暗影', stroke: '细描边'};
  for (const [k, p] of Object.entries(PRESETS)) {
    const b = el('button'); b.dataset.preset = k; b.append(p.name, el('small', '', PDESC[k]));
    b.onclick = () => { pushUndo(); E.look.preset = k; syncControls(); changed(); };
    $('#presets').appendChild(b);
  }
  // 特殊时段：点一下跳到开始前 1.5 秒
  for (const s of D.specials || []) {
    const b = el('button', '', s.名称.replace(/「.*?」/g, '').slice(0, 12));
    b.title = s.名称 + '（' + fmt(s.a, false) + '）';
    b.onclick = () => { V.currentTime = Math.max(0, s.a - 1.5); };
    $('#spJump').appendChild(b);
  }
  $('#undoBtn').onclick = doUndo;
  $('#stillBtn').onclick = () => saveStill();
  $('#exportBtn').onclick = doExport;
  // 键盘
  addEventListener('keydown', e => {
    const tag = (e.target.tagName || '').toLowerCase();
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { if (tag !== 'input') { e.preventDefault(); doUndo(); } return; }
    if (tag === 'input' && !['range', 'checkbox'].includes(e.target.type) || tag === 'select') return;
    if (!e.metaKey && !e.ctrlKey && !e.altKey && reviewKey(e)) { e.preventDefault(); if (tag === 'button' || tag === 'input') e.target.blur(); return; }
    if (e.target.type === 'range' && e.key.startsWith('Arrow')) return;
    if (e.key === ' ') { e.preventDefault(); if (tag === 'button' || tag === 'input') e.target.blur(); V.paused ? V.play() : V.pause(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); V.currentTime = Math.max(0, V.currentTime - (e.shiftKey ? 1 : 5)); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); V.currentTime = V.currentTime + (e.shiftKey ? 1 : 5); }
    else if (e.key === '[' || e.key === ']') { pushUndo(); E.lag = round(E.lag + (e.key === ']' ? .5 : -.5), 2); syncControls(); changed(); }
  });
}
function updateStats() {
  const f = all.filter(r => r.src === '首播' && r.show && !r.dropped && !r.thinned).length, rp = all.filter(r => r.src === '重播' && r.show && !r.dropped && !r.thinned).length;
  if (E.look.design === 'flow') {
    $('#stats').textContent = `显示 ${f + rp} / ${all.length} 条（首播 ${f}、重播 ${rp}）　高峰时精简 ${flowThin} 条　延迟 ${E.lag} 秒`;
  } else if (E.look.design === 'live') {
    $('#stats').textContent = `显示 ${f + rp} / ${all.length} 条（首播 ${f}、重播 ${rp}）　祝福弹幕墙 ${wallN} 条　满屏挤掉 ${dropped}　延迟 ${E.lag} 秒`;
  } else if (E.look.design === 'tour') {
    const lt = lights.filter(o => o.text).length;
    $('#stats').textContent = `显示 ${f + rp} / ${all.length} 条：飘屏 ${laid.length}、留言 ${notes.length}、祝福光 ${lights.length}（带字 ${lt}）　精简 ${thinned}　挤掉 ${dropped}　延迟 ${E.lag} 秒`;
  } else {
    const shown = laid.length + merged;
    $('#stats').textContent = `显示 ${shown} / ${all.length} 条（首播 ${f}、重播 ${rp}${merged ? '；其中 ' + merged + ' 条并进同一句' : ''}）　满屏挤掉 ${dropped}　整体延迟 ${E.lag} 秒`;
  }
}
function stageMsg(t) { const m = $('#stageMsg'); m.textContent = t; m.hidden = false; }

boot();
