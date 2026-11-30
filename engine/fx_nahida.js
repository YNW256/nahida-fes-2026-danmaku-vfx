/* 纳西妲主题程序化弹幕伴随视效库（参照草元素普攻、重击、战技、爆发与冲刺的光学物理规律设计）。
   和 app.js 共用全局；app.js 的 drawFx() 遇到 FXN 里有的名字就交给这里画。
   共同的画法：
   - 颜色：亮草绿的光（外发光）、浅黄绿的芯；不用灰、不用蓝。
   - 四叶印使用标准 SVG 矢量路径轮廓，支持描边、半调点阵与逐帧闪烁过渡。
   - 东西一旦生成就留在画面上原来的位置（世界坐标），只随时间变淡 —— 不跟着弹幕平移，也就不会抖。 */
window.FXN = {};
// 光层合成参数（网页版同名 LP）：soft / sharp 是亮底上留的影子（糊的 / 清楚的正片叠底强度），add 是加光里相加占的比例（其余按滤色；黑底上两者一样，越亮的底滤色加得越少）
//   经纯白/深黑/纹理底对比测试调优：soft=0.75、sharp=0.16 保留亮底可读性，add=0.55 兼顾黑底过曝通透感与中灰纹理防溢出
window.LIGHT_MIX = {soft: .75, sharp: .16, add: .55};
const NC = {glow: 'rgba(110,220,30,', coreA: 'rgba(222,255,160,', band: 'rgba(120,205,40,', dark: 'rgba(16,30,4,'};
// 亮底自适应光感：按背景局部亮度 b（0 暗 -> 1 亮）插值色阶，暗底呈现饱和草绿光晕，亮底切换浅黄绿提亮、光芯趋近纯白，避免发灰变脏
//   → 发光的东西按底色亮度 b（0 暗 – 1 亮）换颜色：暗底饱和草绿的光；亮底浅黄绿去提亮，芯接近白
const litRGB = (dark, light, b) => dark.map((v, i) => Math.round(v + (light[i] - v) * b)).join(',');
const LIT = {halo: [[110, 220, 30], [196, 248, 96]], core: [[226, 255, 168], [252, 255, 236]], band: [[60, 195, 45], [196, 244, 120]], dot: [[190, 255, 120], [228, 255, 170]]};
const lit = (k, b) => litRGB(LIT[k][0], LIT[k][1], b);
const easeBack = (p, k = 2.2) => 1 + (k + 1) * (p - 1) ** 3 + k * (p - 1) ** 2;     // 冲过一点再回来

/* ---- 四叶印：标准矢量轮廓 ----
   归一化自对称四叶印双轮廓矢量路径（viewBox 139.657，中心 69.83，尖角朝上下左右）
   外轮廓 = 实心四叶印；外轮廓 + 内轮廓按奇偶规则填 = 空心四叶印。下面换算成中心在 0、尖角半径 1。 */
const SY_OUTER = 'M69.826,0C84.348,14.612 97.131,32.319 94.801,44.869C107.351,42.538 125.045,55.309 139.657,69.831C125.045,84.354 107.338,97.136 94.788,94.805C97.119,107.355 84.348,125.049 69.826,139.661C55.303,125.049 42.525,107.342 44.856,94.792C32.306,97.123 14.612,84.352 0,69.83C14.612,55.307 32.319,42.525 44.869,44.856C42.538,32.306 55.301,14.612 69.826,0Z';
const SY_INNER = 'M79.154,80.205C78.617,78.978 78.95,78.61 80.141,79.132C84.327,80.968 94.606,84.891 102.101,82.913C115.01,79.507 122.181,69.825 122.181,69.825C122.181,69.825 115.01,60.144 102.101,56.738C94.512,54.735 84.071,58.789 79.99,60.596C78.894,61.081 78.574,60.779 79.051,59.702C80.849,55.644 84.926,45.169 82.918,37.56C79.512,24.651 69.831,17.48 69.831,17.48C69.831,17.48 60.149,24.651 56.743,37.56C54.766,45.053 58.686,55.324 60.522,59.512C61.045,60.705 60.707,61.054 59.524,60.535C55.348,58.702 45.058,54.768 37.555,56.748C24.646,60.154 17.475,69.836 17.475,69.836C17.475,69.836 24.646,79.517 37.555,82.923C44.953,84.875 55.059,81.073 59.344,79.206C60.636,78.644 61.001,79.043 60.425,80.371C58.551,84.689 54.795,94.737 56.738,102.101C60.144,115.01 69.826,122.181 69.826,122.181C69.826,122.181 79.507,115.01 82.913,102.101C84.882,94.641 81.001,84.427 79.154,80.205Z';
const SY_C = 69.83, SY_R = 69.83;
const SY = (() => {
  const solid = new Path2D(SY_OUTER), ring = new Path2D(SY_OUTER + SY_INNER);
  // 空心半调点阵：圆点尺寸按到外轮廓的径向距离衰减，形成中心通透的空心层次：
  //   轮廓上最大，往里一点点变小，进到 0.34 倍尖角半径以里就没有点了（中间是空的）；轮廓外再带一圈很小的点，把边柔化。
  //   G×G 格，G 跟着画出来的大小走（点距约 4 像素）。距离在 G×8 像素的小画布上算，按 G 缓存。
  const DOTC = new Map();
  const dots = G => {
    let o = DOTC.get(G); if (o) return o;
    const N = G * 8, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d');
    g.scale(N / (SY_C * 2), N / (SY_C * 2)); g.fill(solid);
    const d = g.getImageData(0, 0, N, N).data, inside = (x, y) => x >= 0 && y >= 0 && x < N && y < N && d[(y * N + x) * 4 + 3] > 127;
    const edge = [];
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (inside(x, y) && (!inside(x - 1, y) || !inside(x + 1, y) || !inside(x, y - 1) || !inside(x, y + 1))) edge.push(x, y);
    const out = [], BAND = .27, OUT = .07;
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
      const px = (i + .5) * 8, py = (j + .5) * 8; let m = 1e9;
      for (let e = 0; e < edge.length; e += 2) { const dx = edge[e] - px, dy = edge[e + 1] - py, q = dx * dx + dy * dy; if (q < m) m = q; }
      const dist = Math.sqrt(m) / (N / 2), sd = inside(Math.floor(px), Math.floor(py)) ? dist : -dist;   // 里正外负，单位：尖角半径
      if (sd > BAND || sd < -OUT) continue;
      const wgt = sd >= 0 ? (1 - sd / BAND) ** .9 : .45 * (1 + sd / OUT);
      if (wgt < .12) continue;
      const u = ((i + .5) / G) * 2 - 1, v = ((j + .5) / G) * 2 - 1;
      const hh = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;                       // 打散的随机数（之前跟列号相关，消失时排成竖条）
      out.push({u, v, w: wgt, ang: (Math.atan2(v, u) / (2 * Math.PI) + 1.25) % 1, h: hh - Math.floor(hh)});
    }
    o = {cell: 2 / G, list: out}; DOTC.set(G, o); return o;
  };
  // 描线 / 实心的发光小图（128 像素，白色画，用的时候 globalCompositeOperation 不变、直接叠色好的版本）
  const sprite = (path, rule, dark) => {
    const N = 160, pad = 16, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d');
    g.translate(pad, pad); g.scale((N - pad * 2) / (SY_C * 2), (N - pad * 2) / (SY_C * 2));
    g.shadowColor = dark ? 'rgba(60,130,0,.6)' : NC.glow + '.9)'; g.shadowBlur = 14; g.fillStyle = dark ? 'rgba(96,178,14,1)' : NC.coreA + '1)'; g.fill(path, rule); g.shadowBlur = 0; g.fill(path, rule);
    return {c, k: (N / 2) / ((N - pad * 2) / 2)};     // k：图的半宽 / 尖角半径
  };
  // 描线：只沿外轮廓描一圈（最空的一种）
  const line = dark => {
    const N = 160, pad = 18, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d');
    g.translate(pad, pad); g.scale((N - pad * 2) / (SY_C * 2), (N - pad * 2) / (SY_C * 2)); g.lineJoin = 'round';
    g.shadowColor = dark ? 'rgba(60,130,0,.6)' : NC.glow + '.9)'; g.shadowBlur = 12; g.strokeStyle = dark ? 'rgba(96,178,14,1)' : NC.coreA + '1)'; g.lineWidth = 9; g.stroke(solid); g.shadowBlur = 0; g.stroke(solid);
    return {c, k: (N / 2) / ((N - pad * 2) / 2)};
  };
  // 霓虹描线 + 极淡内填：保持外廓高光锐利与中心半透明通透感
  const fillS = (() => {
    const N = 160, pad = 18, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d');
    g.translate(pad, pad); g.scale((N - pad * 2) / (SY_C * 2), (N - pad * 2) / (SY_C * 2)); g.lineJoin = 'round';
    g.fillStyle = 'rgba(90,200,40,.26)'; g.fill(solid);
    g.shadowColor = NC.glow + '.9)'; g.shadowBlur = 12; g.strokeStyle = NC.coreA + '1)'; g.lineWidth = 7; g.stroke(solid); g.shadowBlur = 0; g.stroke(solid);
    return {c, k: (N / 2) / ((N - pad * 2) / 2)};
  })();
  // 轮廓点线采样点集：沿外轮廓等弧长采样小点，模拟像素点线描边效果
  let PTS = null;
  const pts = () => {
    if (PTS) return PTS;
    const el = document.createElementNS('http://www.w3.org/2000/svg', 'path'); el.setAttribute('d', SY_OUTER);
    const L = el.getTotalLength(), N = 360, list = [];
    for (let i = 0; i < N; i++) { const q = el.getPointAtLength(L * i / N); list.push([(q.x - SY_C) / SY_C, (q.y - SY_C) / SY_C]); }
    return (PTS = {list, L: L / SY_C});
  };
  // LED 点阵描边：将路径微粒落在离散网格上形成方正带间隙的点阵高光，
  //   每颗点不带光晕，整个形状底下垫一团共同的柔光）。格子边长 2/G，离外轮廓不到 0.38 格的格子中心放一颗点（斜边是阶梯，和原版一样）
  const LEDC = new Map();
  const led = G => {
    let o = LEDC.get(G); if (o) return o;
    const P = pts().list, gp = 2 / G, cand = new Map(), out = [];
    for (const [x, y] of P) { const i = Math.round(x / gp), j = Math.round(y / gp); for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) cand.set((i + di) + ',' + (j + dj), [i + di, j + dj]); }
    for (const [i, j] of cand.values()) {
      const u = i * gp, v = j * gp; let m = 1e9; for (const [x, y] of P) { const d = (x - u) ** 2 + (y - v) ** 2; if (d < m) m = d; }
      if (Math.sqrt(m) > .38 * gp) continue;
      const hh = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
      out.push({u, v, ang: (Math.atan2(v, u) / (2 * Math.PI) + 1.25) % 1, h: hh - Math.floor(hh)});
    }
    o = {cell: gp, list: out}; LEDC.set(G, o); return o;
  };
  // 点阵底下共同的柔光（要散、要淡：只是一团光，不能看成一根绿绳或一块实心）
  const soft = mode => { const N = 160, pad = 18, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d');
    g.translate(pad, pad); g.scale((N - pad * 2) / (SY_C * 2), (N - pad * 2) / (SY_C * 2)); g.lineJoin = 'round'; g.shadowColor = NC.glow + '1)'; g.shadowBlur = 24;
    if (mode === 'line') { g.strokeStyle = NC.glow + '.26)'; g.lineWidth = 12; g.stroke(solid); } else { g.fillStyle = NC.glow + '.13)'; g.fill(solid); }
    return {c, k: (N / 2) / ((N - pad * 2) / 2)}; };
  return {solid, ring, dots, pts, led, sprRing: sprite(ring, 'evenodd'), sprLine: line(false), sprFill: fillS, sprRingD: sprite(ring, 'evenodd', true), sprLineD: line(true), softLine: soft('line'), softFill: soft('fill')};
})();
// 画一个四叶印（都是空心的）。kind：'dot' 空心半调点阵｜'dotline' 沿轮廓一圈等距小点｜'ring' 空心（素材原样的宽边）｜'line' 只描外轮廓｜'fill' 描外轮廓 + 很淡的填色
//   p 生命进度 0-1；tw 闪烁 0-1（保持几何边缘干净，不在尖角叠加十字星芒）
function syMark(ctx, kind, X, Y, R, rot, a, p, tw, bright = 0, tone = false) {   // tone：按光的亮度上色（第一批新特效用；灵蕴拖尾不传，保持原样）
  if (a <= .01 || R <= .5) return;
  if (tone) return syMarkTone(ctx, kind, X, Y, R, rot, a, p, tw);
  const c = Math.cos(rot), s = Math.sin(rot);
  const cCore = NC.coreA + '1)', cGlow = NC.glow + '1)';   // 一律浅色亮芯（发光效果不能变深色）；亮底在后面垫一圈绿光
  if (bright > .5) { const h = lit('halo', 1), g = ctx.createRadialGradient(X, Y, 0, X, Y, R * 1.6); g.addColorStop(0, `rgba(${h},.4)`); g.addColorStop(.5, `rgba(${h},.18)`); g.addColorStop(1, `rgba(${h},0)`); ctx.globalAlpha = a; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(X, Y, R * 1.6, 0, 7); ctx.fill(); }   // 实心柔光（之前是一圈环，白底上像个圆圈）
  const under = (sp, al) => { if (al <= .01) return; const hw = R * sp.k; ctx.save(); ctx.translate(X, Y); ctx.rotate(rot); ctx.globalAlpha = al; ctx.drawImage(sp.c, -hw, -hw, hw * 2, hw * 2); ctx.restore(); };
  const onA = smooth(0, .3, p) * (1 - smooth(.6, .95, p));             // 共同柔光跟着点阵整体亮起、退掉
  if (kind === 'dot') {
    const G = Math.max(11, Math.min(23, Math.round(2 * R / 4.2))), D = SY.dots(G);
    under(SY.softFill, a * .45 * onA);
    for (const d of D.list) {
      const tin = c01((p * 3.6 - d.ang * .7) / .3), tout = 1 - c01((p - .6 - .3 * d.h) / .12);     // 出现：沿轮廓转一圈依次亮起；消失：每个点自己挑时候缩没
      const k = eOut3(tin) * tout; if (k <= .02) continue;
      const fl = 1 + tw * .45 * Math.sin(p * 40 + d.h * 30);
      const rr = R * D.cell * .5 * d.w * k * fl, x = X + R * (d.u * c - d.v * s), y = Y + R * (d.u * s + d.v * c);
      ctx.globalAlpha = a * Math.min(1, k * 1.2); ctx.fillStyle = cCore; ctx.beginPath(); ctx.arc(x, y, Math.max(.35, rr), 0, 7); ctx.fill();
    }
  } else if (kind === 'dotline') {
    const G = Math.max(9, Math.round(2 * R / Math.max(3.4, R * .17))), D = SY.led(G), dr = Math.max(.55, R * D.cell * .25);
    under(SY.softLine, a * .5 * onA);
    ctx.fillStyle = `rgba(${lit('core', bright)},1)`;
    for (const d of D.list) {
      const tin = c01((p * 3.6 - d.ang * .7) / .3), tout = 1 - c01((p - .6 - .3 * d.h) / .12), k = eOut3(tin) * tout; if (k <= .02) continue;   // 沿轮廓依次亮起，各自挑时候没
      const fl = 1 + tw * .4 * Math.sin(p * 40 + d.h * 30), x = X + R * (d.u * c - d.v * s), y = Y + R * (d.u * s + d.v * c);
      ctx.globalAlpha = a * k * (.72 + .28 * d.h); ctx.beginPath(); ctx.arc(x, y, dr * (.65 + .35 * k) * fl, 0, 7); ctx.fill();
    }
  } else {
    const sp = kind === 'ring' ? SY.sprRing : kind === 'fill' ? SY.sprFill : SY.sprLine, sc = p < .18 ? easeBack(p / .18) : 1 - .25 * smooth(.6, 1, p);
    const hw = R * sp.k * sc;
    ctx.save(); ctx.translate(X, Y); ctx.rotate(rot); ctx.globalAlpha = a * (.7 + .3 * tw); ctx.drawImage(sp.c, -hw, -hw, hw * 2, hw * 2); ctx.restore();
  }
}
/* ---- 心形叶印记 ----
   结构：闭合心形叶廓 + 叶柄 + 末端圆点矢量路径。
   节奏：瞬时弹出 -> 光晕微胀 -> 内填退去仅留霓虹描边 -> 转为点阵描边 -> 淡出，全程约 0.3 秒，跟随拖尾拱弧上方分布。 */
const LEAF_D = 'M0,12.5C14,23.5 38.5,44 38.5,70C38.5,83 32,90 23,90C14,90 6,85.7 0,82.5C-6,85.7 -14,90 -23,90C-32,90 -38.5,83 -38.5,70C-38.5,44 -14,23.5 0,12.5Z';
const LEAF = (() => {
  const body = new Path2D(LEAF_D), stem = new Path2D('M0,84L0,111'), CY = 72, BOX = 230;   // CY：旋转中心（叶身中部）；BOX：小图边长对应的单位数（含光晕余量）
  const line = (g, col) => { g.lineJoin = 'miter'; g.miterLimit = 1.6; g.strokeStyle = col; g.lineWidth = 13; g.stroke(body); g.lineCap = 'round'; g.lineWidth = 10; g.stroke(stem); g.fillStyle = col; g.beginPath(); g.arc(0, 127, 6.5, 0, 7); g.fill(); };   // 保持空心描边细度（13px）与紧凑叶柄比例
  const mk = (draw) => { const N = 220, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d'); g.translate(N / 2, N / 2); g.scale(N / BOX, N / BOX); g.translate(0, -CY); draw(g); return c; };
  // 霓虹：浅黄绿描边（带绿光）；填色单独一张，好让它先退掉
  const neon = mk(g => { g.shadowColor = 'rgba(110,220,30,.95)'; g.shadowBlur = 14; line(g, 'rgba(222,255,165,1)'); g.shadowBlur = 0; line(g, 'rgba(228,255,175,1)'); });
  const fill = mk(g => { g.fillStyle = 'rgba(70,190,30,.16)'; g.fill(body); });   // 很淡，保持空心感
  const neonD = mk(g => { g.shadowColor = 'rgba(60,130,0,.6)'; g.shadowBlur = 12; line(g, 'rgba(96,178,14,1)'); g.shadowBlur = 0; line(g, 'rgba(110,190,20,1)'); });   // 亮底备用
  // 点阵：描边区域在格子上的覆盖率 → 点的大小（描边上的点大、填色里的点小）
  const DOTC = new Map();
  const dots = G => {
    let o = DOTC.get(G); if (o) return o;
    const cell = 110 / G, W = Math.ceil(110 / cell) + 2, Hh = Math.ceil(165 / cell) + 2, S = 6, c = document.createElement('canvas'); c.width = W * S; c.height = Hh * S;
    const g = c.getContext('2d'); g.scale(S / cell, S / cell); g.translate(55 + cell, 5 + cell); line(g, '#fff');
    const d = g.getImageData(0, 0, c.width, c.height).data, out = [];
    for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) {
      let s = 0; for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) s += d[((j * S + y) * c.width + i * S + x) * 4 + 3];
      const cov = s / (S * S * 255); if (cov < .15) continue;
      const u = (i + .5) * cell - 55 - cell, v = (j + .5) * cell - 5 - cell - CY, hh = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
      out.push({u, v, w: Math.sqrt(cov), h: hh - Math.floor(hh), ord: (v + 80) / 160});
    }
    o = {cell, list: out}; DOTC.set(G, o); return o;
  };
  const soft = mk(g => { g.shadowColor = 'rgba(110,220,30,1)'; g.shadowBlur = 16; g.fillStyle = 'rgba(110,220,30,.18)'; g.fill(body); line(g, 'rgba(110,220,30,.4)'); });   // 点阵底下共同的柔光（每颗点不再各带光晕）
  return {neon, fill, neonD, dots, soft, BOX};
})();
// 画一个心形叶：R ≈ 叶身半高（和四叶印的 R 同一量级）；p 生命进度 0–1；tw 闪烁；bright 底色亮度
function leafMark(ctx, X, Y, R, rot, a, p, tw, bright = 0) {
  if (a <= .01 || R <= .5) return;
  const s = R / 40, toDot = smooth(.32, .55, p);                                 // 单位 → 像素
  if (bright > .5) { const h = lit('halo', 1), g = ctx.createRadialGradient(X, Y, 0, X, Y, R * 1.8); g.addColorStop(0, `rgba(${h},.4)`); g.addColorStop(.5, `rgba(${h},.18)`); g.addColorStop(1, `rgba(${h},0)`); ctx.globalAlpha = a * (1 - toDot); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(X, Y, R * 1.8, 0, 7); ctx.fill(); }   // 亮底：后面垫一团绿光
  ctx.save(); ctx.translate(X, Y); ctx.rotate(rot);
  if (toDot < .99) {
    const pop = p < .1 ? .82 + .18 * easeBack(p / .1) : 1, hw = LEAF.BOX / 2 * s * pop;   // 弹出：一下子到全大小，略冲过一点
    const flash = Math.exp(-(((p - .14) / .07) ** 2));                               // 光晕一胀
    if (flash > .02) { ctx.globalAlpha = a * .55 * flash * (1 - toDot); ctx.drawImage(LEAF.neon, -hw * 1.25, -hw * 1.25, hw * 2.5, hw * 2.5); }
    ctx.globalAlpha = a * (1 - smooth(.18, .34, p)) * (1 - toDot); ctx.drawImage(LEAF.fill, -hw, -hw, hw * 2, hw * 2);   // 填色先退
    ctx.globalAlpha = a * (.75 + .25 * tw) * (1 - toDot); ctx.drawImage(LEAF.neon, -hw, -hw, hw * 2, hw * 2);
  }
  if (toDot > .01) {
    { const hw = LEAF.BOX / 2 * s; ctx.globalAlpha = a * .45 * toDot * (1 - smooth(.75, .95, p)); ctx.drawImage(LEAF.soft, -hw, -hw, hw * 2, hw * 2); }
    const G = Math.max(9, Math.min(20, Math.round(2 * R / 4.2))), D = LEAF.dots(G);
    for (const d of D.list) {
      const tin = c01((toDot * 1.4 - d.ord * .4) / .6), tout = 1 - c01((p - .72 - .2 * d.h) / .1), k = tin * tout; if (k <= .02) continue;
      const rr = D.cell * s * .5 * d.w * k, x = d.u * s, y = d.v * s;
      ctx.globalAlpha = a * k; ctx.fillStyle = 'rgba(222,255,160,1)'; ctx.beginPath(); ctx.arc(x, y, Math.max(.35, rr), 0, 7); ctx.fill();
    }
  }
  ctx.restore();
}
function nDot(ctx, X, Y, r, a, b = 0) {                // b：底色亮度（亮底的光是浅黄绿，见 LIT）
  if (a <= .01 || r <= .2) return;
  const g = ctx.createRadialGradient(X, Y, 0, X, Y, r * 3);
  g.addColorStop(0, 'rgba(244,255,214,1)'); g.addColorStop(.3, `rgba(${lit('halo', b)},${(.6 + .15 * b).toFixed(2)})`); g.addColorStop(1, `rgba(${lit('halo', b)},0)`);
  ctx.globalAlpha = a; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(X, Y, r * 3, 0, 7); ctx.fill();
}
// 柔光小图（径向渐变，边缘渐隐到 0）：粒子、点线描边每颗点的光晕都用它（之前用实心圆当光晕，放大看是一圈深绿硬边，像气泡）
const NGLOW = (() => { const N = 64, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d'), r = g.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N / 2);
  r.addColorStop(0, 'rgba(110,220,30,1)'); r.addColorStop(.25, 'rgba(110,220,30,.55)'); r.addColorStop(.6, 'rgba(110,220,30,.14)'); r.addColorStop(1, 'rgba(110,220,30,0)'); g.fillStyle = r; g.fillRect(0, 0, N, N); return c; })();
