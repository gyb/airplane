/*
 * 画风包 —— 霓虹矢量（styles/neon.js）
 * 矢量街机 / Geometry Wars 那一路：近黑的深色底，机体、Boss 全用发光线条勾出来——同一条线由粗到细描三遍、加色混合叠出辉光，
 * 柔光、弹幕、粒子一律加色发光。造型取自画风探索的示意稿（docs/style-exploration，分支 feature/style-exploration 上的 neon.js）。
 *
 * 画风包只用 GFX / BG 的对外接口，不读游戏状态；须在 gfx.js、backgrounds.js 之后、game.js 之前加载。
 * 这里用到的项：player / option / bolt / eb / powerup / enemy 各精灵 · ENEMY_ART（喷口 + fx）/ BOSS_ART ·
 * flame / glow / bossCore / particle / grazeRing 画法 · playerJets / playerLights · hoverCore 关 · iconScale / iconStep ·
 * 背景（经 BG.addStyle）：渐变夜空 + 一轮压得很淡的"光体"+ 远处漂浮的线框多边形 + 向下流动的网格，六片空域各有配色与光体。
 * 随机数全部用自带种子的伪随机数，不占用游戏逻辑的随机流。
 * 开销：逐帧只贴预渲染的精灵（机体 / 喷焰 / 环堡的两层 / 漂浮的多边形）与柔光，描边只留给会变形的小件；
 *       背景的静态部分（夜空 + 光体 + 暗角）合成进一张不透明图层——加色混合的逐帧描边与整屏的半透明贴图在软件渲染下很贵。
 */
