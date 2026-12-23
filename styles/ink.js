/*
 * 画风包 —— 水墨淡彩（styles/ink.js）
 * 国风水墨：宣纸底、三层远山淡墨、朱砂落日、题款印章；玩家机是墨线勾勒的留白淡彩，敌机是墨块，僚机是一笔"圆相"墨圈，
 * Boss 是团龙式墨龙（盘曲正中的宝珠当核心）/ 太极罗盘 / 写意的鹰。造型取自画风探索的示意稿（docs/style-exploration，分支
 * feature/style-exploration 上的 ink.js）。
 *
 * 画风包只用 GFX / BG 的对外接口，不读游戏状态；须在 gfx.js、backgrounds.js 之后、game.js 之前加载。
 * 这里用到的项：player / option / bolt / eb / powerup / enemy 各精灵 · ENEMY_ART（喷口 + fx）/ BOSS_ART ·
 * flame / glow / bossCore / particle / grazeRing 画法 · playerJets / playerLights · hoverCore / optionRing 关 · iconScale / iconStep ·
 * 背景（经 BG.addStyle）：六片空域各是"宣纸 + 日 / 月"的一张不透明底图，三层远山（淡墨 + 皴 + 山脚的雾）按各自的速度下卷，
 * 另有雁阵 / 雨 / 雪，题款印章单成一张小图压在远山之上。
 * 随机数全部用自带种子的伪随机数，不占用游戏逻辑的随机流。
 * 浅色纸底上的取舍：敌弹全是朱砂（带深色边），玩家弹是石青；game.js 的白闪在纸底上会"闪没"，所以 Boss 的受击 / 蓄力闪换成
 * 调过色的剪影（见 tintOf），自爆机锁定后另加一圈朱砂环示警。
 * 开销：逐帧只贴预渲染的精灵（机体 / 尾焰 / 远山）与缓存的柔光，毛笔线只留给龙须这类会动的小件；整层的贴图吸附到设备像素
 * （落在小数位置上要走重采样，软件渲染下慢一个量级）。
 */