const nGlow = (ctx, x, y, R, a) => { if (a <= .005) return; ctx.globalAlpha = a; ctx.drawImage(NGLOW, x - R, y - R, R * 2, R * 2); };
// 高斯光斑预渲染纹理：中心趋近纯白、向外按高斯函数平滑衰减，无硬边锯齿；
//   四种：针尖亮点（约一半）｜柔光点（约三成）｜带四道细光芒的亮点（约一成）｜很淡的大光斑（像离得近、没对上焦，约一成）；光点之间相加，叠在一起更亮
const PTS = (() => {
  const hal = ['205,255,100', '110,220,30', '125,240,175'];             // 光晕颜色：黄绿（多）｜草绿｜薄荷绿
  const mk = (h, prof) => { const N = 96, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d'), r = g.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N / 2); prof(r, h); g.fillStyle = r; g.fillRect(0, 0, N, N); return c; };
  const pt = hal.map(h => mk(h, (r, h) => { r.addColorStop(0, 'rgba(255,255,240,1)'); r.addColorStop(.06, 'rgba(250,255,220,.95)'); r.addColorStop(.15, `rgba(${h},.6)`); r.addColorStop(.3, `rgba(${h},.22)`); r.addColorStop(.55, `rgba(${h},.07)`); r.addColorStop(1, `rgba(${h},0)`); }));
  const bokeh = hal.map(h => mk(h, (r, h) => { r.addColorStop(0, `rgba(${h},.5)`); r.addColorStop(.6, `rgba(${h},.42)`); r.addColorStop(.85, `rgba(${h},.16)`); r.addColorStop(1, `rgba(${h},0)`); }));
  const flare = (() => { const N = 128, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d'); g.translate(N / 2, N / 2);
    for (const q of [0, Math.PI / 2]) { g.save(); g.rotate(q); const lg = g.createLinearGradient(-N / 2, 0, N / 2, 0); lg.addColorStop(0, 'rgba(225,255,180,0)'); lg.addColorStop(.5, 'rgba(250,255,228,1)'); lg.addColorStop(1, 'rgba(225,255,180,0)');
      g.fillStyle = lg; g.beginPath(); g.moveTo(-N / 2, 0); g.quadraticCurveTo(0, -1.7, N / 2, 0); g.quadraticCurveTo(0, 1.7, -N / 2, 0); g.fill(); g.restore(); }
    return c; })();
  return {pt, bokeh, flare};
})();
// 一个光点：k 决定种类（<.48 针尖｜<.8 柔光｜<.9 带光芒｜其余 大光斑），rot 光芒角度；光点之间相加
function nPart(ctx, X, Y, r, a, c, k = .3, rot = 0) {
  if (a <= .01 || r <= .2) return;
  const h = c < .6 ? 0 : c < .85 ? 1 : 2, op = ctx.globalCompositeOperation; ctx.globalCompositeOperation = 'lighter'; ctx.imageSmoothingQuality = 'high';   // 小图缩得很小，要高质量缩放，不然有锯齿
  if (k >= .9) { const R = r * 6; ctx.globalAlpha = a * .3; ctx.drawImage(PTS.bokeh[h], X - R, Y - R, R * 2, R * 2); }
  else {
    const R = r * (k < .48 ? 3.2 : 5); ctx.globalAlpha = a; ctx.drawImage(PTS.pt[h], X - R, Y - R, R * 2, R * 2);
    if (k >= .8) { const F = r * 7; ctx.save(); ctx.translate(X, Y); ctx.rotate(rot); ctx.globalAlpha = a * .75; ctx.drawImage(PTS.flare, -F, -F, F * 2, F * 2); ctx.restore(); }
  }
  ctx.globalCompositeOperation = op;
}

/* 平滑噪声（一维，值噪声 + 五次插值，两层叠加）：给轨迹的起伏用，比几个正弦叠加更不像有规律 */
function nNoise(id, seed, x) {
  const one = (x, sd) => { const i = Math.floor(x), f = x - i, u = f * f * f * (f * (f * 6 - 15) + 10), a = hash(id, sd + i * 7), b = hash(id, sd + (i + 1) * 7); return (a + (b - a) * u) * 2 - 1; };
  return one(x, seed) * .7 + one(x * 2.3 + 17, seed + 5000) * .3;
}

/* ---- 灵蕴拖尾（双螺旋不对称曲线 + 光层合成版） ----
   基于多帧运动轨迹剖析的物理近似模型：
   - 两条线是同一根螺旋的两边：同一个相位，相位走到 0、π 处交叉 → 一个接一个的「眼睛」（两头尖、中间鼓）。
     拖尾里一般能看到一个到一个半眼睛；眼睛长约 1.4 个人物身高，最宽处约眼睛长的 0.2。
   - 不对称：在上面那条拱得高（量到 65–100 像素），下面那条几乎是平的、只往下沉 0.3–0.55 倍 → 像一座拱桥压在一条平线上。
     交叉后换另一条在上面，所以「拱」在两条线之间轮换。
   - 线留在原地（地面坐标下各帧的线基本重合，只有刚出来的一小段还在散开）。
   - 一条线从新到旧：新的一段是实心亮管（浅黄绿芯，芯宽约眼睛长的 1/70，外面一圈柔和绿光）→ 变老后在原地断成一节节短段
     → 短段缩成圆珠 → 越来越小、越来越暗。管和珠子之间不是两样东西交叉淡化，而是同一条线慢慢断开。
   - 交叉处一条在前一条在后（螺旋的前后）：在前的略亮略粗。
   之前（第四到第六版）两个笔尖周期不同（2.1 秒 / 1.25 秒）、各自独立摆 → 交叉位置乱、形状对不上原版，这一版改掉。 */
/* 灵蕴拖尾稀疏分级与画面繁简避让机制：
   ① 分三档（按弹幕 id 抽）：细（约一半：两条线 + 很淡的光面，没有包裹和网格，四叶印很少，短）｜常（约三成五：光面、包裹都减半）｜满（约一成五：完整版，也比以前收一点）；
      每条的拱高、长短、线粗再各自抖一点。
   ② 看画面（app.js 的 busyAt，数据是 工具/画面繁简.py 量的 数据/画面繁简.json）：排版时弹幕走过的那几条带越「繁」（字幕、名单、界面、细节多），
      越少给拖尾、给也降档（app.js 在排版时调 lyVariant 定档）；画的时候再按前后一秒的繁简实时调暗（换到字多的镜头会自己收）。 */
window.LY_TIERS = {
  wisp: {amp: .55, len: .72, ht: .78, wrap: 0, sheet: .62, grid: 0, marks: .2, parts: .6, lineW: .82, line: .6, tint: .35},
  std: {amp: .74, len: .86, ht: .9, wrap: .5, sheet: .8, grid: .55, marks: .55, parts: .8, lineW: .9, line: .65, tint: .65},
  full: {amp: .9, len: 1, ht: 1, wrap: .85, sheet: .95, grid: .9, marks: 1, parts: 1, lineW: 1, line: .7, tint: .9},
};
window.lyVariant = function (id, busy = 0) {
  const u = hash(id, 97060);
  let tier = u < .5 ? 'wisp' : u < .85 ? 'std' : 'full';
  if (busy > .55) tier = 'wisp'; else if (busy > .3 && tier === 'full') tier = 'std';
  const v = Object.assign({tier}, window.LY_TIERS[tier]);
  v.amp *= 1 - .3 * smooth(.2, .75, busy);
  v.ht *= .88 + .24 * hash(id, 97061); v.len *= .9 + .2 * hash(id, 97062); v.lineW *= .9 + .2 * hash(id, 97063);
  return v;
};
FXN.lingyun = function (ctx, x, now, sk, px, y, front) {
  if (front) return;
  const V = x.ly || (x.ly = lyVariant(x.r.id, 0));                     // 排版时没定档（特效预览）就按 id 抽
  // 将发光拖尾独立绘制到离屏光层（FX_LIGHT_CTX），最终经双通道混合公式合到底片，彻底解决亮底发灰问题；
  //   收帧服务器用相加 + 一层很淡、糊过的正片叠底合到片子上（见 工具/raw_sink.py 的 light=1）；这时不再按底色换颜色
  const LX = window.FX_LIGHT_CTX; if (LX) { LX.setTransform(ctx.getTransform()); ctx = LX; }
  const fs = x.m.fs, id = x.r.id, w = x.m.w, cy = y - fs * .36, S = x.S, bzNow = window.busyNear ? busyNear(now, px + w + fs * 1.5, cy) : 0, A = E.look.opacity * .92 * V.amp * (1 - .4 * smooth(.3, .8, bzNow));   // 档位 × 画面此刻有多繁
  // 笔尖一直持续跟随到弹幕尾端完全离开画面左侧，避免退场前拖尾原地冻结；
  //   tGone = 字全部退场的时刻（包裹的光带跟着它淡掉）；字走了以后剩下那段按年龄从尾巴往前淡完（app.js 的 drawFlow 在寿命后再多画 1.6 秒特效）
  const t0 = x.t + .15, t1 = x.v ? x.t + (x.X0 + w + fs * .6) / x.v : x.t + S - .9, tGone = x.v ? x.t + (x.X0 - (x.X1 || 0) + w) / x.v : x.t + S, life = 1.25 * V.len;   // 控制拖尾生命周长在 1.25s 基准内，使视觉张力收束不遮挡正文               // 笔尖工作的时间段；轨迹寿命
  if (now < t0 || now > t1 + life + .3) return;
  // 笔尖起点藏在尾字背后约半字宽处，使光带呈现从文字后方自然拖出的空间关系
  const headX = t => x.X0 + w - fs * .28 - (t - x.t) * x.v;         // 笔尖在 t 时刻的位置（世界坐标）
  const N = (sd, t) => nNoise(id, sd, t);
  // 螺旋相位：一个眼睛（两次交叉之间）约 1.05 秒；相位速度用平滑噪声慢慢变 ±30%，眼睛有长有短
  const Lt = 1.05 * (.9 + .2 * hash(id, 3050));
  const phi = t => Math.PI * (t - x.t) / Lt + 6.28 * hash(id, 3200) + 1.1 * N(3300, t * .55);   // 叠加平滑噪声调频相位，使每段螺旋「眼睛」长度呈现自然随机起伏
  const EPS = .22, SN = Math.sqrt(1 + EPS * EPS) - EPS;
  const sabs = v => (Math.sqrt(v * v + EPS * EPS) - EPS) / SN;       // 平滑的 |v|：交叉处不出折角
  const spine = t => cy + fs * .13 + fs * .07 * N(3000, t * .5);        // 中线（拱往上鼓，所以中线放低一点，整体还是压在字的高度上）
  // 每个眼睛各抽一次拱高（0.7–1.3 倍）和上下不对称程度，在交叉处（两条线并在一起、看不出来的地方）过渡
  const perEye = (t, sd, lo, hi) => { const e = phi(t) / Math.PI, i = Math.floor(e), f = e - i, h = j => lo + (hi - lo) * hash(id, sd + j * 17);
    return f < .5 ? h(i - 1) + (h(i) - h(i - 1)) * smooth(-.2, .2, f) : h(i) + (h(i + 1) - h(i)) * smooth(.8, 1.2, f); };
  const off = (k, t) => {                                             // 第 k 条线相对中线的偏移（负 = 往上）
    const v = Math.sin(phi(t)) * (k ? -1 : 1);
    const Aup = fs * .62 * V.ht * perEye(t, 3500, .85, 1.2) * (1 + .12 * N(3100, t * .5)), kd = perEye(t, 3700, .28, .56) + .07 * N(3400, t * .4);   // 上拱高度；下沉 / 上拱
    return -Aup * ((1 + kd) / 2 * v + (1 - kd) / 2 * sabs(v));
  };
  const depth = (k, t) => Math.cos(phi(t)) * (k ? -1 : 1);           // 螺旋的前后：+1 在前
  const unfurl = d => .3 + .7 * smooth(0, .3 * life, d);              // 起始端保留约三成张角自然散开，避免尖锐收束或失控散裂，到拖尾前 25–30% 才平缓张开
  // 按节点到当前笔尖的距离（d = tEnd - t）决定张幅、光面与线宽，使笔尖停留时轮廓冻结而非突兀变宽；
  //   节点年龄 a 仅驱动自然衰老断节与透明淡出，贴合急停收敛物理
  const dt = 1 / 120, tEnd = Math.min(now, t1), tStart = Math.max(t0, now - life);
  const ptY = (k, t, a) => spine(t) + off(k, t) * unfurl(tEnd - t) * (1 + .12 * Math.min(a, tEnd - t + .3)) - fs * .06 * a;   // 散开后再略往外、略往上
  if (tEnd <= tStart) return;
  // 取样：从笔尖（现在）往回，固定格子 + 最前面一个精确的笔尖点 → 旧的部分逐帧不动
  const ts = [tEnd]; for (let t = Math.floor(tEnd / dt) * dt; t > tStart; t -= dt) if (t < tEnd - 1e-6) ts.push(t);
  ts.push(tStart);
  const P = [0, 1].map(k => ts.map(t => { const a = now - t; return [headX(t), ptY(k, t, a), a, (tEnd - t) / life]; }));   // [x, y, 年龄, 形状位置]
  const xH = headX(tEnd), xL = headX(now - life);
  const ageAt = q => (now - tEnd) + q * (life - (now - tEnd));
  // 沿 x 的渐变（年龄和 x 成正比）：开头从透明渐入，之后按年龄淡掉
  const alongA = (rgb, fadeIn = .1, cut = 1) => {
    const g = ctx.createLinearGradient(xH, 0, xL, 0);
    for (let i = 0; i <= 12; i++) { const q = i / 12, ag = ageAt(q); const al = smooth(0, fadeIn, ag) * Math.max(0, 1 - ag / life) ** 1.4 * (1 - smooth(cut - .08, cut, ag / life)); g.addColorStop(q, `rgba(${rgb},${al.toFixed(3)})`); }
    return g;
  };
  const bright = LX ? 0 : smooth(.45, .72, Math.max(lumAt(xH + fs * 2, cy), lumAt(xH + fs * 5, cy)));
  ctx.save();
  // 1) 背光：最后两三个字后面一团柔和的绿光，往右接上拖尾的光带（字和拖尾连成一体）
  const on = smooth(t0 - .1, t0 + .4, now) * (1 - smooth(tGone - .35, tGone + .1, now));
  if (on > .01) {
    const gx = px + w - fs * .7, gy = cy, g = ctx.createRadialGradient(gx, gy, 0, gx, gy, fs * 1.3);
    const bc = lit('band', bright); g.addColorStop(0, `rgba(${bc},${(.36 + .1 * bright).toFixed(2)})`); g.addColorStop(.45, `rgba(${bc},.14)`); g.addColorStop(1, `rgba(${bc},0)`);
    ctx.save(); ctx.translate(gx, gy); ctx.scale(1.7, .6); ctx.translate(-gx, -gy);
    ctx.globalAlpha = A * on * (.55 + .45 * V.wrap); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(gx, gy, fs * 1.3, 0, 7); ctx.fill(); ctx.restore();
    // 1b) 包裹：
    //   ① 整行字后面一条模糊的光带：字头很淡、往字尾渐亮，接上拖尾的光面（字像是嵌在同一片光里）；
    //   ② 光带里透出同一套淡网格（固定在画面上，字从上面滑过去）；
    //   ③ 字的上下两侧浮着小光点：跟着字走，同时慢慢往字尾方向滑，滑到尾部就汇进拖尾。光点不压在字的中间，免得挡字
    const x0 = px - fs * .45, x1 = px + w + fs * .1, hh = fs * .82,   /* 字自带一圈黑色暗影（亮画面上看得清字），光带要比它宽才看得到 */ sc0 = Math.abs(ctx.getTransform().a) || 1, OFF = 8000, bc2 = lit('band', bright);
    { const gg = ctx.createLinearGradient(x0, 0, x1, 0); gg.addColorStop(0, `rgba(${bc2},.12)`); gg.addColorStop(.25, `rgba(${bc2},.42)`); gg.addColorStop(.8, `rgba(${bc2},.8)`); gg.addColorStop(1, `rgba(${bc2},1)`);
      ctx.save(); ctx.shadowColor = `rgba(${bc2},1)`; ctx.shadowBlur = fs * .5 * sc0; ctx.shadowOffsetX = OFF * sc0; ctx.globalAlpha = A * on * .48 * V.wrap; ctx.fillStyle = gg;
      ctx.translate(-OFF, 0); ctx.beginPath(); ctx.roundRect(x0, cy - hh, x1 - x0, hh * 2, hh); ctx.fill(); ctx.restore(); }
    if (V.wrap > .05) { ctx.save(); ctx.beginPath(); ctx.roundRect(x0 + fs * .2, cy - hh * .85, x1 - x0 - fs * .2, hh * 1.7, hh * .85); ctx.clip();
      const gs2 = fs * .6, ya2 = cy - hh, yb2 = cy + hh, lg = ctx.createLinearGradient(x0, 0, x1, 0); lg.addColorStop(0, 'rgba(130,240,90,.1)'); lg.addColorStop(.45, 'rgba(130,240,90,.45)'); lg.addColorStop(1, 'rgba(130,240,90,1)');
      ctx.beginPath();
      for (let c = Math.floor((x0 - yb2) / gs2); c * gs2 <= x1 - ya2; c++) { ctx.moveTo(c * gs2 + ya2, ya2); ctx.lineTo(c * gs2 + yb2, yb2); }
      for (let c = Math.floor((x0 + ya2) / gs2); c * gs2 <= x1 + yb2; c++) { ctx.moveTo(c * gs2 - ya2, ya2); ctx.lineTo(c * gs2 - yb2, yb2); }
      ctx.strokeStyle = lg; ctx.globalAlpha = A * on * .26 * V.wrap; ctx.lineWidth = Math.max(1, fs * .03); ctx.stroke();
      for (let c1 = Math.floor((x0 - yb2) / gs2); c1 * gs2 <= x1 - ya2; c1++) for (let c2 = Math.floor((x0 + ya2) / gs2); c2 * gs2 <= x1 + yb2; c2++) {
        const X = (c1 + c2) * gs2 / 2, Y = (c2 - c1) * gs2 / 2; if (X < x0 || X > x1 || Y < ya2 || Y > yb2) continue;
        const hq = hashI(c1 * 131 + c2 * 977, 4100), f = .2 + .8 * smooth(.1, 1, (X - x0) / (x1 - x0)); if (hq >= .35 || f < .02) continue;
        const r = fs * (.06 + .04 * hashI(c1 * 131 + c2 * 977, 4101)); ctx.globalAlpha = A * on * .6 * f * V.wrap; ctx.fillStyle = 'rgba(225,255,170,1)'; ctx.beginPath();
        for (let j = 0; j < 4; j++) { const q = j * Math.PI / 2; ctx.lineTo(X + Math.cos(q) * r, Y + Math.sin(q) * r); ctx.quadraticCurveTo(X, Y, X + Math.cos(q + Math.PI / 2) * r, Y + Math.sin(q + Math.PI / 2) * r); }
        ctx.fill();
      }
      ctx.restore(); }
    { const pw = .04;                                                   // 约每 0.04 秒一颗，同时约二十颗
      for (let j = Math.max(0, Math.floor((now - 1.1 - t0) / pw)); j * pw + t0 <= Math.min(now, tGone); j++) {
        const rc = q => hash(id, 5000 + j * 11 + q), tb = t0 + j * pw + rc(0) * pw, a = now - tb, pl = .55 + .5 * rc(1);
        if (a < 0 || a > pl || rc(12) > .15 + .85 * V.wrap) continue;   // 细档只剩一成多
        const u = 1 - rc(2) ** 1.3, side = rc(3) < .5 ? -1 : 1;        // 沿字的位置（偏字尾）；上侧或下侧
        const X = px + u * w + fs * (.5 + 1.2 * rc(5)) * a, Y = cy + side * fs * (.5 + .45 * rc(4)) - fs * .16 * a;   // 跟着字走、慢慢往字尾滑、略上浮
        const f = smooth(0, .05, a) * (1 - smooth(.7, 1, a / pl)) * (.6 + .4 * smooth(0, .6, u)), b = .55 + .45 * rc(6) ** .6, tw = .62 + .38 * N(5600 + j * 7, a * (5 + 9 * rc(7)));
        nPart(ctx, X, Y, fs * (.022 + .032 * rc(8) ** 1.5) * (.75 + .25 * b), A * on * f * b * tw, rc(9), rc(10), rc(11) * 1.57);
      } }
  }
  // 2) 光面：比两条线宽得多的一片柔光（上下各多出约半个字高），里面是淡网格（交点上有小四角星或小点），边缘一排小点。
  //    观测基准提亮放大看：两条线之间没有另外填色、也没有成片的网点（第六版那样画，整个像一片叶子）
  const n = P[0].length, rawT = new Float32Array(n), rawB = new Float32Array(n);
  for (let i = 0; i < n; i++) { rawT[i] = Math.min(P[0][i][1], P[1][i][1]); rawB[i] = Math.max(P[0][i][1], P[1][i][1]); }
  const box = (arr, r) => { const o = new Float32Array(n); for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let j = Math.max(0, i - r); j <= Math.min(n - 1, i + r); j++) { s += arr[j]; c++; } o[i] = s / c; } return o; };
  const sT = box(rawT, 14), sB = box(rawB, 14);                       // 边缘顺着两条线的外包络走，再抹平（交叉处不出尖）
  const hp = i => Math.sqrt(smooth(0, .1, P[0][i][3]));               // 笔尖那头光面只贴着两条线，往后才铺开（停下后也是圆头，不是齐头）
  const edge = (i, kk, sgn) => { const m = fs * (sgn < 0 ? .42 : .54) * (.7 + .3 * V.sheet) * (.45 + .55 * smooth(0, .3, P[0][i][3])) * kk * hp(i) * (1 + .15 * N(sgn < 0 ? 3800 : 3850, ts[i] * 1.4)); return sgn < 0 ? sT[i] - m : sB[i] + m; };   // 外沿宽度沿线随机起伏
  const sheet = kk => { ctx.beginPath(); for (let i = 0; i < n; i++) i ? ctx.lineTo(P[0][i][0], edge(i, kk, -1)) : ctx.moveTo(P[0][i][0], edge(i, kk, -1)); for (let i = n - 1; i >= 0; i--) ctx.lineTo(P[0][i][0], edge(i, kk, 1)); ctx.closePath(); };
  ctx.fillStyle = alongA(lit('band', bright), .12);
  // 外侧光面覆盖线外大片明亮草绿渐变区域，叠入细网格，避免仅剩两条孤立线条
  // 采用 shadowBlur 偏移投影只留柔影的绘制方式，避免多层半透明叠加产生硬边色阶断层，
  //   只让模糊后的影子落回原处（真正的高斯模糊边，一整块）。透明度沿 x 的渐变（按年龄淡出）跟着形状一起移，影子里照样有
  { const sc0 = Math.abs(ctx.getTransform().a) || 1, OFF = 8000, bc = lit('band', bright);
    const blurFill = (kk, al, blur) => { ctx.save(); ctx.shadowColor = `rgba(${bc},1)`; ctx.shadowBlur = blur * sc0; ctx.shadowOffsetX = OFF * sc0; ctx.globalAlpha = al; ctx.translate(-OFF, 0); sheet(kk); ctx.fill(); ctx.restore(); };
    blurFill(1.05, A * .34 * V.sheet * (1 + .25 * bright), fs * .42); blurFill(.62, A * .38 * V.sheet * (1 + .25 * bright), fs * .24); }
  const ageX = X => now - (x.t + (x.X0 + w - fs * .28 - X) / x.v);   // 画面上 X 处的东西是多久以前画的
  const fadeX = X => { const ag = ageX(X); return ag < 0 ? 0 : smooth(0, .12, ag) * Math.max(0, 1 - ag / life) ** 1.4; };
  ctx.save(); sheet(.85); ctx.clip();                                // 网格收在模糊光面里面一点，免得网格线在光面外沿被齐齐切断
  const gs = fs * .6, xa = Math.min(xH, xL) - fs * 2, xb = Math.max(xH, xL) + fs * 2, ya = cy - fs * 2, yb = cy + fs * 2;
  ctx.beginPath();                                                    // 斜 45° 的菱形网格，固定在画面上
  for (let c = Math.floor((xa - yb) / gs); c * gs <= xb - ya; c++) { ctx.moveTo(c * gs + ya, ya); ctx.lineTo(c * gs + yb, yb); }
  for (let c = Math.floor((xa + ya) / gs); c * gs <= xb + yb; c++) { ctx.moveTo(c * gs - ya, ya); ctx.lineTo(c * gs - yb, yb); }
  ctx.strokeStyle = alongA('130,240,90', .15); ctx.globalAlpha = A * .32 * V.grid; ctx.lineWidth = Math.max(1, fs * .03); ctx.stroke();   // 网格线（原版清楚可见）
  for (let c1 = Math.floor((xa - yb) / gs); c1 * gs <= xb - ya; c1++) for (let c2 = Math.floor((xa + ya) / gs); c2 * gs <= xb + yb; c2++) {
    const X = (c1 + c2) * gs / 2, Y = (c2 - c1) * gs / 2; if (X < xa || X > xb || Y < ya || Y > yb) continue;
    const f = fadeX(X) * V.grid; if (f < .02) continue;
    const hq = hashI(c1 * 131 + c2 * 977, 4100);
    if (hq < .35) {                                                   // 交点上的小四角星
      const r = fs * (.07 + .045 * hashI(c1 * 131 + c2 * 977, 4101)); ctx.globalAlpha = A * .85 * f; ctx.fillStyle = 'rgba(225,255,170,1)'; ctx.beginPath();
      for (let j = 0; j < 4; j++) { const q = j * Math.PI / 2; ctx.lineTo(X + Math.cos(q) * r, Y + Math.sin(q) * r); ctx.quadraticCurveTo(X, Y, X + Math.cos(q + Math.PI / 2) * r, Y + Math.sin(q + Math.PI / 2) * r); }
      ctx.fill();
    } else if (hq < .7) { ctx.globalAlpha = A * .6 * f; ctx.fillStyle = 'rgba(200,255,140,1)'; ctx.beginPath(); ctx.arc(X, Y, fs * .026, 0, 7); ctx.fill(); }
  }
  ctx.restore(); ctx.save();
  // 3) 光面边缘的一排小点（按固定时间格子，留在原地）
  ctx.fillStyle = `rgba(${lit('dot', bright)},1)`;
  for (let i = 1; i < n - 1; i++) {
    if (Math.round(ts[i] / dt) % 3) continue;
    const a = P[0][i][2], f = smooth(.06, .25, a) * Math.max(0, 1 - a / life) ** 1.2; if (f < .02) continue;
    const hq = hashI(Math.round(ts[i] / dt), 4300); if (hq < .1) continue;   // 大小、亮度一颗颗不同，偶尔缺一颗
    for (const sgn of [-1, 1]) { const hh = sgn > 0 ? hq : (hq * 7.31) % 1; ctx.globalAlpha = A * (.3 + .45 * hh) * f * hp(i) * V.sheet; ctx.beginPath(); ctx.arc(P[0][i][0], edge(i, .92, sgn), fs * (.015 + .02 * hh), 0, 7); ctx.fill(); }
  }
  // 4) 两条线
  //    采用等间距粒子球串接建模：新生成段高密度重叠呈实心亮管，随距离衰减自然分离成连续珠串纹理，
  //    再往后珠子之间拉开缝、缩小、淡掉。没有「管」和「珠子」两样东西的接口。珠子按固定时间格子（节距约 0.19 倍字高），光晕沿整条线连续画、跟着变细变淡一起收。
  const QB = .4, wc = fs * .08 * V.lineW;   // 线芯收细并按 V.line 缩放亮度权重，让位于外围光晕与四叶印
  const fa = q => (1 - .3 * smooth(0, .5, q)) * (1 - smooth(.6, 1, q) ** 1.5);   // 管和珠子共用的亮度曲线（珠子到很老还看得清，最后才没）
  const dtb = Math.min(1 / 12, Math.max(1 / 90, fs * .19 / Math.max(1, x.v)));   // 节距约 0.19 倍字高（4K：节长约为粗的 2 倍、缝约 0.4 倍）
  const rgbMix = (q, b = 0) => { const f = Math.min(1, smooth(QB, 1, q) + b); return `${Math.round(226 - 86 * f)},${Math.round(255 - 30 * f)},${Math.round(168 - 118 * f)}`; };
  ctx.lineJoin = 'round';
  const sc = Math.abs(ctx.getTransform().a) || 1;                            // shadowBlur 不跟变换缩放，自己乘
  const ribbon = (pts, wd, kw) => {                                           // 沿线变宽的实心形状（两端半圆头）
    const m = pts.length, L = [], R = [];
    for (let i = 0; i < m; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(m - 1, i + 1)]; let tx = b[0] - a[0], ty = b[1] - a[1]; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
      const h = wd[i] * kw / 2; L.push([pts[i][0] - ty * h, pts[i][1] + tx * h]); R.push([pts[i][0] + ty * h, pts[i][1] - tx * h]);
    }
    ctx.beginPath(); ctx.moveTo(L[0][0], L[0][1]); for (let i = 1; i < m; i++) ctx.lineTo(L[i][0], L[i][1]);
    ctx.arc(pts[m - 1][0], pts[m - 1][1], wd[m - 1] * kw / 2, Math.atan2(L[m - 1][1] - pts[m - 1][1], L[m - 1][0] - pts[m - 1][0]), Math.atan2(R[m - 1][1] - pts[m - 1][1], R[m - 1][0] - pts[m - 1][0]), true);
    for (let i = m - 1; i >= 0; i--) ctx.lineTo(R[i][0], R[i][1]);
    ctx.arc(pts[0][0], pts[0][1], wd[0] * kw / 2, Math.atan2(R[0][1] - pts[0][1], R[0][0] - pts[0][0]), Math.atan2(L[0][1] - pts[0][1], L[0][0] - pts[0][0]), true);
    ctx.closePath();
  };
  const gradA = (pts, rgb, mul, f) => { const x0 = pts[0][0], x1 = pts[pts.length - 1][0], span = (x1 - x0) || 1, g = ctx.createLinearGradient(x0, 0, x1, 0), m = 16; for (let j = 0; j <= m; j++) { const i = Math.round(j / m * (pts.length - 1)); g.addColorStop(c01((pts[i][0] - x0) / span), `rgba(${rgb},${c01(mul * f(i)).toFixed(3)})`); } return g; };
  const prof = (q, qd) => wc * (.2 + .8 * smooth(0, QB, qd)) * (1 - .6 * smooth(QB, 1, q));   // 粗细：线头细（按形状位置）、越旧越粗，成珠后再缩
  const lineT = [tEnd]; for (let t = Math.floor(tEnd / dt) * dt; t > tStart; t -= dt) if (t < tEnd - 1e-6) lineT.push(t); lineT.push(tStart);
  for (let k = 0; k < 2; k++) {
    // 光晕：整条线一层（宽度 × 亮度曲线），外加大范围泛光；亮度随年龄、前后放进沿 x 的渐变（x 和年龄一一对应）
    { const pts = [], wd = [], al = [];
      for (const t of lineT) { const a = now - t, q = a / life; if (q >= 1) continue; const z = depth(k, t); pts.push([headX(t), ptY(k, t, a)]); wd.push(prof(q, (tEnd - t) / life) * (1 + .15 * z) * (1 + .16 * N(3900 + k * 50, t * 1.7))); al.push(A * V.line * smooth(0, .18, a) ** 1.5 * fa(q) * (1 + .16 * z)); }   // 粗细沿线随机起伏（原版不均匀）
      if (pts.length > 1) {
        ctx.save(); ctx.globalAlpha = 1;
        // 核心高光交界处保持亮芯过曝质感
        ctx.shadowColor = `rgba(${lit('halo', bright)},.85)`; ctx.shadowBlur = fs * (.75 + .35 * bright) * sc;
        ctx.fillStyle = gradA(pts, lit('halo', bright), .07 + .14 * bright, i => al[i]); ribbon(pts, wd, 5); ctx.fill();   // 大范围泛光（比重：线不能压过光面）
        ctx.shadowColor = `rgba(${lit('halo', bright)},.9)`; ctx.shadowBlur = fs * (.36 + .14 * bright) * sc;
        ctx.fillStyle = gradA(pts, lit('halo', bright), .42 + .3 * bright, i => al[i]); ribbon(pts, wd, 2.4 + .6 * bright); ctx.fill();   // 外圈光
        ctx.shadowColor = bright > .3 ? `rgba(255,255,236,${(.95 * bright).toFixed(2)})` : 'rgba(200,255,120,.9)'; ctx.shadowBlur = fs * (.1 + .22 * bright) * sc;
        ctx.fillStyle = gradA(pts, '200,255,120', .35, i => al[i]); ribbon(pts, wd, 1.4 + .4 * bright); ctx.fill();   // 芯外一圈浅光（让实心段看起来是亮管）
        ctx.shadowBlur = 0; const qs = lineT.filter(t => now - t < life).map(t => (now - t) / life);
        ctx.fillStyle = gradA(pts, bright > .01 ? lit('core', bright) : '226,255,168', 1.05, i => al[i] * (1 - smooth(.25, .45, qs[i])));
        ribbon(pts, wd.map((w, i) => w * (1 + .45 * bright)), 1); ctx.fill();   // 年轻段的芯：一整条光滑的管，拖尾 25–45% 处慢慢淡掉，珠子同时显出来
        ctx.restore();
      }
    }
    // 珠子：从笔尖一直排到尾（年轻的互相重叠成实心管，缝从年龄 0.35 起才拉开）
    ctx.lineCap = 'round';
    const tTop = Math.floor(tEnd / dtb) * dtb;
    for (let tj = tTop + dtb; tj > now - life && tj >= t0 - dtb; tj -= dtb) {
      const ta = Math.max(tj - dtb, t0), tb2 = Math.min(tj, tEnd); if (tb2 <= ta) continue;
      const am = now - (ta + tb2) / 2, q = am / life; if (q >= 1) continue;
      const hb = hashI(Math.round(tj / dtb) * 2 + k, 4400), hb2 = hashI(Math.round(tj / dtb) * 2 + k, 4401);   // 每颗的大小、缝、亮度各自抖一点
      const gp = tj > tTop ? 0 : Math.min(.9, .75 * smooth(.35, .85, q) * (.6 + .8 * hb2));   // 缝占节距的比例（最新那一截不留缝）
      const z = depth(k, (ta + tb2) / 2), al = A * V.line * smooth(0, .18, am) ** 1.5 * fa(q) * (1 + .14 * z) * smooth(.2, .42, q) * (.75 + .5 * hb);   // 珠子在管淡掉的同时显出来
      if (al < .01) continue;
      const u0 = ta + (tb2 - ta) * gp / 2, u1 = tb2 - (tb2 - ta) * gp / 2;
      const X0 = headX(u0), Y0 = ptY(k, u0, now - u0), X1 = headX(u1), Y1 = ptY(k, u1, now - u1);
      ctx.beginPath(); ctx.moveTo(X0, Y0); ctx.lineTo(X1, Y1);
      ctx.globalAlpha = Math.min(1, al * 1.05); ctx.strokeStyle = `rgba(${bright > .01 ? lit('core', bright) : rgbMix(q)},1)`; ctx.lineWidth = prof(q, (tEnd - (ta + tb2) / 2) / life) * (1 + .1 * z) * (1 + .45 * bright) * (1 + .16 * N(3900 + k * 50, (ta + tb2) / 2 * 1.7)) * (.8 + .4 * hb2); ctx.stroke();
    }
  }
  // 5) 粒子
  //    弹幕匀速，就是每秒约 13 颗：每 0.125 秒一个出生事件、每次 1–3 颗扎堆；生在笔尖后面一小段的光面里、偏下半；
  //    基本留在原地、轻微漂；一下亮起、亮着、最后很快没
  const pp = .08;                                                             // 沿轨迹粒子生成周期（0.08s/次）
  for (let j = Math.max(0, Math.floor((now - 1.2 - t0) / pp)); j * pp + t0 <= Math.min(now, t1); j++) {
    const cnt = hash(id, 1700 + j * 7) < .55 ? 1 : hash(id, 1701 + j * 7) < .7 ? 2 : 3;
    for (let c = 0; c < cnt; c++) {
      const rc = q => hash(id, 1900 + j * 13 + c * 5 + q), tb = t0 + j * pp + rc(0) * pp, a = now - tb, pl = .55 + .45 * rc(1);
      if (a < 0 || a > pl || tb > t1 || rc(14) > V.parts) continue;
      const tp = Math.max(t0, tb - rc(2) * .14), m = -.45 + 1.9 * rc(3);
      const y0 = spine(tp) + off(0, tp) + (off(1, tp) - off(0, tp)) * m;
      const X = headX(tp) + fs * (rc(4) - .5) * .3 + fs * .25 * (rc(6) - .5) * a, Y = y0 + rc(7) ** .7 * fs * .4 - fs * .1 * a;
      const f = smooth(0, .04, a) * (1 - smooth(.72, 1, a / pl)), b = .5 + .5 * rc(9) ** .6, tw = .62 + .38 * N(1950 + j * 13 + c, a * (5 + 9 * rc(11)));   // 闪：每颗自己的节奏
      nPart(ctx, X, Y, fs * (.028 + .032 * rc(8) ** 1.5) * (.75 + .25 * b), A * f * b * tw, rc(10), rc(12), rc(13) * 1.57);   // 大小长尾分布；暗的也略小（第 20 版太小太暗，几乎看不见，改大）；种类、光芒角度
    }
  }
  // 6) 四叶印：随机时刻、随机位置、随机大小和寿命，生成后留在原地
  let tb = t0 + .1, k = 0;
  while (tb <= Math.min(now, t1)) {
    const rj = q => hash(id, 1500 + k * 11 + q), ml = .7 + .8 * rj(1), a = now - tb;
    if (a <= ml && rj(14) < V.marks) {
      const p = a / ml, big = rj(3) ** 1.8;                                       // 大小：多数小、少数大
      const Rm = fs * (.22 + .24 * big);
      if (rj(12) < .14) {                                                          // 心形叶印记（约 14% 概率）：停留在拱弧上方，叶尖朝前上方方（字往左走 → 朝左上），寿命短
        const lp = Math.min(1, a / (.55 + .3 * rj(1))), lR = fs * (.27 + .12 * rj(3));
        const X = headX(tb) + fs * (.35 + .7 * rj(4)), Y = spine(tb) + Math.min(off(0, tb), off(1, tb)) * .85 - lR * 1.1 - fs * .25 * lp;
        if (lp < 1) leafMark(ctx, X, Y, lR, -.49 + (rj(7) - .5) * .4, A, lp, Math.max(0, Math.sin(Math.PI * lp * 3)) ** 3, LX ? 0 : lumAt(X, Y));
        tb += .15 + .65 * hash(id, 1500 + k * 11) ** 1.5; k++; continue;
      }
      const X = headX(tb) + fs * (.5 + 1.3 * rj(4)), Y = spine(tb) - fs * .22 + fs * (rj(5) - .5) * 1.7 - fs * .25 * p * (.5 + rj(6));
      const rot = (rj(7) - .5) * Math.PI / 2 + (rj(8) - .5) * .8 * p;                   // 角度 ±45° 都有（原版有正的、斜二三十度的、斜 45° 的）
      const tw = Math.max(0, Math.sin(Math.PI * (p * (2 + 3 * rj(9)) + rj(10) * 2))) ** 3;                // 一闪一闪：次数随机
      const toDot = smooth(.3, .55, p), lum = LX ? 0 : lumAt(X, Y), st = rj(13);
      // 样式：
      //   亮描边 → 点线描边（原版最常见）｜亮描边 → 半调点阵｜描边加淡填色 → 点线描边｜一开始就是点线描边（小、远的）
      const first = st < .65 ? 'line' : st < .85 ? 'fill' : null, second = st >= .35 && st < .65 ? 'dot' : 'dotline';   // 35% 描边->点线 | 30% 描边->半调点阵 | 20% 淡填色->点线 | 15% 纯点线
      if (first) syMark(ctx, first, X, Y, Rm, rot, A * c01(p / .06) * (1 - toDot), Math.min(p, .5), tw, lum);
      if (!first) syMark(ctx, second, X, Y, Rm * .9, rot, A * (1 - smooth(.85, 1, p)), p * .8, tw, lum);
      else if (toDot > .01) syMark(ctx, second, X, Y, Rm * 1.05, rot, A * toDot * (1 - smooth(.85, 1, p)), Math.max(p, .3), 0, lum);
    }
    tb += .15 + .65 * hash(id, 1500 + k * 11) ** 1.5; k++;                                             // 下一个：间隔随机（多数短、偶尔长）
  }
  ctx.restore(); ctx.globalAlpha = 1;
};
FX_NAME.lingyun = '灵蕴拖尾';
/* 字的颜色：越靠结尾越偏浅草绿（最多七成五，前半句不变），像被拖尾的光染到。分 6 档，免得每帧生成新的字图 */
window.FXN_TINT = {
  lingyun(x, tk, fill) {
    if (typeof fill !== 'string' || !/^#[0-9a-f]{6}$/i.test(fill)) return fill;
    const f = Math.round(smooth(.4, 1, (tk.x + tk.w / 2) / x.m.w) * .75 * (x.ly ? x.ly.tint : 1) * 6) / 6; if (!f) return fill;   // 细档字只染一点
    const a = [1, 3, 5].map(i => parseInt(fill.slice(i, i + 2), 16)), b = [207, 245, 138];
    return '#' + a.map((v, i) => Math.round(v + (b[i] - v) * f).toString(16).padStart(2, '0')).join('');
  },
};

/* ==== 第一批：统一光学感重构的纳西妲元素（光尘、星尘、星光、落叶、流星、小烟花） ====
   统一规范与色彩体系：
   - 四角星：绿色细长十字光，竖的比横的长，中心亮、外面一圈柔光（光球_66.0s）
   - 菱形：竖长的光片，一侧亮一侧暗、边上一道浅色亮边（光球_66.0s、点描藤花_41.3s）
   - 四叶印：白色描边、LED 点阵（星星雨_67.0s）；光点：光斑小图（同灵蕴拖尾）
   共同做法（灵蕴拖尾这一轮定下的）：出片时画在光层上（按光合成）；从字身上长出来或包着字，大小按字号、不压过字；
   字出画面后已经出生的继续淡完（app.js 的 drawFlow 给有特效的弹幕多画 1.6 秒）；随机放在细节上。 */
// 这些特效出片时走光层（app.js 的 renderRaw 用它判断要不要出光层）
window.FXN_LIGHT = new Set(['lingyun', 'motes', 'stardust', 'sparkle', 'blossoms', 'shooting', 'burst', 'hearts', 'notes', 'bubbles', 'pixels', 'datarain', 'fireflies', 'popper',
  'hat', 'candle', 'gift',   // 生日主题中含发光元素的种类（气球、彩旗为实体绘制，不入光层）
  'beat', 'glitch', 'hop', 'hopchar', 'twinkle', 'glint']);   // 字的小动作里带光的（判定光、乱码显回来那一下、落地的光尘、亮一颗星、光扫过）
window.FXN_LIGHT_MO = new Set(['warp', 'comet', 'hit', 'decode', 'pixel', 'pop', 'hop']);   // 出入场里带光的
window.FXM = {};   // 一次性的（飞到中段时做一次）：app.js 的 drawBurstLike 先问这里
const N1 = (id, sd, t) => nNoise(id, sd, t);
const fxCtx = ctx => { const LX = window.FX_LIGHT_CTX; if (LX) { LX.setTransform(ctx.getTransform()); return LX; } return ctx; };
// 字全部退场的时刻、t 时刻字的左端、字在不在场（进场 0.4 秒亮起，退场前 0.35 秒开始淡）
const fxGone = x => x.v ? x.t + (x.X0 - (x.X1 || 0) + x.m.w) / x.v : x.t + x.S;
const fxHomeL = x => t => x.X0 - (t - x.t) * x.v;
const fxOn = (x, now) => { const g = fxGone(x); return smooth(x.t + .1, x.t + .5, now) * (1 - smooth(g - .35, g + .1, now)); };
// 字后面一条淡光带（灵蕴拖尾「包裹」的弱一档）：字像是浸在光里；k 控制左右两头的亮度
function fxAura(ctx, px, w, cy, fs, a, kL = .35, kR = .35) {
  if (a <= .01) return;
  const sc0 = Math.abs(ctx.getTransform().a) || 1, OFF = 8000, x0 = px - fs * .4, x1 = px + w + fs * .25, hh = fs * .8;
  const g = ctx.createLinearGradient(x0, 0, x1, 0); g.addColorStop(0, `rgba(60,195,45,${kL})`); g.addColorStop(.5, 'rgba(60,195,45,1)'); g.addColorStop(1, `rgba(60,195,45,${kR})`);
  ctx.save(); ctx.shadowColor = 'rgba(60,195,45,1)'; ctx.shadowBlur = fs * .55 * sc0; ctx.shadowOffsetX = OFF * sc0; ctx.globalAlpha = a; ctx.fillStyle = g;
  ctx.translate(-OFF, 0); ctx.beginPath(); ctx.roundRect(x0, cy - hh, x1 - x0, hh * 2, hh); ctx.fill(); ctx.restore();
}
/* ==== 高光核与十字星芒预设贴图（径向功率表预计算） ====
   将光斑与四角星按真实曝光分布预渲染为离屏纹理，通过 LUT 将高能密度映射为过曝白芯与草绿光晕 ——
   - 亮度从中心往外连续衰减、没有硬边；越亮的地方颜色越淡：中心浅黄绿近白 → 草绿 → 外面一圈很淡的暗绿光晕；
   - 四角星：中心一团亮，四道光芒边缘是虚的、越往尖越细越淡；外面还有一圈圆的淡光晕，半径和光芒差不多长。
   第一批原来的做法是「画一个形状再加一圈 shadowBlur」→ 放大看是一块平的绿色剪纸，光点只有一两个像素、没有光晕，像灰尘。
   新做法：先算亮度场 I(x,y)，再按同一条「亮度 → 颜色」曲线上色（LTONE），所有光都过这一条曲线 → 看起来是同一种光；
   画的时候相加（lighter），两团光叠在一起就更亮、更白（和真的光一样）。灵蕴拖尾（已验收）不动，还用它原来的光点。 */
const LTONE = [   // 亮度到色彩 LUT 映射表：高光顶部仍保留微量黄绿倾向，避免低亮粒子退化为灰点
  [[0, 30, 112, 12], [.18, 62, 172, 26], [.42, 108, 222, 48], [.7, 160, 246, 96], [1, 205, 255, 150], [1.6, 236, 255, 200], [2.4, 250, 255, 236]],   // 黄绿（多数）
  [[0, 22, 118, 18], [.18, 48, 176, 34], [.42, 88, 220, 60], [.7, 138, 244, 110], [1, 190, 255, 162], [1.6, 228, 255, 210], [2.4, 248, 255, 240]],    // 草绿
  [[0, 16, 112, 64], [.18, 40, 178, 100], [.42, 80, 222, 138], [.7, 136, 246, 178], [1, 190, 255, 212], [1.6, 228, 255, 236], [2.4, 246, 255, 250]],  // 薄荷绿
];
const ltone = (tb, I) => { let i = 1; while (i < tb.length - 1 && I > tb[i][0]) i++; const a = tb[i - 1], b = tb[i], f = c01((I - a[0]) / (b[0] - a[0])); return [a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, a[3] + (b[3] - a[3]) * f]; };
// 亮度场 → 小图（不预乘的 RGBA：颜色按亮度查曲线，透明度 = 亮度、封顶 1；亮度超过 1 的部分体现在颜色更白）
function mkLight(W, H, field, tb) {
  const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'), im = g.createImageData(W, H), d = im.data;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = (x + .5) / W * 2 - 1, v = (y + .5) / H * 2 - 1, I = field(u, v, x, y); if (I < .004) continue;
    const col = ltone(tb, I), o = (y * W + x) * 4; d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; d[o + 3] = Math.min(255, I * 255);
  }
  g.putImageData(im, 0, 0); return c;
}
const gsn = (x, s) => Math.exp(-((x / s) ** 2));
const edgeWin = r => 1 - smooth(.8, 1, r);
// 一道光芒（沿 s 方向、长 L）：越往尖越细越淡，横截面是高斯（边是虚的）
const lray = (s, t, L, A, w0, w1 = .012, e = 1.7) => { const q = Math.abs(s) / L; if (q >= 1) return 0; const k = 1 - q; return A * k ** e * gsn(t, w0 * k ** 1.1 + w1); };
// 各种光的亮度场（u、v 在 -1..1）
const LF = (() => {
  const rad = f => (u, v) => { const r = Math.hypot(u, v); return f(r) * edgeWin(r); };
  return {
    pin: rad(r => 1.8 * gsn(r, .045) + .6 * gsn(r, .11) + .24 * gsn(r, .26) + .08 * gsn(r, .55)),      // 针尖：很小很亮的芯 + 三层越来越大越淡的光晕
    glow: rad(r => 1.15 * gsn(r, .1) + .45 * gsn(r, .22) + .16 * gsn(r, .5)),                            // 柔光点：芯大一些、软一些
    bokeh: rad(r => .26 * (1 - smooth(.7, .9, r)) + .09 * gsn(r - .8, .07) + .05 * gsn(r, .5)),          // 大光斑：没对上焦的一片，边上略亮
    halo: rad(r => .5 * gsn(r, .38) + .13 * gsn(r, .7)),                                                 // 光晕：只有暗绿那一段，垫在四叶印、亮光点下面
    star: (u, v) => { const r = Math.hypot(u, v); return (1.4 * gsn(r, .06) + .55 * gsn(Math.abs(u) + Math.abs(v), .17) + .3 * gsn(r, .2) + .12 * gsn(r, .55) + lray(v, u, .98, 1.05, .1) + lray(u, v, .8, .92, .095)) * edgeWin(r * .92); },   // 中心隆起的高能菱形光核
    tail: (u, v) => { const q = (u + 1) / 2, f = (1 - q) ** 1.8 * smooth(0, .07, q), w = .42 * (1 - q) ** .6 + .1; return f * (1.15 * gsn(v, w * .4) + .3 * gsn(v, w)) * (1 - smooth(.85, 1, Math.abs(v))); },   // 一道光：左端最亮最粗，往右越来越细越淡（流星、速度线、彗尾）
    plume: (u, v) => { const q = (u + 1) / 2, f = (1 - q) ** 1.3 * smooth(0, .2, q), w = .5 * (1 - q) ** .5 + .16; return f * (.75 * gsn(v, w * .55) + .35 * gsn(v, w)) * (1 - smooth(.85, 1, Math.abs(v))); },   // 宽而软的一片光（彗尾的身子）：起头也是渐亮的
    spike: (u, v) => { const r = Math.hypot(u, v); return (1.4 * gsn(r, .05) + .3 * gsn(r, .14) + .06 * gsn(r, .5) + lray(v, u, .98, .55, .028, .006, 2.4) + lray(u, v, .78, .45, .026, .006, 2.4)) * edgeWin(r); },
  };
})();
// 小图按「亮度档」分别算：同一颗光暗的时候是绿的、亮的时候才发白（不能先算好白芯再整体调淡，那样暗的光点是灰的）
const LGAIN = [.22, .4, .62, .85, 1.15, 1.55];
const LSC = new Map();
const LSZ = {star: [192, 192], tail: [256, 48], plume: [256, 64]};
const SHF = {};   // 形状光（爱心、音符、方块、蝶翅、字符）：先画遮罩，再加两层模糊当光晕，得到亮度场（见第三批）
const lsGet = (kind, hi, li) => { const key = kind + hi + '_' + li; let c = LSC.get(key); if (!c) { const G = LGAIN[li], sf = SHF[kind];
  if (sf) c = mkLight(sf.W, sf.H, (u, v, x, y) => sf.I[y * sf.W + x] * G, LTONE[hi]);
  else { const f = LF[kind], [W, H] = LSZ[kind] || [128, 128]; c = mkLight(W, H, (u, v) => f(u, v) * G, LTONE[hi]); }
  LSC.set(key, c); } return c; };