(() => {
  'use strict';
  const { spr, blit, whiteOf, tint, clamp, dot, makeLayer } = GFX;
  const K = 'neon.'; // 精灵键前缀
  const TAU = Math.PI * 2;
  // 色板：主角机青色；敌机一型一色（侦察橙 / 战斗洋红 / 重型红 / 自爆黄 / 悬浮炮紫），都是暖色或紫色，与主角机一眼分开
  const CY = '#22e6ff', MG = '#ff2d7a', VI = '#a45bff', OR = '#ff8a2a', YE = '#ffe14a', RD = '#ff4d3a', WH = '#eaffff';
  let ctx, W, H, POWERUP_TYPES; // 由 game.js 启动时经 GFX.init() 注入
  function init(deps) { ({ ctx, W, H, POWERUP_TYPES } = deps); }

  // 固定种子的伪随机数（mulberry32）：只用来摆背景里漂浮的多边形
  function rng(seed) {
    let s = (seed >>> 0) || 1;
    return () => {
      s = (s + 0x6D2B79F5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  let zseed = 47;
  const zrand = () => (zseed = zseed * 16807 % 2147483647) / 2147483647; // 环堡阶段 3 的电弧用（不碰游戏随机流）

  // ---- 几何小工具（点一律是 [x, y] 的数组）----
  const ring = (r, n = 32, rot = 0) => Array.from({ length: n + 1 }, (_, i) => [Math.cos(rot + TAU * i / n) * r, Math.sin(rot + TAU * i / n) * r]);
  const both = (pts) => [pts, pts.map(([x, y]) => [-x, y])]; // 一条线与它的左右镜像
  const mir = (pts) => pts.concat(pts.slice().reverse().map(([x, y]) => [-x, y])); // 右半边关键点 → 左右对称的闭合轮廓
  const at = (pts, x, y) => pts.map(([a, b]) => [a + x, b + y]);

  // 霓虹描边：同一条线由粗到细描三遍（宽而极淡 → 中 → 细而实），加色混合叠出辉光。
  // o.fill 给半透明的面填充，o.close = false 画折线，o.alpha 整体透明度，o.w 线宽；画完恢复画布原有的透明度 / 混合模式 / 线端样式
  const PASSES = [[4.5, 0.07], [2.4, 0.2], [1, 1]];
  function neon(c, pts, col, o = {}) {
    const k = o.alpha === undefined ? 1 : o.alpha, w = o.w || 2;
    const ga = c.globalAlpha, gco = c.globalCompositeOperation, lj = c.lineJoin, lc = c.lineCap;
    c.beginPath(); c.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
    if (o.close !== false) c.closePath();
    c.lineJoin = 'round'; c.lineCap = 'round';
    if (o.fill) { c.fillStyle = o.fill; c.fill(); }
    c.strokeStyle = col;
    // 画进精灵缓存（只在建缓存时画一次）的全程加色；直接画在主画布上的（每帧都画）外圈两道淡线改用普通混合——
    // 软件渲染下加色描边比普通描边贵一倍多，而这么淡的线在近黑的底上两种画法看不出差别
    const live = c === ctx;
    c.globalCompositeOperation = 'source-over';
    for (let i = 0; i < PASSES.length; i++) {
      if (i === PASSES.length - 1 || !live) c.globalCompositeOperation = 'lighter';
      c.lineWidth = w * PASSES[i][0]; c.globalAlpha = ga * k * PASSES[i][1]; c.stroke();
    }
    c.globalAlpha = ga; c.globalCompositeOperation = gco; c.lineJoin = lj; c.lineCap = lc;
  }

  // ---- 逐帧画法 ----
  // 柔光：白心 → 基色 → 透明的径向渐变，按颜色缓存；加色混合叠在画面上（本画风的"发光"全靠它：弹幕、舷灯、充能警示、粒子都走这里）
  const GLOWS = {};
  function glowSprite(hex) {
    let cv = GLOWS[hex];
    if (!cv) {
      cv = GLOWS[hex] = document.createElement('canvas');
      cv.width = cv.height = 64;
      const c = cv.getContext('2d'), g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
      g.addColorStop(0, tint(hex, 0.75, 1)); g.addColorStop(0.25, tint(hex, 0.1, 0.55)); g.addColorStop(1, tint(hex, 0, 0));
      c.fillStyle = g; c.fillRect(0, 0, 64, 64);
    }
    return cv;
  }
  function glow(x, y, r, hex, alpha = 1) {
    if (!(r > 0)) return; // 半径不是正数（如调用方给了 NaN）就不画，不让一次坏参数中断整帧
    const a = ctx.globalAlpha, gco = ctx.globalCompositeOperation;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = a * alpha;
    ctx.drawImage(glowSprite(hex), x - r, y - r, r * 2, r * 2);
    ctx.globalAlpha = a; ctx.globalCompositeOperation = gco;
  }
  function invalidate() { for (const k of Object.keys(GLOWS)) delete GLOWS[k]; }
  // 喷焰：霓虹描边的细长焰 + 白芯 + 柔光。game.js 传进来的是各机在精致画风下的颜色，这里换成本画风色板里对应的颜色。
  // 焰体预渲染成"单位长度"的精灵（按颜色 + 焰宽缓存），每帧只贴图并按实际长度纵向缩放——逐帧描边要画四笔，贴图只要一笔
  const FLAME_COL = { '#4aa3ff': CY, '#9fdcff': '#eaf6ff', '#ff6a4a': OR, '#c060d8': MG, '#5fae5f': RD, '#ffb13b': YE };
  const FL = 40; // 单位长度（逻辑像素）
  function flame(x, y, len, wid, hex, dir = 1, alpha = 1) {
    if (!(len > 0)) return;
    const col = FLAME_COL[hex] || hex;
    const s = spr(K + 'flame:' + col + ':' + wid, wid * 2.4, FL, 6, (c) => {
      neon(c, [[-wid / 2, -FL / 2], [0, FL / 2], [wid / 2, -FL / 2]], tint(col, 0.55), { w: 1.3, fill: tint(col, 0.3, 0.35) }); // 焰体比柔光更白热
      c.strokeStyle = '#ffffff'; c.lineWidth = Math.max(0.8, wid * 0.22); c.lineCap = 'round';
      c.beginPath(); c.moveTo(0, -FL / 2 + 1); c.lineTo(0, -FL / 2 + FL * 0.55); c.stroke();
    });
    const a = ctx.globalAlpha, gco = ctx.globalCompositeOperation;
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = a * alpha;
    ctx.drawImage(glowSprite(col), x - wid * 1.7, y + dir * wid * 0.4 - wid * 1.7, wid * 3.4, wid * 3.4); // 喷口处的柔光（不随焰长伸缩）
    ctx.save();
    ctx.translate(x, y); ctx.scale(1, dir * len * 1.3 / FL); // 线条勾的焰比精致画风的色块焰显瘦，同样的长度要放长三成才看得出是喷焰
    ctx.drawImage(s.cv, -s.w / 2, -s.h / 2, s.w, s.h);
    ctx.restore();
    ctx.globalAlpha = a; ctx.globalCompositeOperation = gco;
  }
  // Boss 核心弱点：阶段配色（琥珀 → 橙 → 红）与脉冲节奏和精致画风一致（这是玩法提示），画法换成霓虹——柔光 + 实环 + 慢转的白色方框 + 白心
  function bossCore(x, y, r, phase, t) {
    if (!(r > 0)) return;
    const col = phase === 3 ? '#ff3b3b' : phase === 2 ? '#ff7a3b' : '#ffb13b';
    const pulse = 1 + Math.sin(t * 0.12) * 0.15;
    ctx.save();
    ctx.translate(x, y); ctx.globalCompositeOperation = 'lighter';
    const g = r * 3 * pulse;
    ctx.drawImage(glowSprite(col), -g, -g, g * 2, g * 2);
    neon(ctx, ring(r * 1.3 * pulse, 24), col, { w: 2, fill: tint(col, 0.35, 0.55) });
    neon(ctx, ring(r * 0.95, 4, t * 0.05), '#ffffff', { w: 1.2, alpha: 0.9 });
    dot(ctx, 0, 0, r * 0.42, '#ffffff');
    ctx.restore();
  }
  // 粒子：全部加色发光——火点 = 白心亮点 + 柔光，火花 = 亮线，冲击波 = 扩散的细霓虹环，碎片 = 线框三角，
  // 烟团 = 慢慢散开的暗紫色能量雾。闪光 / 光尘返回 false：它们的默认画法只调 drawGlow（已是本画法的柔光）
  function particle(p, a) {
    const k = p.kind;
    if (k === 'flash' || k === 'mote') return false;
    const ga = ctx.globalAlpha, gco = ctx.globalCompositeOperation;
    ctx.globalCompositeOperation = 'lighter';
    if (k === 'ring') { // 冲击波：由 r0 扩散到 size，越扩越细越淡
      ctx.globalAlpha = ga * a * 0.9; ctx.strokeStyle = p.color; ctx.lineWidth = 1 + p.life * 2.5;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r0 + (p.size - p.r0) * (1 - p.life), 0, TAU); ctx.stroke();
    } else if (k === 'smoke') {
      const r = p.size * (2 - p.life);
      ctx.globalAlpha = ga;
      glow(p.x, p.y, r * 2.2, VI, a * 0.16);
      ctx.globalAlpha = ga * a * 0.5; ctx.strokeStyle = '#b48cff'; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.stroke();
    } else if (k === 'spark') { // 火花：沿速度方向拖出的亮线
      ctx.globalAlpha = ga * a; ctx.strokeStyle = p.color; ctx.lineWidth = p.size; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 2.5, p.y - p.vy * 2.5); ctx.stroke();
    } else if (k === 'shard') { // 碎片：自转的线框小三角
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.globalAlpha = ga * a;
      neon(ctx, [[p.size, 0], [-p.size * 0.7, p.size * 0.55], [-p.size * 0.4, -p.size * 0.6]], p.color, { w: 1.2, fill: tint(p.color, 0, 0.35) });
      ctx.restore();
    } else { // 火点：随生命收缩的亮点
      const r = p.size * (0.4 + 0.6 * p.life);
      ctx.globalAlpha = ga;
      glow(p.x, p.y, r * 3.2, p.color, a * 0.8);
      ctx.globalAlpha = ga * a; ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(0.5, r * 0.5), 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = ga; ctx.globalCompositeOperation = gco;
    return true;
  }
  // 擦弹圈闪光：沿擦弹圈的一道青色霓虹环，向外荡开时淡去
  function grazeRing(x, y, r, f) {
    neon(ctx, ring(r, 48), CY, { w: 1.6, alpha: f });
  }

  // ---- 玩家机（机头朝上）：箭形机身 + 后掠主翼 + 双尾撑，座舱是菱形 ----
  // 线色跟着涂装走（双人版 P2 即银白机 → 白色霓虹）；色板里没有的涂装直接用它的机身色
  const PLAYER_NEON = { blue: CY, silver: '#f0f7ff' };
  function player(skin) {
    const col = PLAYER_NEON[skin.key] || skin.body;
    return spr(K + 'player:' + skin.key, 50, 46, 8, (c) => {
      c.scale(0.86, 0.86);
      neon(c, mir([[0, -28], [3, -19], [4, -5], [24, 10], [28, 14], [28, 17], [8, 13], [9, 22], [4, 24], [3, 17], [0, 17]]), col, { w: 2, fill: tint(col, 0, 0.12) });
      for (const p of both([[4, -4], [23, 11]])) neon(c, p, col, { close: false, w: 1, alpha: 0.75 }); // 主翼前缘内侧
      for (const p of both([[7, 10], [26, 15]])) neon(c, p, col, { close: false, w: 1, alpha: 0.75 }); // 翼后缘
      for (const p of both([[3.5, 1], [8, 20]])) neon(c, p, col, { close: false, w: 1, alpha: 0.75 }); // 尾撑
      neon(c, [[0, -16], [2.6, -9], [0, -2], [-2.6, -9]], WH, { w: 1.1, fill: tint(col, 0.4, 0.55) }); // 座舱
    });
  }
  // 僚机：青色圆环 + 浅色圆心
  const option = () => spr(K + 'option', 16, 16, 8, (c) => {
    neon(c, ring(7, 20), CY, { w: 1.3, fill: tint(CY, 0, 0.12) });
    neon(c, ring(2.6, 10), WH, { w: 1, fill: WH });
  });
  // 玩家弹：白芯 + 描边色的细长六边形（主弹金黄、僚机小弹青色，颜色跟着调用方给的色走）
  function bolt(w, h, hex) {
    const hw = w / 2 + 0.8;
    return spr(K + 'bolt' + w + 'x' + h + hex, w, h, 10, (c) => {
      neon(c, [[0, -h / 2], [hw, -h * 0.28], [hw, h * 0.3], [0, h / 2], [-hw, h * 0.3], [-hw, -h * 0.28]], hex, { w: 1.1, fill: 'rgba(238,255,255,0.92)' });
    });
  }
  // 敌弹：洋红色的环 + 白心
  const eb = () => spr(K + 'eb', 16, 16, 10, (c) => {
    neon(c, ring(5.6, 20), MG, { w: 1.7, fill: tint(MG, 0, 0.6) });
    dot(c, 0, 0, 2.7, '#ffffff');
  });
  // 道具：双六边环的徽章，字母取道具类型自己的配色（P 黄 / S 青 / B 橙）
  function powerup(type) {
    const d = POWERUP_TYPES[type], col = d.color;
    return spr(K + 'powerup:' + d.label, 28, 28, 8, (c) => {
      neon(c, ring(14, 6, TAU / 12), col, { w: 1.6, fill: tint(col, 0, 0.16) });
      neon(c, ring(10, 6, -TAU / 12), col, { w: 0.9, alpha: 0.7 });
      c.font = 'bold 15px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.globalCompositeOperation = 'lighter';
      c.fillStyle = col;
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) { c.globalAlpha = 0.5; c.fillText(d.label, dx, dy + 1); } // 字的辉光
      c.globalAlpha = 1; c.fillStyle = '#ffffff'; c.fillText(d.label, 0, 1);
      c.globalCompositeOperation = 'source-over';
    });
  }

  // ---- 敌机（机头朝下）：一型一个颜色、一个几何形 ----
  const ENEMY_SPR = {
    scout: () => spr(K + 'enemy:scout', 34, 32, 10, (c) => { // 橙色箭头镖
      neon(c, [[0, 16], [16, -11], [0, -5], [-16, -11]], OR, { w: 1.6, fill: tint(OR, 0, 0.14) });
      neon(c, [[0, 8], [6, -6], [-6, -6]], OR, { w: 1, alpha: 0.8 });
      dot(c, 0, 0, 1.8, '#ffffff');
    }),
    fighter: () => spr(K + 'enemy:fighter', 42, 42, 10, (c) => { // 洋红宽翼
      neon(c, [[0, 18], [5, 6], [19, 4], [21, -3], [6, -7], [4, -14], [-4, -14], [-6, -7], [-21, -3], [-19, 4], [-5, 6]], MG, { w: 1.7, fill: tint(MG, 0, 0.14) });
      for (const p of both([[5, 3], [18, 1]])) neon(c, p, MG, { close: false, w: 1, alpha: 0.8 });
      neon(c, [[0, 10], [3, 2], [0, -5], [-3, 2]], '#ffd0e0', { w: 1, fill: tint(MG, 0, 0.6) });
    }),
    heavy: () => spr(K + 'enemy:heavy', 60, 56, 10, (c) => { // 红色六边装甲
      neon(c, ring(29, 6), RD, { w: 1.8, fill: tint(RD, 0, 0.13) });
      neon(c, ring(18, 6), RD, { w: 1, alpha: 0.8 });
      for (const p of both([[12, 11], [17, 25]])) neon(c, p, RD, { close: false, w: 1.5 }); // 腹部支撑
      for (const p of both([[6, -25], [12, -10]])) neon(c, p, OR, { close: false, w: 1.5 }); // 背部进气撑
      dot(c, 0, 0, 3, '#ffd0c0');
    }),
    turret: () => spr(K + 'enemy:turret', 50, 44, 10, (c) => { // 紫色八边框 + 圆环
      neon(c, ring(24, 8, TAU / 16), VI, { w: 1.4, alpha: 0.9 });
      neon(c, ring(13, 32), VI, { w: 1.2, fill: tint(VI, 0, 0.2) });
    }),
    diver: () => spr(K + 'enemy:diver', 30, 34, 10, (c) => { // 黄色飞镖
      neon(c, [[0, 17], [13, -13], [0, -6], [-13, -13]], YE, { w: 1.6, fill: tint(YE, 0, 0.18) });
      neon(c, [[0, 9], [5, -6], [-5, -6]], YE, { w: 1, alpha: 0.85 });
    })
  };
  const enemy = (type) => ENEMY_SPR[type]();
  // 逐帧的小部件（在敌机自己的坐标系里、机身之上）：机体底色光 + 会动的小件
  function fighterFx(e, time) { glow(0, 0, 30, MG, 0.25); glow(0, -12, 7, MG, 0.8); }
  function heavyFx(e, time) { glow(0, 0, 44, RD, 0.3); for (const dx of [-6, 6]) glow(dx, -14, 9, OR, 0.8); }
  function turretFx(e, time) { // 悬浮炮：逆向转的三角环 + 脉动的淡紫核心（核心由这里画：hoverCore 关着）
    neon(ctx, ring(18, 3, time * 0.0016 - (e.t || 0) * 0.012), VI, { w: 1.1, fill: tint(VI, 0, 0.16) });
    glow(0, 0, 26, VI, 0.5 + 0.25 * Math.sin(time * 0.006));
    dot(ctx, 0, 0, 4.2, '#f4e6ff');
  }
  function diverFx(e, time) { if (Math.floor(time / 125) % 2) glow(0, 0, 30, YE, 0.7); } // 机腹警示频闪
  const ENEMY_ART = { // jets：喷口 [x, y, 焰宽]（逻辑坐标，画在机身上层之下）
    scout: { jets: [[0, -8, 4]] },
    fighter: { jets: [[-4, -13, 4], [4, -13, 4]], fx: fighterFx },
    heavy: { jets: [[-6, -24, 5], [6, -24, 5]], fx: heavyFx },
    diver: { jets: [[0, -11, 4]], fx: diverFx },
    turret: { jets: [], fx: turretFx }
  };

  // ---- Boss ----
  // 旗舰：红色线框战舰（160×110，舰艏朝下）——宽大的后掠主翼 + 橙色的内层舰体与翼肋 + 舰艉双引擎 + 前伸的双联主炮，舰艏核心是弱点
  const FLAG_HULL = [[0, 55], [9, 46], [14, 38], [44, 34], [79, -12], [80, -24], [34, -31], [22, -50], [8, -54], [0, -54]];
  const FLAG_INNER = [[0, 34], [30, 30], [54, -8], [54, -20], [20, -25], [0, -25]];
  const FLAG_EDGE = [[14, 38], [27, 28], [40, 18], [53, 8], [66, -2], [79, -12]]; // 主翼前缘舷灯采样点
  const flagship = () => spr(K + 'flagship', 160, 110, 12, (c) => {
    neon(c, mir(FLAG_INNER), OR, { w: 1.3, fill: tint(OR, 0, 0.08) }); // 内层舰体
    for (const p of both([[50, 26], [50, -28]])) neon(c, p, OR, { close: false, w: 1, alpha: 0.8 }); // 翼肋
    for (const p of both([[64, 8], [64, -26]])) neon(c, p, OR, { close: false, w: 1, alpha: 0.8 });
    neon(c, [[0, 34], [0, -11]], OR, { close: false, w: 1, alpha: 0.8 }); // 中轴
    neon(c, mir(FLAG_HULL), RD, { w: 2, fill: tint(RD, 0, 0.12) }); // 外轮廓
    for (const p of both([[14, 38], [30, 30]])) neon(c, p, RD, { close: false, w: 1.2, alpha: 0.9 }); // 翼根与舰体的接缝
    for (const p of both([[34, -31], [20, -25]])) neon(c, p, RD, { close: false, w: 1.2, alpha: 0.9 });
    for (const p of both([[14, -46], [24, -46], [24, -37], [14, -37]])) neon(c, p, MG, { w: 1.3, fill: tint(MG, 0, 0.25) }); // 舰艉双引擎
    neon(c, [[0, -33], [8, -22], [0, -11], [-8, -22]], WH, { w: 1, fill: tint(OR, 0.5, 0.5) }); // 舰桥
    for (const p of both([[22, 36], [38, 36], [38, 50], [22, 50]])) { // 前伸的主炮塔 + 炮管
      neon(c, p, OR, { w: 1.4, fill: tint(OR, 0, 0.22) });
      const sx = p[0][0] > 0 ? 30 : -30;
      neon(c, [[sx, 50], [sx, 57]], WH, { close: false, w: 2 });
    }
  });
  // 掠袭者：黄色箭形机身 + 洋红后掠主翼与前掠前翼（150×70，机头朝下），机头的感应器眼是发光的圆环
  const ramer = () => spr(K + 'ramer', 150, 70, 12, (c) => {
    neon(c, mir([[4, 8], [74, -16], [75, -27], [10, -28]]), MG, { w: 2, fill: tint(MG, 0, 0.12) }); // 主翼
    for (const p of both([[18, 1], [60, -15]])) neon(c, p, MG, { close: false, w: 1, alpha: 0.75 }); // 翼肋
    for (const p of both([[30, 9], [68, -20]])) neon(c, p, MG, { close: false, w: 1, alpha: 0.75 });
    neon(c, mir([[3, -4], [37, 12], [39, 5.5], [5, -13]]), MG, { w: 1.3, fill: tint(MG, 0, 0.1) }); // 前掠前翼
    for (const p of both([[6, -28], [9, -38], [12, -28]])) neon(c, p, MG, { close: false, w: 1.2, alpha: 0.9 }); // 尾鳍
    for (const p of both([[10, -30], [10, -38], [18, -38], [18, -30]])) neon(c, p, OR, { w: 1.2, fill: tint(OR, 0, 0.22) }); // 引擎吊舱
    neon(c, mir([[0, 35], [4, 22], [7, 0], [7, -30]]), YE, { w: 2, fill: tint(YE, 0, 0.14) }); // 机身
    neon(c, [[0, 29], [0, -26]], YE, { close: false, w: 1, alpha: 0.8 }); // 中轴
    neon(c, at(ring(4.2, 12), 0, 16), WH, { w: 1, fill: tint(MG, 0, 0.5) }); // 感应器眼座
  });
  // 环堡的机身分两层预渲染成精灵，转动时各自旋转着叠加（线框在任意角度、任何显示精度下都一样清楚）：
  //   外层 = 洋红八边环 + 8 根紫色辐条 + 8 个橙色炮座（顺转）；内层 = 橙色六边形 + 三角形 + 核心外的紫色细环（逆转）
  const ringSprite = (part) => spr(K + 'ring:' + part, 146, 146, 8, (c) => {
    if (part === 'outer') {
      neon(c, ring(62, 8), MG, { w: 2.2, fill: tint(MG, 0, 0.07) });
      for (let i = 0; i < 8; i++) {
        const a = i * TAU / 8, nx = Math.cos(a) * 62, ny = Math.sin(a) * 62;
        neon(c, [[nx * 0.38, ny * 0.38], [nx, ny]], VI, { close: false, w: 1.4, alpha: 0.85 });
        neon(c, at(ring(6.5, 10), nx, ny), OR, { w: 1.4, fill: tint(OR, 0, 0.3) });
      }
    } else {
      neon(c, ring(44, 6, 0.5), OR, { w: 1.5, alpha: 0.9 });
      neon(c, ring(42, 3, 1.45), OR, { w: 1.1, alpha: 0.7 });
      neon(c, ring(24, 24), VI, { w: 1.2, alpha: 0.8 });
    }
  });
  // 各型号的逐帧绘制；hurt 为战损部位（阶段 2 起从这里冒烟、起火闪烁）
  const BOSS_ART = {
    flagship: { boom: RD, hurt: [[-44, -10], [42, -30], [-14, 22], [58, -36]], draw(b, time) {
      const s = flagship();
      const flick = Math.sin(time * 0.12) * 2 + Math.sin(time * 0.05) * 1.5;
      flame(b.x - 19, b.y - 46, 15 + flick, 7, MG, -1);
      flame(b.x + 19, b.y - 46, 15 + Math.sin(time * 0.1 + 2) * 2, 7, MG, -1);
      // 舷灯追逐：沿主翼前缘由内向外流动（右翼采样点左右镜像）
      const step = Math.floor(b.t / 7), n = FLAG_EDGE.length;
      for (const sgn of [1, -1]) for (let i = 0; i < n; i++) {
        const k = 1 - (((step - i) % n) + n) % n / (n - 1);
        glow(b.x + sgn * FLAG_EDGE[i][0], b.y + FLAG_EDGE[i][1], 6, OR, 0.25 + k * 0.6);
      }
      blit(s, b.x, b.y);
      // 核心外的机械光阑：一圈慢转的六边形细环
      ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.t * 0.01);
      neon(ctx, ring(20, 6), OR, { w: 1.2, alpha: 0.9 });
      ctx.restore();
      bossCore(b.x, b.y, 12, b.phase, b.t);
      // 炮口闪光：nextFire 在开火瞬间被置为 time+interval，可反推上次开火时刻，其后 140ms 内衰减
      const since = time - (b.nextFire - b.def.phases[b.phase - 1].interval);
      if (b.entered && since >= 0 && since < 140) {
        const a = 1 - since / 140;
        for (const sgn of [1, -1]) {
          glow(b.x + sgn * 30, b.y + 58, 6 + 14 * a, OR, a);
          neon(ctx, at(ring(3 + 4 * a, 8), b.x + sgn * 30, b.y + 58), WH, { w: 1.4, fill: WH });
        }
      }
      if (Math.floor(time / 300) % 2 === 0) glow(b.x, b.y - 56, 7, RD, 0.9); // 舰艉警示灯
      if (b.phase >= 2) { // 战损：阶段 2 起受损部位起火闪烁，阶段 3 火势更大
        for (const [fx, fy] of this.hurt) glow(b.x + fx, b.y + fy, 8 + Math.sin(time * 0.2 + fx) * 3 + (b.phase === 3 ? 5 : 0), '#ff6a2a', 0.5);
      }
      if (b.flash > 0) blit(s, b.x, b.y, 0, b.flash * 0.5, whiteOf(s)); // 受击白闪
    } },
    ring: { boom: MG, hurt: [[30, -22], [-34, 16], [-8, -40]], draw(b, time) {
      const x = b.x, y = b.y, spin = b.t * 0.02, sO = ringSprite('outer'), sI = ringSprite('inner'), nodes = [];
      blit(sO, x, y, spin);        // 外层顺转
      blit(sI, x, y, -b.t * 0.013); // 内层逆转
      for (let i = 0; i < 8; i++) { const a = spin + i * TAU / 8; nodes.push([x + Math.cos(a) * 62, y + Math.sin(a) * 62]); } // 炮座（位置随外环转）
      // 炮座充能光：临近开火 0.4s 内变亮（可视预警；位置随外环旋转）
      const charge = b.entered ? clamp(1 - (b.nextFire - time) / 400, 0, 1) : 0;
      for (const [nx, ny] of nodes) glow(nx, ny, 9 + charge * 12, OR, 0.45 + charge * 0.55);
      glow(x, y, 62, MG, 0.5 + 0.2 * (0.5 + 0.5 * Math.sin(time * 0.004))); // 浮空辉光
      // 阶段 3：相邻炮座之间跳动的高压电弧（抖动取自带种子的随机数，不碰游戏随机流）
      if (b.phase === 3) {
        for (let i = 0; i < 8; i++) {
          if (zrand() > 0.6) continue;
          const a0 = spin + i * TAU / 8, pts = [[x + Math.cos(a0) * 60, y + Math.sin(a0) * 60]];
          for (let k = 1; k <= 4; k++) { const am = a0 + (TAU / 8) * k / 4, rr = 60 + (zrand() - 0.5) * 10; pts.push([x + Math.cos(am) * rr, y + Math.sin(am) * rr]); }
          neon(ctx, pts, '#ff96aa', { close: false, w: 1.2, alpha: 0.8 });
        }
      }
      bossCore(x, y, 14, b.phase, b.t);
      if (b.flash > 0) { // 受击白闪
        blit(sO, x, y, spin, b.flash * 0.5, whiteOf(sO));
        blit(sI, x, y, -b.t * 0.013, b.flash * 0.5, whiteOf(sI));
      }
    } },
    ramer: { boom: YE, hurt: [[-40, -22], [38, -24]], draw(b, time) {
      const s = ramer();
      // 冲刺残影：沿最近的轨迹位置画半透明白影（纯位置记录，表现速度感）
      for (let i = 0; i < b.trail.length; i++) blit(s, b.trail[i].x, b.trail[i].y, 0, 0.2 * (i + 1) / b.trail.length, whiteOf(s));
      const dashing = b.state === 'dash', charging = b.state === 'charge';
      const flick = Math.sin(time * 0.14) * 1.6;
      const len = dashing ? 30 + flick : charging ? 15 + flick * 1.5 : 10 + flick; // 冲刺 / 蓄力时喷焰拉长
      flame(b.x - 14, b.y - 38, len, 8, OR, -1);
      flame(b.x + 14, b.y - 38, len + Math.sin(time * 0.11 + 2) * 1.5, 8, OR, -1);
      if (charging) { const k = Math.min(1, b.stateT / 30); glow(b.x, b.y - 30, 18 + k * 30, MG, 0.55 * k); } // 蓄力聚光
      blit(s, b.x, b.y);
      glow(b.x, b.y + 16, 11, '#ff5cf0', 0.8); // 感应器眼
      dot(ctx, b.x, b.y + 16, 2.2, '#ffffff');
      glow(b.x + (Math.floor(time / 260) % 2 === 0 ? -73 : 73), b.y - 21, 8, MG, 0.9); // 翼尖灯交替闪
      if (b.phase >= 2) { // 战损起火
        for (const [fx, fy] of this.hurt) glow(b.x + fx, b.y + fy, 7 + Math.sin(time * 0.2 + fx) * 3 + (b.phase === 3 ? 4 : 0), '#ff6a2a', 0.5);
      }
      if (b.flash > 0) blit(s, b.x, b.y, 0, b.flash * (charging ? 0.85 : 0.5), whiteOf(s)); // 蓄力预警强闪 / 受击白闪
    } }
  };

  // ---- 背景：渐变夜空 + 一轮压得很淡的"光体"+ 远处漂浮的线框多边形（视差）+ 向下流动的网格（速度感）----
  // 六片空域各有配色与光体（落日 / 行星环 / 晶核）。光体透明度只有两成多——背景必须让位于弹幕
  const THEMES = [
    { name: '赛博落日', sky: ['#0c0619', '#140a2a', '#05030e'], band: '255,45,150', grid: '130,80,255', drift: [VI, MG, CY],
      light: { kind: 'sun', cols: ['#ffe08a', '#ff5aa8', '#7a2dff'], x: 240, y: 250, r: 170 } },
    { name: '碧环行星', sky: ['#02090f', '#06222e', '#01060a'], band: '60,200,255', grid: '50,170,255', drift: [CY, '#3f8aff', '#3fe8c8'],
      light: { kind: 'planet', cols: ['#c8f0ff', '#2a9ad0', '#0e3a6a'], x: 300, y: 230, r: 112 } },
    { name: '紫晶空域', sky: ['#07031a', '#160a3a', '#03020c'], band: '170,80,255', grid: '150,90,255', drift: [VI, '#6a5bff', CY],
      light: { kind: 'crystal', cols: ['#e6d0ff', '#8a4dff', '#3a1a8a'], x: 200, y: 250, r: 150 } },
    { name: '赤焰落日', sky: ['#0c0304', '#1c0708', '#040102'], band: '255,90,60', grid: '255,110,70', drift: [OR, RD, MG],
      light: { kind: 'sun', cols: ['#ffd8a0', '#d83a3a', '#5a0a2a'], x: 240, y: 250, r: 170 } },
    { name: '冰环行星', sky: ['#03070e', '#0a1a2c', '#01040a'], band: '170,220,255', grid: '140,200,255', drift: ['#8fdcff', CY, '#eaffff'],
      light: { kind: 'planet', cols: ['#d8ecff', '#4a7ab0', '#122a4a'], x: 170, y: 236, r: 118 } },
    { name: '翠晶空域', sky: ['#020c08', '#06301f', '#010604'], band: '60,255,170', grid: '60,230,160', drift: ['#3fe8c8', '#5bff8a', CY],
      light: { kind: 'crystal', cols: ['#d0ffe6', '#2ad88a', '#0a5a3a'], x: 280, y: 250, r: 150 } }
  ];
  // 光体的三种画法（在以光体中心为原点的坐标系里作画）
  const LIGHT = {
    // 落日：上黄下紫的渐变圆，下半部横条越往下越宽
    sun(c, li) {
      const r = li.r, g = c.createLinearGradient(0, -r, 0, r);
      g.addColorStop(0, li.cols[0]); g.addColorStop(0.5, li.cols[1]); g.addColorStop(1, li.cols[2]);
      c.fillStyle = g; c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fill();
      c.globalCompositeOperation = 'destination-out';
      for (let y = 6, h = 2; y < r; y += h + 9, h += 1.6) c.fillRect(-r, y, r * 2, h);
    },
    // 行星：渐变圆 + 一圈斜着的行星环（先画背面一半，画完星体再画正面一半）
    planet(c, li) {
      const r = li.r, g = c.createRadialGradient(-r * 0.35, -r * 0.35, r * 0.1, 0, 0, r);
      g.addColorStop(0, li.cols[0]); g.addColorStop(0.6, li.cols[1]); g.addColorStop(1, li.cols[2]);
      c.rotate(-0.42);
      c.strokeStyle = li.cols[1]; c.lineWidth = 5; c.lineCap = 'round';
      c.beginPath(); c.ellipse(0, 0, r * 1.7, r * 0.4, 0, Math.PI, TAU); c.stroke();
      c.fillStyle = g; c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fill();
      c.strokeStyle = li.cols[0]; c.lineWidth = 2;
      c.beginPath(); c.ellipse(0, 0, r * 1.45, r * 0.34, 0, Math.PI, TAU); c.stroke();
      c.strokeStyle = li.cols[0]; c.lineWidth = 4;
      c.beginPath(); c.ellipse(0, 0, r * 1.7, r * 0.4, 0, 0, Math.PI); c.stroke();
      c.strokeStyle = li.cols[1]; c.lineWidth = 1.5;
      c.beginPath(); c.ellipse(0, 0, r * 1.45, r * 0.34, 0, 0, Math.PI); c.stroke();
    },
    // 晶核：三个同心的六边形（中间一个转了 30°，顶点落在最外层的边中点上）+ 从中心连向内层各顶点的棱线，面里填一层淡淡的渐变
    crystal(c, li) {
      const r = li.r, g = c.createRadialGradient(0, 0, 0, 0, 0, r);
      g.addColorStop(0, li.cols[1]); g.addColorStop(1, li.cols[2]);
      c.fillStyle = g; c.globalAlpha = 0.7;
      c.beginPath(); c.moveTo(r, 0); for (let i = 1; i <= 6; i++) c.lineTo(Math.cos(TAU * i / 6) * r, Math.sin(TAU * i / 6) * r); c.fill();
      c.globalAlpha = 1; c.strokeStyle = li.cols[0]; c.lineJoin = 'round'; c.lineWidth = 1.5;
      c.beginPath();
      for (const [k, rot] of [[1, 0], [0.866, TAU / 12], [0.5, 0]]) {
        c.moveTo(r * k, 0);
        for (let i = 1; i <= 6; i++) c.lineTo(Math.cos(rot + TAU * i / 6) * r * k, Math.sin(rot + TAU * i / 6) * r * k);
        c.closePath();
      }
      for (let i = 0; i < 6; i++) { const a = TAU * i / 6; c.moveTo(0, 0); c.lineTo(Math.cos(a) * r * 0.5, Math.sin(a) * r * 0.5); }
      c.stroke();
    }
  };
  // 漂浮的线框多边形：预渲染成精灵（按 边数 × 外接圆半径 × 颜色 缓存），每帧只贴图并旋转
  const driftSprite = (n, r, col) => spr(K + 'drift:' + n + ':' + r + ':' + col, r * 2 + 10, r * 2 + 10, 0, (c) => neon(c, ring(r, n, -Math.PI / 2), col, { w: 1.2 }));
  function buildTheme(t) {
    const p = t.pal, L = t.layers = {}, li = p.light, S = (li.kind === 'planet' ? 3.6 : 2.04) * li.r;
    const light = makeLayer(S, S, (c) => { c.translate(S / 2, S / 2); LIGHT[li.kind](c, li); });
    // 整片静态背景合成进一张不透明图层（按显示精度建）：夜空渐变 + 光带 + 光体 + 暗角，每帧只贴一次图。
    // 暗角与 backgrounds.js 内建的那层是同一组参数，合成进来就省掉一次整屏的半透明贴图
    L.sky = makeLayer(W, H, (c) => {
      const g = c.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, p.sky[0]); g.addColorStop(0.46, p.sky[1]); g.addColorStop(1, p.sky[2]);
      c.fillStyle = g; c.fillRect(0, 0, W, H);
      const b = c.createLinearGradient(0, li.y - 110, 0, li.y + 170); // 光体周围的一道横向光带
      b.addColorStop(0, 'rgba(' + p.band + ',0)'); b.addColorStop(0.5, 'rgba(' + p.band + ',0.14)'); b.addColorStop(1, 'rgba(' + p.band + ',0)');
      c.fillStyle = b; c.fillRect(0, li.y - 110, W, 280);
      c.globalAlpha = 0.24; // 光体只露两成多——背景必须让位于弹幕
      c.drawImage(light.cv, li.x - light.w / 2, li.y - light.h / 2, light.w, light.h);
      c.globalAlpha = 1;
      const v = c.createRadialGradient(W / 2, H * 0.46, H * 0.34, W / 2, H * 0.5, H * 0.8);
      v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.4)');
      c.fillStyle = v; c.fillRect(0, 0, W, H);
    });
    const r = rng(t.seed); // 漂浮的线框多边形：横坐标 / 初始纵坐标 / 外接圆半径 / 边数 / 下落速度 / 初始转角 / 转速 / 颜色
    L.drift = Array.from({ length: 7 }, () => {
      const n = 3 + Math.floor(r() * 4), rad = 16 + Math.floor(r() * 34), col = p.drift[Math.floor(r() * 3)];
      return { x: 40 + r() * 400, y: r() * 880, v: 16 + r() * 20, a: r() * TAU, w: r() - 0.5, s: driftSprite(n, rad, col) };
    });
  }
  function drawTheme(t, time) {
    const p = t.pal, L = t.layers, s = BG.scroll, sec = time / 1000;
    ctx.drawImage(L.sky.cv, 0, 0, W, H);
    for (const d of L.drift) blit(d.s, d.x, (d.y + s * d.v / 40) % 880 - 80, d.a + sec * d.w, 0.13);
    // 向下流动的网格：竖线固定、横线下移（吸附到设备像素，细线不发虚）
    const d = GFX.dpr, off = (s * 2.5) % 48;
    ctx.strokeStyle = 'rgba(' + p.grid + ',0.16)'; ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= W; x += 40) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
    for (let y = off - 48; y < H; y += 48) { const yy = Math.round(y * d) / d; ctx.moveTo(0, yy); ctx.lineTo(W, yy); }
    ctx.stroke();
  }
  BG.addStyle('neon', {
    cycle: true, vignette: false, // 暗角已合成进夜空图层
    themes: THEMES.map((pal, i) => ({ name: pal.name, pal, seed: 31 + i * 97, build: buildTheme, update() {}, draw: drawTheme }))
  });

  GFX.addStyle({
    id: 'neon', name: '霓虹矢量', tag: '霓虹',
    init, invalidate,
    player, option, bolt, eb, powerup, enemy, ENEMY_ART, BOSS_ART,
    flame, glow, bossCore, particle, grazeRing,
    playerJets: [[-3.4, 20], [3.4, 20]], playerLights: [[-24, 13], [24, 13]], // 尾撑之间的双喷口、主翼翼尖
    hoverCore: false, // 悬浮炮核心由本包的 fx 画（淡紫色，配合它的紫色八边框）
    iconScale: 0.5, iconStep: 26 // HUD 命数小飞机：线框机型要放大一点才看得清
  });
})();