(() => {
  'use strict';
  const { spr, blit, tint, clamp, dot, makeLayer } = GFX;
  const K = 'ink.'; // 精灵键前缀
  const TAU = Math.PI * 2;
  // 色板：墨、石青、朱砂、宣纸；题款用楷体，没有就落到系统衬线 / 黑体
  const INK = '#1b1a22', QING = '#3f6f9c', LV = '#4f9a86', ZHU = '#cf4a30', PAPER = '#f3ecd8', WHITE = '#fbf5e6';
  const KAI = '"Noto Serif CJK SC", "STKaiti", "KaiTi", "Kaiti SC", "Songti SC", "SimSun", "Noto Sans CJK SC", serif';
  let ctx, W, H, POWERUP_TYPES; // 由 game.js 启动时经 GFX.init() 注入
  function init(deps) { ({ ctx, W, H, POWERUP_TYPES } = deps); }

  // 固定种子的伪随机数（mulberry32）：只用来摆背景里的水渍、山脊、远山
  function rng(seed) {
    let s = (seed >>> 0) || 1;
    return () => {
      s = (s + 0x6D2B79F5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  let zseed = 53;
  const zrand = () => (zseed = zseed * 16807 % 2147483647) / 2147483647; // 太极盘阶段 3 的电弧用（不碰游戏随机流）

  // ---- 笔墨小工具 ----
  const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; };
  const lerp = (a, b, k) => a + (b - a) * k;
  const mir = (pts) => pts.concat(pts.slice().reverse().map(([x, y]) => [-x, y])); // 一侧的关键点 → 左右对称的闭合轮廓
  // 过点的平滑闭合曲线（Catmull-Rom 转贝塞尔）：淡彩铺底、墨块的轮廓
  function smooth(c, pts) {
    const n = pts.length, g = (a, b) => pts[((a % n) + n) % n][b];
    c.beginPath(); c.moveTo(pts[0][0], pts[0][1]);
    for (let i = 0; i < n; i++) {
      c.bezierCurveTo(g(i, 0) + (g(i + 1, 0) - g(i - 1, 0)) / 6, g(i, 1) + (g(i + 1, 1) - g(i - 1, 1)) / 6,
        g(i + 1, 0) - (g(i + 2, 0) - g(i, 0)) / 6, g(i + 1, 1) - (g(i + 2, 1) - g(i, 1)) / 6, g(i + 1, 0), g(i + 1, 1));
    }
    c.closePath();
  }
  // 沿 Catmull-Rom 样条采样的折线，供逐段变宽的毛笔线用；m = 每段采样数。close = true 首尾相接（闭合轮廓）
  function curve(pts, m = 6, close = false) {
    const n = pts.length, g = (i) => close ? pts[((i % n) + n) % n] : pts[Math.max(0, Math.min(n - 1, i))], out = [];
    for (let i = 0; i < (close ? n : n - 1); i++) {
      const p0 = g(i - 1), p1 = g(i), p2 = g(i + 1), p3 = g(i + 2);
      const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6], c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
      for (let j = 0; j < m; j++) { const t = j / m, u = 1 - t; out.push([0, 1].map((b) => u * u * u * p1[b] + 3 * u * u * t * c1[b] + 3 * u * t * t * c2[b] + t * t * t * p2[b])); }
    }
    out.push((close ? pts[0] : pts[n - 1]).slice());
    return out;
  }
  // 毛笔线：折线逐段描（浓墨，接头处那点叠深正是笔意），taper = true 时线宽沿路径从 w0 渐变到 w1（收尖）
  function brush(c, pts, w0, w1 = w0, col = INK, alpha = 0.92, taper = false) {
    c.strokeStyle = col; c.lineCap = 'round'; c.lineJoin = 'round'; c.globalAlpha = alpha;
    const n = pts.length - 1;
    for (let i = 0; i < n; i++) {
      c.lineWidth = taper ? lerp(w0, w1, (i + 0.5) / n) : w0;
      c.beginPath(); c.moveTo(pts[i][0], pts[i][1]); c.lineTo(pts[i + 1][0], pts[i + 1][1]); c.stroke();
    }
    c.globalAlpha = 1;
  }
  // 单笔渐细的淡墨：整笔画成一条带圆头的闭合路径、一次填充——半透明的线逐段描会在接头处叠深成一串珠子
  function taper(c, pts, r0, r1, col, alpha = 1) {
    const n = pts.length, L = [], R = [];
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1, r = lerp(r0, r1, i / (n - 1));
      L.push([pts[i][0] - dy / d * r, pts[i][1] + dx / d * r]);
      R.push([pts[i][0] + dy / d * r, pts[i][1] - dx / d * r]);
    }
    const cap = (p, q, r, k) => { const a = Math.atan2(p[1] - q[1], p[0] - q[0]); for (let j = 1; j < 8; j++) { const t = a + k * (Math.PI / 2 + Math.PI * j / 8); c.lineTo(p[0] + Math.cos(t) * r, p[1] + Math.sin(t) * r); } };
    c.beginPath(); c.moveTo(L[0][0], L[0][1]);
    for (let i = 1; i < n; i++) c.lineTo(L[i][0], L[i][1]);
    cap(pts[n - 1], pts[n - 2], r1, 1);                                   // 末端：从左侧绕到右侧
    for (let i = n - 1; i >= 0; i--) c.lineTo(R[i][0], R[i][1]);
    cap(pts[0], pts[1], r0, -1);                                          // 起端：从右侧绕回左侧
    c.closePath(); c.fillStyle = rgba(col, alpha); c.fill();
  }
  // 淡彩平涂：颜色带透明度铺底，再沿轮廓描一圈稍深的边（水色在边缘沉积的效果）
  function wash(c, pts, col, a = 0.6, edge = 0.35) {
    smooth(c, pts);
    c.fillStyle = rgba(col, a); c.fill();
    if (edge) { c.strokeStyle = rgba(col, edge); c.lineWidth = 1.6; c.stroke(); }
  }
  // 墨块：浓墨填形，里面留几道纸色当"飞白"
  function inkFill(c, pts) {
    smooth(c, pts);
    c.fillStyle = rgba(INK, 0.95); c.fill();
    c.save(); c.clip();
    c.strokeStyle = rgba(PAPER, 0.13); c.lineWidth = 1.6;
    for (const dx of [-9, -3, 4, 10]) { c.beginPath(); c.moveTo(dx, -36); c.lineTo(dx + 2, 36); c.stroke(); }
    c.restore();
  }
  const path = (c, pts) => { c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]))); c.closePath(); };
  const ring = (c, x, y, r, col, w) => { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.arc(x, y, r, 0, TAU); c.stroke(); };
  // 精灵：painter 在以中心为原点的坐标系里作画
  const PAINTERS = {}; // key → painter（生成调色剪影时再画一遍）
  function sprite(key, w, h, pad, painter) {
    PAINTERS[key] = painter;
    return spr(K + key, w, h, pad, (c) => { c.lineJoin = 'round'; c.lineCap = 'round'; painter(c); });
  }
  // 调色剪影：整只机体的形状填成一种颜色，挂在精灵上按需生成。纸底上的白闪会"闪没"——掠袭者蓄力时闪成朱砂、
  // 受击时冲淡成纸色，既看得清又不脱出水墨的用色
  function tintOf(s, key, col) {
    const id = 'tint:' + col;
    if (!s[id]) {
      const cv = document.createElement('canvas'), k = GFX.dpr; // 与 sprite() 同一套变换
      cv.width = s.cv.width; cv.height = s.cv.height;
      const c = cv.getContext('2d');
      c.scale(k, k); c.translate(s.w / 2, s.h / 2); c.lineJoin = 'round'; c.lineCap = 'round'; PAINTERS[key](c);
      c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'source-in'; c.fillStyle = col; c.fillRect(0, 0, cv.width, cv.height);
      s[id] = cv;
    }
    return s[id];
  }
  // 淡彩：把 game.js 给的颜色（各机在精致画风下的配色）收成矿物颜料的色相——饱和度收到五成、亮度夹在中等偏暗的一段，
  // 合成色（爆炸里的亮紫、品红）摆在宣纸上太跳；没有色相的白就当留白、灰就当墨
  const PIG = {};
  function pigment(hex) {
    if (!PIG[hex]) {
      const n = parseInt(hex.slice(1), 16), r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
      let h = 0;
      if (d) { h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; }
      const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
      PIG[hex] = s < 0.15 ? (l > 0.8 ? WHITE : INK) : `hsl(${Math.round(h)} ${Math.round(Math.min(s, 0.5) * 100)}% ${Math.round(clamp(l, 0.32, 0.56) * 100)}%)`;
    }
    return PIG[hex];
  }

  // ---- 逐帧画法 ----
  // 柔光：白心 → 基色 → 透明的径向渐变，按颜色缓存后缩放着画——在纸上是水色洇开；明亮的底色上加色混合只会发白，所以用普通混合
  const GLOWS = {};
  function glow(x, y, r, hex, alpha = 1) {
    if (!(r > 0)) return; // 半径不是正数（如调用方给了 NaN）就不画，不让一次坏参数中断整帧
    let cv = GLOWS[hex];
    if (!cv) {
      cv = GLOWS[hex] = document.createElement('canvas');
      cv.width = cv.height = 64;
      const c = cv.getContext('2d'), g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
      g.addColorStop(0, tint(hex, 0.35, 0.6)); g.addColorStop(0.45, tint(hex, -0.05, 0.3)); g.addColorStop(1, tint(hex, 0, 0));
      c.fillStyle = g; c.fillRect(0, 0, 64, 64);
    }
    const a = ctx.globalAlpha;
    ctx.globalAlpha = a * alpha;
    ctx.drawImage(cv, x - r, y - r, r * 2, r * 2);
    ctx.globalAlpha = a;
  }
  function invalidate() { for (const k of Object.keys(GLOWS)) delete GLOWS[k]; }
  // 尾焰：三道渐细的淡墨（中间一道最长），一律淡墨（game.js 传进来的是各机在精致画风下的颜色，这里不用）。
  // 预渲染成"单位长度"的精灵（按焰宽缓存），每帧只贴图并按实际长度纵向缩放
  const FL = 12; // 单位长度（逻辑像素）
  function flame(x, y, len, wid, hex, dir = 1, alpha = 1) {
    if (!(len > 0)) return;
    const s = sprite('flame:' + wid, wid * 2 + 6, FL, 4, (c) => {
      for (const [k, dx, r] of [[0.62, -0.36, 0.42], [1, 0, 0.46], [0.62, 0.36, 0.42]]) taper(c, [[dx * wid, 0.5], [dx * wid * 1.5, FL * k]], wid * r, 0.3, '#5a6480', 0.42);
    });
    const a = ctx.globalAlpha;
    ctx.globalAlpha = a * alpha;
    ctx.save();
    ctx.translate(x, y); ctx.scale(1, dir * len / FL); // 焰体从喷口 (0,0) 向 +y 伸出去
    ctx.drawImage(s.cv, -s.w / 2, -s.h / 2, s.w, s.h);
    ctx.restore();
    ctx.globalAlpha = a;
  }
  // Boss 核心弱点：阶段配色（琥珀 → 橙 → 红）与脉冲节奏和精致画风一致（这是玩法提示），画成墨边的宝珠
  function bossCore(x, y, r, phase, t) {
    if (!(r > 0)) return;
    const col = phase === 3 ? '#ff3b3b' : phase === 2 ? '#ff7a3b' : '#ffb13b';
    const k = r * (1 + Math.sin(t * 0.12) * 0.15);
    glow(x, y, r * 2.8, ZHU, 0.45);
    ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(x, y, k + 1.8, 0, TAU); ctx.fill();
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, k, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(201,138,44,0.9)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(x, y, k * 0.56, 0, TAU); ctx.stroke();
    ctx.fillStyle = WHITE; ctx.beginPath(); ctx.arc(x - k * 0.34, y - k * 0.36, k * 0.2, 0, TAU); ctx.fill();
  }
  // 粒子：火点 / 光尘 = 墨边的淡彩圆点，火花 = 淡彩短线，冲击波 = 墨线夹一道淡彩环，烟团 = 洇开的淡墨，碎片 = 小墨块。
  // 颜色一律经 pigment() 收成颜料色；闪光返回 false（默认画法只调柔光）
  function particle(p, a) {
    const k = p.kind;
    if (k === 'flash') return false;
    const ga = ctx.globalAlpha, col = pigment(p.color);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    if (k === 'ring') { // 冲击波：由 r0 扩散到 size，越扩越细越淡
      ctx.globalAlpha = ga * a * 0.8;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r0 + (p.size - p.r0) * (1 - p.life), 0, TAU);
      ctx.strokeStyle = INK; ctx.lineWidth = 3.4 + p.life * 3; ctx.stroke();
      ctx.strokeStyle = col; ctx.lineWidth = 1.4 + p.life * 3; ctx.stroke();
    } else if (k === 'smoke') { // 烟团：渐大渐淡的一团淡墨
      const r = p.size * (2 - p.life) * 2.2;
      ctx.globalAlpha = ga * a * 0.5;
      ctx.drawImage(puff().cv, p.x - r, p.y - r, r * 2, r * 2);
    } else if (k === 'shard') { // 碎片：自转的小墨块
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.globalAlpha = ga * a;
      ctx.beginPath(); ctx.moveTo(p.size, 0); ctx.lineTo(-p.size * 0.7, p.size * 0.55); ctx.lineTo(-p.size * 0.4, -p.size * 0.6); ctx.closePath();
      ctx.fillStyle = col === WHITE ? INK : col; ctx.fill();
      ctx.restore();
    } else if (k === 'spark') { // 火花：沿速度方向拖出的短线
      ctx.globalAlpha = ga * a; ctx.strokeStyle = col; ctx.lineWidth = p.size;
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 2.5, p.y - p.vy * 2.5); ctx.stroke();
    } else { // 火点 / 光尘：随生命收缩
      const r = p.size * (0.4 + 0.6 * p.life) * (k === 'mote' ? 0.9 : 1.15);
      ctx.globalAlpha = ga * a; ctx.fillStyle = INK;
      ctx.beginPath(); ctx.arc(p.x, p.y, r + 0.8, 0, TAU); ctx.fill();
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = ga;
    return true;
  }
  // 烟团精灵：中心浓、边缘散的一团淡墨（没有边——烟在纸上是一团洇开的水痕）
  function puff() {
    return sprite('puff', 36, 36, 2, (c) => {
      const g = c.createRadialGradient(0, 0, 1, 0, 0, 17);
      g.addColorStop(0, rgba('#3a3f55', 0.55)); g.addColorStop(0.6, rgba('#3a3f55', 0.28)); g.addColorStop(1, rgba('#3a3f55', 0));
      c.fillStyle = g; c.fillRect(-18, -18, 36, 36);
    });
  }
  // 擦弹圈闪光：沿擦弹圈的一道石青细环（精致画风是发光的白圈），随闪光强度淡去
  function grazeRing(x, y, r, f) {
    const a = ctx.globalAlpha;
    ctx.globalAlpha = a * f * 0.75;
    ring(ctx, x, y, r, QING, 2.4);
    ctx.globalAlpha = a;
  }

  // ---- 玩家机（机头朝上）：留白机身 + 石青机翼 + 朱砂一道，墨线勾边。机翼的淡彩跟着涂装走（双人版 P2 银白机是石绿）----
  function player(skin) {
    const wc = skin.key === 'silver' ? LV : QING, gc = skin.key === 'silver' ? '#2f6f62' : '#27537f';
    return sprite('player:' + skin.key, 46, 56, 6, (c) => {
      c.scale(0.76, 0.86); // 示意稿的机体按命中框（42×50）收一收
      const wing = mir([[4, -4], [24, 11], [27, 16], [8, 13], [5, 8]]), tail = mir([[2, 15], [14, 25], [13, 28.5], [3, 25]]);
      const fus = mir([[0, -28], [3.6, -17], [4.8, -4], [4.6, 14], [3, 23], [0, 24]]), canopy = mir([[0, -22.5], [2.9, -14.5], [0, -7]]);
      wash(c, tail, wc, 0.5); brush(c, curve(tail, 6, true), 1.8);
      wash(c, wing, wc, 0.64); brush(c, curve(wing, 6, true), 2.1);
      wash(c, mir([[19.5, 9.2], [25, 12.6], [26.6, 15.8], [21.5, 14.4]]), ZHU, 0.85, 0.2);            // 翼尖朱砂
      smooth(c, fus); c.fillStyle = WHITE; c.fill();                                                     // 机身留白
      wash(c, mir([[1.4, -14], [4.6, -2], [4.4, 16], [1, 22]]), '#56607e', 0.22, 0);                    // 一侧淡墨
      brush(c, curve(fus, 6, true), 2.3);
      wash(c, canopy, gc, 0.85, 0.3); brush(c, curve(canopy, 6, true), 1.5);
      brush(c, [[-1.2, -19.5], [-1.2, -14]], 1.2, 1.2, WHITE, 0.9);                                       // 座舱高光
      brush(c, [[0, -5], [0, 21]], 1.1, 1.1, INK, 0.5);                                                   // 机脊线
      brush(c, [[-4.5, 16.5], [4.5, 16.5]], 3, 3, ZHU, 0.8);                                              // 朱砂识别带
      brush(c, [[-2.6, 24.5], [2.6, 24.5]], 4, 4, INK, 0.95);                                             // 喷口
    });
  }
  // 僚机：一笔"圆相"——石青的圆点、墨圈、一点留白
  const option = () => sprite('option', 17, 17, 4, (c) => {
    c.scale(0.8, 0.8);
    dot(c, 0, 0, 7, rgba(QING, 0.55)); ring(c, 0, 0, 7, INK, 1.7); dot(c, -1.5, -1.5, 2.4, WHITE);
  });
  // 玩家弹：墨线勾边的石青柳叶形 + 一道留白；僚机小弹是同一片柳叶的缩小版（P2 银白机的主弹是石绿）
  const BOLT_COL = { '#ffe066': QING, '#7fd0ff': QING, '#cfe2ff': LV };
  const LEAF = [[0, -12], [3.2, -4], [3, 8], [0, 12], [-3.2, 8], [-3.2, -4]]; // 柳叶形（高 25）
  function bolt(w, h, hex) {
    const col = BOLT_COL[hex] || pigment(hex), k = w <= 3 ? 0.58 : 0.98;
    return sprite('bolt:' + k + 'x' + h + col, w, h, 6, (c) => {
      c.scale(k, h / 25);
      wash(c, LEAF, col, 0.92, 0.5); brush(c, curve(LEAF, 4, true), 1.5);
      brush(c, [[-0.6, -7], [-0.6, 6]], 1.5, 1.5, WHITE, 0.9);
    });
  }
  // 敌弹：朱砂的圆珠 + 深朱的边 + 一点留白——浅色纸底上最跳的颜色只留给它
  const eb = () => sprite('eb', 16, 16, 4, (c) => {
    dot(c, 0, 0, 4.6, ZHU); ring(c, 0, 0, 4.6, '#9c2f1f', 1.3); dot(c, -1.7, -1.8, 1.7, WHITE);
  });
  // 道具：印章——朱 / 绿 / 赭的印底上一块留白，字取印底色；印泥不匀（P / S / B）
  const SEAL = { P: '#c8402c', S: '#3f8f74', B: '#a8562a' };
  function powerup(type) {
    const d = POWERUP_TYPES[type], col = SEAL[d.label] || SEAL.P;
    return sprite('powerup:' + d.label, 30, 30, 3, (c) => {
      c.fillStyle = col;
      c.beginPath(); if (c.roundRect) c.roundRect(-13, -13, 26, 26, 4); else c.rect(-13, -13, 26, 26);
      c.fill();
      const q = rng(d.label.charCodeAt(0));
      c.fillStyle = rgba(PAPER, 0.5);
      for (let i = 0; i < 26; i++) c.fillRect(-13 + q() * 26, -13 + q() * 26, 1 + q() * 1.5, 1);
      c.fillStyle = WHITE; c.fillRect(-9.5, -9.5, 19, 19);
      c.fillStyle = col; c.font = '700 17px ' + KAI; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(d.label, 0, 1);
    });
  }

  // ---- 敌机（机头朝下）：墨块 + 纸色线 + 朱砂记。示意稿的形体按各自的命中框缩放 ----
  const arcPts = (cx, cy, r, a0, a1, n) => Array.from({ length: n + 1 }, (_, i) => [cx + Math.cos(a0 + (a1 - a0) * i / n) * r, cy + Math.sin(a0 + (a1 - a0) * i / n) * r]);
  const ENEMY_SPR = {
    scout: () => sprite('enemy:scout', 36, 34, 5, (c) => { // 圆三角翼的墨块
      c.scale(0.8, 0.8);
      inkFill(c, mir([[0, 20], [8, 11], [20, 4], [13, -8], [4, -15], [0, -16]]));
      brush(c, curve([[-15, 1], [0, 9], [15, 1]]), 1.4, 1.4, PAPER, 0.85);
      dot(c, 0, 2.5, 2.8, ZHU);
    }),
    fighter: () => sprite('enemy:fighter', 46, 42, 5, (c) => { // 蝙蝠翼的墨块
      c.scale(0.74, 1);
      inkFill(c, mir([[0, 19], [7, 10], [24, 7], [28, -2], [10, -9], [5, -18], [0, -18]]));
      brush(c, [[-20, 2.5], [-7, 4.5]], 1.3, 1.3, PAPER, 0.8);
      brush(c, [[7, 4.5], [20, 2.5]], 1.3, 1.3, PAPER, 0.8);
      brush(c, [[0, -12], [0, 12]], 1.1, 1.1, PAPER, 0.55);
      dot(c, 0, -3, 3, ZHU);
    }),
    heavy: () => sprite('enemy:heavy', 62, 58, 5, (c) => { // 宽翼炮艇
      c.scale(0.76, 0.8);
      inkFill(c, mir([[0, 8], [10, -2], [36, 9], [38, 15], [12, 13]]));
      inkFill(c, mir([[0, 33], [10, 26], [14.5, 8], [13, -20], [7, -31], [0, -33]]));
      brush(c, [[-12, -6], [12, -6]], 2, 2, PAPER, 0.7);
      brush(c, [[-12, 1], [12, 1]], 2, 2, PAPER, 0.7);
      dot(c, 0, 19, 4.6, ZHU); ring(c, 0, 19, 4.6, PAPER, 1.2);
      for (const dx of [-22, 22]) brush(c, [[dx, -2], [dx, -17]], 5, 5, INK, 1); // 翼上的两笔粗墨（发动机）
    }),
    turret: () => sprite('enemy:turret', 52, 52, 0, (c) => { // 一笔"圆相"墨圈 + 四颗墨点：game.js 让整只悬浮炮缓慢自转，圈与墨点跟着转
      c.scale(0.72, 0.72);
      brush(c, arcPts(0, 0, 21, 0, TAU * 0.93, 40), 7, 2.2, INK, 0.9, true);
      for (let i = 0; i < 4; i++) dot(c, Math.cos(i * Math.PI / 2) * 32, Math.sin(i * Math.PI / 2) * 32, 2.6, INK);
    }),
    diver: () => sprite('enemy:diver', 30, 38, 5, (c) => { // 朱砂的小飞镖 + 两道墨箍，机头随行进方向旋转
      c.scale(1.25, 0.8);
      const body = mir([[0, 21], [8, 12], [9.5, -5], [6, -15], [0, -19]]);
      smooth(c, body); c.fillStyle = rgba(ZHU, 0.9); c.fill();
      brush(c, curve(body, 6, true), 1.8);
      brush(c, [[-8.8, -5], [8.8, -5]], 3.2, 3.2, INK, 0.9);
      brush(c, [[-7.4, -11.5], [7.4, -11.5]], 3.2, 3.2, INK, 0.9);
    })
  };
  const enemy = (type) => ENEMY_SPR[type]();
  // 逐帧的小部件（在敌机自己的坐标系里、机身之上）：悬浮炮的朱砂核心（圆圈在转、核心在正中，不用转回去）
  function turretFx(e, time) {
    glow(0, 0, 13 + Math.sin(time / 130) * 2, ZHU, 0.45);
    dot(ctx, 0, 0, 3.9, ZHU); ring(ctx, 0, 0, 3.9, '#9c2f1f', 1);
  }
  // 自爆机锁定后 game.js 让整机闪白——白飞镖在纸底上等于闪没了：同一拍加一圈朱砂环，蓄力示警不能丢
  function diverFx(e, time) {
    if (e.locked && Math.floor(time / 80) % 2 === 0) {
      ctx.globalAlpha = 0.9; ring(ctx, 0, 0, 17, ZHU, 2.4);
      for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; dot(ctx, Math.cos(a) * 22, Math.sin(a) * 22, 1.7, INK); }
      ctx.globalAlpha = 1;
    }
  }
  const ENEMY_ART = { // jets：喷口 [x, y, 焰宽]（逻辑坐标，画在机身上层之下）
    scout: { jets: [[0, -11, 4]] },
    fighter: { jets: [[0, -16, 4.5]] },
    heavy: { jets: [[-16.7, -13, 5], [16.7, -13, 5]] },
    diver: { jets: [[0, -14, 4]], fx: diverFx },
    turret: { jets: [], fx: turretFx }
  };

  // ---- Boss ----
  // 旗舰：团龙式的墨龙（头朝下），盘曲正中的宝珠是核心弱点。示意稿的龙身是圆的，这里竖向压扁（KY）好放进 160×110 的命中框，
  // 再整体下移 DY——宝珠太靠上会被血条压住（Boss 巡航在 y≈120，血条占 y 77–95）。龙头放宽压短（HX, HY）：头要够大才压得住场，
  // 又不能探出命中框下沿太多（玩家弹一到命中框下沿就没了）；两只前爪伸向下方的两角，把命中框的下半也占上
  const KY = 0.5, DY = 4, HX = 1.2, HY = 0.8;
  const NECK = DY + 34 * KY;                                                        // 颈根 = 龙头的轴心
  const PEARL = DY - 25 * KY;                                                       // 宝珠（核心弱点）挂在龙身盘出的洞里，再往上会被血条压住
  const headXf = (c, x = 0, y = 0) => { c.translate(x, y + NECK); c.scale(HX, HY); c.translate(0, -38); }; // 龙头的坐标系（预渲染与逐帧的龙须共用）
  const coil = [[0, 34], [-30, 38], [-58, 24], [-74, 0], [-72, -30], [-54, -56], [-26, -72], [0, -80]]; // 左半身：自颈至尾
  const coilW = [13, 15, 15, 14, 12, 10, 7, 4];                                                          // 各处的半粗
  // 爪：自 (x, y) 朝 ang 方向先伸出一截小腿（长 arm），再张开三指（各长 len），指端留白
  function claw(c, x, y, ang, arm, len, w) {
    const bx = x + Math.cos(ang) * arm, by = y + Math.sin(ang) * arm;
    brush(c, [[x, y], [bx, by]], w, w * 0.7, INK, 0.96, true);
    for (const k of [-0.5, 0, 0.5]) {
      const a = ang + k, cx = Math.cos(a), sy = Math.sin(a), ex = bx + cx * len, ey = by + sy * len;
      brush(c, [[bx, by], [ex - cx * 3.5, ey - sy * 3.5]], w * 0.6, 1.6, INK, 0.96, true);
      brush(c, [[ex - cx * 5, ey - sy * 5], [ex, ey]], 1.8, 0.6, PAPER, 0.9, true);
    }
  }
  function serpent(c, side) {
    const sp = curve(coil.map(([x, y]) => [x * side, y])), n = sp.length, L = [], R = [];
    const rad = (i) => { const u = i / 8, a = Math.min(coilW.length - 1, Math.floor(u)); return lerp(coilW[a], coilW[Math.min(coilW.length - 1, a + 1)], u - a); };
    sp.forEach((p, i) => {
      const a = sp[Math.max(0, i - 1)], b = sp[Math.min(n - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1, q = rad(i);
      L.push([p[0] - dy / d * q, p[1] + dx / d * q]);
      R.push([p[0] + dy / d * q, p[1] - dx / d * q]);
    });
    const tri = (a, m, b) => { c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(m[0], m[1]); c.lineTo(b[0], b[1]); c.closePath(); c.fill(); };
    c.beginPath(); c.moveTo(L[0][0], L[0][1]);
    for (let i = 1; i < n; i++) c.lineTo(L[i][0], L[i][1]);
    for (let i = n - 1; i >= 0; i--) c.lineTo(R[i][0], R[i][1]);
    c.closePath(); c.fillStyle = rgba(INK, 0.96); c.fill();
    c.save(); c.clip();
    c.strokeStyle = rgba(PAPER, 0.2); c.lineWidth = 1.3;
    for (let i = 3; i < n - 2; i += 3) { c.beginPath(); c.arc(sp[i][0], sp[i][1], rad(i) * 0.42, 0, TAU); c.stroke(); } // 鳞
    c.restore();
    const cx = -44 * side, cy = -16, far = (p, o) => Math.hypot(p[0] - cx, p[1] - cy) > Math.hypot(2 * o[0] - p[0] - cx, 2 * o[1] - p[1] - cy);
    c.fillStyle = rgba(INK, 0.96);
    for (let i = 5; i < n - 7; i += 5) for (const E of [L, R]) { // 鳍棘：沿外侧轮廓，一长一短
      if (!far(E[i], sp[i])) continue;
      const o = sp[i], p = E[i], k = (i / 5) % 2 ? 1.46 : 1.26;
      tri(E[i - 2], [o[0] + (p[0] - o[0]) * k, o[1] + (p[1] - o[1]) * k], E[i + 2]);
    }
    for (const i of [11, 25]) { // 后爪：从身侧的外轮廓伸出。挪到未压扁的局部坐标系里画，免得跟着龙身一起压扁
      const o = sp[i], p = L[i], q = far(p, o) ? p : [2 * o[0] - p[0], 2 * o[1] - p[1]];
      const ux = q[0] - o[0], uy = q[1] - o[1], d = Math.hypot(ux, uy) || 1, r = rad(i) * 0.8;
      c.save(); c.translate(o[0] + ux / d * r, o[1] + uy / d * r); c.scale(1, 1 / KY);
      claw(c, 0, 0, Math.atan2(uy * KY, ux), 7, 13, 6);
      c.restore();
    }
  }
  function dragonHead(c) {
    for (const s of [-1, 1]) for (const [x0, y0, x1, y1, w] of [[2, 44, 15, 24, 7], [8, 48, 28, 30, 6], [13, 54, 34, 42, 5.5], [16, 62, 33, 56, 4.5]]) {
      brush(c, curve([[s * x0, y0], [s * (x0 + x1) / 2, (y0 + y1) / 2 - 4], [s * x1, y1]]), w, 0.8, INK, 0.95, true);   // 鬃鬣
    }
    for (const s of [-1, 1]) {   // 鹿角
      brush(c, curve([[s * 7, 44], [s * 13, 33], [s * 11, 20], [s * 19, 8]]), 5, 1.6, '#8f6a24', 0.95, true);
      brush(c, [[s * 12.5, 30], [s * 26, 25]], 3, 1, '#8f6a24', 0.95, true);
      brush(c, [[s * 11.5, 19], [s * 3, 11]], 2.6, 1, '#8f6a24', 0.95, true);
    }
    const head = mir([[0, 82], [13, 79], [19.5, 70], [17.5, 54], [10, 42], [0, 38]]);
    smooth(c, head); c.fillStyle = rgba(INK, 0.97); c.fill();
    c.save(); c.clip(); c.fillStyle = 'rgba(120,134,170,0.28)'; c.beginPath(); c.ellipse(-9, 60, 7, 17, 0.2, 0, TAU); c.fill(); c.restore(); // 一侧的淡青
    const mouth = mir([[0, 101], [10, 97], [15.5, 87], [13, 79], [0, 81]]);                      // 张开的口
    smooth(c, mouth); c.fillStyle = '#b9382a'; c.fill();
    for (const s of [-1, 1]) for (const [x, len, w] of [[11.5, 9.5, 2.4], [5, 6.5, 2]]) {
      c.beginPath(); c.moveTo(s * x - w, 80.5); c.lineTo(s * x + w, 80.5); c.lineTo(s * x, 80.5 + len); c.closePath(); c.fillStyle = WHITE; c.fill();
    }
    brush(c, curve(mouth, 6, true), 1.6);
    for (const s of [-1, 1]) {
      brush(c, curve([[s * 9, 84], [s * 12.5, 82], [s * 12, 78.5]]), 1.6, 1, PAPER, 0.85);       // 鼻
      dot(c, s * 10.5, 59, 5.6, WHITE); ring(c, s * 10.5, 59, 5.6, INK, 1.3); dot(c, s * 11.1, 60.5, 2.5, INK);
      brush(c, curve([[s * 19, 51], [s * 12, 53], [s * 5, 56.5]]), 3.6, 2, INK, 0.96, true);      // 怒眉
    }
  }
  const flagship = () => sprite('flagship', 190, 172, 8, (c) => {
    c.save(); c.translate(0, DY); c.scale(1, KY);
    serpent(c, -1); serpent(c, 1);
    for (const s of [-1, 1]) for (const p of [[[8, -16], [16, -20], [20, -28]], [[6, -32], [14, -38], [15, -48]], [[4, -36], [6, -46], [3, -54]]]) { // 宝珠外的一圈朱砂火焰
      brush(c, curve(p.map(([a, b]) => [s * a, b])), 3.4, 0.8, ZHU, 0.9, true);
    }
    c.restore();
    for (const s of [-1, 1]) { // 前爪：自颈后（龙头底下）探向斜下方，腕在 (±48, 43)，三指张开、爪尖留白——把命中框下半的两侧也占上
      brush(c, curve([[s * 10, 14], [s * 24, 21], [s * 39, 32], [s * 48, 43]]), 13, 8, INK, 0.96, true);
      brush(c, curve([[s * 24, 24], [s * 30, 34], [s * 27, 44]]), 5, 0.8, INK, 0.95, true); // 肘后的一撮鬃
      claw(c, s * 48, 43, s > 0 ? 0.62 : Math.PI - 0.62, 4, 16, 8);
    }
    c.save(); headXf(c); dragonHead(c); c.restore();
  });
  // 龙身游走的金光采样点 + 龙须的走向（龙须逐帧加摆动另画，不进预渲染）
  const FLOW = [-1, 1].map((side) => { const sp = curve(coil.map(([x, y]) => [x * side, y]), 8); return [4, 12, 20, 28, 36, 44].map((i) => [sp[i][0], sp[i][1] * KY + DY]); });
  const WHISKER = [[14, 84], [32, 86], [50, 76], [64, 58]];
  // 太极罗盘（环堡）：外圈八段渐细的浓墨（带朱砂记，顺转）· 中间的太极图（逆转）· 正中的宝珠（核心弱点）。
  // 墨圈画到命中框（150×130）的上下沿：盘外的命中框角落是空的，玩家弹到了下沿就没了，盘太小会显得"打在空处"
  const RO = 61, RT = 44; // 墨圈 / 太极图的半径
  const ringSprite = (part) => {
    if (part === 'outer') return sprite('ring:outer', 150, 150, 4, (c) => {
      for (let i = 0; i < 8; i++) {
        const pts = arcPts(0, 0, RO, i * TAU / 8 + 0.1, (i + 1) * TAU / 8 - 0.1, 16), n = pts.length - 1;
        for (let k = 0; k < n; k++) brush(c, pts.slice(k, k + 2), 3.4 + Math.sin(Math.PI * (k + 0.5) / n) * 5.2, 3.4, INK, 0.95);
        const a = (i + 0.5) * TAU / 8;
        dot(c, Math.cos(a) * RO, Math.sin(a) * RO, 4.2, ZHU); ring(c, Math.cos(a) * RO, Math.sin(a) * RO, 4.2, '#9c2f1f', 1);
      }
    });
    return sprite('ring:taiji', 150, 150, 4, (c) => {
      dot(c, 0, 0, RT, WHITE);                                                            // 阳鱼：留白
      c.fillStyle = INK; c.beginPath();                                                   // 阴鱼：右半圆 + 下小圆的右半 − 上小圆的左半
      c.arc(0, 0, RT, -Math.PI / 2, Math.PI / 2);
      c.arc(0, RT / 2, RT / 2, Math.PI / 2, -Math.PI / 2, true);
      c.arc(0, -RT / 2, RT / 2, Math.PI / 2, Math.PI * 1.5);
      c.fill();
      ring(c, 0, 0, RT, INK, 1.7);
      dot(c, 0, -RT / 2, 6.6, INK); dot(c, 0, RT / 2, 6.6, WHITE);
    });
  };
  // 鹰（掠袭者）：写意的墨鹰——两大笔浓墨的翅膀（后缘带着飞羽的缺口，翼上有飞白）、扇形的尾、白眼钩喙的头，
  // 背上一点朱砂。机头朝下，冲刺时张着翅膀横着掠
  const ramer = () => sprite('ramer', 158, 86, 8, (c) => {
    const FEATHER = [[78, -19], [70, -21], [65, -13], [59, -20], [53, -11], [46, -17], [39, -9], [30, -13], [23, -6], [14, -9], [9, -6]];
    for (const s of [1, -1]) { // 翅膀
      const lead = curve([[8, 15], [34, 9], [58, -2], [78, -19]].map(([x, y]) => [s * x, y]));
      c.beginPath(); c.moveTo(lead[0][0], lead[0][1]);
      for (const p of lead) c.lineTo(p[0], p[1]);
      for (const [x, y] of FEATHER.slice(1)) c.lineTo(s * x, y);
      c.closePath(); c.fillStyle = rgba(INK, 0.95); c.fill();
      c.save(); c.clip(); c.strokeStyle = rgba(PAPER, 0.16); c.lineWidth = 1.4;
      for (const [x, y] of [[70, -14], [64, -5], [56, 1], [46, 4]]) { c.beginPath(); c.moveTo(s * 9, 3); c.lineTo(s * x, y); c.stroke(); } // 飞白
      c.restore();
    }
    for (const [x, y] of [[-16, -38], [-8, -41], [0, -43], [8, -41], [16, -38]]) { c.beginPath(); c.moveTo(-2.6, -14); c.lineTo(x - 1, y); c.lineTo(x + 1, y); c.lineTo(2.6, -14); c.closePath(); c.fillStyle = rgba(INK, 0.95); c.fill(); } // 尾羽
    const body = mir([[0, 30], [8, 22], [9.5, 4], [7, -20], [0, -28]]);
    smooth(c, body); c.fillStyle = rgba(INK, 0.95); c.fill();
    c.save(); c.clip(); c.strokeStyle = rgba(PAPER, 0.18); c.lineWidth = 1.3;
    for (const dx of [-4, 1, 5]) { c.beginPath(); c.moveTo(dx, -24); c.lineTo(dx + 1, 26); c.stroke(); } // 飞白
    c.restore();
    dot(c, 0, -4, 3.6, ZHU); ring(c, 0, -4, 3.6, PAPER, 1);                                   // 背上的朱砂记
    const beak = [[-3.4, 31.5], [3.4, 31.5], [2.6, 38], [0, 40.5], [-1.4, 37]];               // 钩喙
    path(c, beak); c.fillStyle = '#c9922a'; c.fill(); c.lineWidth = 1.1; c.strokeStyle = INK; c.stroke();
    for (const s of [1, -1]) {
      dot(c, s * 4.6, 22.5, 3.5, WHITE); ring(c, s * 4.6, 22.5, 3.5, INK, 1); dot(c, s * 4.9, 23.6, 1.7, INK);
      brush(c, curve([[s * 9.6, 18.6], [s * 5.5, 20], [s * 1.6, 21.6]]), 2.8, 1.4, INK, 0.96, true); // 怒眉
    }
  });
  // 各型号的逐帧绘制；hurt 为战损部位（阶段 2 起从这里冒烟、起火闪烁）
  const BOSS_ART = {
    flagship: { boom: '#2c344c', hurt: [[-40, -8], [40, -8], [-62, 6], [58, -28]], draw(b, time) {
      const s = flagship(), x = b.x, y = b.y;
      // 龙身游走的金光：沿盘曲的身子由颈向尾流动（两侧各一串）
      const step = Math.floor(b.t / 7), n = FLOW[0].length;
      for (const side of FLOW) for (let i = 0; i < n; i++) {
        const k = 1 - (((step - i) % n) + n) % n / (n - 1);
        glow(x + side[i][0], y + side[i][1], 7 + 3 * k, '#e0b04a', 0.2 + k * 0.6);
        if (k > 0.35) dot(ctx, x + side[i][0], y + side[i][1], 1.2 + 1.6 * k, rgba('#f6d98c', (k - 0.35) / 0.65)); // 浓墨上光晕不明显，亮的那几粒加个实心点
      }
      blit(s, x, y);
      // 龙须：逐帧摆动（与龙头同一套比例、同以颈为轴心）
      ctx.save(); headXf(ctx, x, y);
      for (const sgn of [-1, 1]) {
        const ph = time * 0.0022 + sgn, w1 = Math.sin(ph) * 5, w2 = Math.sin(ph + 1.3) * 8;
        brush(ctx, curve(WHISKER.map(([a, b], i) => [sgn * a, b + (i === 1 ? w1 : i >= 2 ? w2 * (i === 3 ? 1.2 : 1) : 0)])), 2.2, 0.6, '#c98a2c', 0.92, true);
      }
      ctx.restore();
      bossCore(x, y + PEARL, 10, b.phase, b.t); // 核心弱点 = 宝珠
      // 炮口闪光：nextFire 在开火瞬间被置为 time+interval，可反推上次开火时刻，其后 140ms 内衰减（子弹出自 y+49，闪在龙口里）
      const since = time - (b.nextFire - b.def.phases[b.phase - 1].interval);
      if (b.entered && since >= 0 && since < 140) { const a = 1 - since / 140; glow(x, y + 60, 7 + 14 * a, ZHU, a); dot(ctx, x, y + 60, 2 + 3 * a, WHITE); }
      if (b.phase >= 2) { // 战损：阶段 2 起受损部位起火闪烁，阶段 3 火势更大
        for (const [hx, hy] of this.hurt) glow(x + hx, y + hy, 8 + Math.sin(time * 0.2 + hx) * 3 + (b.phase === 3 ? 5 : 0), ZHU, 0.55);
      }
      if (b.flash > 0) blit(s, x, y, 0, b.flash * 0.45, tintOf(s, 'flagship', PAPER)); // 受击：墨色冲淡成一闪
    } },
    ring: { boom: '#3a3f55', hurt: [[30, -22], [-34, 16], [-8, -40]], draw(b, time) {
      const x = b.x, y = b.y, spin = b.t * 0.02, sO = ringSprite('outer'), sT = ringSprite('taiji');
      glow(x, y + 10, 70, '#2c344c', 0.16); // 浮空的一团淡墨
      blit(sT, x, y, -b.t * 0.013); // 太极图逆转
      blit(sO, x, y, spin);         // 墨圈顺转
      // 朱砂记的红光：临近开火 0.4s 内充能变亮（可视预警；位置随墨圈旋转）
      const charge = b.entered ? clamp(1 - (b.nextFire - time) / 400, 0, 1) : 0;
      for (let i = 0; i < 8; i++) { const a = spin + (i + 0.5) * TAU / 8; glow(x + Math.cos(a) * RO, y + Math.sin(a) * RO, 6 + charge * 10, ZHU, 0.3 + charge * 0.6); }
      // 阶段 3：相邻朱砂记之间跳动的朱砂电弧（抖动取自带种子的随机数，不碰游戏随机流）
      if (b.phase === 3) {
        ctx.strokeStyle = ZHU; ctx.lineWidth = 1.8; ctx.lineJoin = 'round';
        for (let i = 0; i < 8; i++) {
          if (zrand() > 0.6) continue;
          const a0 = spin + (i + 0.5) * TAU / 8, pts = [[x + Math.cos(a0) * RO, y + Math.sin(a0) * RO]];
          for (let k = 1; k <= 4; k++) { const am = a0 + (TAU / 8) * k / 4, rr = RO + (zrand() - 0.5) * 10; pts.push([x + Math.cos(am) * rr, y + Math.sin(am) * rr]); }
          ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]); ctx.stroke();
        }
      }
      bossCore(x, y, 12, b.phase, b.t); // 核心弱点 = 正中的宝珠
      if (b.flash > 0) { // 受击：墨色冲淡成一闪
        blit(sO, x, y, spin, b.flash * 0.45, tintOf(sO, 'ring:outer', PAPER));
        blit(sT, x, y, -b.t * 0.013, b.flash * 0.45, tintOf(sT, 'ring:taiji', PAPER));
      }
    } },
    ramer: { boom: '#4a4256', hurt: [[-40, -14], [40, -16]], draw(b, time) {
      const s = ramer(), x = b.x, y = b.y;
      // 冲刺残影：沿最近的轨迹位置画淡墨的残影（纯位置记录，表现速度感）
      for (let i = 0; i < b.trail.length; i++) blit(s, b.trail[i].x, b.trail[i].y, 0, 0.16 * (i + 1) / b.trail.length);
      const dashing = b.state === 'dash', charging = b.state === 'charge';
      const flick = Math.sin(time * 0.14) * 1.6, len = dashing ? 26 + flick : charging ? 14 + flick * 1.5 : 6 + flick * 0.5; // 冲刺 / 蓄力时气流尾迹拉长
      flame(x - 7, y - 30, len, 5, 0, -1);
      flame(x + 7, y - 30, len + Math.sin(time * 0.11 + 2) * 1.5, 5, 0, -1);
      blit(s, x, y);
      glow(x + (Math.floor(time / 260) % 2 === 0 ? -76 : 76), y - 19, 7, ZHU, 0.8); // 翼尖灯交替闪
      if (b.phase >= 2) { // 战损起火
        for (const [hx, hy] of this.hurt) glow(x + hx, y + hy, 7 + Math.sin(time * 0.2 + hx) * 3 + (b.phase === 3 ? 4 : 0), ZHU, 0.55);
      }
      if (b.flash > 0) blit(s, x, y, 0, b.flash * (charging ? 0.9 : 0.45), tintOf(s, 'ramer', charging ? ZHU : PAPER)); // 蓄力预警闪朱砂 / 受击冲淡成一闪
    } }
  };

  // ---- 背景：六片空域。每片 = 一张不透明的底图（宣纸 + 日 / 月，静止）+ 三层远山（各自成图，按三种速度下卷）+ 压在远山上的题款印章----
  // 远山的位置只由"卷动距离"算出（不逐帧累加）：切走再切回来、或缩放窗口后重建，画面与切走前逐像素相同。
  // 背景里的墨一律淡墨——弹幕可读性优先：敌弹是纸上最饱和的朱砂，日 / 月压到五成透明度
  const noise = (seed) => { // 一维值噪声：山脊
    const r = rng(seed), v = Array.from({ length: 256 }, () => r()), at = (i) => v[((i % 256) + 256) % 256];
    return (x) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return lerp(at(i), at(i + 1), u); };
  };
  function grain(c, r, w, h, n) { // 纸纹：杂色颗粒 + 纤维
    for (let i = 0; i < n; i++) { c.fillStyle = r() < 0.5 ? `rgba(150,120,78,${(0.04 + r() * 0.09).toFixed(3)})` : `rgba(255,255,255,${(0.08 + r() * 0.16).toFixed(3)})`; c.fillRect(r() * w, r() * h, 1 + r() * 1.5, 1); }
    c.lineWidth = 0.6; c.strokeStyle = 'rgba(150,120,78,0.05)';
    for (let i = 0; i < n / 3; i++) { const x = r() * w, y = r() * h, a = r() * 6.28, l = 3 + r() * 9; c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); c.stroke(); }
  }
  // 宣纸底图：纸色 + 陈年水渍 + 日 / 月 + 纸纹
  function paper(c, r, p) {
    c.fillStyle = p.paper; c.fillRect(0, 0, W, H);
    for (let i = 0; i < 60; i++) {
      c.fillStyle = `rgba(${p.stain},${(0.03 + r() * 0.05).toFixed(3)})`;
      c.beginPath(); c.ellipse(r() * W, r() * H, 20 + r() * 80, 14 + r() * 50, r() * 3, 0, TAU); c.fill();
    }
    const sun = p.sun;
    if (sun && sun.edge) { // 月：留白的圆 + 一圈淡青的边
      const g = c.createRadialGradient(sun.x, sun.y, sun.r * 0.9, sun.x, sun.y, sun.r * 1.8);
      g.addColorStop(0, rgba(sun.edge, 0.32)); g.addColorStop(1, rgba(sun.edge, 0));
      c.fillStyle = g; c.fillRect(sun.x - sun.r * 2, sun.y - sun.r * 2, sun.r * 4, sun.r * 4);
      dot(c, sun.x, sun.y, sun.r, sun.col); ring(c, sun.x, sun.y, sun.r, rgba(sun.edge, 0.9), 1.6);
    } else if (sun) { // 日：压到五成左右的朱砂圆
      const g = c.createRadialGradient(sun.x, sun.y, sun.r * 0.64, sun.x, sun.y, sun.r);
      g.addColorStop(0, rgba(sun.col, sun.a)); g.addColorStop(0.86, rgba(sun.col, sun.a * 0.87)); g.addColorStop(1, rgba(sun.col, 0));
      c.fillStyle = g; c.fillRect(sun.x - sun.r, sun.y - sun.r, sun.r * 2, sun.r * 2);
    }
    grain(c, r, W, H, 2600);
  }
  // 题款印章：竖排的四字 + 一方朱白印，单成一张小图压在远山之上（画上的字是最后题的，不该被山盖住）。
  // 摆在左下角，避开 HUD 的静音提示与右下角的炸弹按钮；墨色压到六成，不跟弹幕抢眼
  const MOTTO = { x: 0, y: 520, w: 52, h: 182 };
  function motto(c, p) {
    c.fillStyle = rgba(INK, 0.6); c.font = '600 24px ' + KAI; c.textAlign = 'center'; c.textBaseline = 'middle';
    [...p.motto].forEach((ch, i) => c.fillText(ch, 28, 28 + i * 30));
    c.beginPath(); if (c.roundRect) c.roundRect(17, 144, 22, 22, 3); else c.rect(17, 144, 22, 22);
    c.fill();
    c.fillStyle = WHITE; c.font = '700 9px ' + KAI; c.fillText(p.seal, 28, 155.5);
  }
  // 一段远山（成图高 hh * 2.22 + 14）：山脊由两层值噪声叠出；淡墨平涂三遍略微错位（墨色不匀），山脊一笔，坡上点皴，
  // 山脚用雾气收掉。deco：'snow' 山脊积雪 / 'maple' 山脊上的秋树 / 'water' 山脚的网巾水纹
  function range(c, hh, a, seed, p, deco) {
    const y0 = hh * 0.72, bot = y0 + hh * 1.5, n1 = noise(seed), n2 = noise(seed + 7), n3 = noise(seed + 13), q = rng(seed + 21);
    const ridge = (x) => y0 + (n1(x / 160) - 0.5) * hh * 0.9 + (n2(x / 52) - 0.5) * hh * 0.3, top = [];
    for (let x = -12; x <= W + 12; x += 4) top.push([x, ridge(x)]);
    const grad = c.createLinearGradient(0, y0 - hh * 0.6, 0, bot);
    grad.addColorStop(0, rgba(p.ink, a)); grad.addColorStop(1, rgba(p.ink, a * 0.12));
    c.fillStyle = grad;
    for (const [dx, dy, al] of [[0, 0, 1], [5, 7, 0.5], [-5, 12, 0.35]]) {
      c.globalAlpha = al; path(c, top.map(([x, y]) => [x + dx, y + dy]).concat([[W + 12, bot + dy], [-12, bot + dy]])); c.fill();
    }
    c.globalAlpha = 1; c.lineCap = 'round';
    c.beginPath(); top.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    if (deco === 'snow') { c.strokeStyle = rgba(WHITE, 0.9); c.lineWidth = 6; c.stroke(); c.strokeStyle = rgba(INK, 0.5); c.lineWidth = 1.2; } // 山脊积雪：先一笔纸色
    else { c.strokeStyle = rgba(INK, Math.min(0.7, a * 2.4)); c.lineWidth = 1.7; }
    c.stroke(); // 山脊
    c.lineWidth = 1.1; c.strokeStyle = rgba(INK, Math.min(0.4, a * 1.3));
    for (let i = 1; i < top.length; i += 2) { // 皴
      const [x, y] = top[i], k = n3(x);
      c.beginPath(); c.moveTo(x, y + 3); c.quadraticCurveTo(x + (k - 0.5) * 8, y + 9, x + (k - 0.5) * 16, y + 13 + k * 16); c.stroke();
    }
    if (deco === 'maple') for (let i = 0; i < top.length; i += 2) if (q() < 0.55) dot(c, top[i][0] + (q() - 0.5) * 10, top[i][1] + q() * 22, 1.6 + q() * 2.4, rgba(q() < 0.5 ? ZHU : '#e0903a', 0.8)); // 秋树
    if (deco === 'water') { // 网巾水纹
      c.strokeStyle = rgba(p.ink, 0.2); c.lineWidth = 1;
      for (let y = y0 + hh * 0.95; y < bot - 6; y += 6) {
        c.beginPath();
        for (let x = -12; x <= W + 12; x += 4) { const yy = y + Math.sin(x / 17 + y / 9) * 2; if (x === -12) c.moveTo(x, yy); else c.lineTo(x, yy); }
        c.stroke();
      }
    }
    const mist = c.createLinearGradient(0, y0 + hh * 0.55, 0, bot); // 山脚的雾：纸色由透明洇到八成再散去
    mist.addColorStop(0, rgba(p.paper, 0)); mist.addColorStop(0.6, rgba(p.paper, 0.8)); mist.addColorStop(1, rgba(p.paper, 0));
    c.fillStyle = mist; c.fillRect(-12, y0 + hh * 0.55, W + 24, hh * 0.95);
    grain(c, q, W, bot + 14, 90);
  }
  const flock = (seed) => sprite('flock:' + seed, 48, 22, 2, (c) => { // 远处的雁：三笔"人"字
    c.strokeStyle = rgba(INK, 0.7); c.lineWidth = 1.4;
    for (const [x, y, s] of [[-16, 4, 6], [2, -4, 5], [18, 3, 5]]) { c.beginPath(); c.moveTo(x - s, y); c.quadraticCurveTo(x - s * 0.4, y - s * 0.7, x, y - s * 0.1); c.quadraticCurveTo(x + s * 0.4, y - s * 0.7, x + s, y); c.stroke(); }
  });
  // 六片空域：paper 纸色 · stain 水渍色 · ink 远山的墨色 · a 三层的浓淡（远 → 近）· hh 三层的高度 · sun 日 / 月 · motto / seal 题款与印章 ·
  // deco 三层各自的点缀 · rain / snow 逐帧的雨丝 / 雪 · flock 远处的雁
  const THEMES = [
    { name: '溪山清远', paper: '#efe6d0', stain: '196,166,116', ink: '#2c344c', a: [0.13, 0.2, 0.28], hh: [110, 150, 200],
      sun: { x: 372, y: 150, r: 44, col: ZHU, a: 0.5 }, motto: '鹰击长空', seal: '破阵', deco: [null, null, 'water'], flock: true },
    { name: '千山暮雪', paper: '#eef0ee', stain: '120,140,152', ink: '#3a4a62', a: [0.14, 0.2, 0.27], hh: [120, 150, 190],
      sun: { x: 108, y: 168, r: 36, col: '#d9705a', a: 0.4 }, motto: '千山暮雪', seal: '踏雪', deco: ['snow', 'snow', 'snow'], snow: true },
    { name: '落霞秋水', paper: '#f4ead6', stain: '190,130,80', ink: '#5c4634', a: [0.14, 0.2, 0.27], hh: [110, 150, 200],
      sun: { x: 372, y: 150, r: 44, col: '#d9703a', a: 0.5 }, motto: '落霞秋水', seal: '染秋', deco: [null, 'maple', 'maple'] },
    { name: '山色空蒙', paper: '#e9ece2', stain: '110,140,120', ink: '#3f5a52', a: [0.13, 0.2, 0.26], hh: [100, 140, 190],
      sun: null, motto: '山色空蒙', seal: '听雨', deco: [null, null, 'water'], rain: true },
    { name: '长河落日', paper: '#efe2c6', stain: '170,120,70', ink: '#8a6a44', a: [0.16, 0.22, 0.3], hh: [60, 80, 105],
      sun: { x: 240, y: 150, r: 52, col: ZHU, a: 0.55 }, motto: '长河落日', seal: '逐日', deco: [null, null, 'water'], flock: true },
    { name: '海上明月', paper: '#e2e7e6', stain: '100,120,140', ink: '#2c3e5a', a: [0.14, 0.21, 0.3], hh: [110, 150, 200],
      sun: { x: 372, y: 150, r: 40, col: '#fdfaf0', edge: '#8a97b0' }, motto: '海上明月', seal: '弄潮', deco: [null, null, 'water'] }
  ];
  const SPEED = [0.12, 0.23, 0.47]; // 三层远山相对卷动距离的速度（远的慢、近的快）
  function buildTheme(t) {
    const p = t.pal, r = rng(t.seed), L = t.layers = {}, hills = t.hills = [];
    L.base = makeLayer(W, H, (c) => paper(c, r, p));
    L.motto = makeLayer(MOTTO.w, MOTTO.h, (c) => motto(c, p));
    SPEED.forEach((v, j) => { for (let i = 0; i < 2; i++) { // 每层两段远山，错开半个周期
      const l = L['hill' + j + i] = makeLayer(W, Math.ceil(p.hh[j] * 2.22 + 14), (c) => range(c, p.hh[j], p.a[j], t.seed + j * 40 + i * 7, p, p.deco[j]));
      const per = H + l.h + 200;
      hills.push({ l, v, p: per, y0: i * per / 2 + r() * 60 });
    } });
    t.flocks = p.flock ? [0, 1].map((i) => { const per = H + 260, y0 = r() * per; return { s: flock(t.seed + i), x: 60 + r() * 360, v: SPEED[0], p: per, y0, flip: r() < 0.5 }; }) : [];
    t.drops = (p.rain || p.snow) ? Array.from({ length: p.rain ? 54 : 40 }, () => [r() * W, r() * 760, r(), r() * 6.28]) : []; // 雨丝 / 雪花：横坐标 / 初始纵坐标 / 大小 / 相位
  }
  function drawTheme(t, time, A) {
    const L = t.layers, s = BG.scroll, p = t.pal, yAt = (o) => ((o.y0 + s * o.v) % o.p + o.p) % o.p - (o.l ? o.l.h : 30);
    ctx.drawImage(L.base.cv, 0, 0, W, H);
    const snap = (v) => Math.round(v * GFX.dpr) / GFX.dpr; // 吸附到设备像素：整层的贴图落在小数位置上要走重采样，软件渲染下慢一个量级
    for (const h of t.hills) { // 三层远山：远的慢、近的快
      const y = snap(yAt(h));
      if (y < H && y + h.l.h > 0) ctx.drawImage(h.l.cv, 0, y, W, h.l.h);
    }
    for (const f of t.flocks) { // 雁阵：跟着最远的一层走
      const y = yAt(f), sp = f.s;
      ctx.save(); ctx.translate(f.x + Math.sin(time * 0.0004 + f.y0) * 30, y); if (f.flip) ctx.scale(-1, 1);
      ctx.drawImage(sp.cv, -sp.w / 2, -sp.h / 2, sp.w, sp.h);
      ctx.restore();
    }
    ctx.drawImage(L.motto.cv, MOTTO.x, MOTTO.y, MOTTO.w, MOTTO.h);
    if (t.drops.length) { // 雨丝（斜着、快）/ 雪花（慢、左右轻轻飘）
      if (p.rain) {
        ctx.strokeStyle = rgba(p.ink, 0.22); ctx.lineWidth = 1; ctx.lineCap = 'round'; ctx.globalAlpha = A * 0.8;
        ctx.beginPath();
        for (const [x0, y0, k] of t.drops) { const y = ((y0 + s * (7 + k * 4)) % 760 + 760) % 760 - 20; ctx.moveTo(x0 + y * 0.16, y); ctx.lineTo(x0 + y * 0.16 - 2.4, y - 12 - k * 8); }
        ctx.stroke();
      } else {
        ctx.fillStyle = '#8a9ab0';
        for (const [x0, y0, k, ph] of t.drops) {
          ctx.globalAlpha = A * 0.5;
          ctx.beginPath(); ctx.arc(x0 + Math.sin(time * 0.0011 + ph) * 8, ((y0 + s * 1.3) % 760 + 760) % 760 - 20, 1.3 + k * 1.5, 0, TAU); ctx.fill();
        }
      }
      ctx.globalAlpha = A;
    }
  }
  BG.addStyle('ink', {
    cycle: true, vignette: false, // 宣纸本来就是浅色，不压暗角
    themes: THEMES.map((pal, i) => ({ name: pal.name, pal, seed: 71 + i * 113, build: buildTheme, update() {}, draw: drawTheme }))
  });

  GFX.addStyle({
    id: 'ink', name: '水墨淡彩', tag: '水墨',
    init, invalidate,
    player, option, bolt, eb, powerup, enemy, ENEMY_ART, BOSS_ART,
    flame, glow, bossCore, particle, grazeRing,
    playerJets: [[-1.5, 22.2], [1.5, 22.2]], playerLights: [[-20.5, 13.8], [20.5, 13.8]], // 机尾正中那一个喷口（两道并排）、主翼翼尖的朱砂
    hoverCore: false, optionRing: false, // 悬浮炮的朱砂核心由本包的 fx 画（圆圈在转、核心在正中）；僚机是一笔圆相，不画陀螺环
    iconScale: 0.5, iconStep: 26 // HUD 命数小飞机：墨线细，放大一点才看得清
  });
})();