const lhue = h => h >= 3 ? Math.floor(h) : h < .6 ? 0 : h < .85 ? 1 : 2;   // 3 以上直接是 LTONE 的序号（粉 3、金 4、青 5）
// 画一团光（相加）：a 是这团光的亮度（可以超过 1），按它挑亮度档，剩下的用透明度补
function lImg(ctx, kind, hi, X, Y, R, a, rot = 0) {
  if (a <= .006 || R <= .3) return;
  let li = LGAIN.findIndex(G => G >= a); if (li < 0) li = LGAIN.length - 1;
  const im = lsGet(kind, hi, li), op = ctx.globalCompositeOperation; ctx.globalCompositeOperation = 'lighter'; ctx.imageSmoothingQuality = 'high';
  if (rot) { ctx.save(); ctx.translate(X, Y); ctx.rotate(rot); }
  for (let left = a / LGAIN[li]; left > .006; left -= 1) { ctx.globalAlpha = Math.min(1, left); if (rot) ctx.drawImage(im, -R, -R, R * 2, R * 2); else ctx.drawImage(im, X - R, Y - R, R * 2, R * 2); }
  if (rot) ctx.restore();
  ctx.globalCompositeOperation = op;
}
// 一颗光点：r ≈ 亮芯半径（像素）；k 种类（<.5 针尖｜<.78 柔光｜<.9 带细光芒｜其余 大光斑）；h 颜色；gl 一下子闪亮的程度（加一道细光芒）
function fxPt(ctx, X, Y, r, a, h = 0, k = 0, rot = 0, gl = 0) {
  if (a <= .006 || r <= .1) return;
  const hi = lhue(h);
  if (k >= .9) lImg(ctx, 'bokeh', hi, X, Y, r * 6, a * .75);
  else if (k >= .78) lImg(ctx, 'spike', hi, X, Y, r * 17, a, rot);
  else if (k >= .5) lImg(ctx, 'glow', hi, X, Y, r / .085, a);
  else lImg(ctx, 'pin', hi, X, Y, r / .05, a);
  if (gl > .05 && k < .9) lImg(ctx, 'spike', hi, X, Y, r * 20 * (.6 + .4 * Math.min(1, gl)), a * Math.min(1, gl) * .8, rot);
}
const fxHalo = (ctx, X, Y, R, a, h = 0) => lImg(ctx, 'halo', lhue(h), X, Y, R, a);
// 四角星绘制：D 为竖向光芒长度；alpha 允许高于 1 以模拟瞬间曝光冲顶泛白
const fxStar = (ctx, X, Y, D, a, rot = 0, h = 0) => { if (D > .5) lImg(ctx, 'star', lhue(h), X, Y, D, a, rot); };
// 一道光：从 (X,Y) 往 ang 方向伸出 L 长，H 是半高（看得见的芯约 H 的五分之一）；起点最亮
function fxTail(ctx, X, Y, ang, L, H, a, h = 0, kind = 'tail') {
  if (a <= .006 || L <= .5 || H <= .1) return;
  let li = LGAIN.findIndex(G => G >= a); if (li < 0) li = LGAIN.length - 1;
  const im = lsGet(kind, lhue(h), li), op = ctx.globalCompositeOperation; ctx.globalCompositeOperation = 'lighter'; ctx.imageSmoothingQuality = 'high';
  ctx.save(); ctx.translate(X, Y); ctx.rotate(ang);
  for (let left = a / LGAIN[li]; left > .006; left -= 1) { ctx.globalAlpha = Math.min(1, left); ctx.drawImage(im, 0, -H, L, H * 2); }
  ctx.restore(); ctx.globalCompositeOperation = op;
}
// 四叶印按光的亮度上色：描线 / 淡填色各按亮度档备一张（暗时是绿的、亮时才发白；之前浅色描线调淡了是土黄色），点阵的每颗点按自己的亮度上色；底下垫光晕
const SYT = new Map();
function syToneSpr(kind, li) {
  const key = kind + li; let o = SYT.get(key); if (o) return o;
  const G = LGAIN[li], core = ltone(LTONE[0], G * 1.2).map(Math.round).join(','), glow = ltone(LTONE[0], G * .5).map(Math.round).join(',');
  const N = 160, pad = 18, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d');
  g.translate(pad, pad); g.scale((N - pad * 2) / (SY_C * 2), (N - pad * 2) / (SY_C * 2)); g.lineJoin = 'round';
  if (kind === 'fill') { g.fillStyle = `rgba(${glow},.32)`; g.fill(SY.solid); }
  g.shadowColor = `rgba(${glow},1)`; g.shadowBlur = 16; g.strokeStyle = `rgba(${core},1)`; g.lineWidth = kind === 'fill' ? 7 : 9; g.stroke(SY.solid); g.shadowBlur = 0; g.stroke(SY.solid);
  o = {c, k: (N / 2) / ((N - pad * 2) / 2)}; SYT.set(key, o); return o;
}
function syMarkTone(ctx, kind, X, Y, R, rot, a, p, tw) {
  const c = Math.cos(rot), s = Math.sin(rot), onA = smooth(0, .3, p) * (1 - smooth(.6, .95, p));
  const dotted = kind === 'dot' || kind === 'dotline';
  fxHalo(ctx, X, Y, R * 2.2, a * (dotted ? .55 * onA : .42) * (.85 + .3 * tw));
  const op = ctx.globalCompositeOperation; ctx.globalCompositeOperation = 'lighter';
  if (dotted) {
    const D = kind === 'dot' ? SY.dots(Math.max(11, Math.min(23, Math.round(2 * R / 4.2)))) : SY.led(Math.max(9, Math.round(2 * R / Math.max(3.4, R * .17))));
    const dr0 = kind === 'dot' ? 0 : Math.max(.55, R * D.cell * .25);
    for (const d of D.list) {
      const tin = c01((p * 3.6 - d.ang * .7) / .3), tout = 1 - c01((p - .6 - .3 * d.h) / .12), k = eOut3(tin) * tout; if (k <= .02) continue;
      const fl = 1 + tw * .4 * Math.sin(p * 40 + d.h * 30), x = X + R * (d.u * c - d.v * s), y = Y + R * (d.u * s + d.v * c);
      const I = a * k * (.8 + .4 * d.h) * (kind === 'dot' ? .8 : 1.15), rr = kind === 'dot' ? R * D.cell * .5 * d.w * k * fl : dr0 * (.65 + .35 * k) * fl;
      ctx.globalAlpha = Math.min(1, I); ctx.fillStyle = `rgb(${ltone(LTONE[0], Math.max(.5, I * 1.15)).map(Math.round).join(',')})`; ctx.beginPath(); ctx.arc(x, y, Math.max(.35, rr), 0, 7); ctx.fill();
    }
  } else {
    const sc = p < .18 ? easeBack(p / .18) : 1 - .25 * smooth(.6, 1, p), A2 = a * (.75 + .35 * tw);
    let li = LGAIN.findIndex(G => G >= A2); if (li < 0) li = LGAIN.length - 1;
    const sp = syToneSpr(kind === 'fill' ? 'fill' : 'line', li), hw = R * sp.k * sc;
    ctx.save(); ctx.translate(X, Y); ctx.rotate(rot); ctx.globalAlpha = Math.min(1, A2 / LGAIN[li]); ctx.drawImage(sp.c, -hw, -hw, hw * 2, hw * 2); ctx.restore();
  }
  ctx.globalCompositeOperation = op;
}
// 闪烁：大部分时间在 .68–1 之间慢慢起伏，偶尔一下子闪亮（返回 [亮度系数, 闪亮程度]）
const fxTw = (id, sd, t, rate) => { const g = Math.max(0, N1(id, sd + 333, t * rate * .6)) ** 4 * 2.2; return [.68 + .32 * N1(id, sd, t * rate) + .5 * g, g]; };
// 菱形晶片光斑：竖向修长实芯结构，左侧受光面亮、右侧略暗，边缘叠加细高光与外层柔和光晕
const DIAM = (() => {
  const Wd = 72, Hd = 144, c = document.createElement('canvas'); c.width = Wd; c.height = Hd; const g = c.getContext('2d'); g.translate(Wd / 2, Hd / 2);
  const w = Wd * .24, h = Hd * .4; g.shadowColor = 'rgba(110,225,40,1)'; g.shadowBlur = 10;
  const lg = g.createLinearGradient(-w, 0, w, 0); lg.addColorStop(0, 'rgba(190,255,130,.95)'); lg.addColorStop(.5, 'rgba(128,236,66,.9)'); lg.addColorStop(1, 'rgba(70,176,34,.82)');
  g.fillStyle = lg; g.beginPath(); g.moveTo(0, -h); g.lineTo(w, 0); g.lineTo(0, h); g.lineTo(-w, 0); g.closePath(); g.fill();
  g.shadowBlur = 0; g.strokeStyle = 'rgba(240,255,215,.85)'; g.lineWidth = 1.6; g.stroke();
  return c;
})();
const fxDiam = (ctx, X, Y, H, a, rot = 0) => { if (a <= .01 || H <= .5) return; fxHalo(ctx, X, Y, H * 1.3, a * .45);
  const op = ctx.globalCompositeOperation; ctx.globalCompositeOperation = 'lighter'; ctx.imageSmoothingQuality = 'high'; ctx.globalAlpha = Math.min(1, a);
  ctx.save(); ctx.translate(X, Y); ctx.rotate(rot); ctx.drawImage(DIAM, -H / 2, -H, H, H * 2); ctx.restore(); ctx.globalCompositeOperation = op; };

/* 光尘：光点从字身上冒出来，慢慢往上飘、左右轻摆，比字走得慢，于是一路洒在字后面；字后面一条很淡的光带。
   光感：多数是很小的针尖亮点，少数柔光点、带细光芒的、没对上焦的大光斑；各自闪烁，偶尔一下子闪亮 */
FXN.motes = function (ctx, x, now, sk, px, y, front) {
  if (front) return; ctx = fxCtx(ctx);
  const fs = x.m.fs, id = x.r.id, w = x.m.w, cy = y - fs * .36, A = E.look.opacity * .92, on = fxOn(x, now), homeL = fxHomeL(x), tG = fxGone(x);
  ctx.save();
  fxAura(ctx, px, w, cy, fs, A * on * .24);
  const pe = .03, tA = x.t + .15;
  for (let j = Math.max(0, Math.floor((now - 2.2 - tA) / pe)); tA + j * pe <= Math.min(now, tG); j++) {
    const rc = q => hash(id, 6000 + j * 17 + q), tb = tA + j * pe + rc(0) * pe, a = now - tb, k = rc(11), big = k >= .9, pl = (.9 + 1 * rc(1)) * (big ? 1.2 : 1);
    if (a < 0 || a > pl) continue;
    const x0 = homeL(tb) + rc(2) * w, y0 = cy + (rc(3) - .5) * fs * .7, rise = fs * (.4 + .55 * rc(6)) * (big ? .6 : 1);
    const X = x0 - x.v * .1 * a + Math.sin(a * (1.4 + 1.4 * rc(4)) + rc(5) * 6) * fs * .14, Y = y0 - rise * a;
    const f = smooth(0, .14, a) * (1 - smooth(.5, 1, a / pl)), b = .45 + .55 * rc(7) ** .7, [tw, gl] = fxTw(id, 6100 + j, a, 2.5 + 5 * rc(8));
    fxPt(ctx, X, Y, fs * (.028 + .034 * rc(9) ** 2) * (.8 + .2 * b) * (big ? 1.6 : 1), A * f * b * tw * (big ? .7 : 1), rc(10), k, rc(12) * 1.57, gl * (rc(13) < .5 ? 1 : 0));
  }
  ctx.restore(); ctx.globalAlpha = 1;
};
/* 星尘：从字尾那一截不停洒出光点，留在画面上（固定位置）慢慢往下沉、淡掉，成一道星尘尾巴；偶尔一颗四角星、一片小菱形 */
FXN.stardust = function (ctx, x, now, sk, px, y, front) {
  if (front) return; ctx = fxCtx(ctx);
  const fs = x.m.fs, id = x.r.id, w = x.m.w, cy = y - fs * .36, A = E.look.opacity * .92, on = fxOn(x, now), homeL = fxHomeL(x), tG = fxGone(x);
  ctx.save();
  fxAura(ctx, px, w, cy, fs, A * on * .3, .1, 1);
  const pe = .022, tA = x.t + .15;
  for (let j = Math.max(0, Math.floor((now - 1.9 - tA) / pe)); tA + j * pe <= Math.min(now, tG); j++) {
    const rc = q => hash(id, 7000 + j * 17 + q), tb = tA + j * pe + rc(0) * pe, a = now - tb, pl = .6 + .9 * rc(1) ** 1.3;
    if (a < 0 || a > pl) continue;
    const u = 1 - .45 * rc(2) ** 1.6, x0 = homeL(tb) + u * w + fs * .15, y0 = cy + (rc(3) - .5) * fs * .9;
    const X = x0 + fs * (rc(4) - .3) * .5 * a, Y = y0 + fs * (.1 + .25 * rc(5)) * a, p = a / pl;
    const f = smooth(0, .05, a) * (1 - smooth(.45, 1, p)), b = .45 + .55 * rc(6) ** .6, [tw, gl] = fxTw(id, 7100 + j, a, 3 + 6 * rc(7)), kind = rc(8);
    if (kind < .07) fxStar(ctx, X, Y, fs * (.34 + .26 * rc(9)) * (1 - .45 * p), A * f * tw * 1.15, (rc(10) - .5) * .3, rc(10));
    else if (kind < .11) fxDiam(ctx, X, Y, fs * (.2 + .12 * rc(9)), A * f * .8, (rc(10) - .5) * .5);
    else fxPt(ctx, X, Y, fs * (.026 + .034 * rc(9) ** 2) * (.8 + .2 * b) * (1 - .3 * p), A * f * b * tw, rc(10), rc(11), rc(12) * 1.57, gl * (rc(13) < .4 ? 1 : 0));
  }
  ctx.restore(); ctx.globalAlpha = 1;
};
/* 星光：字的上下、两头不时亮起一颗四角星（弹出、曝光冲一下 → 停一下、慢慢转 → 缩回去），跟着字走；偶尔换成一个小四叶印；星旁边带几颗小光点 */
FXN.sparkle = function (ctx, x, now, sk, px, y, front) {
  if (!front) return; ctx = fxCtx(ctx);
  const fs = x.m.fs, id = x.r.id, w = x.m.w, cy = y - fs * .36, A = E.look.opacity * .92, tG = fxGone(x);
  ctx.save();
  const pe = .19, tA = x.t + .35;
  for (let j = Math.max(0, Math.floor((now - 1.2 - tA) / pe)); tA + j * pe <= Math.min(now, tG - .2); j++) {
    const rc = q => hash(id, 8000 + j * 17 + q), tb = tA + j * pe + rc(0) * pe * .8, a = now - tb, pl = .6 + .4 * rc(1);
    if (a < 0 || a > pl) continue;
    const p = a / pl, side = rc(2) < .5 ? -1 : 1, end = rc(3) < .18;   // 大多在字的上下，少数在两头
    const X = end ? (rc(4) < .5 ? px - fs * .5 : px + w + fs * .45) : px + (.05 + .9 * rc(4)) * w, Y = end ? cy + (rc(5) - .5) * fs * .6 : cy + side * fs * (.62 + .3 * rc(5));
    const sc = p < .2 ? easeBack(p / .2, 1.6) : 1 - .6 * smooth(.5, 1, p), al = A * c01(p / .05) * (1 - smooth(.75, 1, p));
    const flash = 1 + .6 * Math.exp(-(((p - .15) / .09) ** 2));          // 弹出那一下曝光冲高、颜色发白
    if (rc(6) < .16) { const R = fs * (.3 + .18 * rc(8)); syMark(ctx, rc(7) < .5 ? 'dotline' : 'line', X, Y, R, (rc(9) - .5) * 1.4, A * (1 - smooth(.85, 1, p)), p, 0, 0, true); }
    else { const D = fs * (.52 + .5 * rc(8) ** 1.4) * sc, rot = (rc(13) - .5) * .2 + (rc(14) < .5 ? -1 : 1) * .35 * smooth(.15, 1, p);
      fxStar(ctx, X, Y, D, al * flash * (.92 + .08 * Math.sin(a * 21 + j)), rot, rc(15) * .9); }
    for (let k = 0; k < 3; k++) { const rk = q => hash(id, 8500 + j * 13 + k * 4 + q), q = c01((a - .05 * k) / pl);   // 旁边的小光点，往上飘一点
      fxPt(ctx, X + (rk(0) - .5) * fs * 1.0, Y + (rk(1) - .5) * fs * .6 - fs * .25 * q, fs * (.02 + .022 * rk(2)), A * smooth(0, .1, q) * (1 - smooth(.45, 1, q)) * .9, rk(3), rk(2) * .85); }
  }
  ctx.restore(); ctx.globalAlpha = 1;
};
/* 小花 → 四叶印：不时从字身上掉下一朵四叶印（描边 / 淡填色 / 点阵描边），边转边往下飘、左右摆，比字走得慢；
   大小拉开（小的多），大的变老时化成点阵再淡掉（同拖尾里的四叶印）；每朵底下垫一团光晕，像是它自己在发光 */
FXN.blossoms = function (ctx, x, now, sk, px, y, front) {
  if (!front) return; ctx = fxCtx(ctx);
  const fs = x.m.fs, id = x.r.id, w = x.m.w, cy = y - fs * .36, A = E.look.opacity * .92, homeL = fxHomeL(x), tG = fxGone(x);
  ctx.save();
  const pe = .26, tA = x.t + .3;
  for (let j = Math.max(0, Math.floor((now - 2.6 - tA) / pe)); tA + j * pe <= Math.min(now, tG - .1); j++) {
    const rc = q => hash(id, 9500 + j * 17 + q), tb = tA + j * pe + rc(0) * pe, a = now - tb, pl = 1.4 + .9 * rc(1);
    if (a < 0 || a > pl || rc(2) < .15) continue;                    // 偶尔空一拍
    const p = a / pl, small = rc(3) < .55, R = fs * (small ? .16 + .1 * rc(4) : .3 + .24 * rc(4) ** 1.4);
    const x0 = homeL(tb) + (.1 + .8 * rc(5)) * w, y0 = cy + fs * .15;
    const X = x0 - x.v * .08 * a + Math.sin(a * (1.8 + rc(6)) + rc(7) * 6) * fs * .3, Y = y0 + fs * (.35 + .3 * rc(8)) * a + fs * .12 * a * a;
    const rot = rc(9) * 6.28 + (rc(10) - .5) * 2.4 * a, tw = Math.max(0, Math.sin(Math.PI * (p * (2 + 2 * rc(11)) + rc(12) * 2))) ** 3;
    const fin = c01(p / .06), fout = 1 - smooth(.7, 1, p);
    if (small) syMark(ctx, rc(13) < .6 ? 'line' : 'fill', X, Y, R, rot, A * fin * fout, p, tw, 0, true);
    else { const toDot = smooth(.45, .7, p), second = rc(13) < .5 ? 'dotline' : 'dot';
      syMark(ctx, rc(14) < .7 ? 'line' : 'fill', X, Y, R, rot, A * fin * (1 - toDot), Math.min(p, .5), tw, 0, true);
      if (toDot > .01) syMark(ctx, second, X, Y, R * 1.05, rot, A * toDot * (1 - smooth(.88, 1, p)), Math.max(p, .3), 0, 0, true); }
  }
  ctx.restore(); ctx.globalAlpha = 1;
};

/* ==== 第二批：瞬间触发视效与公共颗粒工具集 ====
   收敛保留自然物理运动感与光感表现力突出的元素。 */
// 一次性效果每次各自随机：同一条弹幕放两三次，样子不一样（ev.n 是第几次，见 app.js microEvents）
const evSeed = (x, ev) => x.r.id + '·' + (ev.n || 0);
const mixHex = (a, b, f) => '#' + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - f) + parseInt(b.slice(i, i + 2), 16) * f).toString(16).padStart(2, '0')).join('');
// 生日会的颜色（妲站色板：奶白、浅绿多，主绿只点一点；生日的粉、金）
const BD = {cream: '#FFF4D8', gold: '#FFD45C', pink: '#FFB4C8', rose: '#FF8FAE', leaf: '#C6E48C', green: '#8CBF1E', mint: '#9EE3C8'};
const BD_PAPER = [BD.gold, BD.pink, BD.cream, BD.leaf, BD.mint, BD.rose, BD.gold, BD.pink];
const BD_DEEP = {[BD.cream]: '#D9B97A', [BD.gold]: '#E09A1E', [BD.pink]: '#E0608A', [BD.rose]: '#C83C6A', [BD.leaf]: '#7FAE3A', [BD.mint]: '#3FA884', [BD.green]: '#5E8A12'};   // 每种颜色自己的暗面（气球、礼物的明暗）   // 纸片：金、粉多一点
// 一片纸（画在弹幕层，实的）：sh 定形状（长方 / 小方 / 细条 / 圆片）；flip 翻转（正反两面深浅不同）；一圈很细的暗边，亮底上也看得出
function paperPiece(ctx, X, Y, rot, flip, sh, col, fs, al, s = 1) {
  if (al <= .01) return;
  const c = flip < 0 ? mixHex(col, '#3A4A10', .22) : col, sy = Math.max(.07, Math.abs(flip));
  let pw, ph;
  if (sh < .52) { pw = fs * .24 * s; ph = pw * .52; } else if (sh < .72) { pw = ph = fs * .16 * s; } else if (sh < .88) { pw = fs * .4 * s; ph = fs * .065 * s; } else { pw = ph = fs * .15 * s; }
  ctx.save(); ctx.globalAlpha = al; ctx.translate(X, Y); ctx.rotate(rot); ctx.scale(1, sy);
  const ey = 1.1 / sy;                                                // 压扁以后暗边还是约一像素
  ctx.fillStyle = 'rgba(14,18,6,.38)';
  if (sh >= .88) { ctx.beginPath(); ctx.ellipse(0, 0, pw / 2 + 1.1, ph / 2 + ey, 0, 0, 7); ctx.fill(); ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(0, 0, pw / 2, ph / 2, 0, 0, 7); ctx.fill(); }
  else { ctx.fillRect(-pw / 2 - 1.1, -ph / 2 - ey, pw + 2.2, ph + ey * 2); ctx.fillStyle = c; ctx.fillRect(-pw / 2, -ph / 2, pw, ph); }
  ctx.restore();
}
/* 流星（一次性突发特效）：多点错峰触发，随机生成划落角度与光斑大小，
   每条两三颗（app.js microEvents），每颗的位置、方向、角度、长短、快慢、颜色、亮度都各自随机：
   多数在字的上方、少数在下方；七成往左下划、三成往右下；亮头 + 细光尾 + 外面一层淡的宽光，头一路微微闪（像在燃烧）；
   起点先闪一颗小四角星；约四成快消失时爆亮一下；一路掉下小光点，留在原地慢慢沉、闪着淡掉 */
FXM.shooting = function (ctx, x, ev, now, sk) {
  const fs = x.m.fs, sd = evSeed(x, ev), u = now - ev.t0, A = E.look.opacity * .92, cy = x.y - fs * .36;
  const R = q => hash(sd, 14600 + q), T = .5 + .45 * R(0);
  if (u < 0 || u > T + 1.3) return;
  ctx = fxCtx(ctx);
  const dir = R(1) < .7 ? -1 : 1, ang = .2 + .45 * R(2), ux = dir * Math.cos(ang), uy = Math.sin(ang), Lm = fs * (4 + 4 * R(3));
  const sc = .75 + .5 * R(5), hue = R(6) < .62 ? .3 : R(6) < .86 ? .95 : 4;
  const above = R(7) < .74, ax = fxHomeL(x)(ev.t0) + x.m.w * (.1 + .8 * R(8)), ay = above ? cy - fs * (1.35 + 1.5 * R(9)) : cy + fs * (1.25 + .9 * R(9));
  const sx = ax - ux * Lm / 2, sy = ay - uy * Lm / 2, E2 = q => q * (1.15 - .15 * q);   // 几乎匀速，末尾略慢
  const P = q => [sx + ux * Lm * E2(q), sy + uy * Lm * E2(q)], tAng = Math.atan2(-uy, -ux);    // 光尾朝来的方向
  ctx.save();
  const st = Math.exp(-(((u - .05) / .07) ** 2)); if (st > .02) fxStar(ctx, sx, sy, fs * .5 * sc * (.6 + .4 * st), A * st * 1.1, (R(10) - .5) * .3, hue);
  if (u < T) {
    const q = u / T, [hx, hy] = P(q), b = smooth(0, .1, q) * (1 - smooth(.78, 1, q)) * (.82 + .22 * N1(sd, 14650, u * 14));
    const tl = fs * (2 + 1.8 * R(11)) * sc * Math.min(1, q / .22);
    fxTail(ctx, hx, hy, tAng, tl * .6, fs * .3 * sc, A * b * .38, hue);
    fxTail(ctx, hx, hy, tAng, tl, fs * .09 * sc, A * b * 1.15, hue);
    fxHalo(ctx, hx, hy, fs * .5 * sc, A * b * .45, hue); fxPt(ctx, hx, hy, fs * .055 * sc, A * b * 1.4, hue, .6);
  }
  if (R(12) < .42) { const f = Math.exp(-(((u - T * .88) / .06) ** 2)); if (f > .02) { const [fx2, fy2] = P(.88); fxStar(ctx, fx2, fy2, fs * .75 * sc, A * f * 1.3, (R(13) - .5) * .4, hue); fxHalo(ctx, fx2, fy2, fs * .7 * sc, A * f * .4, hue); } }
  for (let j = 0; j * .02 < Math.min(u, T * .92); j++) {
    const rc = q => hash(sd, 14700 + j * 7 + q), tb = j * .02, a = u - tb, pl = .35 + .65 * rc(0); if (a > pl) continue;
    const [X0, Y0] = P(tb / T), [tw, gl] = fxTw(sd, 14900 + j, a, 4 + 5 * rc(1));
    fxPt(ctx, X0 + (rc(2) - .5) * fs * .2, Y0 + (rc(3) - .5) * fs * .2 + fs * .28 * a, fs * (.016 + .02 * rc(4)) * sc, A * (1 - a / pl) ** 1.3 * tw * .85, rc(5) < .7 ? hue : .3, rc(6) * .88, rc(7), gl * (rc(8) < .3 ? 1 : 0));
  }
  ctx.restore(); ctx.globalAlpha = 1;
};
/* 小烟花（一次性突发特效）：支持单条多次触发（见 microEvents），火花数、配色、半径及四叶印比例均独立随机。
   一个字上一下子亮开 → 点阵四叶印往外胀开、散成点淡掉 → 火花带短光尾飞出，受阻力和重力；约三成火花最后「噼」地裂成四颗更小的星 */
FXM.burst = function (ctx, x, ev, now, sk) {
  const fs = x.m.fs, sd = evSeed(x, ev), u = now - ev.t0, A = E.look.opacity * .92, cy = x.y - fs * .36; if (u < 0 || u > 1.6) return;
  ctx = fxCtx(ctx);
  const R = q => hash(sd, 2400 + q), sc = .8 + .45 * R(0), pal = R(1) < .45 ? [.3, .3, .95, 4] : R(1) < .75 ? [4, 4, .3, 3] : [.95, 3, 4, .3];
  const tk = x.m.toks.find(t => t.i === ev.j) || x.m.toks[0], ox = fxHomeL(x)(ev.t0) + tk.x + tk.w / 2, oy = cy - fs * .1 * R(2);
  ctx.save();
  const fl = Math.exp(-(((u - .04) / .1) ** 2));
  fxHalo(ctx, ox, oy, fs * 1.5 * sc, A * .42 * fl, pal[0]); fxPt(ctx, ox, oy, fs * .12 * sc, A * 1.6 * fl, pal[0], .6);
  if (R(3) < .7 && u < .95) syMark(ctx, R(4) < .7 ? 'dotline' : 'line', ox, oy, fs * (.4 + .6 * eOut3(Math.min(1, u / .5))) * sc, R(5) * 1.2 - .6, A * (1 - smooth(.5, .95, u)), .47 + .45 * u / .95, 0, 0, true);
  const n = 11 + Math.floor(R(6) * 7), k = 3.4, g = fs * 3.4;
  for (let i = 0; i < n; i++) {
    const Rr = j => hash(sd, 2500 + i * 7 + j), ang = i / n * Math.PI * 2 + (Rr(1) - .5) * .5, sp = fs * (5.2 + 3.8 * Rr(2)) * sc, lf = .75 + .5 * Rr(3), cr = Rr(7) < .3, h = pal[Math.floor(Rr(4) * pal.length)];
    const P = t => { const [ax, ay] = proj(Math.cos(ang) * sp, Math.sin(ang) * sp, k, g, t); return [ox + ax, oy + ay]; };
    if (u <= lf) {
      const [X, Y] = P(u), ek = Math.exp(-k * u), vx = Math.cos(ang) * sp * ek, vy = Math.sin(ang) * sp * ek + g / k * (1 - ek);
      const q = u / lf, [tw, gl] = fxTw(sd, 2600 + i, u, 9), b = A * smooth(0, .03, u) * (1 - smooth(cr ? .82 : .55, 1, q)) * (q > .5 ? tw : 1);
      fxTail(ctx, X, Y, Math.atan2(-vy, -vx), Math.min(fs * 1.3, Math.hypot(vx, vy) * .1), fs * .075, b * 1.05, h);
      fxPt(ctx, X, Y, fs * (.028 + .016 * Rr(5)), b * 1.25, h, .3, Rr(6), q > .5 ? gl : 0);
    } else if (cr && u < lf + .22) {                                    // 噼：裂成四颗小星
      const v2 = u - lf, [X, Y] = P(lf), e = eOut3(Math.min(1, v2 / .16));
      for (let m = 0; m < 4; m++) { const a2 = m * Math.PI / 2 + Rr(8) * 1.57; fxPt(ctx, X + Math.cos(a2) * fs * .32 * e, Y + Math.sin(a2) * fs * .32 * e + fs * .2 * v2, fs * .016, A * (1 - v2 / .22) * 1.1, h, .2); }
    }
  }
  ctx.restore(); ctx.globalAlpha = 1;
};

/* ==== 第三批：曲目与场景氛围特效（爱心、音符、气泡、方块碎屑、数据雨、萤火、礼花） ====
   形状不变，按光来画：同一条「亮度 → 颜色」曲线，只是换了颜色（爱心粉、音符金、数据雨青，其余还是纳西妲的绿）；出片走光层。
   形状光的做法：在小画布上画白色遮罩（描边实、填色淡），再叠两层模糊当光晕，得到亮度场，按亮度档上色（同 lsGet）。 */
LTONE.push(
  [[0, 120, 16, 58], [.18, 188, 38, 98], [.42, 238, 88, 146], [.7, 255, 148, 188], [1, 255, 202, 222], [1.6, 255, 234, 242], [2.4, 255, 250, 252]],   // 3 粉（爱心）
  [[0, 118, 66, 8], [.18, 186, 116, 18], [.42, 236, 176, 48], [.7, 255, 212, 108], [1, 255, 236, 172], [1.6, 255, 247, 218], [2.4, 255, 253, 242]],    // 4 金（音符、礼花）
  [[0, 8, 96, 88], [.18, 26, 166, 146], [.42, 66, 218, 188], [.7, 136, 244, 218], [1, 198, 255, 238], [1.6, 234, 255, 250], [2.4, 250, 255, 255]],     // 5 青（数据雨、气泡）
);
const SHU = .3;   // 形状小图里 1 个单位 = 画布边长的 0.3（形状画在 ±1 单位内，四周留光晕的地方）；画的时候 R = 想要的单位长度 / 0.6
function shapeField(kind, draw, N = 128, glows = [[.035, 1.5], [.11, .8]]) {
  if (SHF[kind]) return;
  const c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d'); g.translate(N / 2, N / 2); g.scale(N * SHU, N * SHU); g.fillStyle = g.strokeStyle = '#fff'; draw(g);
  const I = new Float32Array(N * N), d0 = g.getImageData(0, 0, N, N).data; for (let i = 0; i < N * N; i++) I[i] = d0[i * 4 + 3] / 255;
  for (const [r, k] of glows) { const c2 = document.createElement('canvas'); c2.width = c2.height = N; const g2 = c2.getContext('2d'); g2.filter = `blur(${(r * N).toFixed(1)}px)`; g2.drawImage(c, 0, 0);
    const d = g2.getImageData(0, 0, N, N).data; for (let i = 0; i < N * N; i++) I[i] += d[i * 4 + 3] / 255 * k; }
  SHF[kind] = {W: N, H: N, I};
}
// 爱心的轮廓点（经典心形线，单位坐标，y 向下）
const HEART_PT = (() => { const a = []; for (let i = 0; i < 72; i++) { const t = i / 72 * Math.PI * 2; a.push([16 * Math.sin(t) ** 3 / 17, -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) / 17 - .15]); } return a; })();
const pathOf = pts => { const p = new Path2D(); pts.forEach(([x, y], i) => i ? p.lineTo(x, y) : p.moveTo(x, y)); p.closePath(); return p; };
shapeField('heart', g => { const p = pathOf(HEART_PT); g.globalAlpha = .2; g.fill(p); g.globalAlpha = 1; g.lineWidth = .13; g.lineJoin = 'round'; g.stroke(p); });
shapeField('note1', g => {   // 八分音符
  g.globalAlpha = .85; g.beginPath(); g.ellipse(-.22, .6, .34, .24, -.4, 0, 7); g.fill(); g.fillRect(.02, -.95, .11, 1.55);
  g.beginPath(); g.moveTo(.13, -.95); g.bezierCurveTo(.2, -.6, .62, -.55, .5, -.1); g.bezierCurveTo(.52, -.4, .3, -.5, .13, -.55); g.closePath(); g.fill(); });
shapeField('note2', g => {   // 两个连着的十六分音符
  g.globalAlpha = .85; g.beginPath(); g.ellipse(-.55, .66, .27, .19, -.4, 0, 7); g.fill(); g.beginPath(); g.ellipse(.44, .46, .27, .19, -.4, 0, 7); g.fill();
  g.fillRect(-.36, -.8, .09, 1.45); g.fillRect(.63, -1, .09, 1.45); g.beginPath(); g.moveTo(-.36, -.8); g.lineTo(.72, -1); g.lineTo(.72, -.76); g.lineTo(-.36, -.56); g.closePath(); g.fill(); });
shapeField('square', g => { g.globalAlpha = .7; g.fillRect(-.7, -.7, 1.4, 1.4); g.globalAlpha = 1; g.lineWidth = .16; g.strokeRect(-.62, -.62, 1.24, 1.24); });   // 方块：亮边、里面淡一点（像素方块的那种立体感）
shapeField('wing', g => {    // 右边一对翅膀（原点是身体），照 drawButterfly 的形状；描边亮、里面一层淡光、两颗斑点
  const up = new Path2D('M.04,-.05C.25,-.95 1.05,-1 .98,-.5C.95,-.18 .5,-.02 .04,.04Z'), lo = new Path2D('M.04,.02C.55,.02 .82,.38 .62,.66C.45,.88 .14,.62 .04,.18Z');
  g.globalAlpha = .22; g.fill(up); g.fill(lo); g.globalAlpha = 1; g.lineWidth = .07; g.lineJoin = 'round'; g.stroke(up); g.stroke(lo);
  g.globalAlpha = .8; g.beginPath(); g.arc(.7, -.55, .09, 0, 7); g.fill(); g.beginPath(); g.arc(.45, .45, .065, 0, 7); g.fill(); });
LF.bubble = (u, v) => {      // 肥皂泡：一圈很细的亮边（边上最亮）、左上一道月牙高光、右下一颗小高光，里面几乎透明
  const r = Math.hypot(u, v), an = Math.atan2(v, u);
  return (.9 * gsn(r - .84, .07) + .28 * gsn(r - .78, .14) + .05 * (1 - smooth(.7, .86, r)) + 1.25 * gsn(r - .64, .085) * gsn(an + 2.3, .5) + .65 * gsn(Math.hypot(u - .42, v - .46), .09)) * edgeWin(r);   // 亮边要有一个像素以上（气泡在屏幕上只有十几像素，太细的边缩小后就灰了）
};
const glyphKind = ch => { const k = 'g' + ch; if (!SHF[k]) shapeField(k, g => { g.setTransform(1, 0, 0, 1, 0, 0); const f = 40; ink(g, 'fill', ch, 32 - glyphW(ch, f) / 2, 32 + f * .36, f, '#fff'); }, 64, [[.04, 1.3], [.12, .7]]); return k; };
// 画一张形状光：X,Y 是形状中心，U 是 1 个单位对应的像素；sx 横向缩放（翅膀扇动）
function shImg(ctx, kind, hi, X, Y, U, a, rot = 0, sx = 1) {
  if (a <= .006 || U <= .2) return;
  let li = LGAIN.findIndex(G => G >= a); if (li < 0) li = LGAIN.length - 1;
  const im = lsGet(kind, hi, li), R = U / (2 * SHU), op = ctx.globalCompositeOperation; ctx.globalCompositeOperation = 'lighter'; ctx.imageSmoothingQuality = 'high';
  ctx.save(); ctx.translate(X, Y); if (rot) ctx.rotate(rot); if (sx !== 1) ctx.scale(sx, 1);
  for (let left = a / LGAIN[li]; left > .006; left -= 1) { ctx.globalAlpha = Math.min(1, left); ctx.drawImage(im, -R, -R, R * 2, R * 2); }
  ctx.restore(); ctx.globalCompositeOperation = op;
}

/* 爱心（轻快向）：从文字上方弹出粉色透光心形（亮描边 + 淡内光），左右轻摆上浮；
   快没的时候化成一圈粉色小光点、一颗颗灭掉（同四叶印的路子）；弹出那一下有一团光 */
FXN.hearts = function (ctx, x, now, sk, px, y, front) {
  if (!front) return; ctx = fxCtx(ctx);
  const fs = x.m.fs, id = x.r.id, w = x.m.w, cy = y - fs * .36, A = E.look.opacity * .92, homeL = fxHomeL(x), tG = fxGone(x);
  ctx.save();
  const pe = .34, tA = x.t + .4;
  for (let j = Math.max(0, Math.floor((now - 2 - tA) / pe)); tA + j * pe <= Math.min(now, tG - .2); j++) {
    const rc = q => hash(id, 15000 + j * 17 + q); if (rc(0) < .2) continue;
    const tb = tA + j * pe + rc(1) * pe * .6, a = now - tb, pl = 1.3 + .5 * rc(2); if (a < 0 || a > pl) continue;
    const p = a / pl, small = rc(3) < .5, U = fs * (small ? .19 + .07 * rc(4) : .28 + .16 * rc(4) ** 1.3);
    const sw = Math.sin(a * (3.4 + rc(6)) + rc(7) * 6), X = homeL(tb) + (.12 + .76 * rc(5)) * w - x.v * .18 * a + sw * fs * .22, Y = cy - fs * .3 - fs * (1 + .4 * rc(8)) * a;
    const sc = spring(a, 14, .5) * (1 - .2 * smooth(.7, 1, p)), rot = sw * .22, toDot = smooth(.55, .8, p), [tw] = fxTw(id, 15500 + j, a, 4);
    const fl = Math.exp(-(((a - .05) / .08) ** 2)); if (fl > .02) fxHalo(ctx, X, Y, U * 2.6, A * .4 * fl, 3);
    shImg(ctx, 'heart', 3, X, Y, U * sc, A * c01(a / .06) * (1 - toDot) * (.85 + .25 * tw) * (1 + .4 * fl), rot);
    if (toDot > .01) { const c = Math.cos(rot), s2 = Math.sin(rot);
      for (let i = 0; i < HEART_PT.length; i += 3) { const [hx, hy] = HEART_PT[i], k = 1 - c01((p - .72 - .2 * hash(id, 15800 + i)) / .08); if (k <= .02) continue;
        fxPt(ctx, X + U * sc * (hx * c - hy * s2), Y + U * sc * (hx * s2 + hy * c), fs * .02, A * toDot * k * 1.05, 3, .2); } }
  }
  ctx.restore(); ctx.globalAlpha = 1;
};
/* 音符（音乐曲目向）：金色的光音符（八分音符 / 两个连着的），从字上弹出、摇着往上飘，身后拖几颗小光点；偶尔一下子闪亮 */
FXN.notes = function (ctx, x, now, sk, px, y, front) {
  if (!front) return; ctx = fxCtx(ctx);
  const fs = x.m.fs, id = x.r.id, w = x.m.w, cy = y - fs * .36, A = E.look.opacity * .92, homeL = fxHomeL(x), tG = fxGone(x);
  ctx.save();
  const pe = .36, tA = x.t + .4;
  for (let j = Math.max(0, Math.floor((now - 2 - tA) / pe)); tA + j * pe <= Math.min(now, tG - .2); j++) {
    const rc = q => hash(id, 16000 + j * 17 + q); if (rc(0) < .2) continue;
    const tb = tA + j * pe + rc(1) * pe * .6, a = now - tb, pl = 1.4 + .4 * rc(2); if (a < 0 || a > pl) continue;
    const p = a / pl, U = fs * (.3 + .13 * rc(4) ** 1.3), sw = Math.sin(a * (3 + rc(6)) + rc(7) * 6);   // 音符基准缩放比例控制在 0.30-0.43 倍字号区间
    const pos = t => [homeL(tb) + (.12 + .76 * rc(5)) * w - x.v * .2 * t + Math.sin(t * (3 + rc(6)) + rc(7) * 6) * fs * .21, cy - fs * .3 - fs * (.85 + .3 * rc(8)) * t];
    const [X, Y] = pos(a), sc = spring(a, 14, .5), al = A * c01(a / .06) * (1 - smooth(.7, 1, p)), [tw, gl] = fxTw(id, 16500 + j, a, 3);
    for (let k = 1; k <= 4; k++) { const [tx, ty] = pos(Math.max(0, a - k * .07)); fxPt(ctx, tx + (hash(id, 16800 + j * 5 + k) - .5) * fs * .14, ty + U * .5, fs * .015, al * .55 * (1 - k / 5) * tw, 4, .2); }   // 身后的小光点
    shImg(ctx, rc(9) < .6 ? 'note1' : 'note2', 4, X, Y, U * sc, al * (.95 + .3 * tw), sw * .2);
    if (gl > .2) fxPt(ctx, X - U * .2, Y + U * .55, fs * .024, al * gl, 4, .85, .3);
  }
  ctx.restore(); ctx.globalAlpha = 1;
};
/* 气泡（水波轻快向）：青色细高光边 + 左上角月牙高光 + 边缘薄膜微弱粉彩干涉，晃动上浮并在寿命终点微胀破散为一圈小光点 */
FXN.bubbles = function (ctx, x, now, sk, px, y, front) {
  if (!front) return; ctx = fxCtx(ctx);
  const fs = x.m.fs, id = x.r.id, w = x.m.w, cy = y - fs * .36, A = E.look.opacity * .92, homeL = fxHomeL(x), tG = fxGone(x), TAU = Math.PI * 2;
  ctx.save();
  const pe = .38, tA = x.t + .3;
  for (let j = Math.max(0, Math.floor((now - 1.8 - tA) / pe)); tA + j * pe <= Math.min(now, tG - .2); j++) {
    const rc = q => hash(id, 17000 + j * 17 + q); if (rc(0) < .28) continue;
    const tb = tA + j * pe + rc(1) * pe * .6, a = now - tb, lf = 1.15 + .35 * rc(2); if (a < 0 || a > lf + .25) continue;
    const X = homeL(tb) + (.1 + .8 * rc(3)) * w + Math.sin(a * 5 + rc(4) * 6) * fs * .12 - x.v * .05 * a, Y = cy + fs * .2 - fs * (.8 + .4 * rc(5)) * a;
    const pop = smooth(lf - .12, lf, a), r = fs * (.22 + .17 * rc(6) ** 1.2) * (1 + a * .25) * (1 + .45 * pop), in0 = smooth(0, .12, a);
    if (a < lf) { const al = A * in0 * (1 - pop), R = r / .86; lImg(ctx, 'bubble', 5, X, Y, R, al * 1.45, rc(7) * .5 - .25); lImg(ctx, 'bubble', 3, X + r * .03, Y - r * .02, R * 1.015, al * .3, rc(7) * .5 - .25); }
    const v = a - (lf - .06); if (v > 0) for (let i = 0; i < 9; i++) { const th = i / 9 * TAU + rc(8) * 6, d = r * (1 + 2.2 * eOut3(Math.min(1, v / .25)));   // 啵：散成一圈小光点
      fxPt(ctx, X + Math.cos(th) * d, Y + Math.sin(th) * d, fs * .017, A * (1 - smooth(.05, .25, v)) * .9, 5, .2); }
  }
  ctx.restore(); ctx.globalAlpha = 1;
};
/* 方块碎屑（像素沙盒风格）：模拟像素方块被敲击碎裂的过程 ——
   ① 对准：文字外框叠加像素准星选框（内外双色边确保黑白底可见）；
   ② 挖击：约每 0.2 秒敲击一次，单字产生受击微震并迸出像素碎屑；
      字形笔画蒙版内逐级绘制十阶段像素裂纹（destroy_stage 0-9），像素格约八分之一字号；
   ③ 碎裂：达到破坏阈值时单字瞬时消隐 0.1 秒并喷出受重力影响的方块碎屑，随后回弹恢复；
   挖的时刻、哪个字、敲几下都按弹幕 id 随机（拖进度条也一致）；字画在哪里由 app.js 的 FXN_TOK / FXMineTok 接上。 */
function mineList(x) {
  const key = x.r.id + '@' + x.t; if (x._mineK === key) return x._mine;
  const id = x.r.id, ch0 = x.m.toks.filter(t => t.k === 'ch'), ch1 = ch0.filter(t => /[\p{L}\p{N}]/u.test(t.s)), chars = ch1.length ? ch1 : ch0, out = [], fs = x.m.fs, homeL = fxHomeL(x), tG = fxGone(x);   // 只挖字和字母，不挖标点
  if (chars.length) {
    let tb = x.t + .45 + .6 * hash(id, 18050), last = -1;
    for (let j = 0; tb < tG - 1.1 && j < 40; j++) {
      const R = q => hash(id, 18100 + j * 13 + q);
      let ci = Math.floor(R(0) * chars.length); if (ci === last && chars.length > 1) ci = (ci + 1) % chars.length; last = ci;
      const tk = chars[ci], T = .5 + .3 * R(4), X = homeL(tb) + tk.x;
      out.push({j, tb, T, hp: .18 + .04 * R(5), tk, off: X < fs * 1.5 || X + tk.w > VW - fs * 2});
      tb += T + 1 + 1.1 * R(8);
    }
  }
  x._mine = out; x._mineK = key; return out;
}
// 字的动作（app.js 每个字调一次）：敲一下压一压、晃一晃；挖掉那一下字没了，再弹回来；s.mine 交给 FXMineTok 画裂纹
window.FXN_TOK = window.FXN_TOK || {};
FXN_TOK.pixels = function (x, tk, now, s) {
  for (const ev of mineList(x)) {
    if (ev.tk !== tk || ev.off) continue;
    const u = now - ev.tb; if (u < 0 || u > ev.T + .5) continue;
    const fs = tk.fs;
    if (u < ev.T) {
      const h = Math.floor(u / ev.hp), v = u - h * ev.hp, k = Math.exp(-v * 22), sg = hash(x.r.id, 18500 + ev.j * 7 + h) < .5 ? -1 : 1;
      s.sx = (s.sx ?? 1) * (1 + .07 * k); s.sy = (s.sy ?? 1) * (1 - .1 * k); s.dy += fs * .045 * k; s.dx += sg * fs * .04 * k * Math.cos(v * 40);
      s.mine = {ev, id: x.r.id, st: Math.min(9, Math.floor(u / ev.T * 10)), hit: k};
    } else {
      const v = u - ev.T;
      if (v < .1) s.a = 0;
      else { s.sc *= .3 + .7 * spring(v - .1, 16, .5); s.a *= c01((v - .1) / .04); }
    }
  }
};
// 裂纹：从中间一格开始，四五道裂缝一格一格往外爬（斜着走就是台阶状），中途偶尔分叉；每格记一个「第几档出现」
const MINE_CR = new Map();
function mineCracks(id, j, cols, rows) {
  const key = id + '|' + j + '|' + cols + 'x' + rows; let L = MINE_CR.get(key); if (L) return L;
  if (MINE_CR.size > 400) MINE_CR.clear();
  const R = q => hash(id + '#' + j, 30 + q), seen = new Map(), cc = Math.floor(cols / 2 + (R(0) - .5) * 2), rc = Math.floor(rows / 2 + (R(1) - .5) * 2);
  const put = (c, r, o) => { if (c < 0 || r < 0 || c >= cols || r >= rows) return false; const k = c + ',' + r; if (!seen.has(k) || seen.get(k).o > o) seen.set(k, {c, r, o}); return true; };
  put(cc, rc, 0);
  const walk = (c, r, th, o0, n, q0, depth) => {
    for (let i = 1; i <= n; i++) {
      const tt = th + (hash(id + '#' + j, q0 + i) - .5) * 1.1;
      c += Math.round(Math.cos(tt)); r += Math.round(Math.sin(tt));
      const o = o0 + i / 7.5; if (!put(c, r, o)) return;
      if (depth < 1 && i === 2 + Math.floor(hash(id + '#' + j, q0 + 50) * 2) && hash(id + '#' + j, q0 + 51) < .55)
        walk(c, r, th + (hash(id + '#' + j, q0 + 52) < .5 ? -1 : 1) * (.7 + .4 * hash(id + '#' + j, q0 + 53)), o, 2 + Math.floor(hash(id + '#' + j, q0 + 54) * 3), q0 + 200, depth + 1);
    }
  };
  const nb = 4 + (R(2) < .5 ? 1 : 0);
  for (let b = 0; b < nb; b++) walk(cc, rc, b / nb * 6.283 + R(3 + b) * 1.1, b < 2 ? 0 : .08 * b, 4 + Math.floor(R(10 + b) * 4), 1000 + b * 300, 0);
  L = [...seen.values()];
  for (const p of L) p.hl = hash(id + '#' + j, 5000 + p.c * 31 + p.r) < .35;   // 裂缝旁边一格亮一点（MC 裂纹贴图暗缝旁边有浅灰）
  MINE_CR.set(key, L); return L;
}
const MINE_C = document.createElement('canvas'), MINE_G = MINE_C.getContext('2d');
window.FXMineTok = function (ctx, sp, tk, bx, by, s, a) {
  const m = s.mine, W = sp.c.width, H = sp.c.height, k = W / sp.W, fs = tk.fs;
  if (MINE_C.width < W || MINE_C.height < H) { MINE_C.width = Math.max(MINE_C.width, W); MINE_C.height = Math.max(MINE_C.height, H); }
  const g = MINE_G; g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.clearRect(0, 0, W, H);
  g.drawImage(sp.c, 0, 0); g.globalCompositeOperation = 'source-atop';
  const cs = Math.max(3, fs * .12), cols = Math.max(4, Math.round(tk.w / cs)), rows = Math.max(4, Math.round(fs * .96 / cs));
  const x0 = sp.p + (tk.w - cols * cs) / 2, y0 = sp.asc - fs * .36 - rows * cs / 2, lim = (m.st + 1) / 10 + .001, q = v => Math.round(v * k);
  for (const c of mineCracks(m.id, m.ev.j, cols, rows)) {
    if (c.o > lim) continue;
    const X = q(x0 + c.c * cs), Y = q(y0 + c.r * cs), S = q(x0 + (c.c + 1) * cs) - X, S2 = q(y0 + (c.r + 1) * cs) - Y;
    g.fillStyle = 'rgba(16,20,6,.86)'; g.fillRect(X, Y, S, S2);
    if (c.hl) { g.fillStyle = 'rgba(255,255,255,.4)'; g.fillRect(X + S, Y + S2, Math.max(1, S >> 1), Math.max(1, S2 >> 1)); }
  }
  if (m.hit > .05) { g.fillStyle = 'rgba(255,255,255,' + (.28 * m.hit).toFixed(3) + ')'; g.fillRect(0, 0, W, H); }   // 敲中那一下字亮一下
  ctx.globalAlpha = a; blitTok(ctx, MINE_C, W, H, sp, tk, bx, by, s);
};
const GRASS = ['#B5D268', '#8CBF1E', '#6E9A18'];   // 草方块的几档绿
FXN.pixels = function (ctx0, x, now, sk, px, y, front, fill) {
  if (!front) return;
  const ctx = fxCtx(ctx0), fs = x.m.fs, id = x.r.id, w = x.m.w, cy = y - fs * .36, A = E.look.opacity, homeL = fxHomeL(x);
  const base = typeof fill === 'string' && /^#[0-9a-f]{6}$/i.test(fill) ? fill : '#F7FCE8';
  const COL = [base, mixHex(base, '#3A4A10', .18), mixHex(base, '#B5D268', .45), mixHex(base, '#3A4A10', .32), ...GRASS];   // 字色 + 字色暗一两档 + 草方块的几档绿（纯字色少放：奶白小方块在白底上像空心方框）
  const chip = (X, Y, s, col, al) => { X = Math.round(X - s / 2); Y = Math.round(Y - s / 2); ctx0.globalAlpha = al;
    ctx0.fillStyle = 'rgba(20,26,8,.55)'; ctx0.fillRect(X - 1, Y - 1, s + 2, s + 2); ctx0.fillStyle = col; ctx0.fillRect(X, Y, s, s);
    if (s >= 4) { const hs = Math.ceil(s / 2); ctx0.fillStyle = 'rgba(0,0,0,.2)'; ctx0.fillRect(X + s - hs, Y + s - hs, hs, hs); ctx0.fillStyle = 'rgba(255,255,255,.35)'; ctx0.fillRect(X, Y, s - 1, 1); } };
  for (const ev of mineList(x)) {
    if (ev.off) continue;
    const u = now - ev.tb; if (u < -.12 || u > ev.T + 1.3) continue;
    const tk = ev.tk, cx = px + tk.x + tk.w / 2;
    if (u < ev.T) {                                                      // 选框（MC 对准方块时的细黑框）
      const al = A * c01((u + .12) / .08), pad = fs * .08, L = Math.round(px + tk.x - pad), T0 = Math.round(cy - fs * .56), Wb = Math.round(tk.w + pad * 2), Hb = Math.round(fs * 1.08);
      ctx0.globalAlpha = al * .8; ctx0.strokeStyle = 'rgba(8,10,2,.85)'; ctx0.lineWidth = 2; ctx0.strokeRect(L + .5, T0 + .5, Wb, Hb);
      ctx0.globalAlpha = al * .6; ctx0.strokeStyle = '#FFFFFF'; ctx0.lineWidth = 1; ctx0.strokeRect(L + 2, T0 + 2, Wb - 3, Hb - 3);
    }
    for (let h = 0; h * ev.hp < Math.min(u, ev.T); h++) {               // 敲一下蹦两三粒小碎屑（跟着字走）
      const v = u - h * ev.hp; if (v > .4) continue;
      for (let i = 0; i < 3; i++) { const rr = q => hash(id, 18600 + ev.j * 131 + h * 11 + i * 3 + q); if (i === 2 && rr(0) < .5) continue;
        const [bx, by] = proj((rr(1) - .5) * fs * 4, -fs * (1.6 + 2 * rr(2)), 1, fs * 14, v), s2 = Math.max(2, Math.round(fs * (.06 + .04 * rr(3))));
        chip(cx + (rr(4) - .5) * tk.w * .6 + bx, cy - fs * .1 + by, s2, COL[Math.floor(rr(5) * COL.length)], A * (v > .34 ? (.4 - v) / .06 : 1)); }
    }
    const u0 = u - ev.T; if (u0 < 0) continue;                           // 挖掉：一把碎屑（带着字七成的速度）
    const ox = homeL(ev.tb + ev.T) + tk.x + tk.w / 2, oy = cy;
    const fl = Math.exp(-((u0 / .07) ** 2)); if (fl > .03) fxHalo(ctx, ox - x.v * u0, oy, fs * .75, A * .35 * fl, 0);
    const n = 12 + Math.floor(hash(id, 18100 + ev.j * 13 + 3) * 6);
    for (let i = 0; i < n; i++) {
      const rr = q => hash(id, 18300 + ev.j * 97 + i * 11 + q), uu = u0 - rr(0) * .03, L = .5 + .6 * rr(1); if (uu < 0 || uu > L) continue;
      const s2 = Math.max(4, Math.round(fs * (.09 + .12 * rr(2) ** 1.5))), ang = (i / n) * 6.283 + rr(6) * .6;
      const [bx, by] = proj(Math.cos(ang) * fs * (1 + 2.2 * rr(3)), Math.sin(ang) * fs * (1 + 1.5 * rr(3)) - fs * (2 + 2.6 * rr(4)), .9, fs * 15, uu);
      chip(ox - x.v * .7 * uu + bx + (rr(7) - .5) * tk.w * .7, oy + by + (rr(8) - .5) * fs * .6, s2, COL[Math.floor(rr(5) * COL.length)], A * (uu > L - .04 ? (L - uu) / .04 : 1));
    }
  }
  ctx0.globalAlpha = 1;
};
/* 数据雨（虚空终端）：字下面一列列青色的光字符往下落，列留在原地（字走了它还在落）。
   每格字符具备独立随机相位与周期扰动，避免整列同步闪烁，提高信息矩阵感：
   每一列的位置、起落时刻、下落快慢、长短、字号、亮度各自随机，约三成一格一格地往下「打」（像终端在输出）；
   每个格子自己挑时候换字（快慢各不相同，约四分之一几乎不换，最下面的亮头换得最快），换的那一下亮一下；
   字符从数字、大小写字母、符号里取（0 和 1 多一些）。 */
const DR_SET = '0101101001100101' + '0123456789' + 'ABCDEFGHJKLMNPRSTUVXYZ' + 'abcdefhkmnrstuvxz' + '<>/\\|=+*#%$&@{}[]~^:;?!';
FXN.datarain = function (ctx, x, now, sk, px, y, front) {
  if (!front) return; ctx = fxCtx(ctx);
  const fs = x.m.fs, id = x.r.id, w = x.m.w, cy = y - fs * .36, A = E.look.opacity * .92, homeL = fxHomeL(x), tG = fxGone(x), iid = Math.floor(hash(id, 19999) * 1e6);
  ctx.save();
  const pe = .12, tA = x.t + .3;
  for (let j = Math.max(0, Math.floor((now - 2 - tA) / pe)); tA + j * pe <= Math.min(now, tG - .2); j++) {
    const R = q => hash(id, 19000 + j * 17 + q); if (R(0) < .28) continue;
    const tb = tA + j * pe + R(1) * pe * .8, a = now - tb, life = .85 + .9 * R(2); if (a < 0 || a > life) continue;
    const X = homeL(tb) + (.03 + .94 * R(3)) * w + (R(4) - .5) * fs * .3, U = fs * (.21 + .1 * R(5)), gs = U * (1.5 + .4 * R(6)), spd = fs * (1.3 + 2.4 * R(7));
    const y0 = cy + fs * (.42 + .3 * R(8)), yh = y0 + (R(9) < .3 ? gs * Math.floor(a * spd / gs) : a * spd);
    const n = 2 + Math.floor(R(10) ** .8 * 6), bright = .55 + .55 * R(11), fade = 1 - smooth(.55, 1, a / life);
    for (let i = 0; i < n; i++) {
      const Y = yh - i * gs; if (Y < y0 - gs * .3) break;
      const ck = iid + j * 131 + i * 17, rate = i ? (hashI(ck, 7) < .25 ? .35 : 2 + 10 * hashI(ck, 8)) : 9 + 9 * hashI(ck, 8), tt = a * rate + hashI(ck, 9) * 5, ci = Math.floor(tt), fr = tt - ci;
      const ch = DR_SET[Math.floor(hashI(ck, 1000 + ci) * DR_SET.length)], zap = fr < .12 ? 1 + .7 * (1 - fr / .12) : 1;   // 换字的那一下亮一下
      shImg(ctx, glyphKind(ch), 5, X, Y, U, A * fade * bright * zap * (i ? .8 * (1 - i / (n + .5)) ** 1.2 : 1.35) * smooth(y0 - gs * .3, y0 + gs * .2, Y));
    }
  }
  ctx.restore(); ctx.globalAlpha = 1;
};
/* 萤火（温情慢歌向）：3-4 只光点绕弹幕外围做三维近大远小的缓慢轨道盘旋；
   亮的时候：一颗暖黄绿的亮芯 + 一团大光晕（亮底上靠光晕留下的淡影子看得出）+ 身后一小串渐淡的光点；暗下去只剩一粒小光；
   每只一明一暗的节奏不同，亮起来快、灭得慢（像真的萤火虫） */
FXN.fireflies = function (ctx, x, now, sk, px, y, front) {
  if (!front) return; ctx = fxCtx(ctx);
  const fs = x.m.fs, id = x.r.id, w = x.m.w, cy = y - fs * .36, A = E.look.opacity * .92, on = fxOn(x, now); if (on <= .01) return;
  ctx.save();
  const n = w > fs * 6 ? 4 : 3;
  for (let k = 0; k < n; k++) {
    const h1 = hash(id, 900 + k), h2 = hash(id, 910 + k), h3 = hash(id, 920 + k), h4 = hash(id, 930 + k);
    const hx = (.08 + .84 * (k + h2) / n) * w, hy = (h1 - .5) * fs * .9;
    const pos = t => [px + hx + N1(id, 16000 + k, t * .3) * fs * 1.5 + Math.sin(t * (.7 + .5 * h4) + h1 * 6) * fs * .45, cy + hy + N1(id, 16100 + k, t * .26) * fs];
    const cyc = 1.3 + h3, ph = (now / cyc + h1) % 1, lit = smooth(0, .1, ph) * (1 - smooth(.3, .7, ph)), [X, Y] = pos(now);
    fxHalo(ctx, X, Y, fs * 1.6, A * on * .7 * lit, 0);
    fxHalo(ctx, X, Y, fs * .55, A * on * .55 * lit, 0);
    fxPt(ctx, X, Y, fs * (.05 + .025 * lit), A * on * (.3 + 1.3 * lit), 0, .3);
    for (let i = 1; i <= 6; i++) { const [tx, ty] = pos(now - i * .07); fxPt(ctx, tx, ty, fs * .022, A * on * (.12 + .4 * lit) * (1 - i / 7), 0, .2); }
  }
  ctx.restore(); ctx.globalAlpha = 1;
};
/* 礼花（庆典祝福向）：喷口设于文字中段上沿（45%-70% 处），随弹幕惯性同步向前扇形喷发，
   彩色纸片携带水平初速度与空气阻力自然飘散，
   纸片带着字九成五的速度，整团罩在字上方，不再落到字后面；放的时刻也提前一点（喷口进画面约四个字宽就放，app.js microEvents）。
   ① 喷出那一下：喷口亮一团、七道短光射出去、十来颗小火星；
   ② 三十六片纸（长方、小方、细条、圆片），冲出去后被空气拖慢、翻着转着飘下来，纸两面深浅不同；纸翻到正对镜头那一下反一道光（光层） */
FXM.popper = function (ctx0, x, ev, now, sk) {
  const fs = x.m.fs, sd = evSeed(x, ev), u = now - ev.t0, A = E.look.opacity, cy = x.y - fs * .36; if (u < 0 || u > 2.6) return;
  const ctx = fxCtx(ctx0), f0 = ev.fx0 ?? .55, ox = fxHomeL(x)(ev.t0) + x.m.w * f0, oy = cy - fs * .48, Ox = ox - x.v * u, C = -Math.PI / 2 - .12;   // 喷口跟着字走；C 朝上略往前
  const fl = Math.exp(-(((u - .03) / .07) ** 2)); if (fl > .02) { fxHalo(ctx, Ox, oy, fs * 1.3, A * .5 * fl, 4); fxPt(ctx, Ox, oy, fs * .1, A * 1.5 * fl, 4, .6); }
  if (u < .32) for (let i = 0; i < 7; i++) { const R = j => hash(sd, 2650 + i * 5 + j), ang = C + (i / 6 - .5) * 1.9 + (R(0) - .5) * .2, q = u / .32, d = fs * (1 + 2.2 * R(1)) * eOut3(q);
    fxTail(ctx, Ox + Math.cos(ang) * d, oy + Math.sin(ang) * d, ang + Math.PI, fs * (.5 + .7 * R(2)) * (1 - q), fs * .06, A * (1 - q) * 1.1, i % 3 ? 4 : 3); }
  if (u < .6) for (let i = 0; i < 12; i++) { const R = j => hash(sd, 2680 + i * 5 + j), ang = C + (R(0) - .5) * 2.1, sp = fs * (6 + 6 * R(1)), lf = .25 + .3 * R(2); if (u > lf) continue;
    const [ax, ay] = proj(Math.cos(ang) * sp, Math.sin(ang) * sp, 5, fs * 4, u); fxPt(ctx, Ox + ax, oy + ay, fs * .022, A * (1 - u / lf) * 1.2, R(3) < .5 ? 4 : 3, .2); }
  for (let i = 0; i < 36; i++) {
    const R = j => hash(sd, 2700 + i * 13 + j), ang = C + (R(1) - .5) * 1.95, sp = fs * (6 + 8.5 * R(2)), lf = 1.5 + .8 * R(3); if (u > lf) continue;
    const [ax, ay] = proj(Math.cos(ang) * sp, Math.sin(ang) * sp, 3 + 1.6 * R(9), fs * 5.5, u), sway = Math.sin(u * (4.5 + 3 * R(10)) + R(11) * 6) * fs * .22 * smooth(.25, .8, u);
    const X = ox - x.v * .95 * u + ax + sway, Y = oy + ay;
    const flip = Math.cos(u * (7 + 7 * R(4)) + R(5) * 6), rot = R(8) * 6.28 + u * (3 + 5 * R(6)) * (R(7) < .5 ? -1 : 1);
    const al = A * smooth(0, .04, u) * (1 - smooth(lf - .45, lf, u)), col = BD_PAPER[Math.floor(R(14) * BD_PAPER.length)];
    paperPiece(ctx0, X, Y, rot, flip, R(12), col, fs, al, 1.05 + .35 * R(13));
    const gl = smooth(.93, 1, Math.abs(flip)); if (gl > .02 && R(15) < .6) fxPt(ctx, X, Y, fs * .028, al * gl * 1.25, col === BD.pink || col === BD.rose ? 3 : 4, .85, rot);
  }
  ctx0.globalAlpha = 1;
};

/* ==== 出入场与单字微动效：光效与主体分层混合 ====
   字本身的动作（弹簧、压扁、翻牌、风场）不变，只换掉附带的那些「画出来的」东西：
   疾驰的速度线、流星的彗尾、打击 / 音游的判定光、方块碎屑、解码 / 乱码显回来那一下 → 都画在光层上（同一套光）；
   另外加两处很轻的光：轻弹弹出来那一下字后面亮一下；猫跳 / 跳一个字落地时脚下扬起两三粒光尘；光扫过时字后面跟着一团淡光。 */
window.FXX = function (ctx0, s, cx, cy, tk, fill, a) {
  const ctx = fxCtx(ctx0), fs = tk.fs, dx = s.dx || 0, dy = s.dy || 0;
  const len = s.trail || s.trailR || 0;
  if (len > 1) {                                                     // 疾驰：字身后一片淡光 + 三道细光线
    const x0 = cx + dx + tk.w * .15, y0 = cy + dy;
    fxTail(ctx, x0 - fs * .35, y0, 0, len + fs * .35, fs * .5, a * .45, 1, 'plume');
    for (let k = -1; k <= 1; k++) fxTail(ctx, x0, y0 + k * fs * .2, 0, len * (k ? .65 + .1 * k : 1), fs * .07, a * (k ? .55 : .9), k ? 1 : .3);
  }
  if (s.tail > 1) {                                                  // 流星：彗尾朝右上（宽的一片 + 一道亮芯），头上一团光
    const ang = Math.atan2(-.462, .887), hx = cx + dx, hy = cy + dy;
    fxTail(ctx, hx - Math.cos(ang) * fs * .35, hy - Math.sin(ang) * fs * .35, ang, s.tail + fs * .35, fs * .5, a * .55, .95, 'plume');
    fxTail(ctx, hx, hy, ang, s.tail, fs * .09, a, .3); fxPt(ctx, hx, hy, fs * .05, a * .8, .3, .6);
  }
  if (s.ring !== undefined && s.ring < .4) {                         // 判定光：脚下一道扁扁的光，往两边快速展开、变淡
    const q = s.ring / .4, e = eOut3(q), bx = cx + dx, by = cy + fs * .5;
    ctx.save(); ctx.translate(bx, by); ctx.scale(1, .2); lImg(ctx, 'glow', 0, 0, 0, fs * (.8 + 1.7 * e), a * (1 - q) * 1.2); ctx.restore();
    for (const d of [0, Math.PI]) fxTail(ctx, bx, by, d, fs * (.3 + 1.5 * e), fs * .06, a * (1 - q) * 1.15, .3);
  }
  if (s.flash > .03) fxHalo(ctx, cx + dx, cy + dy, fs * 1.1, a * s.flash * .55, 5);                       // 解码 / 乱码显回来那一下：字后面亮一团（青）
  if (s.glint > .05) fxHalo(ctx, cx, cy, fs * .95, a * s.glint * .4, 0);                                  // 光扫过：字后面跟着一团淡光
  if (s.pf !== undefined && s.pf < .35) fxHalo(ctx, cx + dx, cy + dy, fs * .85, a * .32 * Math.sin(Math.PI * s.pf / .35), 0);   // 轻弹：弹出来那一下
  if (s.land !== undefined && s.land < .45) {                        // 落地：脚下扬起两三粒光尘
    const q = s.land / .45;
    for (let k = 0; k < 3; k++) { const hk = ((tk.i * 7 + k * 13) % 10) / 10, sd = k - 1 + (hk - .5) * .4;
      fxPt(ctx, cx + dx + sd * fs * (.2 + .45 * eOut3(q)), cy + fs * .45 - fs * (.12 + .22 * hk) * Math.sin(Math.PI * Math.min(1, q * 1.1)), fs * (.02 + .012 * hk), a * (1 - smooth(.4, 1, q)), hk, .3); }
  }
  if (ctx === ctx0) ctx.globalAlpha = a;
};
// 方块：退场碎成方块 —— 头一下还是字的颜色（实的），很快变成发光的小方块落下去
window.FXShatter = function (ctx0, cx, cy, tk, u, fill, A, seed) {
  const ctx = fxCtx(ctx0), fs = tk.fs, g = 28 * fs, col = Array.isArray(fill) ? fill[0] : fill, solid = 1 - smooth(0, .16, u);
  for (let j = 0; j < 7; j++) {
    const h1 = hashI(j, seed), h2 = hashI(j + 17, seed), h3 = hashI(j + 31, seed), h4 = hashI(j + 47, seed);
    const X = cx + (h1 - .5) * tk.w * .8 + (h3 - .55) * fs * 5 * u, Y = cy + (h2 - .5) * fs * .7 - (1.2 + 2.8 * h4) * fs * u + .5 * g * u * u;
    const sz = fs * (.12 + .09 * h2) * (1 - .35 * u / .8), al = A * (1 - smooth(.35, .8, u)); if (al <= .004) continue;
    if (solid > .01) { ctx0.globalAlpha = al * solid; ctx0.fillStyle = col; ctx0.fillRect(X - sz / 2, Y - sz / 2, sz, sz); }
    shImg(ctx, 'square', 1, Math.round(X), Math.round(Y), sz / 1.4, al * 1.3 * (1 - .5 * solid));
  }
  ctx0.globalAlpha = A;
};

/* ==== 特殊时段专属特效：金色烟花与漫天彩纸 ==== */
LTONE.push([[0, 104, 26, 4], [.18, 172, 52, 8], [.42, 228, 98, 20], [.7, 255, 148, 52], [1, 255, 196, 112], [1.6, 255, 230, 184], [2.4, 255, 248, 232]]);   // 6 余烬（火花快灭时偏橙红）
window.FXSP = {
  /* 金色火花（高潮焰火段）：喷发火花继承文字行进动量与重力抛物线，与主体运动自然衔接，
     现在字尾是一个烧着的火头（一团跟着字走、一跳一跳的亮光），火花从火头不停地喷出来（每秒约四十颗），往后、往下扇开，
     带着字六成的速度（不会被甩成一条线），受重力下坠；刚喷出来金白、快灭时偏橙红（温度），有顺着速度的细光尾；
     约两成快灭时「噼」地裂成三四颗更小的星（像仙女棒）。 */
  spark(ctx0, x, now, px, y, a0) {
    const ctx = fxCtx(ctx0), fs = x.m.fs, id = x.r.id, w = x.m.w, cy = y - fs * .36, A = E.look.opacity, homeL = fxHomeL(x), tG = fxGone(x), on = fxOn(x, now);
    const hx = px + w + fs * .06, hy = cy + fs * .04, fk = .75 + .3 * N1(id, 21900, now * 9);
    if (on > .01) { fxHalo(ctx, hx, hy, fs * 1.2, A * on * .38 * fk, 4); fxPt(ctx, hx, hy, fs * .07, A * on * 1.25 * fk, 4, .3); fxPt(ctx, hx, hy, fs * .05, A * on * .7 * fk, 4, .82, now * .9); }
    const pe = .017, tA = x.t + .2;
    for (let j = Math.max(0, Math.floor((now - 1.1 - tA) / pe)); tA + j * pe <= Math.min(now, tG); j++) {
      const rc = q => hash(id, 21000 + j * 11 + q), tb = tA + j * pe + rc(0) * pe, u = now - tb, lf = .3 + .5 * rc(1) ** 1.3, cr = rc(8) < .2;
      if (u < 0 || u > lf + (cr ? .2 : 0)) continue;
      const ang = .35 + (rc(2) - .5) * 1.7, sp = fs * (2.6 + 5 * rc(3)), k = 2.4, g = fs * 7;   // 往后（右）、往下扇开
      const ex = homeL(tb) + w + fs * .06 + (rc(4) - .5) * fs * .12, ey = cy + fs * .04 + (rc(5) - .5) * fs * .14;
      const P = t => { const [ax, ay] = proj(Math.cos(ang) * sp, Math.sin(ang) * sp, k, g, t); return [ex - x.v * .6 * t + ax, ey + ay]; };
      if (u <= lf) {
        const [X, Y] = P(u), ek = Math.exp(-k * u), vx = Math.cos(ang) * sp * ek - x.v * .6, vy = Math.sin(ang) * sp * ek + g / k * (1 - ek);
        const q = u / lf, [tw, gl] = fxTw(id, 21500 + j, u, 10), b = A * smooth(0, .02, u) * (1 - smooth(cr ? .85 : .5, 1, q)) * tw, hot = smooth(.35, .8, q);
        const L = Math.min(fs * .9, Math.hypot(vx, vy) * .055), an = Math.atan2(-vy, -vx), r = fs * (.02 + .018 * rc(6)) * (1 - .35 * q);
        if (hot < .99) { fxTail(ctx, X, Y, an, L, fs * .05, b * .9 * (1 - hot), 4); fxPt(ctx, X, Y, r, b * 1.3 * (1 - hot), 4, .2, rc(7), gl); }
        if (hot > .01) { fxTail(ctx, X, Y, an, L, fs * .05, b * .8 * hot, 6); fxPt(ctx, X, Y, r, b * 1.1 * hot, 6, .2); }
      } else {                                                            // 噼：裂成几颗小星
        const v2 = u - lf, [X, Y] = P(lf), e = eOut3(Math.min(1, v2 / .14)), m3 = 3 + (rc(9) < .5 ? 1 : 0);
        for (let m = 0; m < m3; m++) { const a2 = m * Math.PI * 2 / m3 + rc(10) * 6; fxPt(ctx, X + Math.cos(a2) * fs * .26 * e, Y + Math.sin(a2) * fs * .26 * e + fs * .15 * v2, fs * .013, A * (1 - v2 / .2) * 1.1, 4, .2); }
      }
    }
  },
  /* 漫天彩纸（生日高亮段）：宽域疏松抛洒带三维翻转透视感的彩纸片，柔化触发边界感；
     以前十二片在字上方一条固定高度的带里循环落，带子的上下沿就是边界。现在二十二片各自一轮一轮地出现：
     每一轮在字周围一大片里随机挑位置（横向比字宽出两个多字、纵向从字上方一到四个字高），中间多、越往边上越少越淡；
     慢慢飘落、左右摆、翻转，自己淡入淡出再换下一轮；经过字的地方变淡让开。 */
  confetti(ctx0, x, now, px, y, a0) {
    if (a0 <= .01) return;
    const ctx = fxCtx(ctx0), fs = x.m.fs, id = x.r.id, w = x.m.w, age = now - x.t, cxT = px + w / 2, cyT = y - fs * .36;
    for (let j = 0; j < 22; j++) {
      const cyc = 2.4 + 1.6 * hash(id, 30 + j), tt = age + hash(id, 60 + j) * cyc, kk = Math.floor(tt / cyc), q = (tt - kk * cyc) / cyc, a = q * cyc;
      const R = m => hash(id, 100 + j * 31 + kk * 7 + m);
      const gx = (R(0) + R(1) + R(2)) / 1.5 - 1;                                  // 三个随机数平均：中间多、两边少
      const X = cxT + gx * (w / 2 + fs * 2.4) + Math.sin(a * (1.2 + R(4)) + R(5) * 6) * fs * .35 + x.v * .1 * a, Y = cyT - fs * (1 + 2.8 * R(3)) + fs * (.45 + .4 * R(6)) * a;
      const flip = Math.cos(a * (4 + 3 * R(7)) + R(8) * 6), rot = R(9) * 6.28 + a * (1.5 + 2 * R(10)) * (R(11) < .5 ? -1 : 1);
      const edge = 1 - .55 * Math.abs(gx) ** 1.5, onText = 1 - .7 * Math.exp(-(((Y - cyT) / (fs * .5)) ** 2)) * (1 - smooth(w / 2, w / 2 + fs * .6, Math.abs(X - cxT)));
      const al = a0 * smooth(0, .15, q) * (1 - smooth(.72, 1, q)) * edge * onText, col = BD_PAPER[Math.floor(R(12) * BD_PAPER.length)];
      paperPiece(ctx0, X, Y, rot, flip, R(13), col, fs, al, .95 + .5 * R(14));
      const gl = smooth(.93, 1, Math.abs(flip)); if (gl > .02) fxPt(ctx, X, Y, fs * .026, al * gl * 1.15, col === BD.pink || col === BD.rose ? 3 : 4, .85, rot);
    }
    ctx0.globalAlpha = a0;
  },
};

/* ==== 第四批：生日庆生主题元素（气球、生日帽、彩旗、蜡烛烛光、礼物盒） ====
   做成「东西」：气球、生日帽、彩旗、蜡烛、礼物盒 —— 实的、扁平，颜色用生日会的奶白 / 粉 / 金 / 浅绿 / 薄荷，
   一圈很淡的暗边 + 一点影子（同弹幕字，亮底上也看得出）；挂在字上、立在字上，跟着字走，用平滑噪声和弹簧做摆动；
   光只做点缀（火苗、礼物里冒出的光、帽尖一闪），走光层；透明度跟弹幕一致。 */
const objShadow = (ctx, fs) => { const s = Math.abs(ctx.getTransform().a) || 1; ctx.shadowColor = 'rgba(0,0,0,.32)'; ctx.shadowBlur = fs * .14 * s; ctx.shadowOffsetY = fs * .03 * s; };
const noShadow = ctx => { ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0; };
// 气球的形状：中心在 0，上 -1、下 1（下面是结）
const BALLOON = (() => { const p = new Path2D(); p.moveTo(0, 1); p.bezierCurveTo(-.58, .88, -1, .36, -1, -.16); p.bezierCurveTo(-1, -.72, -.55, -1, 0, -1); p.bezierCurveTo(.55, -1, 1, -.72, 1, -.16); p.bezierCurveTo(1, .36, .58, .88, 0, 1); p.closePath(); return p; })();
// 画一只气球：X,Y 是结（线拴的地方），rot 整只的斜度
function drawBalloon(ctx, X, Y, rx, ry, rot, col, al, fs) {
  if (al <= .01 || rx < .5) return;
  const dk = mixHex(col, BD_DEEP[col] || '#3A3A10', .5), lt = mixHex(col, '#FFFFFF', .55);
  ctx.save(); ctx.globalAlpha = al; ctx.translate(X, Y); ctx.rotate(rot); ctx.translate(0, -ry * 1.1);
  objShadow(ctx, fs); ctx.fillStyle = 'rgba(20,26,8,.4)'; ctx.save(); ctx.scale(rx + 1.2, ry + 1.2); ctx.fill(BALLOON); ctx.restore(); noShadow(ctx);
  ctx.fillStyle = dk; ctx.beginPath(); ctx.moveTo(-rx * .16, ry * 1.1); ctx.lineTo(rx * .16, ry * 1.1); ctx.lineTo(0, ry * .94); ctx.closePath(); ctx.fill();   // 结
  const g = ctx.createRadialGradient(-rx * .38, -ry * .45, 0, -rx * .12, -ry * .12, Math.max(rx, ry) * 1.25);
  g.addColorStop(0, lt); g.addColorStop(.42, col); g.addColorStop(1, dk);
  ctx.fillStyle = g; ctx.save(); ctx.scale(rx, ry); ctx.fill(BALLOON); ctx.restore();
  ctx.fillStyle = 'rgba(255,255,255,.78)'; ctx.beginPath(); ctx.ellipse(-rx * .46, -ry * .4, rx * .12, ry * .26, .5, 0, 7); ctx.fill();   // 高光：左上一道
  ctx.beginPath(); ctx.arc(-rx * .2, -ry * .76, rx * .07, 0, 7); ctx.fill();                                                                // 和一颗小点
  ctx.strokeStyle = 'rgba(255,255,255,.3)'; ctx.lineWidth = Math.max(1, rx * .07); ctx.beginPath(); ctx.ellipse(0, -ry * .08, rx * .8, ry * .82, 0, .3, 1.2); ctx.stroke();   // 右下一道淡反光
  ctx.restore();
}
/* 气球：一两只气球用细线拴在字尾，被「风」（字在往左走）吹得往右后方斜着飘，一直轻轻晃、上下浮；进场时吹起来（弹簧胀开）；
   约一半的弹幕走到一半会松手：气球先跟着往左滑一点、被空气拖住，浮力把它越拉越快地往上带走，线在下面甩。 */
FXN.balloon = function (ctx, x, now, sk, px, y, front) {
  if (front) return;
  const fs = x.m.fs, id = x.r.id, w = x.m.w, cy = y - fs * .36, A = E.look.opacity, tG = fxGone(x), homeL = fxHomeL(x);
  const nb = w > fs * 4.5 && hash(id, 3300) < .6 ? 2 : 1, relT = hash(id, 3301) < .5 ? x.t + (tG - x.t) * (.42 + .25 * hash(id, 3302)) : 1e9;
  const COLS = [BD.pink, BD.gold, BD.cream, BD.leaf, BD.mint, BD.rose], c0 = Math.floor(hash(id, 3303) * COLS.length);
  const ax = px + w + fs * .02, ay = cy + fs * .22, LW = Math.max(1, fs * .028);
  ctx.save(); ctx.lineCap = 'round';
  for (let b = nb - 1; b >= 0; b--) {
    const R = q => hash(id, 3310 + b * 19 + q), col = COLS[(c0 + b * 2) % COLS.length];
    const ry = fs * (.5 + .1 * R(1)), rx = ry * .84, Ls = fs * (1.7 + .5 * R(2) + b * .45), grow = spring(now - (x.t + .35 + b * .2), 13, .45); if (grow <= .01) continue;
    const th = t => .5 + .14 * R(3) - b * .24 + .16 * N1(id, 3400 + b * 50, t * .7) + .05 * Math.sin(t * 2.3 + R(4) * 6);   // 线和竖直方向的夹角（往右后方斜）
    const bob = t => fs * .07 * Math.sin(t * 1.9 + R(5) * 6), tr = relT + b * .12;
    let KX, KY, rot, al = A, S0x, S0y, S1x, S1y;
    if (now < tr) {
      const a = th(now); KX = ax + Math.sin(a) * Ls; KY = ay - Math.cos(a) * Ls + bob(now); rot = a * .7;
      const mx = (ax + KX) / 2, my = (ay + KY) / 2, dl = Math.hypot(KX - ax, KY - ay) || 1, bw = fs * (.12 + .1 * N1(id, 3500 + b * 50, now * .9));
      S0x = ax; S0y = ay; S1x = mx - (KY - ay) / dl * bw; S1y = my + (KX - ax) / dl * bw;   // 线被风吹得微微弯
    } else {
      const u = now - tr, a = th(tr), [dx, dy] = proj(-x.v, 0, 1.6, -fs * 5.5, u), sw = Math.sin(u * 2.2 + R(6) * 6);
      KX = homeL(tr) + w + fs * .02 + Math.sin(a) * Ls + dx + sw * fs * .25 * smooth(0, .6, u); KY = ay - Math.cos(a) * Ls + bob(tr) + dy;
      rot = a * .7 * Math.exp(-u * 1.5) + .12 * sw; al = A * (1 - smooth(2.2, 3, u));
      S0x = KX - Math.sin(u * 3 + R(7) * 6) * fs * .35; S0y = KY + Ls * .75; S1x = KX + sw * fs * .2; S1y = KY + Ls * .4;   // 松开的线垂在下面甩
    }
    if (al <= .01) continue;
    ctx.globalAlpha = al * Math.min(1, grow * 1.5);
    ctx.beginPath(); ctx.moveTo(S0x, S0y); ctx.quadraticCurveTo(S1x, S1y, KX, KY);
    ctx.strokeStyle = 'rgba(20,26,8,.35)'; ctx.lineWidth = LW + 1.6; ctx.stroke(); ctx.strokeStyle = 'rgba(255,250,236,.92)'; ctx.lineWidth = LW; ctx.stroke();
    drawBalloon(ctx, KX, KY, rx * grow, ry * grow, rot, col, al, fs);
  }
  ctx.restore(); ctx.globalAlpha = 1;
};
/* 生日帽：一顶小尖帽戴在一个字头上（七成是第一个字），歪一点；进场时从上面掉下来、落到字上压扁再弹回；
   之后每隔两三秒轻轻蹦一下（帽尖的绒球跟着甩，蹦到最高时帽尖闪一下光）。三种花样：粉底金条纹、薄荷底奶白圆点、金底粉条纹。 */
FXN.hat = function (ctx0, x, now, sk, px, y, front) {
  if (!front) return;
  const fs = x.m.fs, id = x.r.id, cy = y - fs * .36, A = E.look.opacity, on = fxOn(x, now);
  const chars = x.m.toks.filter(t => t.k === 'ch'); if (!chars.length || on <= .01) return;
  const R = q => hash(id, 3600 + q), tk = R(0) < .7 ? chars[0] : chars[Math.floor(R(1) * chars.length)];
  const H = fs * (.8 + .1 * R(2)), Wd = H * .64, bx = px + tk.x + tk.w * .5, by = cy - fs * .42, ud = now - (x.t + .3); if (ud < 0) return;
  let dy = 0, sq = 1, tilt = (R(3) < .5 ? -1 : 1) * (.12 + .18 * R(4)), hopTop = 0;
  if (ud < .32) { const p = ud / .32; dy = -fs * 2.2 * (1 - p * p); }                        // 掉下来
  else { const v = ud - .32, q = Math.exp(-v * 9) * Math.sin(v * 24); sq = 1 - .2 * q; tilt += .25 * q; }   // 落到字上压扁、弹回
  { let t = x.t + 1.7 + R(5) * 1.2, i = 0; while (t + .9 < now && i < 40) { t += 2 + 1.4 * hash(id, 3650 + i); i++; }   // 隔一阵蹦一下
    const v = now - t; if (v > 0 && v < .9) { if (v < .34) { const p = v / .34; dy -= fs * .3 * 4 * p * (1 - p); tilt += .16 * Math.sin(Math.PI * p) * (hash(id, 3680 + i) < .5 ? -1 : 1); hopTop = Math.exp(-(((p - .5) / .2) ** 2)); }
      else { const v2 = v - .34, q = Math.exp(-v2 * 10) * Math.sin(v2 * 26); sq *= 1 - .14 * q; } } }
  const vv = Math.floor(R(8) * 3), body = [BD.pink, BD.mint, BD.gold][vv], deco = [BD.gold, BD.cream, BD.pink][vv], pom = [BD.cream, BD.gold, BD.cream][vv];
  const ctx = ctx0; ctx.save(); ctx.globalAlpha = A * on; ctx.translate(bx, by + dy); ctx.rotate(tilt); ctx.scale(1 + (1 - sq) * .6, sq);
  const cone = new Path2D(); cone.moveTo(-Wd / 2, 0); cone.quadraticCurveTo(-Wd * .2, -H * .55, 0, -H); cone.quadraticCurveTo(Wd * .2, -H * .55, Wd / 2, 0); cone.ellipse(0, 0, Wd / 2, Wd * .15, 0, 0, Math.PI); cone.closePath();
  objShadow(ctx, fs); ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(20,26,8,.42)'; ctx.lineWidth = 2.2; ctx.stroke(cone); noShadow(ctx); ctx.fillStyle = body; ctx.fill(cone);
  ctx.save(); ctx.clip(cone);
  if (vv === 1) { ctx.fillStyle = deco; for (const [u, v, r] of [[-.28, -.18, .065], [.18, -.33, .06], [-.06, -.56, .055], [.3, -.08, .055], [-.02, -.12, .05], [.1, -.75, .04], [-.2, -.4, .045]]) { ctx.beginPath(); ctx.arc(u * Wd, v * H, r * H, 0, 7); ctx.fill(); } }
  else { ctx.strokeStyle = deco; ctx.lineWidth = H * .09; for (let k = -2; k <= 4; k++) { ctx.beginPath(); ctx.moveTo(-Wd, -H * k * .21 + Wd * .45); ctx.lineTo(Wd, -H * k * .21 - Wd * .45); ctx.stroke(); } }
  const sg = ctx.createLinearGradient(-Wd / 2, 0, Wd / 2, 0); sg.addColorStop(0, 'rgba(255,255,255,.26)'); sg.addColorStop(.45, 'rgba(255,255,255,0)'); sg.addColorStop(1, 'rgba(40,30,0,.2)');
  ctx.fillStyle = sg; ctx.fillRect(-Wd, -H * 1.1, Wd * 2, H * 1.4); ctx.restore();                          // 左亮右暗
  ctx.fillStyle = 'rgba(20,26,8,.3)'; for (let k = 0; k <= 6; k++) { const a = Math.PI * k / 6; ctx.beginPath(); ctx.arc(Math.cos(a) * Wd / 2, Math.sin(a) * Wd * .15, H * .085 + 1, 0, 7); ctx.fill(); }
  ctx.fillStyle = '#FFFBEF'; for (let k = 0; k <= 6; k++) { const a = Math.PI * k / 6; ctx.beginPath(); ctx.arc(Math.cos(a) * Wd / 2, Math.sin(a) * Wd * .15, H * .085, 0, 7); ctx.fill(); }   // 帽檐一圈毛边
  const ps = .25 * N1(id, 3700, now * 2.2) - tilt * .4 + (hopTop ? .2 * hopTop : 0), pxp = Math.sin(ps) * H * .1, pyp = -H - H * .05;
  ctx.fillStyle = 'rgba(20,26,8,.35)'; ctx.beginPath(); ctx.arc(pxp, pyp, H * .14 + 1.2, 0, 7); ctx.fill();
  ctx.fillStyle = pom; for (let k = 0; k < 7; k++) { const a = k / 7 * 6.28 + .3; ctx.beginPath(); ctx.arc(pxp + Math.cos(a) * H * .065, pyp + Math.sin(a) * H * .065, H * .075, 0, 7); ctx.fill(); }
  ctx.beginPath(); ctx.arc(pxp, pyp, H * .085, 0, 7); ctx.fill(); ctx.fillStyle = 'rgba(255,255,255,.6)'; ctx.beginPath(); ctx.arc(pxp - H * .04, pyp - H * .04, H * .035, 0, 7); ctx.fill();   // 绒球
  ctx.restore(); ctx.globalAlpha = 1;
  if (hopTop > .05) { const tx = bx + Math.sin(tilt) * H * sq, ty = by + dy - Math.cos(tilt) * H * sq * 1.05; fxStar(fxCtx(ctx0), tx, ty, fs * .5, A * hopTop * 1.1, .2, 4); }
};
/* 彩旗：字下面挂一串小三角旗（两头拴在字的左下、右下，中间垂下来），颜色轮换；进场时从左往右一面面「啪」地翻下来；
   之后每面旗被风吹得往后（右）斜、各自轻轻抖。 */
FXN.bunting = function (ctx, x, now, sk, px, y, front) {
  if (front) return;
  const fs = x.m.fs, id = x.r.id, w = x.m.w, cy = y - fs * .36, A = E.look.opacity, on = fxOn(x, now); if (on <= .01) return;
  const x0 = px - fs * .3, x1 = px + w + fs * .3, ya = cy + fs * .46, sag = fs * (.28 + .05 * N1(id, 3800, now * .8)) + w * .03;
  const n = Math.max(4, Math.round((x1 - x0) / (fs * .62))), COLS = [BD.pink, BD.cream, BD.gold, BD.leaf, BD.mint], c0 = Math.floor(hash(id, 3801) * 5);
  const unroll = smooth(x.t + .3, x.t + .3 + n * .06 + .3, now);
  ctx.save(); ctx.globalAlpha = A * on; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const LW = Math.max(1, fs * .028), xe = x0 + (x1 - x0) * unroll;
  ctx.beginPath(); ctx.moveTo(x0, ya); ctx.quadraticCurveTo((x0 + x1) / 2, ya + sag * 2, x1, ya);
  ctx.save(); ctx.beginPath(); ctx.rect(x0 - fs, ya - fs, xe - x0 + fs + 1, fs * 3); ctx.clip();
  ctx.beginPath(); ctx.moveTo(x0, ya); ctx.quadraticCurveTo((x0 + x1) / 2, ya + sag * 2, x1, ya);
  ctx.strokeStyle = 'rgba(20,26,8,.35)'; ctx.lineWidth = LW + 1.6; ctx.stroke(); ctx.strokeStyle = 'rgba(255,250,236,.92)'; ctx.lineWidth = LW; ctx.stroke(); ctx.restore();
  const fw = (x1 - x0) / n * .74, fh = fs * .46;
  for (const xx of [x0, x1]) { ctx.fillStyle = 'rgba(20,26,8,.4)'; ctx.beginPath(); ctx.arc(xx, ya, fs * .07 + 1, 0, 7); ctx.fill(); ctx.fillStyle = BD.gold; ctx.beginPath(); ctx.arc(xx, ya, fs * .07, 0, 7); ctx.fill(); }   // 两头的小钉
  for (let i = 0; i < n; i++) {
    const s = (i + .5) / n, X = x0 + (x1 - x0) * s, Y = ya + sag * 4 * s * (1 - s), slope = Math.atan2(4 * sag * (1 - 2 * s), x1 - x0);
    const p = now - (x.t + .35 + i * .06); if (p < 0) continue;
    const drop = spring(p, 14, .4), sw = .14 + .1 * N1(id, 3820 + i * 7, now * 1.6) + .05 * Math.sin(now * 7 + i * 1.7);   // 往后斜 + 抖
    ctx.save(); ctx.translate(X, Y); ctx.rotate(slope - sw * Math.min(1, drop)); ctx.scale(1, Math.max(.02, drop));
    const tri = new Path2D(); tri.moveTo(-fw / 2, 0); tri.lineTo(fw / 2, 0); tri.lineTo(0, fh); tri.closePath();
    ctx.strokeStyle = 'rgba(20,26,8,.4)'; ctx.lineWidth = 2; ctx.stroke(tri); ctx.fillStyle = COLS[(c0 + i) % 5]; ctx.fill(tri);
    ctx.fillStyle = 'rgba(40,30,0,.13)'; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(fw / 2, 0); ctx.lineTo(0, fh); ctx.closePath(); ctx.fill();   // 右半暗一点（折痕）
    ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.fillRect(-fw / 2, 0, fw, Math.max(1, fh * .07));                                                // 上沿折边
    ctx.restore();
  }
  ctx.restore(); ctx.globalAlpha = 1;
};
/* 蜡烛：一到三根细蜡烛插在字上（字是蛋糕），斜条纹；火苗是光（光层）：金白的芯 + 一层暖光 + 一圈淡光晕，一直轻轻抖，被风吹得往后（右）倒一点；
   约一半的弹幕走到后半段「吹蜡烛」：火苗一下子往后倒、缩没，冒一缕细烟（往上飘、往后散、慢慢淡），溅两三粒小火星。 */
shapeField('flame', g => { const p = new Path2D(); p.moveTo(0, -1); p.bezierCurveTo(.16, -.55, .5, -.15, .46, .3); p.bezierCurveTo(.42, .72, .2, .9, 0, .9); p.bezierCurveTo(-.2, .9, -.42, .72, -.46, .3); p.bezierCurveTo(-.5, -.15, -.16, -.55, 0, -1); p.closePath();
  g.globalAlpha = .5; g.fill(p); g.globalAlpha = 1; g.save(); g.translate(0, .38); g.scale(.48, .5); g.fill(p); g.restore(); }, 96, [[.03, 1.1], [.1, .5]]);
FXN.candle = function (ctx0, x, now, sk, px, y, front) {
  if (front) return;
  const ctx = fxCtx(ctx0), fs = x.m.fs, id = x.r.id, w = x.m.w, cy = y - fs * .36, A = E.look.opacity, on = fxOn(x, now), tG = fxGone(x);
  const chars = x.m.toks.filter(t => t.k === 'ch'); if (!chars.length || on <= .01) return;
  const nc = Math.min(chars.length, w > fs * 6 ? 3 : w > fs * 3.2 ? 2 : 1), blowT = hash(id, 3900) >= .5 ? x.t + (tG - x.t) * (.5 + .2 * hash(id, 3901)) : 1e9;   // 一半的弹幕吹蜡烛
  const STR = [[BD.cream, BD.pink], [BD.cream, BD.leaf], [BD.pink, '#FFFFFF'], [BD.gold, BD.cream]];
  for (let c = 0; c < nc; c++) {
    const R = q => hash(id, 3910 + c * 13 + q), tk = chars[Math.min(chars.length - 1, Math.floor((c + .25 + .5 * R(0)) / nc * chars.length))];
    const chh = fs * (.4 + .1 * R(1)), cw = fs * .15, bx = px + tk.x + tk.w * (.35 + .3 * R(2)), by = cy - fs * .28;   // 底插进字里一点（字画在上面，盖住蜡烛底）
    const rise = spring(now - (x.t + .3 + c * .12), 12, .5), top = by - chh * rise, [s1, s2] = STR[Math.floor(R(3) * STR.length)];
    if (rise <= .01) continue;
    ctx0.save(); ctx0.globalAlpha = A * on;
    ctx0.beginPath(); ctx0.roundRect(bx - cw / 2, top, cw, by - top, [cw * .35, cw * .35, 0, 0]);
    ctx0.lineWidth = 2; ctx0.strokeStyle = 'rgba(20,26,8,.42)'; ctx0.stroke(); ctx0.fillStyle = s1; ctx0.fill();
    ctx0.save(); ctx0.clip(); ctx0.strokeStyle = s2; ctx0.lineWidth = cw * .45; for (let k = -1; k < 9; k++) { const yy = top + k * cw * 1.25; ctx0.beginPath(); ctx0.moveTo(bx - cw, yy + cw * .9); ctx0.lineTo(bx + cw, yy - cw * .2); ctx0.stroke(); }
    const sg = ctx0.createLinearGradient(bx - cw / 2, 0, bx + cw / 2, 0); sg.addColorStop(0, 'rgba(255,255,255,.4)'); sg.addColorStop(.4, 'rgba(255,255,255,0)'); sg.addColorStop(1, 'rgba(40,30,0,.22)'); ctx0.fillStyle = sg; ctx0.fillRect(bx - cw, top, cw * 2, by - top); ctx0.restore();
    ctx0.strokeStyle = '#3A3020'; ctx0.lineWidth = Math.max(1, fs * .025); ctx0.lineCap = 'round'; ctx0.beginPath(); ctx0.moveTo(bx, top); ctx0.lineTo(bx + fs * .012, top - fs * .065); ctx0.stroke();   // 烛芯
    ctx0.restore();
    const bo = now - (blowT + c * .09), lit = smooth(x.t + .55 + c * .12, x.t + .85 + c * .12, now) * (bo < 0 ? 1 : 1 - smooth(0, .2, bo));
    const fx = bx + fs * .012, fy = top - fs * .05, lean = .2 + .1 * N1(id, 3950 + c * 7, now * 3) + (bo > 0 ? 1.1 * smooth(0, .12, bo) : 0);
    if (lit > .01) {                                                       // 火苗（光层）
      const fk = .88 + .14 * N1(id, 3960 + c * 7, now * 11), U = fs * .18 * (.7 + .3 * lit) * fk, cxF = fx + Math.sin(lean) * U * .9, cyF = fy - Math.cos(lean) * U * .9;
      fxHalo(ctx, cxF, cyF, fs * .75, A * on * .32 * lit * fk, 4);   // 光晕收小：纯白上大光晕会成一团橘色的影子
      shImg(ctx, 'flame', 4, cxF, cyF, U, A * on * 1.2 * lit * fk, lean, .85 + .15 * N1(id, 3970 + c, now * 7));
    }
    if (bo > 0 && bo < 1.7) {                                              // 吹灭：一缕细烟 + 两三粒火星
      const hS = fs * 1.5 * eOut3(Math.min(1, bo / 1.1)), fade = 1 - smooth(.5, 1.7, bo), pts = [];
      for (let s = 0; s <= 16; s++) { const q = s / 16; pts.push([fx + Math.sin(q * 5.5 + bo * 2.4 + R(4) * 6) * fs * .1 * q + x.v * .3 * q * Math.min(bo, 1.1), fy - hS * q]); }   // 越高的烟越早冒出来，往后散得越多
      ctx0.save(); ctx0.lineCap = 'round';
      for (let s = 0; s < 16; s++) { const q = s / 16, al = A * on * fade * .5 * (1 - q * .7) * smooth(0, .15, q + .05) * (1 - smooth(.6, 1.4, bo - q * .6));
        if (al <= .01) continue; ctx0.globalAlpha = al; ctx0.strokeStyle = 'rgba(236,236,228,1)'; ctx0.lineWidth = fs * (.035 + .06 * q); ctx0.beginPath(); ctx0.moveTo(pts[s][0], pts[s][1]); ctx0.lineTo(pts[s + 1][0], pts[s + 1][1]); ctx0.stroke(); }
      ctx0.restore();
      if (bo < .45) for (let m = 0; m < 3; m++) { const a2 = -1.2 + .5 * m + R(5 + m) * .4, d = fs * (.3 + .3 * R(8 + m)) * eOut3(Math.min(1, bo / .35)); fxPt(ctx, fx + Math.cos(a2) * d, fy + Math.sin(a2) * d + fs * .4 * bo * bo, fs * .018, A * (1 - bo / .45) * 1.2, 6, .2); }
    }
  }
  ctx0.globalAlpha = 1;
};
/* 礼物盒（一次性）：字整条进画面后，从一个字上「噗」地蹦出一个小礼物盒（弹簧胀大、落定）→ 晃两下 →
   盖子弹开、翻着飞走，盒口冒出一团金光、一束往上的光，几颗四角星和小光点往上撒 → 盒子缩小淡掉。全程约两秒，跟着字走。 */
FXM.gift = function (ctx0, x, ev, now, sk) {
  const fs = x.m.fs, sd = evSeed(x, ev), u = now - ev.t0, A = E.look.opacity, cy = x.y - fs * .36; if (u < 0 || u > 2.4) return;
  const ctx = fxCtx(ctx0), R = q => hash(sd, 4600 + q), tk = x.m.toks.find(t => t.i === ev.j) || x.m.toks[0];
  const bxW = fxHomeL(x)(ev.t0) + tk.x + tk.w / 2 - x.v * u, baseY = cy - fs * .5;
  const vv = Math.floor(R(0) * 3), body = [BD.pink, BD.mint, BD.cream][vv], rib = [BD.gold, BD.pink, BD.rose][vv], lid = mixHex(body, '#FFFFFF', .2);
  const S = fs * .8, Hb = S * .78, pop = spring(u, 11, .42), out = 1 - smooth(1.55, 2.1, u), sc = pop * (1 - .3 * smooth(1.55, 2.1, u)), rise = fs * .5 * eOut3(Math.min(1, u / .3));
  const TO = .8, shake = u > .38 && u < TO ? Math.sin((u - .38) * 40) * .13 * Math.sin(Math.PI * (u - .38) / (TO - .38)) : 0;
  const lo = u - TO, topY = baseY - rise - Hb * sc;
  ctx0.save(); ctx0.globalAlpha = A * out; ctx0.translate(bxW, baseY - rise); ctx0.rotate(shake); ctx0.scale(sc, sc); ctx0.lineJoin = 'round';
  objShadow(ctx0, fs); ctx0.strokeStyle = 'rgba(20,26,8,.42)'; ctx0.lineWidth = 2 / Math.max(.3, sc); ctx0.beginPath(); ctx0.roundRect(-S / 2, -Hb, S, Hb, S * .06); ctx0.stroke(); noShadow(ctx0);
  ctx0.fillStyle = body; ctx0.fill(); ctx0.fillStyle = 'rgba(40,30,0,.12)'; ctx0.fillRect(S * .3, -Hb, S * .2, Hb);
  ctx0.fillStyle = rib; ctx0.fillRect(-S * .09, -Hb, S * .18, Hb);
  if (lo > 0) { ctx0.fillStyle = 'rgba(255,236,160,.85)'; ctx0.fillRect(-S / 2 + 2, -Hb, S - 4, Math.max(1.5, S * .06)); }   // 盒口亮
  let lx = 0, ly = 0, lr = 0, la = 1;
  if (lo > 0) { const [dx, dy] = proj(fs * (2 + 1.5 * R(1)), -fs * 6, 2, fs * 14, lo); lx = dx / Math.max(.3, sc); ly = dy / Math.max(.3, sc); lr = lo * (5 + 3 * R(2)); la = 1 - smooth(.3, .65, lo); }
  if (la > .01) {
    ctx0.save(); ctx0.translate(lx, -Hb + ly); ctx0.rotate(lr); ctx0.globalAlpha = A * out * la;
    ctx0.strokeStyle = 'rgba(20,26,8,.42)'; ctx0.lineWidth = 2 / Math.max(.3, sc);
    ctx0.beginPath(); ctx0.ellipse(-S * .17, -S * .28, S * .17, S * .09, -.5, 0, 7); ctx0.stroke(); ctx0.fillStyle = rib; ctx0.fill();
    ctx0.beginPath(); ctx0.ellipse(S * .17, -S * .28, S * .17, S * .09, .5, 0, 7); ctx0.stroke(); ctx0.fill();
    ctx0.beginPath(); ctx0.roundRect(-S * .56, -S * .2, S * 1.12, S * .2, S * .05); ctx0.stroke(); ctx0.fillStyle = lid; ctx0.fill();
    ctx0.fillStyle = rib; ctx0.fillRect(-S * .09, -S * .2, S * .18, S * .2);
    ctx0.beginPath(); ctx0.arc(0, -S * .24, S * .065, 0, 7); ctx0.fillStyle = mixHex(rib, '#3A3A10', .15); ctx0.fill();
    ctx0.restore();
  }
  ctx0.restore(); ctx0.globalAlpha = 1;
  if (lo > 0) {                                                           // 光
    const fl = Math.exp(-(((lo - .05) / .12) ** 2)), my = topY;
    fxHalo(ctx, bxW, my, fs * 1.6, A * (.25 + .4 * fl) * out, 4); fxPt(ctx, bxW, my, fs * .1, A * 1.5 * fl, 4, .6);
    fxTail(ctx, bxW, my, -Math.PI / 2, fs * 1.8 * eOut3(Math.min(1, lo / .3)), fs * .35, A * .55 * (1 - smooth(.2, .9, lo)), 4, 'plume');
    for (let i = 0; i < 12; i++) {
      const Rr = j => hash(sd, 4700 + i * 9 + j), ang = -Math.PI / 2 + (Rr(0) - .5) * 1.9, sp = fs * (3 + 3.5 * Rr(1)), lf = .7 + .6 * Rr(2), v2 = lo - Rr(3) * .08; if (v2 < 0 || v2 > lf) continue;
      const [ax, ay] = proj(Math.cos(ang) * sp, Math.sin(ang) * sp, 3, fs * 2, v2), X = bxW + ax + x.v * .15 * v2, Y = my + ay, q = v2 / lf, [tw] = fxTw(sd, 4800 + i, v2, 7), h = Rr(4) < .55 ? 4 : Rr(4) < .8 ? 3 : .3;
      const b = A * smooth(0, .04, v2) * (1 - smooth(.5, 1, q)) * tw;
      if (Rr(5) < .35) fxStar(ctx, X, Y, fs * (.32 + .22 * Rr(6)) * (1 - .4 * q), b * 1.2, (Rr(7) - .5) * .4 + q * .6, h);
      else fxPt(ctx, X, Y, fs * (.022 + .016 * Rr(6)), b * 1.3, h, Rr(7) * .85, Rr(8));
    }
  }
};
FX_NAME.balloon = '气球'; FX_NAME.hat = '生日帽'; FX_NAME.bunting = '彩旗'; FX_NAME.candle = '蜡烛'; FX_NAME.gift = '礼物盒';
