/*
 * 画风包 —— 蒸汽朋克（styles/steampunk.js）
 * 架空的蒸汽时代：黄铜 + 木材 + 铁甲。主角是黄铜双翼机（敞开式座舱里是戴护目镜的飞行员），敌机是"红色中队"——
 * 褐色单翼侦察机 / 红色三翼机 / 铁甲炮艇机 / 黑火药火箭 / 蒸汽炮塔，弹幕是黄铜镖与炽热的炮弹，道具是黄铜压力表；
 * Boss 是空中铁甲舰 / 齿轮机堡 / 发条隼。六片空域（暮色都城 / 原野铁道 / 雾港夜航 / 齿轮浮岛 / 熔炉工群 / 星夜云海）
 * 各是一张黄昏与夜色里的循环图层，上面飘着奶油色的云，开着飞艇 / 汽船 / 列车 / 热气球。
 * 造型取自画风探索的示意稿（docs/style-exploration，分支 feature/style-exploration 上的 steampunk.js）。
 *
 * 画风包只用 GFX / BG 的对外接口，不读游戏状态；须在 gfx.js、backgrounds.js 之后、game.js 之前加载。
 * 这里用到的项：player / option / bolt / eb / powerup / enemy 各精灵 · ENEMY_ART（fx）/ BOSS_ART ·
 * flame / glow / bossCore / particle / grazeRing 画法 · playerFx / playerLights · hoverCore / optionRing 关 · iconScale / iconStep ·
 * 背景（经 BG.addStyle）。
 * 随机数全部用自带种子的伪随机数，不占用游戏逻辑的随机流。
 * 暖褐色的黄昏上的取舍：整体压成中低亮度，机体靠墨线 + 黄铜件从底色里跳出来；玩家弹是白热弹头的黄铜镖（带一圈暗边，
 * 奶油色的云上也认得出），敌弹是黄铜箍的炽热炮弹（外面再箍一圈暗边）；僚机、擦弹这些"己方"的光一律铜绿——蓝的在暖褐色里发闷；
 * Boss 的受击 / 蓄力闪换成"蒙皮闪白、墨线与黄铜件不动"的白闪版（见 repaint）——整只变白会一直发虚。
 * 开销：逐帧只贴预渲染的精灵（机体 / 桨盘 / 云 / 地面图层）与缓存的柔光，整层的贴图吸附到设备像素。
 */
(() => {
  'use strict';
  const { spr, blit, tint, clamp, dot, makeLayer, scrollLayer, puffSprite } = GFX;
  const K = 'steam.'; // 精灵键前缀
  const TAU = Math.PI * 2;
  // 色板：黄铜 / 敌机的红 / 墨线
  const BRASS = '#c9963f', BRASS_L = '#f0cc74', BRASS_D = '#6a4814', BRASS_E = '#3a2810', RED = '#c8392b', INK = 'rgba(24,16,12,0.82)';
  let ctx, W, H, POWERUP_TYPES; // 由 game.js 启动时经 GFX.init() 注入
  function init(deps) { ({ ctx, W, H, POWERUP_TYPES } = deps); }

  // 固定种子的伪随机数（mulberry32）：只用来摆背景里的街区、田野、云
  function rng(seed) {
    let s = (seed >>> 0) || 1;
    return () => {
      s = (s + 0x6D2B79F5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---- 机体的小工具 ----
  const path = (c, pts) => { c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]))); c.closePath(); };
  const mir = (pts) => pts.concat(pts.slice().reverse().map(([x, y]) => [-x, y])); // 一侧的关键点 → 左右对称的闭合轮廓
  const seg = (c, pts, w, col) => { c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]))); c.lineWidth = w; c.strokeStyle = col; c.stroke(); };
  const circ = (c, x, y, r, col) => { c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); };
  const ring = (c, x, y, r, col, w) => { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.arc(x, y, r, 0, TAU); c.stroke(); };
  const oval = (c, x, y, rx, ry, col) => { c.fillStyle = col; c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, TAU); c.fill(); };
  const box = (c, x, y, w, h, col, rad = 1) => { c.beginPath(); if (c.roundRect) c.roundRect(x, y, w, h, rad); else c.rect(x, y, w, h); c.fillStyle = col; c.fill(); };
  // 蒙皮：从左上（受光）到右下（背光）的渐变 + 墨色细边。生成白闪版期间（FLASH）一律填成暖白，墨线与黄铜件不动
  function plate(c, pts, a, b, lw = 0.9) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [x, y] of pts) { if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
    path(c, pts);
    if (FLASH) c.fillStyle = '#f7f0dc';
    else { const g = c.createLinearGradient(x0, y0, x1, y1); g.addColorStop(0, a); g.addColorStop(1, b); c.fillStyle = g; }
    c.fill();
    c.strokeStyle = INK; c.lineWidth = lw; c.stroke();
  }
  // 黄铜球：左上受光的径向渐变 + 深色边
  function ball(c, x, y, r, hi = BRASS_L, mid = '#b8862e', lo = BRASS_D) {
    const g = c.createRadialGradient(x - r * 0.4, y - r * 0.4, r * 0.1, x, y, r);
    g.addColorStop(0, hi); g.addColorStop(0.6, mid); g.addColorStop(1, lo);
    circ(c, x, y, r, g);
    ring(c, x, y, r, BRASS_E, Math.max(0.8, r * 0.09));
  }
  // 齿轮的轮廓：n 个齿，齿顶半径 R、齿根半径 r（duty = 齿顶弧占周长的比例）
  function cog(c, x, y, R, r, n, duty = 0.46) {
    c.beginPath();
    for (let i = 0; i < n; i++) {
      const a = i * TAU / n, w = TAU / n * duty / 2, f = w * 0.4;
      c.lineTo(x + Math.cos(a - w) * R, y + Math.sin(a - w) * R);
      c.lineTo(x + Math.cos(a + w) * R, y + Math.sin(a + w) * R);
      c.lineTo(x + Math.cos(a + w + f) * r, y + Math.sin(a + w + f) * r);
      c.lineTo(x + Math.cos(a + TAU / n - w - f) * r, y + Math.sin(a + TAU / n - w - f) * r);
    }
    c.closePath();
  }
  // 齿轮徽：红色（或黑铁）的齿轮 + 黄铜圈 + 圆心
  function emblem(c, x, y, R, col, ringCol) {
    cog(c, x, y, R, R * 0.8, 8); c.fillStyle = col; c.fill();
    ring(c, x, y, R * 0.55, ringCol, Math.max(0.8, R * 0.2));
    circ(c, x, y, R * 0.22, ringCol);
  }
  const rivets = (c, list, r = 0.9) => { for (const [x, y] of list) { circ(c, x, y, r, '#d8b25a'); circ(c, x + 0.3, y + 0.4, r * 0.5, 'rgba(0,0,0,0.45)'); } };

  // 精灵：painter 在以中心为原点的坐标系里作画
  const PAINTERS = {}; // key → painter（生成白闪版 / 调色剪影时再画一遍）
  function sprite(key, w, h, pad, painter) {
    PAINTERS[key] = painter;
    return spr(K + key, w, h, pad, (c) => { c.lineJoin = 'round'; c.lineCap = 'round'; painter(c); });
  }
  let FLASH = false; // 重画白闪版期间为 true：蒙皮一律闪白，墨线与黄铜件不动
  // 重画一遍，按需生成、挂在精灵上：'flash' = 白闪版；'tint' = 调色剪影（发条隼的冲刺残影）
  function repaint(s, key, mode, col) {
    const id = mode + (col ? ':' + col : '');
    if (!s[id]) {
      const cv = document.createElement('canvas'), k = GFX.dpr; // 与 sprite() 同一套变换（精灵是按当前显示精度画的，两版才对得上）
      cv.width = s.cv.width; cv.height = s.cv.height;
      const c = cv.getContext('2d');
      c.scale(k, k); c.translate(s.w / 2, s.h / 2); c.lineJoin = 'round'; c.lineCap = 'round';
      if (mode === 'flash') { FLASH = true; try { PAINTERS[key](c); } finally { FLASH = false; } }
      else {
        PAINTERS[key](c);
        c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'source-in'; c.fillStyle = col; c.fillRect(0, 0, cv.width, cv.height);
      }
      s[id] = cv;
    }
    return s[id];
  }
  const flashOf = (s, key) => repaint(s, key, 'flash');
  const tintOf = (s, key, col) => repaint(s, key, 'tint', col);

  // ---- 逐帧画法 ----
  // 柔光：白心 → 基色 → 透明的径向渐变，按颜色缓存后缩放着画（灯光在镜头里的光晕）。普通混合：暖褐色的底色上加色只会发白。
  // game.js 给的"己方"蓝色（僚机的光晕、擦弹的火点）换成铜绿——这是本包里己方能量的颜色
  const GLOWS = {};
  const GLOW_FIX = { '#4aa3ff': '#5fd6c0', '#7fd0ff': '#7fe6cc' };
  function glow(x, y, r, hex, alpha = 1) {
    if (!(r > 0)) return; // 半径不是正数（如调用方给了 NaN）就不画，不让一次坏参数中断整帧
    hex = GLOW_FIX[hex] || hex;
    let cv = GLOWS[hex];
    if (!cv) {
      cv = GLOWS[hex] = document.createElement('canvas');
      cv.width = cv.height = 64;
      const c = cv.getContext('2d'), g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
      g.addColorStop(0, tint(hex, 0.5, 0.8)); g.addColorStop(0.4, tint(hex, 0.05, 0.36)); g.addColorStop(1, tint(hex, 0, 0));
      c.fillStyle = g; c.fillRect(0, 0, 64, 64);
    }
    const a = ctx.globalAlpha;
    ctx.globalAlpha = a * alpha;
    ctx.drawImage(cv, x - r, y - r, r * 2, r * 2);
    ctx.globalAlpha = a;
  }
  function invalidate() { for (const k of Object.keys(GLOWS)) delete GLOWS[k]; }
  // 喷焰：只给自爆机（黑火药火箭）的尾焰用——黄橙的火舌 + 乳白的内芯，预渲染成"单位长度"的精灵（按焰宽缓存），每帧只贴图并纵向缩放。
  // 螺旋桨飞机没有喷焰：玩家机的颜色（game.js 按涂装传进来的那两种）一律不画，它的排气由 playerFx 画成烟团
  const FL = 12; // 单位长度（逻辑像素）
  function flame(x, y, len, wid, hex, dir = 1, alpha = 1) {
    if (!(len > 0) || hex === '#4aa3ff' || hex === '#9fdcff') return;
    const s = sprite('flame:' + wid, wid + 8, FL, 4, (c) => {
      const tear = (w, k, g) => {
        c.beginPath(); c.moveTo(-w / 2, -FL / 2);
        c.quadraticCurveTo(-w * 0.45, -FL / 2 + FL * k * 0.6, 0, -FL / 2 + FL * k);
        c.quadraticCurveTo(w * 0.45, -FL / 2 + FL * k * 0.6, w / 2, -FL / 2);
        c.closePath(); c.fillStyle = g; c.fill();
      };
      let g = c.createLinearGradient(0, -FL / 2, 0, FL / 2);
      g.addColorStop(0, 'rgba(255,236,190,0.95)'); g.addColorStop(0.4, 'rgba(255,150,50,0.85)'); g.addColorStop(1, 'rgba(230,70,20,0)');
      tear(wid * 0.95, 1, g);
      g = c.createLinearGradient(0, -FL / 2, 0, FL / 2);
      g.addColorStop(0, 'rgba(255,252,240,0.95)'); g.addColorStop(1, 'rgba(255,220,150,0)');
      tear(wid * 0.5, 0.65, g);
    });
    const a = ctx.globalAlpha;
    ctx.globalAlpha = a * alpha;
    ctx.save();
    ctx.translate(x, y); ctx.scale(1, dir * len / FL); // 焰体从喷口 (0,0) 向 +y 伸出去
    ctx.drawImage(s.cv, -s.w / 2, -s.h / 2, s.w, s.h);
    ctx.restore();
    ctx.globalAlpha = a;
  }
  // Boss 核心弱点：黄铜座圈里的一只压力表，表盘的颜色与脉冲节奏和精致画风一致（这是玩法提示）；指针随阶段摆得越开
  function bossCore(x, y, r, phase, t) {
    if (!(r > 0)) return;
    const col = phase === 3 ? '#ff3b3b' : phase === 2 ? '#ff7a3b' : '#ffb13b';
    const k = r * (1 + Math.sin(t * 0.12) * 0.15);
    glow(x, y, r * 2.6, col, 0.55);
    circ(ctx, x, y, r + 2.2, BRASS_E);
    ring(ctx, x, y, r + 1.4, BRASS_L, 1.5);
    const g = ctx.createRadialGradient(x - k * 0.3, y - k * 0.3, k * 0.1, x, y, k);
    g.addColorStop(0, '#fff7e6'); g.addColorStop(0.45, col); g.addColorStop(1, tint(col, -0.4));
    circ(ctx, x, y, k, g);
    const a = -Math.PI / 2 + (phase - 2) * 0.55 + Math.sin(t * 0.004) * (0.12 + phase * 0.06);
    ctx.globalAlpha *= 0.85;
    seg(ctx, [[x, y], [x + Math.cos(a) * k * 0.72, y + Math.sin(a) * k * 0.72]], 1, '#7a1414');
    ctx.globalAlpha /= 0.85;
    circ(ctx, x, y, 1, '#3a1010');
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(x - k * 0.3, y - k * 0.36, k * 0.16, 0, TAU); ctx.fill();
  }
  // 火点：三个阶段的火团（亮黄白 → 橙 → 暗红，带柔边），按阶段缓存后缩放着画
  function fire(stage) {
    return sprite('fire:' + stage, 20, 20, 0, (c) => {
      const a = [['#ffffff', '#ffd27a', 'rgba(255,140,30,0)'], ['#ffd24a', '#ff8a2a', 'rgba(214,56,16,0)'], ['#ff8a3a', '#b8381a', 'rgba(110,26,10,0)']][stage];
      const g = c.createRadialGradient(0, 0, 0, 0, 0, 10);
      g.addColorStop(0, a[0]); g.addColorStop(0.42, a[1]); g.addColorStop(1, a[2]);
      c.fillStyle = g; c.fillRect(-10, -10, 20, 20);
    });
  }
  // 齿轮碎片：爆炸里飞出去的小齿轮（铁的 / 锈红的）
  const shard = (iron) => sprite('shard:' + (iron ? 'iron' : 'rust'), 16, 16, 0, (c) => {
    cog(c, 0, 0, 7.4, 5.6, 6, 0.42); c.fillStyle = iron ? '#4a4e5a' : '#9a4a30'; c.fill();
    c.strokeStyle = 'rgba(14,10,8,0.8)'; c.lineWidth = 0.8; c.lineJoin = 'round'; c.stroke();
    circ(c, 0, 0, 2, '#1c1414');
  });
  // 粒子：火点换成火团（game.js 给的火点颜色是各机在精致画风下的配色，这里一律是黑火药的火色）；碎片换成小齿轮；
  // 擦弹的火点 / 火花换成铜绿的光尘 / 火星。烟团 / 冲击波 / 闪光返回 false：默认画法在这里已经合用
  function particle(p, a) {
    const ga = ctx.globalAlpha;
    if (!p.kind) {
      const s = fire(p.life > 0.66 ? 0 : p.life > 0.33 ? 1 : 2), r = p.size * (0.6 + 0.8 * p.life) * 2.6;
      ctx.globalAlpha = ga * a;
      ctx.drawImage(s.cv, p.x - r, p.y - r, r * 2, r * 2);
      ctx.globalAlpha = ga;
      return true;
    }
    if (p.kind === 'shard') {
      const s = shard(p.color === '#3a3a44'), k = p.size / 7.4 * 0.95; // 与默认的小三角碎片差不多大
      ctx.save(); ctx.globalAlpha = ga * a; ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.scale(k, k);
      ctx.drawImage(s.cv, -s.w / 2, -s.h / 2, s.w, s.h);
      ctx.restore();
      return true;
    }
    if (p.kind === 'mote') {
      glow(p.x, p.y, p.size * 3.2, '#5fd6c0', a * 0.7);
      ctx.globalAlpha = ga * a; circ(ctx, p.x, p.y, p.size * 0.62 * (0.4 + 0.6 * p.life), '#eafff8'); ctx.globalAlpha = ga;
      return true;
    }
    return false;
  }
  // 擦弹圈闪光：沿擦弹圈的一道铜绿细环，向外荡开时淡去
  function grazeRing(x, y, r, f) {
    const a = ctx.globalAlpha;
    ctx.globalAlpha = a * f * 0.7;
    ring(ctx, x, y, r, '#7fe6cc', 1.5);
    ctx.globalAlpha = a;
  }

  // ---- 玩家机（机头朝上）：黄铜 + 木材的双翼机，敞开式座舱里是戴护目镜的飞行员 ----
  // P1：奶油色帆布机翼 + 木机身 + 红色齿轮徽；双人版 P2 银白机：银灰帆布 + 铝白机身 + 蓝色齿轮徽 ----
  const PLAYER_PAL = {
    blue: { up: ['#f8eccd', '#cbb38a'], low: ['#c4aa7c', '#8a7046'], body: ['#b4763f', '#744724', '#3e2410'], cowl: [BRASS_L, '#c08f34', '#6e4a16'], mark: '#c8392b', ring: '#e6bd58', scarf: '#fff4dc', grain: 'rgba(40,22,10,0.38)' },
    silver: { up: ['#f4f7fb', '#bdc9d8'], low: ['#b6c2d0', '#7e8c9e'], body: ['#c6d0dc', '#8492a4', '#3e4858'], cowl: ['#f6f8fb', '#b8c2cd', '#5c6674'], mark: '#2f6fb8', ring: '#dbe9f8', scarf: '#9fdcff', grain: 'rgba(30,38,52,0.3)' }
  };
  const PROPS = { y: -23.2, r: 11.5 }; // 螺旋桨：桨毂在机头整流罩的正中
  function player(skinDef) {
    const p = PLAYER_PAL[skinDef.key] || PLAYER_PAL.blue;
    return sprite('player:' + skinDef.key, 64, 60, 6, (c) => {
      plate(c, [[-14.5, 25.6], [-12.2, 21.6], [12.2, 21.6], [14.5, 25.6], [12.2, 27.4], [-12.2, 27.4]], p.up[0], p.up[1]); // 平尾
      for (const s of [-1, 1]) seg(c, [[s * 8.2, 22.3], [s * 8.8, 26.8]], 0.5, 'rgba(90,60,30,0.26)'); // 平尾的肋
      plate(c, [[-27.5, -5], [27.5, -5], [27.5, 7.4], [-27.5, 7.4]], p.low[0], p.low[1]); // 下翼：只露出上翼后缘后面的那一条
      // 机身（木 / 铝）：圆柱明暗——受光侧亮、背光侧暗
      path(c, mir([[0, -27.5], [2.6, -22], [4, -16], [5.2, -8], [5.6, 0], [5.4, 8], [4.6, 16], [3.2, 22], [2.4, 26.5], [0, 27.5]]));
      const g = c.createLinearGradient(-5.6, 0, 5.6, 0);
      g.addColorStop(0, p.body[0]); g.addColorStop(0.45, p.body[1]); g.addColorStop(1, p.body[2]);
      c.fillStyle = g; c.fill(); c.strokeStyle = INK; c.lineWidth = 0.9; c.stroke();
      seg(c, [[-1.5, -19], [-1.5, 18]], 0.5, p.grain); seg(c, [[1.7, -19], [1.7, 16]], 0.5, p.grain); // 木纹
      box(c, -1.2, 19.4, 2.4, 8, p.mark, 0.3); // 方向舵（俯视是机尾正中的一条窄带）
      // 上翼：帆布，翼肋 + 前缘受光 + 副翼缝
      plate(c, [[-29.5, -4.6], [-27, -7.4], [27, -7.4], [29.5, -4.6], [29.5, 1.4], [27, 3.8], [-27, 3.8], [-29.5, 1.4]], p.up[0], p.up[1]);
      c.strokeStyle = 'rgba(90,60,30,0.26)'; c.lineWidth = 0.6;
      for (let x = -25.5; x <= 26; x += 4.5) { c.beginPath(); c.moveTo(x, -6.6); c.lineTo(x, 3); c.stroke(); }
      seg(c, [[-26.6, -6.7], [26.6, -6.7]], 0.7, 'rgba(255,255,255,0.55)');
      for (const s of [-1, 1]) seg(c, [[s * 14.5, 0.7], [s * 28.3, 0.7]], 0.7, 'rgba(40,26,14,0.5)');
      for (const s of [-1, 1]) { // 张线
        seg(c, [[s * 3.4, -19.5], [s * 27.2, -6.4]], 0.5, 'rgba(40,26,14,0.5)');
        seg(c, [[s * 4.6, 7.2], [s * 27.4, 3.4]], 0.5, 'rgba(40,26,14,0.42)');
      }
      for (const x of [-25, -9.5, 9.5, 25]) { // 翼间支柱：从上翼上面看得到它的顶
        seg(c, [[x, -9], [x, 5.6]], 1.5, '#4e2f18');
        for (const y of [-9, 5.6]) { circ(c, x, y, 0.95, '#e0b04a'); ring(c, x, y, 0.95, BRASS_E, 0.5); }
      }
      for (const s of [-1, 1]) emblem(c, s * 18.5, -1.8, 4.9, p.mark, p.ring); // 齿轮徽
      oval(c, 0, 11.5, 3.5, 4.4, '#1c1008'); // 敞开式座舱 + 飞行员（皮帽 + 一副朝天的护目镜）
      circ(c, 0, 10.6, 2.8, '#6b4a2e'); circ(c, -0.9, 9.7, 0.8, 'rgba(255,230,190,0.5)');
      for (const s of [-1, 1]) { circ(c, s * 1.2, 12, 1.25, '#bfe6ea'); ring(c, s * 1.2, 12, 1.25, '#3a2a1a', 0.5); }
      for (const s of [-1, 1]) { seg(c, [[s * 4.3, -19], [s * 4.9, -8.5]], 1.3, '#b08a3a'); circ(c, s * 4.9, -8, 0.9, '#24160e'); } // 排气管
      ball(c, 0, -23.2, 5.3, p.cowl[0], p.cowl[1], p.cowl[2]); // 黄铜整流罩 + 星型发动机
      for (let i = 0; i < 7; i++) { const a = i / 7 * TAU; circ(c, Math.cos(a) * 3.2, -23.2 + Math.sin(a) * 3.2, 1.05, '#3a2a1a'); }
    });
  }
  // 玩家机的逐帧小部件（game.js 在机身之下、之上各调一次）：之下 = 排气管的烟团，之上 = 螺旋桨 + 飞行员的围巾
  function playerFx(e, time, over) {
    const a = ctx.globalAlpha;
    if (!over) {
      for (const s of [-1, 1]) for (let k = 0; k < 4; k++) { // 从机翼后缘下面钻出来，顺着机身两侧往后飘
        const u = (time * 0.0011 + k / 4 + (s + 1) * 0.125) % 1;
        ctx.globalAlpha = a * 0.44 * (1 - u);
        circ(ctx, s * (5.2 + u * 3), -7.5 + u * 40, 1.5 + u * 3.6, '#4a3e3c');
      }
      ctx.globalAlpha = a;
      return;
    }
    blit(propDisc(PROPS.r), 0, PROPS.y);
    blit(propBlade(2, PROPS.r), 0, PROPS.y, time * 0.019);
    circ(ctx, 0, PROPS.y, 2.2, BRASS); ring(ctx, 0, PROPS.y, 2.2, BRASS_E, 0.7); circ(ctx, -0.6, PROPS.y - 0.6, 0.7, BRASS_L);
    const pal = PLAYER_PAL[e && e.skin ? e.skin.key : 'blue'] || PLAYER_PAL.blue, pts = []; // 围巾：从座舱后沿飘出来，随时间摆
    for (let k = 0; k <= 5; k++) pts.push([1.6 + Math.sin(time * 0.011 + k * 0.9) * 0.55 * k, 15 + k * 1.9]);
    ctx.globalAlpha = a * 0.9; seg(ctx, pts, 1.5, pal.scarf); ctx.globalAlpha = a;
  }
  // 僚机：黄铜浮筒——一枚竖着的小胶囊（前圆后尖），正中一粒铜绿的观察灯，尾部两片鳍
  const option = () => sprite('option', 20, 24, 3, (c) => {
    for (const s of [-1, 1]) plate(c, [[s * 1.2, -4], [s * 9.6, -12.6], [s * 2.6, -9.4]], '#3f9a84', '#1f5e50');
    path(c, mir([[0, -10.5], [4.4, -7.5], [5.6, -1], [5.4, 5], [3.6, 9.5], [0, 11.5]]));
    const g = c.createLinearGradient(-5.6, 0, 5.6, 0);
    g.addColorStop(0, BRASS_L); g.addColorStop(0.5, '#b8862e'); g.addColorStop(1, BRASS_D);
    c.fillStyle = g; c.fill(); c.strokeStyle = INK; c.lineWidth = 0.9; c.stroke();
    seg(c, [[-5.5, 4.6], [5.5, 4.6]], 0.8, '#8a6420'); seg(c, [[-4.8, -6], [4.8, -6]], 0.7, '#8a6420'); // 两道箍
    circ(c, 0, 0.5, 4.4, 'rgba(95,214,192,0.3)'); circ(c, 0, 0.5, 2.4, '#d8fff6'); ring(c, 0, 0.5, 2.4, '#1f6a5c', 0.9);
  });
  // 玩家弹：黄铜镖——白热的镖头 + 黄铜的镖身（左亮右暗）+ 一圈暗边（奶油色的云上也认得出）；僚机小弹是同一支镖的缩小版。
  // 双人版 P2 银白机的是银镖
  const BOLT = { '#ffe066': ['#fff4c4', '#f6cc5c', '#d0922e', '#7a5218'], '#7fd0ff': ['#fff4c4', '#f6cc5c', '#d0922e', '#7a5218'], '#cfe2ff': ['#ffffff', '#e6eef8', '#b4c8de', '#5c7694'] };
  function bolt(w, h, hex) {
    const col = BOLT[hex] || BOLT['#ffe066'], k = w < 5 ? 0.6 : 1;
    return sprite('bolt:' + w + 'x' + h + col[2], w, h, 8, (c) => {
      c.scale(k, k);
      const dart = [[0, -12.5], [3.3, -3.5], [3.1, 5.5], [0, 12], [-3.1, 5.5], [-3.3, -3.5]];
      path(c, dart); c.strokeStyle = 'rgba(40,26,8,0.62)'; c.lineWidth = 2.4; c.stroke(); // 暗边
      const g = c.createLinearGradient(-3.3, 0, 3.3, 0);
      g.addColorStop(0, col[0]); g.addColorStop(0.4, col[1]); g.addColorStop(0.75, col[2]); g.addColorStop(1, col[3]);
      c.fillStyle = g; c.fill();
      path(c, [[0, -12.5], [2.1, -6.6], [-2.1, -6.6]]); c.fillStyle = '#ffffff'; c.fill(); // 白热的镖头
      seg(c, [[0.3, -5.6], [0.3, 7.5]], 0.7, 'rgba(255,255,255,0.6)');
    });
  }
  // 敌弹：炽热的炮弹——黄铜箍 + 白心透红的弹体，外面再箍一圈暗边
  const eb = () => sprite('eb', 16, 16, 5, (c) => {
    const halo = c.createRadialGradient(0, 0, 4, 0, 0, 12);
    halo.addColorStop(0, 'rgba(255,90,50,0.34)'); halo.addColorStop(1, 'rgba(255,90,50,0)');
    circ(c, 0, 0, 12, halo);
    circ(c, 0, 0, 6.9, '#2e0e10');
    circ(c, 0, 0, 6.2, '#e6b652');
    const g = c.createRadialGradient(-0.6, -0.8, 0.4, 0, 0, 5.1);
    g.addColorStop(0, '#fff6e4'); g.addColorStop(0.36, '#f2543e'); g.addColorStop(1, '#a81c18');
    circ(c, 0, 0, 5.1, g);
    circ(c, -1.6, -1.9, 1.1, 'rgba(255,255,255,0.85)');
  });
  // 道具：黄铜压力表——黄铜表壳 + 玻璃面，表盘的颜色标出道具（P 琥珀 / S 铜绿 / B 朱红），奶白的字
  const GAUGE = { P: ['#f0a83a', '#c9741a'], S: ['#3fb89c', '#1c7a68'], B: ['#e05844', '#a82a20'] };
  function powerup(type) {
    const d = POWERUP_TYPES[type], col = GAUGE[d.label] || GAUGE.P;
    return sprite('powerup:' + d.label, 32, 32, 3, (c) => {
      circ(c, 1.5, 2.5, 13.4, 'rgba(20,10,6,0.35)'); // 投影
      ball(c, 0, 0, 13.4);
      for (let i = 0; i < 4; i++) { // 表壳上的四颗螺钉
        const a = TAU / 8 + i * TAU / 4, x = Math.cos(a) * 11.5, y = Math.sin(a) * 11.5;
        circ(c, x, y, 1.15, '#5a3c10'); circ(c, x - 0.3, y - 0.3, 0.5, BRASS_L);
      }
      const g = c.createRadialGradient(-2, -3, 1, 0, 0, 9.6);
      g.addColorStop(0, col[0]); g.addColorStop(1, col[1]);
      circ(c, 0, 0, 9.6, g);
      ring(c, 0, 0, 9.6, BRASS_E, 1);
      c.fillStyle = 'rgba(255,248,224,0.9)'; // 刻度
      for (let i = 0; i < 12; i++) { const a = i * TAU / 12; c.fillRect(Math.cos(a) * 7.8 - 0.4, Math.sin(a) * 7.8 - 0.4, 0.8, 0.8); }
      const gl = c.createRadialGradient(-3.5, -4.6, 0, -3.5, -4.6, 8);
      gl.addColorStop(0, 'rgba(255,255,255,0.4)'); gl.addColorStop(1, 'rgba(255,255,255,0)');
      circ(c, -3.5, -4.6, 8, gl); // 玻璃的反光
      c.font = '800 13px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round'; c.lineWidth = 2.6; c.strokeStyle = 'rgba(60,30,10,0.8)';
      c.strokeText(d.label, 0, 0.5); c.fillStyle = '#fff8e0'; c.fillText(d.label, 0, 0.5);
    });
  }

  // ---- 敌机（机头朝下）：示意稿的形体按各自的命中框缩放 ----
  const ENEMY_SPR = {
    scout: () => sprite('enemy:scout', 38, 38, 5, (c) => { // 褐色单翼侦察机
      c.scale(0.88, 0.88);
      plate(c, [[-7.5, -11.5], [7.5, -11.5], [6.5, -16], [-6.5, -16]], '#96714f', '#52382a'); // 平尾
      plate(c, [[-18, -5], [18, -5], [17, 2.6], [-17, 2.6]], '#8c664a', '#4c3224'); // 主翼
      seg(c, [[-16.4, 1.3], [16.4, 1.3]], 0.6, 'rgba(0,0,0,0.26)'); // 舵面缝
      seg(c, [[-16.6, 2.1], [16.6, 2.1]], 0.6, 'rgba(255,214,170,0.42)'); // 前缘受光
      plate(c, mir([[0, 20.5], [3.2, 13], [3.8, -2], [2.8, -15], [0, -18.5]]), '#a47c5c', '#52382a'); // 机身
      box(c, -3, 7, 6, 3.2, RED, 0); // 红色识别带
      oval(c, 0, 1, 1.9, 2.8, '#1c1008'); // 座舱
      circ(c, 0, 20.5, 3.2, BRASS); ring(c, 0, 20.5, 3.2, '#6a4a16', 0.8); // 桨毂
    }),
    fighter: () => sprite('enemy:fighter', 50, 48, 5, (c) => { // 红色三翼机：中、下翼比上翼短，一层层露出边来
      c.scale(0.76, 0.8);
      for (const [k, a, b] of [[0.6, '#6c1c14', '#3e0c08'], [0.8, '#9e3026', '#5c170f']]) {
        const y0 = -11 + (1 - k) * 30;
        plate(c, [[-29 * k, y0], [29 * k, y0], [29 * k, y0 + 10], [-29 * k, y0 + 10]], a, b);
      }
      plate(c, [[-29.5, -11.5], [29.5, -11.5], [29.5, -0.5], [-29.5, -0.5]], '#d6543e', '#82281d'); // 上翼
      c.strokeStyle = 'rgba(70,12,8,0.26)'; c.lineWidth = 0.5;
      for (let x = -24; x <= 25; x += 6) { c.beginPath(); c.moveTo(x, -10.6); c.lineTo(x, -1.4); c.stroke(); } // 翼肋
      for (const s of [-1, 1]) emblem(c, s * 20.5, -6, 4.7, '#1c1414', '#c44836'); // 黑铁齿轮徽
      plate(c, mir([[0, 25], [3.6, 15], [4.4, -5], [3.4, -17], [0, -20]]), '#aa3628', '#5c170f'); // 机身
      oval(c, 0, 8, 2.5, 3.6, '#1c1008'); // 座舱
      circ(c, 0, 22.5, 3.8, BRASS); ring(c, 0, 22.5, 3.8, '#6a4a16', 0.9); // 桨毂
    }),
    heavy: () => sprite('enemy:heavy', 68, 66, 7, (c) => { // 铁甲炮艇机：双翼 + 两台发动机短舱 + 舰炮
      c.scale(0.8, 0.8);
      plate(c, [[-31, 13], [31, 13], [31, 18.5], [-31, 18.5]], '#4e4a46', '#262422'); // 下翼
      plate(c, [[-37, -3], [37, -3], [37, 8], [-37, 8]], '#665f58', '#2e2c29'); // 上翼（铁灰）
      seg(c, [[-35.5, 6.2], [35.5, 6.2]], 0.7, 'rgba(0,0,0,0.28)'); seg(c, [[-35.6, 7.2], [35.6, 7.2]], 0.7, 'rgba(255,220,180,0.3)');
      for (const s of [-1, 1]) {
        plate(c, [[s * 21 - 4.8, -10], [s * 21 + 4.8, -10], [s * 21 + 4.8, 15], [s * 21 - 4.8, 15]], '#746c64', '#322f2c'); // 发动机短舱
        box(c, s * 21 - 3.4, -8, 6.8, 3.2, '#1c1a18', 0.6); // 散热器
        seg(c, [[s * 21, -4], [s * 21, 9]], 0.6, 'rgba(0,0,0,0.25)');
        circ(c, s * 21, 15.5, 2.9, BRASS); ring(c, s * 21, 15.5, 2.9, '#6a4a16', 0.8); // 桨毂
      }
      plate(c, mir([[0, 34], [7, 26], [9, 8], [8, -14], [5, -29], [0, -32]]), '#6e6760', '#2e2c29'); // 机身
      rivets(c, [[-6, -20], [6, -20], [-7.4, -6], [7.4, -6], [-7.6, 10], [7.6, 10], [-5.6, 23], [5.6, 23]]);
      oval(c, 0, 0, 3.4, 4.8, '#1c1008'); // 座舱
      ball(c, 0, 21, 5.6, '#565660', '#34343e', '#14141a'); ring(c, 0, 21, 5.6, BRASS, 1); // 炮塔
      box(c, -1.2, 23, 2.4, 10.5, '#14141a', 0.5); box(c, -1.7, 31.6, 3.4, 2.8, BRASS, 0.5); // 舰炮 + 炮口箍
    }),
    diver: () => sprite('enemy:diver', 32, 38, 6, (c) => { // 黑火药火箭：机头随行进方向旋转
      c.scale(0.78, 0.8);
      for (const s of [-1, 1]) plate(c, [[s * 4.4, -8.5], [s * 10, -19.5], [s * 4.6, -16.5]], '#3a241a', '#1c110c'); // 尾翼
      plate(c, mir([[0, 20], [4.6, 12], [5, -8], [3, -16], [0, -19.5]]), '#d6543e', '#822018'); // 弹体
      box(c, -4.9, -4, 9.8, 3, '#1c1414', 0); // 黑色识别带
      seg(c, [[-4.4, 10.5], [4.4, 10.5]], 0.6, 'rgba(255,214,170,0.4)');
      box(c, -3, -17.6, 6, 3.6, BRASS, 0.6); // 喷口
      circ(c, 0, 16.5, 1.3, '#fff1d0'); // 撞针
    }),
    turret: () => sprite('enemy:turret', 56, 56, 0, (c) => { // 蒸汽炮塔：黄铜球罐。game.js 让整只悬浮炮缓慢自转，所以只放旋转对称的部分
      const g = c.createRadialGradient(0, 0, 1, 0, 0, 15.5); // 同心渐变：转多少明暗都不走，方向性的受光在 fx 里
      g.addColorStop(0, BRASS_L); g.addColorStop(0.6, '#b8862e'); g.addColorStop(1, BRASS_D);
      circ(c, 0, 0, 15.5, g); ring(c, 0, 0, 15.5, BRASS_E, 1.2);
      ring(c, 0, 0, 9.6, 'rgba(106,72,20,0.7)', 1.3); // 赤道箍
      for (let i = 0; i < 12; i++) { // 铆钉
        const a = i * TAU / 12, x = Math.cos(a) * 12.5, y = Math.sin(a) * 12.5;
        circ(c, x, y, 1, BRASS_D); circ(c, x - 0.25, y - 0.25, 0.45, BRASS_L);
      }
      for (let i = 0; i < 4; i++) { const a = TAU / 8 + i * TAU / 4, x = Math.cos(a) * 6.2, y = Math.sin(a) * 6.2; circ(c, x, y, 1.6, '#8a6420'); circ(c, x, y, 0.8, BRASS_L); } // 四只阀
    })
  };
  const enemy = (type) => ENEMY_SPR[type]();
  // 螺旋桨：桨盘（半透明的奶油色圆盘 + 细圈）与桨叶各成一个精灵，桨叶逐帧转
  const propDisc = (r) => sprite('propDisc:' + r, r * 2 + 2, r * 2 + 2, 1, (c) => {
    const g = c.createRadialGradient(0, 0, r * 0.3, 0, 0, r); // 桨叶转得快，只见桨盘：越靠尖部越亮
    g.addColorStop(0, 'rgba(255,240,210,0.06)'); g.addColorStop(0.72, 'rgba(255,240,210,0.2)'); g.addColorStop(0.94, 'rgba(255,244,222,0.34)'); g.addColorStop(1, 'rgba(255,240,210,0.12)');
    circ(c, 0, 0, r, g);
    ring(c, 0, 0, r * 0.97, 'rgba(90,60,30,0.4)', 0.8);
  });
  const propBlade = (n, r) => sprite('propBlade:' + n + 'x' + r, r * 2 + 3, r * 2 + 3, 1, (c) => {
    for (let i = 0; i < n; i++) { const a = i * TAU / n; seg(c, [[0, 0], [Math.cos(a) * r * 0.95, Math.sin(a) * r * 0.95]], Math.max(1.2, r * 0.13), 'rgba(60,40,24,0.74)'); }
    circ(c, 0, 0, Math.max(1.4, r * 0.17), '#3a2810');
  });
  // 逐帧的小部件（在敌机自己的坐标系里、机身之上）
  const propFx = (list) => (e, time) => { // 螺旋桨：桨盘 + 转动的桨叶 + 黄铜桨毂
    for (const [px, py, r] of list) { blit(propDisc(r), px, py); blit(propBlade(2, r), px, py, time * 0.021 + px * 0.37); circ(ctx, px, py, Math.max(1.3, r * 0.17), BRASS); }
  };
  function diverFx(e, time) { // 黑火药火箭：尾焰的光 + 一串烟团；锁定后外加一圈红环、撞针发亮（那几帧 game.js 让整机闪白，光靠白闪认不出"锁定"）
    const a = ctx.globalAlpha;
    glow(0, -14, e.locked ? 12 : 8.5, '#ffb84a', 0.7 + 0.25 * Math.sin(time * 0.05));
    for (let k = 0; k < 3; k++) { const u = (time * 0.0022 + k / 3) % 1; circ(ctx, Math.sin(u * 7 + k * 2) * 1.6, -14 - u * 15, 1.1 + u * 2.6, `rgba(46,36,38,${(0.5 * (1 - u)).toFixed(3)})`); }
    if (e.locked) {
      ctx.globalAlpha = a * (0.6 + 0.3 * Math.sin(time * 0.04)); ring(ctx, 0, 0, 18, RED, 2.2); ctx.globalAlpha = a;
      glow(0, 13, 11, '#ff3a2a', 0.9);
    }
  }
  function turretFx(e, time) { // 蒸汽炮塔：先转回与屏幕对齐（高光、压力表、蒸汽不跟着球罐转），再画扫动的炮管与炉火的窥孔
    ctx.save(); ctx.rotate(-((e.t || 0) * 0.012));
    const g = ctx.createRadialGradient(-6, -6.5, 0.5, -6, -6.5, 10.5);
    g.addColorStop(0, 'rgba(255,246,220,0.5)'); g.addColorStop(1, 'rgba(255,246,220,0)');
    circ(ctx, -6, -6.5, 10.5, g); // 球面的受光（左上）
    ball(ctx, -7.5, -7.5, 3.4); // 压力表
    circ(ctx, -7.5, -7.5, 2.4, '#f4ecd8'); seg(ctx, [[-7.5, -7.5], [-8.7, -8.9]], 0.8, '#7a1e14');
    const ang = time * 0.0011, bx = Math.cos(ang) * 20.5, by = Math.sin(ang) * 20.5; // 炮管绕着球心缓缓扫动
    seg(ctx, [[0, 0], [bx, by]], 4.8, BRASS_E); seg(ctx, [[0, 0], [bx, by]], 3.4, '#14141a');
    seg(ctx, [[bx * 0.82, by * 0.82], [bx, by]], 4.4, BRASS_D); // 炮口箍
    for (let k = 0; k < 3; k++) { // 泄出的蒸汽
      const u = (time * 0.0008 + k / 3) % 1;
      circ(ctx, -11 - u * 7, -10 - u * 20, 1.8 + u * 5, `rgba(246,236,220,${(0.36 * (1 - u)).toFixed(3)})`);
    }
    ctx.restore();
    const charge = e.nextFire !== undefined && time > e.nextFire - 350 && !e.leaving ? clamp((time - (e.nextFire - 350)) / 350, 0, 1) : 0; // 临近开火：窥孔越烧越亮
    const k = (1 + Math.sin(time / 130) * 0.12) * (1 + charge * 0.3);
    glow(0, 0, 15 * k, '#ff4a22', 0.5 + charge * 0.45);
    circ(ctx, 0, 0, 4.4, BRASS); ring(ctx, 0, 0, 4.4, BRASS_E, 0.9);
    const f = ctx.createRadialGradient(-0.8, -1, 0.4, 0, 0, 2.9 * k);
    f.addColorStop(0, '#fff4d0'); f.addColorStop(0.45, '#ff8a3a'); f.addColorStop(1, '#b01a10');
    circ(ctx, 0, 0, 2.9 * k, f);
  }
  const ENEMY_ART = { // jets：喷口 [x, y, 焰宽]（画在机身上层之下）。螺旋桨飞机没有喷口，桨在 fx 里；只有火箭有尾焰
    scout: { jets: [], fx: propFx([[0, 18, 8.6]]) },
    fighter: { jets: [], fx: propFx([[0, 18, 10]]) },
    heavy: { jets: [], fx: propFx([[-16.8, 12.4, 9], [16.8, 12.4, 9]]) },
    diver: { jets: [[0, -14, 4]], fx: diverFx },
    turret: { jets: [], fx: turretFx }
  };

  // ---- Boss ----
  // 沿闭合轮廓每隔 step 像素取一点（附带指向内侧的法线）：摆装甲带上的铆钉用
  function along(pts, step, fn) {
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    let carry = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
      if (!L) continue;
      let nx = -dy / L, ny = dx / L;
      if (nx * (cx - a[0]) + ny * (cy - a[1]) < 0) { nx = -nx; ny = -ny; }
      let d = carry;
      for (; d < L; d += step) fn(a[0] + dx * d / L, a[1] + dy * d / L, nx, ny);
      carry = Math.max(0, d - L);
    }
  }
  const PALE = '#f7f0dc'; // 白闪版的蒙皮色（暖白）
  // 旗舰：空中铁甲舰（舰艏朝下）。示意稿的舰体又高又窄（104×256），命中框只有 160×110，而且血条压着悬停中的 Boss 的上沿
  // （Boss 巡航在 y≈120±8，血条占 y 77–95 ≈ 机体的 −47…−17）：舰体压扁放宽、占满命中框，重要部件都摆在 −25 以下——
  // 三联主炮塔在前（炮口、核心弱点都在这头），两根烟囱并排在中段，舰桥在烟囱之间；舰艉的舵与旗多半在血条底下，入场时才看得到
  const HULL = mir([[0, 56], [14, 53], [30, 47], [46, 39], [60, 29], [70, 17], [76, 3], [78, -12], [76, -28], [70, -41], [58, -50], [40, -54.5], [0, -55]]);
  const DECK = mir([[0, 50], [11, 47.5], [25, 42], [38, 35], [50, 27], [59, 17], [64, 5], [66, -12], [64, -27], [58, -39], [49, -46], [34, -50], [0, -50.5]]); // 木甲板：比舰体窄一圈，露出两舷的铁甲
  const BELT = HULL.map((p, i) => [(p[0] + DECK[i][0]) / 2, (p[1] + DECK[i][1]) / 2]); // 铁甲带的中线（摆铆钉用）
  const CASE = [[0, 34], [30, 20], [40, 2], [38, -14], [24, -28], [-24, -28], [-38, -14], [-40, 2], [-30, 20]]; // 甲板上的装甲炮房：艏端收尖，两舷斜出去
  const CORE_Y = 17; // 核心弱点 = 主炮塔的顶盖
  const FUNNELS = [[-24, -10], [24, -10]], WHEELS = [[-64, -3, -1], [64, -3, 1]]; // 两根烟囱 / 两舷的明轮（第三项是转向）
  // 炮门：沿炮房的艏斜边与两舷各开几个（t 为边上的比例位置），炮管朝着边的外法线方向
  const PORTS = [[0, 34, 30, 20, 0.3], [0, 34, 30, 20, 0.6], [0, 34, 30, 20, 0.88], [30, 20, 40, 2, 0.36], [30, 20, 40, 2, 0.78]].map(([ax, ay, bx, by, t]) => {
    const x = ax + (bx - ax) * t, y = ay + (by - ay) * t, L = Math.hypot(bx - ax, by - ay);
    return [x, y, (by - ay) / L, -(bx - ax) / L]; // 外法线在右侧边上指向 (+dy, −dx)
  });
  // 舰体 / 甲板 / 炮房各自的"一侧受光、一侧背光"的横向渐变
  const shade = (c, x0, x1, cols) => {
    const g = c.createLinearGradient(x0, 0, x1, 0);
    g.addColorStop(0, FLASH ? PALE : cols[0]); g.addColorStop(0.5, FLASH ? PALE : cols[1]); g.addColorStop(1, FLASH ? PALE : cols[2]);
    return g;
  };
  const flagship = () => sprite('flagship', 164, 114, 6, (c) => {
    path(c, HULL); c.fillStyle = shade(c, -78, 78, ['#767e90', '#464c5c', '#252a35']); c.fill(); c.strokeStyle = INK; c.lineWidth = 1.1; c.stroke(); // 铁甲舰体
    path(c, DECK); c.strokeStyle = 'rgba(8,10,16,0.4)'; c.lineWidth = 3.4; c.stroke(); // 舷墙在甲板上投下的影
    path(c, DECK); c.fillStyle = shade(c, -66, 66, ['#b67e4a', '#80522a', '#5a3818']); c.fill(); c.strokeStyle = INK; c.lineWidth = 0.9; c.stroke(); // 木甲板
    c.strokeStyle = 'rgba(230,189,88,0.55)'; c.lineWidth = 0.8; c.stroke(); // 甲板边缘的黄铜饰条
    if (!FLASH) {
      c.save(); path(c, DECK); c.clip(); // 甲板板缝
      c.strokeStyle = 'rgba(40,22,10,0.3)'; c.lineWidth = 0.6;
      for (let x = -66; x <= 66; x += 5) { c.beginPath(); c.moveTo(x, -56); c.lineTo(x, 56); c.stroke(); }
      c.fillStyle = 'rgba(40,22,10,0.3)';
      for (let x = -66, j = 0; x <= 66; x += 5, j++) for (let y = -52 + (j % 3) * 4; y < 54; y += 12) c.fillRect(x, y, 5, 0.6);
      c.restore();
      along(BELT, 7.5, (x, y) => { circ(c, x, y, 0.85, '#c9cfda'); circ(c, x + 0.25, y + 0.3, 0.42, 'rgba(0,0,0,0.5)'); }); // 铁甲带上的铆钉
      for (const s of [-1, 1]) { // 舰艏的系缆桩 + 艏灯
        box(c, s * 15 - 1.6, 39, 3.2, 3.2, '#2a2f3a', 1); circ(c, s * 15, 40.6, 1, '#c9cfda');
        circ(c, s * 8.5, 51.5, 1.4, '#ffcf6b');
      }
      for (const [x, y, nx, ny] of PORTS) for (const s of [-1, 1]) { // 舷侧炮门：黄铜框 + 伸出的一截炮管
        const px = s * x, sx = s * nx;
        seg(c, [[px + sx * 1, y + ny * 1], [px + sx * 5.5, y + ny * 5.5]], 1.9, '#1c1c24');
        circ(c, px, y, 2.5, '#14161c'); ring(c, px, y, 2.5, BRASS, 0.8);
      }
    }
    path(c, CASE); c.fillStyle = shade(c, -40, 40, ['#8c94a6', '#565d6e', '#363c4a']); c.fill(); c.strokeStyle = INK; c.lineWidth = 1; c.stroke(); // 装甲炮房
    if (!FLASH) {
      c.save(); path(c, CASE); c.clip();
      box(c, -6, -28, 12, 62, 'rgba(255,255,255,0.1)', 0); // 背脊受光
      seg(c, [[-6, -28], [-6, 34]], 0.7, 'rgba(0,0,0,0.26)'); seg(c, [[6, -28], [6, 34]], 0.7, 'rgba(0,0,0,0.26)');
      path(c, [[6, -28], [24, -28], [38, -14], [40, 2], [30, 20], [0, 34], [6, 34]]); c.fillStyle = 'rgba(0,0,0,0.14)'; c.fill(); // 右舷背光
      for (const x of [-24, -14, 14, 24]) seg(c, [[x, -28], [x, 26]], 0.7, 'rgba(0,0,0,0.2)'); // 装甲板的接缝
      for (const y of [-19, -7, 5]) seg(c, [[-38, y], [38, y]], 0.7, 'rgba(0,0,0,0.2)');
      c.restore();
      along(CASE, 8, (x, y, nx, ny) => { const px = x + nx * 2.4, py = y + ny * 2.4; circ(c, px, py, 0.8, '#d8dee8'); circ(c, px + 0.25, py + 0.3, 0.4, 'rgba(0,0,0,0.5)'); });
    }
    for (const [fx, fy] of FUNNELS) { // 烟囱：黄铜的口，里面是黑的、透着炉火
      ball(c, fx, fy, 7.6);
      const m = c.createRadialGradient(fx, fy, 0.5, fx, fy, 5.2);
      m.addColorStop(0, FLASH ? '#8a4a2a' : '#7a2e12'); m.addColorStop(0.6, FLASH ? '#4a3a34' : '#2a1410'); m.addColorStop(1, '#14100e');
      circ(c, fx, fy, 5.2, m); ring(c, fx, fy, 5.2, '#3a3a40', 1);
    }
    ball(c, 0, -8, 6.2); circ(c, 0, -8, 2.6, '#1c2430'); ring(c, 0, -8, 2.6, '#8a6420', 0.7); // 舰桥：黄铜穹顶 + 天窗
    if (!FLASH) for (let i = 0; i < 8; i++) { const a = i * TAU / 8 + TAU / 16; circ(c, Math.cos(a) * 4.3, -8 + Math.sin(a) * 4.3, 0.62, '#ffcf6b'); } // 舰桥的舷窗
    path(c, [[-7.5, 43.5], [7.5, 43.5], [0, 57]]); c.fillStyle = BRASS; c.fill(); c.strokeStyle = INK; c.lineWidth = 0.8; c.stroke(); // 舰艏撞角
    let g = c.createRadialGradient(-5, CORE_Y - 5, 2, 0, CORE_Y, 15.5); // 主炮塔
    g.addColorStop(0, FLASH ? PALE : '#737b8e'); g.addColorStop(1, FLASH ? PALE : '#2a2f3c');
    circ(c, 0, CORE_Y, 15.5, g); ring(c, 0, CORE_Y, 15.5, BRASS, 1.4);
    if (!FLASH) {
      for (let i = 0; i < 14; i++) { const a = i * TAU / 14 + 0.22; circ(c, Math.cos(a) * 13.6, CORE_Y + Math.sin(a) * 13.6, 0.75, '#d8b25a'); }
      seg(c, [[-13.5, CORE_Y - 3], [-5, CORE_Y - 9.5]], 0.7, 'rgba(0,0,0,0.25)'); seg(c, [[13.5, CORE_Y - 3], [5, CORE_Y - 9.5]], 0.7, 'rgba(0,0,0,0.25)'); // 顶盖上的板缝
    }
    for (const bx of [-5.6, 0, 5.6]) { // 三联主炮
      box(c, bx - 1.3, CORE_Y + 8, 2.6, 20.5, FLASH ? '#e9e2d0' : '#1c1c24', 0.4); box(c, bx - 1.7, CORE_Y + 25.5, 3.4, 3.2, BRASS, 0.5);
      if (!FLASH) seg(c, [[bx - 0.35, CORE_Y + 9], [bx - 0.35, CORE_Y + 25]], 0.5, 'rgba(255,255,255,0.22)');
    }
    box(c, -3, -49, 6, 8, '#3a4050', 1.5); // 舰艉的舵
    seg(c, [[0, -50], [0, -59]], 1.2, '#3a2a1a'); path(c, [[0, -59], [0, -52.5], [7.5, -55.8]]); c.fillStyle = RED; c.fill(); // 舰尾军旗
    for (const [wx, wy] of WHEELS) { circ(c, wx, wy, 11.6, '#121419'); ring(c, wx, wy, 11.6, '#a2aab8', 1.5); } // 两舷明轮的轮坑
  });
  const padGear = () => sprite('padGear', 24, 24, 1, (c) => { // 明轮：黄铜的齿轮盘，轮辐之间开着孔（看得出在转）
    cog(c, 0, 0, 10, 8, 8, 0.5);
    const g = c.createLinearGradient(-10, -10, 10, 10);
    g.addColorStop(0, BRASS_L); g.addColorStop(0.5, '#b8862e'); g.addColorStop(1, BRASS_D);
    c.fillStyle = g; c.fill(); c.strokeStyle = BRASS_E; c.lineWidth = 0.8; c.stroke();
    for (let i = 0; i < 4; i++) { const a = i * TAU / 4 + TAU / 8; circ(c, Math.cos(a) * 5.2, Math.sin(a) * 5.2, 2.3, '#14161c'); } // 轮辐之间的孔
    circ(c, 0, 0, 2.6, '#f4d888'); circ(c, 0, 0, 1, '#3a2810');
  });
  const smokePuff = () => puffSprite('#2a2226'); // 煤烟：柔边的深色烟团（按颜色缓存）
  // 环堡：齿轮机堡——一台巨大的蒸汽机。飞轮是一只 12 齿的铁齿轮（顺转），轴心是压力表（核心弱点）；
  // 一根横贯的机座两端各有一个黄铜汽缸，曲柄销带着连杆推拉活塞（两侧相位相反）。齿轮画到命中框（150×130）的上下沿、汽缸顶到左右沿：
  // 盘外的命中框角落是空的，玩家弹到了下沿就没了，盘太小会显得"打在空处"
  const GEAR_R = 65, CRANK = 22, ROD = 34, CYL = 46; // 齿顶半径 / 曲柄半径 / 连杆长 / 汽缸口的横坐标
  const gearFly = () => sprite('gearFly', 150, 150, 2, (c) => {
    cog(c, 0, 0, GEAR_R, 56, 12, 0.48);
    const g = c.createRadialGradient(-24, -24, 6, 0, 0, GEAR_R);
    g.addColorStop(0, FLASH ? PALE : '#828a9c'); g.addColorStop(1, FLASH ? PALE : '#343a48');
    c.fillStyle = g; c.fill(); c.strokeStyle = INK; c.lineWidth = 1.1; c.stroke();
    ring(c, 0, 0, 51, BRASS, 1.3); ring(c, 0, 0, 54.6, 'rgba(0,0,0,0.3)', 0.8); // 齿圈内侧的黄铜箍
    if (!FLASH) {
      for (let i = 0; i < 12; i++) { const a = (i + 0.5) * TAU / 12; circ(c, Math.cos(a) * 58.6, Math.sin(a) * 58.6, 1, '#c9cfda'); } // 齿根之间的铆钉
      for (let i = 0; i < 8; i++) { // 轮辐之间的八处凹槽（画成暗色、不透空：整只是一块实心的装甲盘）
        const a0 = i * TAU / 8 + 0.21, a1 = (i + 1) * TAU / 8 - 0.21;
        c.beginPath(); c.arc(0, 0, 46, a0, a1); c.arc(0, 0, 23, a1, a0, true); c.closePath();
        c.fillStyle = '#1e222c'; c.fill(); c.strokeStyle = 'rgba(0,0,0,0.45)'; c.lineWidth = 0.8; c.stroke();
      }
      for (let i = 0; i < 8; i++) { // 八个汽阀：黄铜阀座 + 红色的窥窗（开火前充能变亮的就是它们）
        const a = (i + 0.5) * TAU / 8, x = Math.cos(a) * 34.5, y = Math.sin(a) * 34.5;
        ball(c, x, y, 3.7); circ(c, x, y, 1.8, '#b01a10');
      }
    }
  });
  const yoke = () => sprite('yoke', 152, 30, 1, (c) => { // 机座：横梁 + 导板，两端是黄铜汽缸
    box(c, -47, -9, 94, 18, FLASH ? PALE : '#464c5c', 3); c.strokeStyle = INK; c.lineWidth = 0.9; c.stroke();
    if (!FLASH) {
      seg(c, [[-44, -6.6], [44, -6.6]], 0.8, 'rgba(190,200,220,0.4)'); // 上沿受光
      seg(c, [[-44, 6.6], [44, 6.6]], 0.8, 'rgba(0,0,0,0.3)');
      for (let x = -40; x <= 40; x += 8) { circ(c, x, 4.6, 0.75, '#c9cfda'); circ(c, x, -4.6, 0.75, '#c9cfda'); }
    }
    for (const s of [-1, 1]) {
      const x0 = s > 0 ? CYL : -75;
      c.beginPath(); if (c.roundRect) c.roundRect(x0, -8.5, 75 - CYL, 17, s > 0 ? [2, 9, 9, 2] : [9, 2, 2, 9]); else c.rect(x0, -8.5, 75 - CYL, 17);
      const g = c.createLinearGradient(0, -8.5, 0, 8.5);
      g.addColorStop(0, FLASH ? PALE : '#f0cc74'); g.addColorStop(0.5, FLASH ? PALE : '#b8862e'); g.addColorStop(1, FLASH ? PALE : '#6a4814');
      c.fillStyle = g; c.fill(); c.strokeStyle = BRASS_E; c.lineWidth = 0.9; c.stroke();
      if (!FLASH) {
        for (const bx of [55, 65]) { seg(c, [[s * bx, -8.5], [s * bx, 8.5]], 1.1, 'rgba(58,40,16,0.75)'); seg(c, [[s * (bx + 1.1), -7.5], [s * (bx + 1.1), 7.5]], 0.6, 'rgba(255,240,200,0.45)'); } // 两道箍
        oval(c, s * CYL, 0, 2, 6.4, '#2a1c0e'); ring(c, s * CYL, 0, 4.6, 'rgba(240,204,116,0.6)', 0.7); // 填料函（活塞杆从这里进出）
      }
    }
  });
  const hub = () => sprite('hub', 36, 36, 1, (c) => { // 轴瓦：黄铜的圈，正中的压力表由 bossCore 逐帧画
    ball(c, 0, 0, 14);
    for (let i = 0; i < 8; i++) { const a = i * TAU / 8 + TAU / 16; circ(c, Math.cos(a) * 11.6, Math.sin(a) * 11.6, 0.9, '#5a3c10'); }
    circ(c, 0, 0, 9.8, FLASH ? '#d8d0bc' : '#1c202a');
  });
  // 掠袭者：发条隼（蒸汽扑翼机，机头朝下）。黄铜的喙和头、箍着黄铜箍的铁锅炉机身、一副尾羽；一对红帆布机翼是单独的精灵、
  // 绕翼根的转轴画：蓄力的那 30 帧里向后收拢，冲刺时是一支镖；翼根各有一只齿轮跟着转
  const PX = 9, PY = -3; // 翼根转轴（机身坐标）
  const SWEEP = 0.92;    // 全收拢时绕转轴转过的角（弧度）
  const WING = [[1.5, 9.5], [22, 9.5], [46, 5.5], [63, 0], [64, -3.5], [57, -9.5], [50, -7.6], [43, -12.4], [35, -10], [28, -13.6], [20, -11.4], [12, -14], [5, -12], [1.5, -11.5]]; // 右翼（展开；原点 = 转轴）——后缘是一排羽尖
  const ramerWing = () => sprite('ramer:wing', 72, 30, 3, (c) => {
    c.translate(-34, 0);
    plate(c, WING, '#d85a40', '#8e2c20');
    if (!FLASH) {
      for (const [tx, ty] of [[24, 9.3], [46, 5.6], [63, 0.2], [57, -9.5], [43, -12.4], [28, -13.6], [12, -14]]) seg(c, [[0, -1], [tx, ty]], 1.1, 'rgba(90,60,20,0.7)'); // 翼肋：黄铜管从翼根散到每个羽尖
      const le = [[1, 9.5], [22, 9.5], [46, 5.5], [63, 0]]; // 前缘的撑杆
      seg(c, le, 2.8, 'rgba(24,16,12,0.7)'); seg(c, le, 1.5, BRASS);
      emblem(c, 24, -1, 4.6, '#1c1414', '#d85a40'); // 黑铁齿轮徽
      circ(c, 63.5, -1.8, 1.6, BRASS_L); // 翼尖
    }
  });
  const FALCON = mir([[0, 35], [1.8, 29], [3.2, 23], [5, 16], [6.6, 8], [7.2, 0], [6.8, -8], [5.8, -16], [4.4, -23], [3, -28], [2.6, -32], [0, -33]]);
  const ramerBody = () => sprite('ramer:body', 30, 78, 5, (c) => {
    for (const [tx, ty] of [[-9.5, -31], [-5, -34], [0, -35], [5, -34], [9.5, -31]]) { // 尾羽
      path(c, [[0, -16], [tx * 0.55 - 1.3, ty + 3], [tx, ty], [tx * 0.55 + 1.3, ty + 3]]);
      c.fillStyle = FLASH ? PALE : '#b8862e'; c.fill(); c.strokeStyle = INK; c.lineWidth = 0.7; c.stroke();
    }
    plate(c, FALCON, '#828a9c', '#2c313d'); // 铁锅炉机身
    if (!FLASH) {
      c.save(); path(c, FALCON); c.clip();
      for (const y of [5, -4, -13]) { seg(c, [[-8, y], [8, y]], 1.7, BRASS_D); seg(c, [[-8, y - 0.5], [8, y - 0.5]], 0.8, BRASS_L); } // 黄铜箍
      c.restore();
      for (let y = -24; y <= 10; y += 6.8) for (const s of [-1, 1]) circ(c, s * 4.4, y, 0.65, '#c9cfda'); // 铆钉
      for (const s of [-1, 1]) { // 两肩的汽缸 + 排气管
        seg(c, [[s * 5, 9], [s * 7.6, -5]], 4.6, 'rgba(24,16,12,0.8)'); seg(c, [[s * 5, 9], [s * 7.6, -5]], 2.8, BRASS); circ(c, s * 7.7, -5.6, 1.6, BRASS_D);
        seg(c, [[s * 2.2, -22], [s * 2.6, -27.5]], 1.7, '#b08a3a');
      }
    }
    path(c, mir([[0, 35], [1.7, 29.5], [3.1, 23.5], [0, 22]])); // 黄铜的喙
    const bg = c.createLinearGradient(-3, 0, 3, 0);
    bg.addColorStop(0, FLASH ? PALE : BRASS_L); bg.addColorStop(0.5, FLASH ? PALE : '#b8862e'); bg.addColorStop(1, FLASH ? PALE : BRASS_D);
    c.fillStyle = bg; c.fill(); c.strokeStyle = INK; c.lineWidth = 0.8; c.stroke();
    circ(c, 0, 33.2, 0.9, '#3a2810'); // 喙尖
    ball(c, 0, 17, 5.4); // 头
    seg(c, [[-5.2, 11.6], [5.2, 11.6]], 1.4, BRASS_D); // 颈箍
  });
  // 全收拢的整机：给冲刺残影当底稿（只用它的调色剪影）
  const ramerSwept = () => sprite('ramer:swept', 150, 124, 4, (c) => {
    const w = ramerWing();
    for (const sgn of [1, -1]) { c.save(); c.translate(sgn * PX, PY); c.scale(sgn, 1); c.rotate(-SWEEP); c.drawImage(w.cv, -w.w / 2 + 34, -w.h / 2, w.w, w.h); c.restore(); }
    PAINTERS['ramer:body'](c);
  });
  // 画一对机翼：绕翼根转轴转过 sw（右翼是基准，左翼是它的镜像）。from 换成白闪版即画白闪
  function wings(x, y, sw, from, alpha) {
    const w = ramerWing(), a = ctx.globalAlpha;
    ctx.globalAlpha = a * alpha;
    for (const sgn of [1, -1]) {
      ctx.save();
      ctx.translate(x + sgn * PX, y + PY); ctx.scale(sgn, 1); ctx.rotate(-sw);
      ctx.drawImage(from, -w.w / 2 + 34, -w.h / 2, w.w, w.h); // 转轴在翼精灵里的位置：距精灵中心 (34, 0)
      ctx.restore();
    }
    ctx.globalAlpha = a;
  }
  const rootGear = () => sprite('rootGear', 16, 16, 1, (c) => { // 翼根的齿轮
    cog(c, 0, 0, 5.8, 4.6, 8, 0.5);
    const g = c.createLinearGradient(-6, -6, 6, 6);
    g.addColorStop(0, BRASS_L); g.addColorStop(0.5, '#b8862e'); g.addColorStop(1, BRASS_D);
    c.fillStyle = g; c.fill(); c.strokeStyle = BRASS_E; c.lineWidth = 0.7; c.stroke();
    for (let i = 0; i < 4; i++) { const a = i * TAU / 4 + TAU / 8; circ(c, Math.cos(a) * 3, Math.sin(a) * 3, 0.9, '#14161c'); }
    circ(c, 0, 0, 1.4, '#3a2810');
  });
  // 各型号的逐帧绘制；hurt 为战损部位（阶段 2 起从这里冒烟、起火闪烁）
  const BOSS_ART = {
    flagship: { boom: '#5a6270', hurt: [[-68, -6], [62, -22], [-42, 30], [50, 30]], draw(b, time) {
      const s = flagship(), x = b.x, y = b.y, a = ctx.globalAlpha, sp = smokePuff();
      for (const [fx, fy] of FUNNELS) for (let k = 0; k < 7; k++) { // 两根烟囱的煤烟：向舰尾（屏幕上方）飘，越远越大越淡
        const u = (time * 0.00042 + k / 7) % 1, r = 6 + u * 19, px = x + fx + Math.sin(time * 0.0011 + k * 1.7 + fx) * 5 * u + u * 9, py = y + fy - 8 - u * 150;
        ctx.globalAlpha = a * 0.62 * (1 - u);
        ctx.drawImage(sp.cv, px - r, py - r, r * 2, r * 2);
      }
      ctx.globalAlpha = a;
      blit(s, x, y);
      const pg = padGear();
      for (const [wx, wy, dir] of WHEELS) blit(pg, x + wx, y + wy, time * 0.02 * dir); // 两舷的明轮
      bossCore(x, y + CORE_Y, 10, b.phase, b.t); // 核心弱点 = 主炮塔的顶盖
      // 炮口闪光：nextFire 在开火瞬间被置为 time+interval，可反推上次开火时刻，其后 140ms 内衰减
      const since = time - (b.nextFire - b.def.phases[b.phase - 1].interval);
      if (b.entered && since >= 0 && since < 140) { const f = 1 - since / 140; glow(x, y + 48, 8 + 16 * f, '#ffd9a0', f); dot(ctx, x, y + 48, 2 + 3 * f, '#ffffff'); }
      glow(x + (Math.floor(time / 260) % 2 === 0 ? -8.5 : 8.5), y + 51.5, 6, '#ffcf6b', 0.75); // 艏灯：左右交替
      if (b.phase >= 2) { // 战损：阶段 2 起受损部位起火闪烁，阶段 3 火势更大
        for (const [hx, hy] of this.hurt) glow(x + hx, y + hy, 8 + Math.sin(time * 0.2 + hx) * 3 + (b.phase === 3 ? 5 : 0), '#ff6a2a', 0.55);
      }
      if (b.flash > 0) blit(s, x, y, 0, b.flash * 0.6, flashOf(s, 'flagship')); // 受击白闪（蒙皮闪白、墨线与黄铜件保留）
    } },
    ring: { boom: '#5a6270', hurt: [[46, -28], [-44, 26], [16, -54], [-24, 52]], draw(b, time) {
      const x = b.x, y = b.y, A = ctx.globalAlpha, spin = b.t * 0.022;
      const sG = gearFly(), sY = yoke(), sH = hub();
      blit(sG, x, y, spin); // 飞轮顺转
      blit(sY, x, y);       // 机座 + 两端的汽缸
      for (const s of [1, -1]) { // 连杆与十字头：曲柄销随飞轮公转，十字头被它推着沿机座来回滑（两侧相位相反）
        const th = spin + (s > 0 ? 0 : Math.PI), px = Math.cos(th) * CRANK, py = Math.sin(th) * CRANK, cx = px + Math.sqrt(ROD * ROD - py * py);
        seg(ctx, [[x + s * px, y + py], [x + s * cx, y]], 5.4, 'rgba(24,16,12,0.8)');
        seg(ctx, [[x + s * px, y + py], [x + s * cx, y]], 3.4, '#c2c8d2');
        seg(ctx, [[x + s * px, y + py - 0.7], [x + s * cx, y - 0.7]], 0.8, 'rgba(255,255,255,0.5)');
        if (cx < CYL + 1) { box(ctx, x + s * cx - 3.8, y - 4.6, 7.6, 9.2, '#2a2f3c', 1.2); ctx.strokeStyle = BRASS; ctx.lineWidth = 0.9; ctx.stroke(); } // 十字头（缩进汽缸里就看不见了）
        circ(ctx, x + s * px, y + py, 3.4, '#2a2f3c'); ring(ctx, x + s * px, y + py, 3.4, '#c9cfda', 1); circ(ctx, x + s * px, y + py, 1.2, BRASS_L); // 曲柄销
      }
      // 汽阀充能红光：临近开火 0.4s 内变亮（可视预警；位置随飞轮旋转）
      const charge = b.entered ? clamp(1 - (b.nextFire - time) / 400, 0, 1) : 0;
      for (let i = 0; i < 8; i++) { const a = spin + (i + 0.5) * TAU / 8; glow(x + Math.cos(a) * 34.5, y + Math.sin(a) * 34.5, 5 + charge * 9, '#ff5a4a', 0.25 + charge * 0.65); }
      if (b.phase === 3) { // 阶段 3：汽缸的填料函一喷一喷地往外漏蒸汽
        for (const s of [1, -1]) for (let k = 0; k < 4; k++) {
          const u = (time * 0.0016 + k / 4 + (s + 1) * 0.1) % 1;
          ctx.globalAlpha = A * 0.4 * (1 - u);
          circ(ctx, x + s * (CYL + 1 + u * 10), y - 6 - u * 16, 1.6 + u * 4.6, '#f6ecdc');
        }
        ctx.globalAlpha = A;
      }
      blit(sH, x, y); // 轴瓦
      bossCore(x, y, 9.5, b.phase, b.t); // 核心弱点 = 轴心的压力表
      if (b.flash > 0) { // 受击白闪（蒙皮闪白、墨线与黄铜件保留）
        const a = b.flash * 0.6;
        blit(sG, x, y, spin, a, flashOf(sG, 'gearFly')); blit(sY, x, y, 0, a, flashOf(sY, 'yoke')); blit(sH, x, y, 0, a, flashOf(sH, 'hub'));
      }
    } },
    ramer: { boom: '#8a6a3a', hurt: [[-4, -18], [4, -12], [0, 8]], draw(b, time) {
      const x = b.x, y = b.y, body = ramerBody(), w = ramerWing(), sw = ramerSwept();
      const dash = b.state === 'dash', charge = b.state === 'charge';
      const sweep = (dash ? 1 : charge ? Math.min(1, b.stateT / 30) : 0.07 + Math.sin(b.t * 0.07) * 0.05) * SWEEP; // 后掠角：停顿时慢慢扇动，蓄力的 30 帧里收到全后掠，一停顿又张开
      // 冲刺残影：沿最近的轨迹位置画全收拢机形的浅色剪影（纯位置记录，表现速度感）
      for (let i = 0; i < b.trail.length; i++) blit(sw, b.trail[i].x, b.trail[i].y, 0, 0.3 * (i + 1) / b.trail.length, tintOf(sw, 'ramer:swept', '#f6dcb8'));
      wings(x, y, sweep, w.cv, 1);
      if (b.flash > 0) { // 蓄力预警强闪 / 受击白闪（蒙皮闪白、墨线与黄铜件保留）
        const a = b.flash * (charge ? 0.85 : 0.5);
        wings(x, y, sweep, flashOf(w, 'ramer:wing'), a);
        blit(body, x, y); blit(body, x, y, 0, a, flashOf(body, 'ramer:body'));
      } else blit(body, x, y);
      const g = rootGear();
      for (const sgn of [1, -1]) blit(g, x + sgn * PX, y + PY, sweep * 2.4 * sgn + (sgn < 0 ? 0.3 : 0)); // 翼根的齿轮：跟着机翼的收拢转
      // 尾部的火箭助推器：停顿时不点火，蓄力时点着，冲刺时拉长（画在机身之上，焰根才不会被尾羽盖住）
      const flick = Math.sin(time * 0.14) * 1.6, len = dash ? 26 + flick : charge ? 12 + flick : 0;
      if (len > 0) { flame(x - 2.6, y - 26, len, 3.6, 0, -1); flame(x + 2.6, y - 26, len + Math.sin(time * 0.11 + 2) * 1.5, 3.6, 0, -1); }
      // 眼：玻璃罩里的感应镜头，蓄力 / 冲刺时发亮
      const hot = dash || charge;
      glow(x, y + 17, hot ? 13 : 9, '#ff7a1a', hot ? 0.9 : 0.7);
      const eg = ctx.createRadialGradient(x - 0.8, y + 16.2, 0.4, x, y + 17, 3.2);
      eg.addColorStop(0, '#fff4d0'); eg.addColorStop(0.45, '#ffb13b'); eg.addColorStop(1, '#b01a10');
      circ(ctx, x, y + 17, 3.2, eg); dot(ctx, x, y + 17, 1, '#2a0c08');
      // 炮口闪光（喙下的机炮）
      const since = time - (b.nextFire - b.def.phases[b.phase - 1].interval);
      if (b.entered && since >= 0 && since < 140 && !hot) { const f = 1 - since / 140; glow(x, y + 33, 6 + 12 * f, '#ffd9a0', f); dot(ctx, x, y + 34, 2 + 2.5 * f, '#ffffff'); }
      // 翼尖灯：左右交替，位置跟着机翼的后掠角走
      const cs = Math.cos(sweep), sn = Math.sin(sweep), tx = 63.5 * cs - 1.8 * sn, ty = -63.5 * sn - 1.8 * cs, sgn = Math.floor(time / 260) % 2 === 0 ? 1 : -1;
      glow(x + sgn * (PX + tx), y + PY + ty, 6.5, '#ffcf6b', 0.9);
      if (b.phase >= 2) { // 战损起火
        for (const [hx, hy] of this.hurt) glow(x + hx, y + hy, 7 + Math.sin(time * 0.2 + hx) * 3 + (b.phase === 3 ? 4 : 0), '#ff6a2a', 0.55);
      }
    } }
  };

  // ---- 背景：六片空域。地面是一张不透明的循环图层（480×1440，上下左右无缝），天色、街区 / 田野 / 海面都画在里面；
  // 另有比地面流得快的云（离镜头近）、比地面流得慢的飞艇 / 汽船 / 列车 / 气球（在向前开），以及个别空域的逐帧效果
  // （灯塔的光柱 / 瀑布的水 / 炉火 / 星芒）。位置只由"卷动距离 + 时间"算出（不逐帧累加）：切走再切回来、或缩放窗口后重建，
  // 画面与切走前逐像素相同。整张图层随天色一起卷：亮一段暗一段地过去，像一片片飘过的暮霭 ----
  const TH = 1440;
  // 在以 (x, y) 为原点的坐标系里画 fn；离左 / 右 / 上 / 下边不到 mx / my 的，到对面再画一份 → 图层上下左右无缝。
  // （2026-12-25 第一版把条件写反了：贴着上边的补到了画布外，图层的接缝处露出一条横贯全宽的直边——逐帧截图看不出来，整帧才露馅）
  function each(c, x, y, fn, mx = 150, my = 150) {
    for (const dx of [0, -W, W]) for (const dy of [0, -TH, TH]) {
      if ((dx < 0 && x < W - mx) || (dx > 0 && x > mx) || (dy < 0 && y < TH - my) || (dy > 0 && y > my)) continue; // 只在靠边时才到对面补一份
      c.save(); c.translate(x + dx, y + dy); fn(); c.restore();
    }
  }
  // 撒 n 件东西：make 先把这件东西的随机数取完（四周补画的几份才一样），draw 在以 (o.x, o.y) 为原点的坐标系里画
  function scatter(c, r, n, make, draw, mx = 150, my = 150) {
    for (let i = 0; i < n; i++) { const o = make(r); each(c, o.x, o.y, () => draw(c, o), mx, my); }
  }
  const blob = (c, x, y, R, rgb, a) => { // 柔边的圆斑
    const g = c.createRadialGradient(x, y, 0, x, y, R);
    g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},0)`);
    c.fillStyle = g; c.beginPath(); c.arc(x, y, R, 0, TAU); c.fill();
  };
  const blotches = (c, r, n, dark, light, R) => scatter(c, r, n, (q) => { const d = q() < 0.5; return { x: q() * W, y: q() * TH, R: R * (0.6 + q() * 0.8), col: d ? dark : light, a: d ? 0.2 : 0.09 }; }, (c, o) => blob(c, o.x, 0, o.R, o.col, o.a), 260, 260); // 深浅不一的底色
  // 蜿蜒的线：横坐标是纵坐标的周期函数（周期 = 图层高）→ 上下无缝。xAt 取它在某个纵坐标处的横坐标
  function meander(r, X0, A1, A2, F1, F2, m = 60) {
    const P1 = r() * TAU, P2 = r() * TAU, pts = [];
    for (let y = -m; y <= TH + m; y += 6) pts.push([X0 + A1 * Math.sin(TAU * F1 * y / TH + P1) + A2 * Math.sin(TAU * F2 * y / TH + P2), y]);
    return pts;
  }
  const xAt = (pts, y) => { const u = ((y + 60) % TH + TH) % TH, i = Math.min(pts.length - 2, u / 6 | 0), t = u / 6 - i; return pts[i][0] * (1 - t) + pts[i + 1][0] * t; };
  const lamp = (c, x, y, a = 0.8) => { blob(c, x, y, 6.5, '255,186,96', 0.22 * a); c.fillStyle = `rgba(255,208,134,${a})`; c.fillRect(x - 0.8, y - 0.8, 1.6, 1.6); }; // 煤气灯
  const tree = (c, x, y, r, col, hi) => { circ(c, x, y, r, col); circ(c, x - r * 0.28, y - r * 0.32, r * 0.5, hi); }; // 树冠：一团深色 + 一点受光
  // 屋顶：按尺寸挑一种画法——山墙（两坡）、四坡、平顶；受光的一坡朝左上。零星几扇点着灯的天窗 / 老虎窗、冒火星的烟囱
  function roof(c, x, y, w, h, r) {
    const base = ['#3a2a2c', '#322e3a', '#362c26', '#2e2a36', '#342626'][(r() * 5) | 0]; // 压暗的屋瓦：远在脚下的城市只是一片深色的地毯，灯光才亮
    c.fillStyle = 'rgba(8,6,8,0.4)'; c.fillRect(x + 1.4, y + 1.5, w, h); // 投影（右下）
    const horiz = w >= h; // 屋脊沿着长边
    if (Math.min(w, h) < 13) { // 小屋：单坡
      c.fillStyle = tint(base, 0.1); c.fillRect(x, y, w, h);
      c.fillStyle = tint(base, 0.3); if (horiz) c.fillRect(x, y, w, 1.2); else c.fillRect(x, y, 1.2, h);
    } else if (Math.max(w, h) / Math.min(w, h) > 1.6 || r() < 0.55) { // 山墙
      c.fillStyle = tint(base, 0.14); c.fillRect(x, y, w, h);
      c.fillStyle = tint(base, -0.34);
      if (horiz) c.fillRect(x, y + h / 2, w, h / 2); else c.fillRect(x + w / 2, y, w / 2, h);
      c.fillStyle = 'rgba(255,206,150,0.2)';
      if (horiz) c.fillRect(x, y + h / 2 - 0.5, w, 1); else c.fillRect(x + w / 2 - 0.5, y, 1, h); // 屋脊受光
      c.strokeStyle = 'rgba(0,0,0,0.16)'; c.lineWidth = 0.5; // 瓦垄
      if (horiz) { for (let yy = y + 2.5; yy < y + h; yy += 2.5) { c.beginPath(); c.moveTo(x, yy); c.lineTo(x + w, yy); c.stroke(); } }
      else { for (let xx = x + 2.5; xx < x + w; xx += 2.5) { c.beginPath(); c.moveTo(xx, y); c.lineTo(xx, y + h); c.stroke(); } }
    } else { // 四坡
      path(c, [[x + w / 2, y], [x + w, y + h / 2], [x + w / 2, y + h], [x, y + h / 2]]); c.fillStyle = tint(base, 0.1); c.fill();
      path(c, [[x + w / 2, y], [x + w, y + h / 2], [x + w / 2, y + h]]); c.fillStyle = tint(base, -0.3); c.fill(); // 右半背光
      seg(c, [[x + w / 2, y], [x + w / 2, y + h]], 0.7, 'rgba(255,206,150,0.22)');
    }
    if (r() < 0.7) { // 烟囱
      const k = 0.2 + r() * 0.6, cx = horiz ? x + w * k : x + w * 0.8, cy = horiz ? y + h * 0.22 : y + h * k;
      c.fillStyle = '#141014'; c.fillRect(cx - 1.3, cy - 1.3, 2.6, 2.6);
      if (r() < 0.4) { c.fillStyle = 'rgba(255,150,70,0.8)'; c.fillRect(cx - 0.5, cy - 0.5, 1, 1); }
    }
    if (r() < 0.32) { c.fillStyle = 'rgba(255,196,120,0.68)'; c.fillRect(x + 2 + r() * (w - 5), y + 2 + r() * (h - 5), 2, 1.3); } // 点着灯的天窗
    c.strokeStyle = 'rgba(6,4,8,0.7)'; c.lineWidth = 0.7; c.strokeRect(x, y, w, h);
  }
  // 把一块地皮切成几份（lots 递归二分），每份盖一栋房子；偶尔留出一方小院
  function lots(x, y, w, h, r, out, depth = 0) {
    if (depth < 2 && Math.max(w, h) > 24 && r() < 0.8) {
      const t = 0.36 + r() * 0.28;
      if (w >= h) { lots(x, y, w * t - 1.5, h, r, out, depth + 1); lots(x + w * t + 1.5, y, w * (1 - t) - 1.5, h, r, out, depth + 1); }
      else { lots(x, y, w, h * t - 1.5, r, out, depth + 1); lots(x, y + h * t + 1.5, w, h * (1 - t) - 1.5, r, out, depth + 1); }
    } else out.push([x, y, w, h]);
  }
  function cityBlock(c, r, BW, BH) { // 一个街廓（以中心为原点）：院子里是几栋带山墙的房子；偶尔是一座花园 / 一方广场 / 一座带钟楼的教堂
    const kind = r();
    c.fillStyle = 'rgba(20,14,19,0.5)'; c.fillRect(-BW / 2, -BH / 2, BW, BH);
    if (kind < 0.08) { // 花园：一圈树丛围着一片草坪，十字的小径通向中间的喷泉
      c.fillStyle = 'rgba(26,34,24,0.6)'; c.fillRect(-BW / 2 + 2, -BH / 2 + 2, BW - 4, BH - 4);
      for (let i = 0; i < 26; i++) {
        const e = (r() * 4) | 0, u = (r() - 0.5) * (e % 2 ? BH - 14 : BW - 14);
        tree(c, e < 2 ? u : (e === 2 ? -BW / 2 + 8 : BW / 2 - 8), e < 2 ? (e === 0 ? -BH / 2 + 8 : BH / 2 - 8) : u, 2.6 + r() * 3, '#1c281e', '#2c3e2e');
      }
      c.fillStyle = 'rgba(90,78,64,0.5)'; c.fillRect(-BW / 2 + 4, -1, BW - 8, 2); c.fillRect(-1, -BH / 2 + 4, 2, BH - 8);
      blob(c, 0, 0, 9, '255,206,140', 0.3); circ(c, 0, 0, 2.6, 'rgba(255,224,170,0.7)'); // 喷泉
      return;
    }
    if (kind < 0.13) { // 广场：铺石的地面上立着一根纪功柱，四角是灯
      c.fillStyle = 'rgba(96,74,70,0.45)'; c.fillRect(-BW / 2 + 2, -BH / 2 + 2, BW - 4, BH - 4);
      blob(c, 0, 0, 20, '255,186,110', 0.12);
      circ(c, 0, 0, 4.2, '#2a2226'); ring(c, 0, 0, 4.2, 'rgba(201,150,63,0.6)', 0.8); circ(c, 0, 0, 1.4, 'rgba(255,224,170,0.85)');
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) lamp(c, sx * (BW / 2 - 9), sy * (BH / 2 - 9), 0.75);
      return;
    }
    if (kind < 0.19) { // 教堂：长长的中殿 + 一座亮着钟面的钟楼
      roof(c, -BW / 2 + 8, -BH / 2 + 12, BW - 20, BH - 26, r);
      const tx = BW / 2 - 13, ty = -BH / 2 + 12;
      c.fillStyle = 'rgba(8,6,8,0.4)'; c.fillRect(tx - 8 + 1.6, ty - 8 + 1.8, 16, 16);
      box(c, tx - 8, ty - 8, 16, 16, '#2e2830', 2); c.strokeStyle = 'rgba(6,4,8,0.7)'; c.lineWidth = 0.7; c.stroke();
      path(c, [[tx - 6, ty - 6], [tx + 6, ty - 6], [tx, ty + 5]]); c.fillStyle = '#3c343c'; c.fill();
      circ(c, tx, ty - 3, 3.2, 'rgba(255,214,150,0.85)'); seg(c, [[tx, ty - 3], [tx, ty - 5]], 0.6, '#3a2a1a'); seg(c, [[tx, ty - 3], [tx + 1.6, ty - 2.4]], 0.6, '#3a2a1a');
      return;
    }
    const L = []; lots(-BW / 2 + 2, -BH / 2 + 2, BW - 4, BH - 4, r, L);
    for (const [x, y, w, h] of L) { const m = 1.6 + r() * 2.4; roof(c, x + m, y + m, w - m * 2, h - m * 2, r); }
  }
  // ---- 画进图层里的几样东西 ----
  function moored(c, x, y, len, hw = 6.5) { // 泊着的帆船（俯瞰，船头朝上；x 为船身中线，hw 为半宽）
    c.fillStyle = 'rgba(2,6,8,0.45)'; c.fillRect(x - hw + 2, y - len / 2 + 11, hw * 2, len / 2 - 9); // 船身在水里的影子
    path(c, [[x, y - len / 2], [x + hw, y - len / 2 + 9], [x + hw, y + len / 2], [x - hw, y + len / 2], [x - hw, y - len / 2 + 9]]);
    const g = c.createLinearGradient(x - hw, 0, x + hw, 0);
    g.addColorStop(0, '#34302c'); g.addColorStop(1, '#121010');
    c.fillStyle = g; c.fill(); c.strokeStyle = 'rgba(150,160,160,0.35)'; c.lineWidth = 0.7; c.stroke();
    c.fillStyle = '#4a3c2c'; c.fillRect(x - hw * 0.46, y - len / 2 + 11, hw * 0.92, len - 15); // 甲板
    for (const k of [-0.26, 0.06, 0.3]) { circ(c, x, y + len * k, hw * 0.25, '#0c0a0a'); circ(c, x, y + len * k, hw * 0.09, '#c9b89a'); } // 桅杆
    circ(c, x, y + len / 2 - 2.5, 0.9, 'rgba(255,206,134,0.8)'); // 艉灯
  }
  function isle(c, p, R, r) { // 一座浮岛（以岛心为原点）：落在更深处的影子、岩身、草皮、树丛、一座小塔
    c.save(); c.translate(9, 15); path(c, p.map(([x, y]) => [x * 1.1, y * 1.1])); c.fillStyle = 'rgba(6,4,14,0.5)'; c.fill(); c.restore(); // 影子
    path(c, p); // 岩身
    const g = c.createLinearGradient(-R, -R, R, R);
    g.addColorStop(0, '#3c3042'); g.addColorStop(1, '#14101c');
    c.fillStyle = g; c.fill(); c.strokeStyle = 'rgba(201,150,63,0.4)'; c.lineWidth = 1; c.stroke();
    const q = p.map(([x, y]) => [x * 0.84 - 1.2, y * 0.84 - 1.8]); // 草皮
    path(c, q); c.fillStyle = '#2c3c2e'; c.fill();
    for (let i = 0; i < 3; i++) { // 漂在岛边的小块碎岩
      const a = r() * TAU, d = R * (1.3 + r() * 0.5), rr = 2.5 + r() * 3.5, cx = Math.cos(a) * d, cy = Math.sin(a) * d;
      path(c, [[cx - rr, cy], [cx - rr * 0.3, cy - rr * 0.8], [cx + rr, cy - rr * 0.1], [cx + rr * 0.4, cy + rr * 0.8]]);
      c.fillStyle = '#2a2232'; c.fill(); c.strokeStyle = 'rgba(201,150,63,0.4)'; c.lineWidth = 0.6; c.stroke();
    }
    c.save(); path(c, q); c.clip();
    for (let i = 0; i < 9; i++) tree(c, (r() - 0.5) * R * 1.5, (r() - 0.5) * R * 1.3, 3 + r() * 4, '#1e3024', '#304a34');
    c.restore();
    c.strokeStyle = 'rgba(150,200,150,0.3)'; c.lineWidth = 1; // 草皮左上受光的边
    c.beginPath();
    for (let i = 0; i < q.length; i++) { const [ax, ay] = q[i], [bx, by] = q[(i + 1) % q.length]; if (ax + ay + bx + by < -R * 0.5) { c.moveTo(ax, ay); c.lineTo(bx, by); } }
    c.stroke();
    c.fillStyle = 'rgba(6,4,10,0.4)'; c.fillRect(-6 + 1.4, -7 + 1.8, 12, 13); // 小塔
    box(c, -6, -7, 12, 13, '#2a2230', 1.5); c.strokeStyle = 'rgba(201,150,63,0.5)'; c.lineWidth = 0.8; c.stroke();
    path(c, [[-7.5, -7], [7.5, -7], [0, -16]]); c.fillStyle = '#3e3240'; c.fill(); c.stroke();
    c.fillStyle = 'rgba(255,206,134,0.85)'; c.fillRect(-1, -3, 2, 2.6); c.fillRect(-4, -3, 1.6, 2.2); c.fillRect(2.6, -3, 1.6, 2.2);
    lamp(c, R * 0.3, R * 0.4, 0.7);
  }
  function factory(c, r, w, h, n, horiz) { // 一座厂房（以中心为原点）：锯齿形的屋顶——一坡铁皮、一坡朝北的天窗（透着炉火的光）。
  // 烟囱在厂房里的位置记在 c.chimney 上（逐帧画炉火的光要用，见 FX.furnaces）
    c.fillStyle = 'rgba(4,3,3,0.5)'; c.fillRect(-w / 2 + 2, -h / 2 + 2.4, w, h);
    c.fillStyle = '#1c1816'; c.fillRect(-w / 2, -h / 2, w, h);
    for (let k = 0; k < n; k++) { // 锯齿
      const t0 = k / n, t1 = (k + 1) / n;
      if (horiz) {
        const x0 = -w / 2 + w * t0, x1 = -w / 2 + w * t1, gl = c.createLinearGradient(x0, 0, x1, 0);
        path(c, [[x0, -h / 2], [x0, h / 2], [x1, -h / 2]]); c.fillStyle = '#2e2826'; c.fill();
        gl.addColorStop(0, 'rgba(255,186,96,0.42)'); gl.addColorStop(1, 'rgba(255,186,96,0.04)');
        path(c, [[x0, -h / 2], [x1, -h / 2], [x0, h * 0.25]]); c.fillStyle = gl; c.fill();
      } else {
        const y0 = -h / 2 + h * t0, y1 = -h / 2 + h * t1, gl = c.createLinearGradient(0, y0, 0, y1);
        path(c, [[-w / 2, y0], [w / 2, y0], [-w / 2, y1]]); c.fillStyle = '#2e2826'; c.fill();
        gl.addColorStop(0, 'rgba(255,186,96,0.42)'); gl.addColorStop(1, 'rgba(255,186,96,0.04)');
        path(c, [[-w / 2, y0], [-w / 2, y1], [w * 0.25, y0]]); c.fillStyle = gl; c.fill();
      }
    }
    c.strokeStyle = 'rgba(6,4,4,0.8)'; c.lineWidth = 0.9; c.strokeRect(-w / 2, -h / 2, w, h);
    const k = 0.2 + r() * 0.6, cx = horiz ? -w / 2 + w * k : w * 0.34, cy = horiz ? h * 0.3 : -h / 2 + h * k; // 烟囱：砖箍漆着红白两色
    c.chimney = [cx, cy];
    const pg = c.createLinearGradient(cx, cy, cx + 26, cy - 40); // 烟囱拖着的一条烟（顺着风朝右上飘）
    pg.addColorStop(0, 'rgba(78,68,62,0.5)'); pg.addColorStop(1, 'rgba(78,68,62,0)');
    path(c, [[cx - 4, cy - 4], [cx + 5, cy - 5], [cx + 34, cy - 48], [cx + 23, cy - 46]]); c.fillStyle = pg; c.fill();
    for (let k = 0; k < 3; k++) { const u = 0.3 + k * 0.22; blob(c, cx + 30 * u + 6 * u * u, cy - 46 * u, 5 + 9 * u, '78,68,62', 0.3 * (1 - u)); }
    c.fillStyle = 'rgba(255,196,110,0.7)'; // 厂房侧墙上一排点着灯的窗
    if (horiz) for (let x = -w / 2 + 5; x < w / 2 - 3; x += 6) c.fillRect(x, h / 2 - 2.6, 2.4, 1.2);
    else for (let y = -h / 2 + 5; y < h / 2 - 3; y += 6) c.fillRect(w / 2 - 2.6, y, 1.2, 2.4);
    circ(c, cx, cy, 5.4, '#1a1614'); ring(c, cx, cy, 5.4, '#6a5a4c', 1.4); ring(c, cx, cy, 4.2, 'rgba(178,58,46,0.8)', 0.9); circ(c, cx, cy, 2.8, '#0a0808');
  }
  function gasometer(c, x, y, R) { // 煤气柜：一圈铆接的铁架，里面是储气的柜顶
    circ(c, x + 3, y + 3.5, R, 'rgba(4,3,3,0.5)');
    const g = c.createRadialGradient(x - R * 0.3, y - R * 0.3, R * 0.1, x, y, R);
    g.addColorStop(0, '#3a3838'); g.addColorStop(1, '#161414');
    circ(c, x, y, R, g);
    c.strokeStyle = 'rgba(130,118,108,0.5)'; c.lineWidth = 0.8;
    for (const k of [0.33, 0.66, 1]) { c.beginPath(); c.arc(x, y, R * k, 0, TAU); c.stroke(); }
    for (let i = 0; i < 16; i++) { const a = i * TAU / 16; c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * R, y + Math.sin(a) * R); c.stroke(); }
    ring(c, x, y, R, 'rgba(201,150,63,0.45)', 1.6); circ(c, x, y, 3, '#2a2624');
  }
  const PAINT = {
    // 1. 暮色都城：示意稿的那片——李子色的暮霭下，一片深色的院落与山墙屋顶、几盏点着灯的天窗，一条河浮着灯影；
    //    街口是煤气灯。齿轮浮岛、奶油色的云、飞艇是比地面流得快 / 慢的漂移物（见 setup）
    dusk(c, r) {
      const g = c.createLinearGradient(0, 0, 0, TH);
      g.addColorStop(0, '#221a2a'); g.addColorStop(0.5, '#563436'); g.addColorStop(1, '#221a2a');
      c.fillStyle = g; c.fillRect(0, 0, W, TH);
      blotches(c, r, 12, '20,14,24', '150,96,74', 130);
      const river = meander(r, 130 + r() * 220, 46 + r() * 26, 12 + r() * 10, 1, 4 + ((r() * 2) | 0)); // 河
      seg(c, river, 70, 'rgba(16,12,22,0.5)'); seg(c, river, 60, '#1a1620'); seg(c, river.map(([x, y]) => [x + 3, y]), 44, '#241c26');
      for (let k = 2; k < river.length; k += 3) { // 灯影：沿岸的灯在水面上拖出的一小片粼光
        const [x, y] = river[k], d = r() < 0.5 ? -1 : 1;
        c.save(); c.translate(x + d * (14 + r() * 12), y); c.scale(2.6, 0.4); blob(c, 0, 0, 7 + r() * 5, '255,170,90', 0.1 + r() * 0.12); c.restore();
      }
      const GX = 80, GY = 64; // 街廓 70×54（楼宇比飞机小得多：城在脚下很远），街巷 10 宽
      for (let by = 0; by < TH / GY; by++) for (let bx = 0; bx < W / GX; bx++) {
        const x = bx * GX + GX / 2 + (r() - 0.5) * 5, y = by * GY + GY / 2 + (r() - 0.5) * 4;
        if (Math.abs(x - xAt(river, y)) < 72) continue; // 河上不盖房子
        each(c, x, y, () => cityBlock(c, r, 70, 54), 44, 38);
      }
      for (let by = 0; by < TH / GY; by++) for (let bx = 0; bx <= W / GX; bx++) lamp(c, bx * GX, by * GY + 12, 0.5); // 街口的煤气灯
      for (const yb of [210, 690, 1170]) { // 河上的三座石桥：两头的桥灯
        const xb = xAt(river, yb);
        c.fillStyle = 'rgba(10,8,12,0.5)'; c.fillRect(xb - 42, yb - 1.5, 84, 7);
        c.fillStyle = '#2a2226'; c.fillRect(xb - 42, yb - 4, 84, 7);
        c.fillStyle = 'rgba(255,206,150,0.24)'; c.fillRect(xb - 42, yb - 4, 84, 0.9);
        for (let k = -36; k <= 36; k += 12) { c.fillStyle = 'rgba(8,6,10,0.6)'; c.fillRect(xb + k - 2, yb - 1.6, 4, 2.4); } // 桥洞
        lamp(c, xb - 41, yb - 1, 0.75); lamp(c, xb + 41, yb - 1, 0.75);
      }
      scatter(c, r, 9, (q) => ({ x: q() * W, y: q() * TH, R: 110 + q() * 120 }), (c, o) => { c.save(); c.scale(1, 0.32); blob(c, o.x, 0, o.R, '255,170,120', 0.06); c.restore(); }, 240, 100); // 暖霭
    },
    // 2. 原野铁道：暮色里的田园——一块块带树篱的田野、蜿蜒的河、贴着一边穿过原野的铁路（列车沿着铁轨在开，见 setup / fx）、
    //    小村、庄园、风车、车站
    fields(c, r, t) {
      const g = c.createLinearGradient(0, 0, 0, TH);
      g.addColorStop(0, '#141810'); g.addColorStop(0.5, '#2a2e1a'); g.addColorStop(1, '#141810');
      c.fillStyle = g; c.fillRect(0, 0, W, TH);
      const FIELD = ['#2e361c', '#363018', '#28341f', '#3a3018', '#242e1a', '#302a14'], FX = 60, FY = 48; // 田野的格子：横 8 格、纵 30 格
      for (let by = 0; by < TH / FY; by++) for (let bx = 0; bx < W / FX; bx++) { // 每格 1–3 条田，颜色各异，田里是顺着长边的垄
        const x0 = bx * FX, y0 = by * FY, n = 1 + ((r() * 3) | 0), horiz = r() < 0.5, a = (0.04 + r() * 0.05).toFixed(3);
        for (let k = 0; k < n; k++) {
          const col = FIELD[(r() * FIELD.length) | 0];
          c.fillStyle = col;
          if (horiz) { c.fillRect(x0, y0 + FY * k / n, FX, FY / n); c.fillStyle = `rgba(220,210,160,${a})`; for (let y = y0 + FY * k / n + 1.5; y < y0 + FY * (k + 1) / n; y += 3) c.fillRect(x0, y, FX, 0.7); }
          else { c.fillRect(x0 + FX * k / n, y0, FX / n, FY); c.fillStyle = `rgba(220,210,160,${a})`; for (let x = x0 + FX * k / n + 1.5; x < x0 + FX * (k + 1) / n; x += 3) c.fillRect(x, y0, 0.7, FY); }
        }
      }
      c.strokeStyle = 'rgba(12,16,8,0.75)'; c.lineWidth = 1.5; // 树篱
      for (let x = 0; x <= W; x += FX) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, TH); c.stroke(); }
      for (let y = 0; y <= TH; y += FY) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
      for (let x = 0; x <= W; x += FX) for (let y = 0; y < TH; y += 13) if (r() < 0.55) tree(c, x + (r() - 0.5) * 3, y + r() * 6, 2 + r() * 2.6, '#17220e', '#26341a'); // 树篱上的树
      for (let y = 0; y <= TH; y += FY) for (let x = 0; x < W; x += 13) if (r() < 0.5) tree(c, x + r() * 6, y + (r() - 0.5) * 3, 2 + r() * 2.4, '#17220e', '#26341a');
      const river = meander(r, 150 + r() * 180, 34 + r() * 20, 10 + r() * 8, 1, 4 + ((r() * 2) | 0)); // 河
      seg(c, river, 30, '#262c1c'); seg(c, river, 24, '#1e3038');
      for (let k = 2; k < river.length; k += 4) { const [x, y] = river[k]; c.fillStyle = `rgba(255,214,160,${(0.08 + r() * 0.14).toFixed(3)})`; c.fillRect(x - 5 + r() * 8, y - 0.5, 5 + r() * 6, 0.9); } // 落日的粼光
      const track = t.track = meander(r, r() < 0.5 ? 74 : 406, 20, 6, 1, 2); // 铁路：贴着一边蜿蜒穿过原野
      c.fillStyle = 'rgba(74,68,56,0.95)'; // 铁路跨过河的地方是石砌的高架桥
      for (const [x, y] of track) if (Math.abs(x - xAt(river, y)) < 36) c.fillRect(x - 6.5, y - 3, 13, 6);
      seg(c, track, 9, 'rgba(60,52,40,0.5)'); seg(c, track, 7, '#3a3226'); // 路基
      c.fillStyle = '#1c1814'; for (const [x, y] of track) c.fillRect(x - 3.4, y - 0.5, 6.8, 1.1); // 枕木
      seg(c, track.map(([x, y]) => [x - 1.5, y]), 0.9, '#8a8478'); seg(c, track.map(([x, y]) => [x + 1.5, y]), 0.9, '#8a8478'); // 铁轨
      const ys = 560, xs = xAt(track, ys); // 车站：站台 + 一座小站房
      c.fillStyle = 'rgba(120,104,80,0.6)'; c.fillRect(xs + 6, ys - 26, 9, 52);
      roof(c, xs + 19, ys - 9, 18, 18, r);
      lamp(c, xs + 10.5, ys - 20, 0.7); lamp(c, xs + 10.5, ys + 20, 0.7);
      for (const [hx, hy, n] of [[200, 280, 7], [330, 860, 6], [150, 1180, 8]]) { // 小村：农舍围着一条小路
        c.fillStyle = 'rgba(90,76,58,0.45)'; c.fillRect(hx - 46, hy - 1.6, 92, 3.2); c.fillRect(hx - 1.6, hy - 36, 3.2, 72);
        for (let k = 0; k < n; k++) { const w = 9 + r() * 6, h = 7 + r() * 5; roof(c, hx + (r() - 0.5) * 84 - w / 2, hy + (r() - 0.5) * 66 - h / 2, w, h, r); }
      }
      roof(c, 236, 560, 28, 15, r); // 庄园
      c.strokeStyle = 'rgba(16,22,10,0.8)'; c.lineWidth = 1.4; c.strokeRect(224, 548, 52, 40);
      for (const [wx, wy, a0] of [[110, 740, 0.5], [392, 190, 1.1]]) { // 风车
        c.fillStyle = 'rgba(8,8,6,0.4)'; c.fillRect(wx - 7 + 1.6, wy - 7 + 1.8, 14, 14);
        for (let k = 0; k < 4; k++) { const a = a0 + k * Math.PI / 2; seg(c, [[wx, wy], [wx + Math.cos(a) * 15, wy + Math.sin(a) * 15]], 2.4, '#5c5244'); }
        circ(c, wx, wy, 6, '#3a3028'); ring(c, wx, wy, 6, 'rgba(201,150,63,0.5)', 0.8); circ(c, wx, wy, 1.4, '#c9b89a');
      }
    },
    // 3. 雾港夜航：墨绿的海面、两边的石砌码头（仓库、泊着的帆船、煤气灯）、两道防波堤尽头的灯塔（光柱逐帧画）、航道上的浮标；
    //    明轮汽船在航道里开着（见 setup），雾一团团飘过
    harbor(c, r, t) {
      const g = c.createLinearGradient(0, 0, 0, TH);
      g.addColorStop(0, '#081216'); g.addColorStop(0.5, '#132328'); g.addColorStop(1, '#081216');
      c.fillStyle = g; c.fillRect(0, 0, W, TH);
      blotches(c, r, 12, '4,10,12', '60,96,100', 120);
      scatter(c, r, 300, (q) => ({ x: 108 + q() * 264, y: q() * TH, l: 8 + q() * 26, a: 0.03 + q() * 0.07 }), (c, o) => { c.strokeStyle = `rgba(150,190,190,${o.a.toFixed(3)})`; c.lineWidth = 0.8; c.beginPath(); c.moveTo(o.x - o.l / 2, 0); c.lineTo(o.x + o.l / 2, 0); c.stroke(); }, 4); // 浪痕
      for (const s of [0, 1]) { // 两侧的码头
        const q0 = s ? 372 : 0, ex = s ? 372 : 108;
        c.fillStyle = '#242628'; c.fillRect(q0, 0, 108, TH);
        c.save(); c.beginPath(); c.rect(q0, 0, 108, TH); c.clip();
        scatter(c, r, 8, (q) => ({ x: q0 + q() * 108, y: q() * TH, R: 40 + q() * 50, col: q() < 0.5 ? '10,10,12' : '96,98,96' }), (c, o) => blob(c, o.x, 0, o.R, o.col, 0.14), 150);
        c.restore();
        c.fillStyle = 'rgba(200,204,196,0.3)'; c.fillRect(s ? ex : ex - 1.4, 0, 1.4, TH); // 岸线受光
        c.fillStyle = 'rgba(2,6,8,0.5)'; c.fillRect(s ? ex - 5 : ex, 0, 5, TH); // 岸壁在水里的影子
        for (let by = 0; by < 15; by++) { // 仓库
          const w = 34 + r() * 34, h = 26 + r() * 30, x = s ? 386 + r() * (92 - w) : 4 + r() * (96 - w), y = by * 96 + 8 + r() * 40;
          each(c, x + w / 2, y + h / 2, () => roof(c, -w / 2, -h / 2, w, h, r), w, h);
        }
        for (let by = 0; by < TH / 24; by++) { // 岸边的煤气灯 + 灯在水里拖出的倒影
          const y = by * 24 + 10;
          lamp(c, s ? ex + 4.5 : ex - 4.5, y, 0.6);
          if (by % 2 === 0) { c.save(); c.translate(s ? ex + 9 : ex - 9, y + 7); c.scale(0.34, 2.4); blob(c, 0, 0, 9, '255,200,130', 0.13); c.restore(); }
        }
        for (let by = 0; by < 9; by++) { const y = by * 160 + 40 + r() * 50, len = 40 + r() * 14; each(c, s ? ex - 12 : ex + 12, y, () => moored(c, s ? 5 : -5, 0, 40 + len), 30, 50); } // 泊着的帆船
      }
      each(c, 132, 620, () => moored(c, 0, 0, 104, 10.5), 24, 60); // 泊在左码头的一艘大战船
      each(c, 348, 1320, () => moored(c, 0, 0, 88, 9), 24, 60);
      for (const [x0, x1, y] of [[108, 166, 250], [372, 314, 880]]) { // 两道防波堤 + 尽头的灯塔
        c.fillStyle = 'rgba(2,6,8,0.5)'; c.fillRect(x0, y - 3, x1 - x0, 10);
        c.fillStyle = '#2e3032'; c.fillRect(x0, y - 5, x1 - x0, 10);
        c.fillStyle = 'rgba(200,204,196,0.28)'; c.fillRect(x0, y - 5, x1 - x0, 1);
        for (let x = Math.min(x0, x1) + 8; x < Math.max(x0, x1) - 6; x += 12) circ(c, x, y + 2, 1, 'rgba(10,10,12,0.6)');
        const lx = x1, ly = y;
        circ(c, lx, ly, 9, '#1c1e20'); ring(c, lx, ly, 9, 'rgba(200,204,196,0.4)', 1);
        const lg = c.createRadialGradient(lx - 2, ly - 2, 0.5, lx, ly, 6.2);
        lg.addColorStop(0, '#f4f0e0'); lg.addColorStop(1, '#8a8c88');
        circ(c, lx, ly, 6.2, lg); ring(c, lx, ly, 4.8, '#b23a2e', 1.3); ring(c, lx, ly, 2.4, '#b23a2e', 1.1);
        blob(c, lx, ly, 16, '255,236,190', 0.4); circ(c, lx, ly, 1.8, '#fff8dc');
        (t.lights = t.lights || []).push([lx, ly]);
      }
      for (let by = 0; by < TH / 72; by++) for (const x of [176, 304]) { // 航道两侧的浮标：左红右绿
        const y = by * 72 + 24 + r() * 16, red = x < 240;
        circ(c, x, y, 2.2, red ? '#8a2420' : '#1c6a4c'); ring(c, x, y, 2.2, 'rgba(200,204,196,0.5)', 0.6);
        lamp(c, x, y, red ? 0.7 : 0.55);
      }
      scatter(c, r, 220, (q) => ({ x: 118 + q() * 244, y: q() * TH, R: 12 + q() * 20 }), (c, o) => blob(c, o.x, 0, o.R, '140,180,170', 0.03), 40); // 水面上的薄雾
    },
    // 4. 齿轮浮岛：靛紫的暮空里浮着一座座岛——岩身、草皮、树丛、一座小塔，边上嵌着缓缓转动的齿轮，一边挂着瀑布（逐帧画）；
    //    脚下很深处是一片云海。热气球、飞艇、云是漂移物（见 setup）
    isles(c, r, t) {
      const g = c.createLinearGradient(0, 0, 0, TH);
      g.addColorStop(0, '#13102a'); g.addColorStop(0.5, '#271e40'); g.addColorStop(1, '#13102a');
      c.fillStyle = g; c.fillRect(0, 0, W, TH);
      scatter(c, r, 26, (q) => ({ x: q() * W, y: q() * TH, R: 70 + q() * 110 }), (c, o) => { c.save(); c.scale(1, 0.3); blob(c, o.x, 0, o.R, '156,136,186', 0.11); c.restore(); }, 240, 100); // 脚下深处的云海
      t.gears = []; t.falls = [];
      for (let i = 0; i < 12; i++) { // 十二座浮岛
        const x = 40 + r() * 400, y = 70 + r() * (TH - 140), R = 26 + r() * 32, n = 8 + ((r() * 3) | 0), p = [], ga = r() * TAU;
        for (let k = 0; k < n; k++) { const a = k * TAU / n + r() * 0.4, rr = R * (0.72 + r() * 0.36); p.push([Math.cos(a) * rr, Math.sin(a) * rr * 0.88]); }
        t.gears.push({ x: x + Math.cos(ga) * R * 0.9, y0: y + Math.sin(ga) * R * 0.9, R: 9 + r() * 7, dir: r() < 0.5 ? -1 : 1 }); // 齿轮嵌在哪一侧
        const fx = x + Math.cos(ga + 2.4) * R * 0.82, fy = y + Math.sin(ga + 2.4) * R * 0.82, len = 44 + r() * 26;
        if (i % 2 === 0) { // 瀑布从岛的哪一边挂下去
          each(c, fx, fy, () => { const fg = c.createLinearGradient(0, 0, 0, len); fg.addColorStop(0, 'rgba(200,218,236,0.6)'); fg.addColorStop(1, 'rgba(200,218,236,0)'); c.fillStyle = fg; path(c, [[-3, 0], [3, 0], [5.5, len], [-5.5, len]]); c.fill(); }, 16, len + 16);
          t.falls.push({ x: fx, y0: fy, len });
        }
        each(c, x, y, () => isle(c, p, R, r), R + 30, R + 90);
      }
    },
    // 5. 熔炉工群：煤烟色的工业区——锯齿形屋顶的厂房（天窗透着炉火的光）、拖着烟的烟囱、铆着铁架的煤气柜、渣山、铁路支线，
    //    一条浮着火光的运河（驳船在开）。炉火的光一明一暗、火星往上飘（逐帧画）
    furnaces(c, r, t) {
      const g = c.createLinearGradient(0, 0, 0, TH);
      g.addColorStop(0, '#110d0b'); g.addColorStop(0.5, '#271b15'); g.addColorStop(1, '#110d0b');
      c.fillStyle = g; c.fillRect(0, 0, W, TH);
      blotches(c, r, 14, '8,6,6', '110,84,64', 120);
      const canal = t.canal = meander(r, 110 + r() * 260, 30 + r() * 16, 8 + r() * 6, 1, 3 + ((r() * 2) | 0)); // 运河
      seg(c, canal, 44, '#1c1614'); seg(c, canal, 36, '#0c1214');
      for (let k = 2; k < canal.length; k += 5) { // 炉火在水里的倒影
        const [x, y] = canal[k];
        c.save(); c.translate(x + (r() - 0.5) * 22, y); c.scale(0.5, 1.6); blob(c, 0, 0, 8 + r() * 8, '255,120,40', 0.1 + r() * 0.14); c.restore();
      }
      for (const [x, y, R] of [[84, 300, 34], [396, 1010, 30], [150, 1330, 26]]) each(c, x, y, () => gasometer(c, 0, 0, R), R + 10, R + 10); // 煤气柜
      scatter(c, r, 5, (q) => ({ x: q() * W, y: q() * TH, R: 34 + q() * 26, k: (q() * 4294967296) | 0 }), (c, o) => { // 渣山
        const q2 = rng(o.k);
        blob(c, o.x + 3, 4, o.R, '6,5,4', 0.5); blob(c, o.x - o.R * 0.12, -o.R * 0.12, o.R * 0.92, '104,80,60', 0.6); blob(c, o.x - o.R * 0.3, -o.R * 0.34, o.R * 0.4, '150,120,94', 0.45);
        c.fillStyle = 'rgba(180,150,116,0.35)'; for (let i = 0; i < 16; i++) c.fillRect(o.x + (q2() - 0.5) * o.R * 1.4, (q2() - 0.5) * o.R * 1.4, 1.2, 1.2);
      }, 70, 70);
      c.fillStyle = 'rgba(60,54,48,0.6)'; // 铁路支线
      for (const y of [470, 1220]) { c.fillRect(0, y - 3, W, 6); c.fillStyle = 'rgba(140,130,120,0.5)'; c.fillRect(0, y - 1.6, W, 0.8); c.fillRect(0, y + 0.8, W, 0.8); c.fillStyle = 'rgba(60,54,48,0.6)'; }
      t.fires = []; c.chimney = [0, 0];
      for (let i = 0; i < 26; i++) { // 厂房
        const w = 50 + r() * 70, h = 26 + r() * 22, n = 3 + ((r() * 3) | 0), x = 34 + r() * 412, y = 50 + r() * (TH - 100);
        if (Math.abs(x - xAt(canal, y)) < w / 2 + 24 || Math.abs(y - 470) < 30 || Math.abs(y - 1220) < 30) continue;
        each(c, x, y, () => factory(c, r, w, h, n, w >= h), w + 10, h + 70);
        t.fires.push([x + c.chimney[0], y + c.chimney[1]]); // factory 把烟囱在厂房里的位置记在 c.chimney
      }
    },
    // 6. 星夜云海：飞到了云层的上面——深蓝的夜空里都是星，脚下是一大片被月光照亮的云顶，云堆之间露出星空。
    //    银色的高云、薄纱似的掠过的云丝、点着灯的飞艇是漂移物（见 setup），冰晶一闪一闪（逐帧画）
    night(c, r) {
      const g = c.createLinearGradient(0, 0, 0, TH);
      g.addColorStop(0, '#070d1c'); g.addColorStop(0.5, '#111a34'); g.addColorStop(1, '#070d1c');
      c.fillStyle = g; c.fillRect(0, 0, W, TH);
      for (let i = 0; i < 300; i++) { const k = r(); c.fillStyle = `rgba(226,234,255,${(0.25 + k * 0.65).toFixed(3)})`; c.fillRect(r() * W, r() * TH, k > 0.9 ? 1.6 : 0.9, k > 0.9 ? 1.6 : 0.9); } // 星
      for (let i = 0; i < 13; i++) { // 云堆：十几团叠成一大片——整片先铺云影、再铺云体、最后点受光面，才连成一整块；云堆之间露出星空
        const cx = r() * W, cy = r() * TH, P = [];
        for (let k = 0; k < 14; k++) P.push([cx + (r() - 0.5) * 200, cy + (r() - 0.5) * 110, 26 + r() * 36]);
        for (let pass = 0; pass < 3; pass++) for (const [x, y, R] of P) each(c, x, y, () => {
          if (pass === 0) puff(c, R * 0.18, R * 0.22, R * 1.06, '26,38,72', 0.96);
          else if (pass === 1) puff(c, 0, 0, R, '86,102,138', 0.96);
          else puff(c, -R * 0.16, -R * 0.2, R * 0.8, '156,172,206', 0.55);
        }, R + 12, R + 12);
      }
      scatter(c, r, 10, (q) => ({ x: 250 + (q() - 0.5) * 220, y: q() * TH, R: 60 + q() * 50 }), (c, o) => { c.save(); c.scale(0.8, 0.5); blob(c, o.x, 0, o.R, '200,214,240', 0.07); c.restore(); }, 200, 80); // 月光照亮的一带
    }
  };
  // 云：几团柔边的圆叠成一朵，按 passes 的顺序铺（先云底的阴影、再云体、最后受光面）。离镜头近的云单独成精灵（movers），比地面流得快——
  // 精灵画成不透明的，透明度只在贴图时给一次。整片的半透明贴图在软件渲染下很贵，飘着的只留几朵
  function paintCloud(c, rad, q, passes, sy = 1, N = 7) {
    const puffs = Array.from({ length: N }, (_, k) => [(k + 0.5) / N * rad * 3.4 - rad * 1.7 + (q() - 0.5) * rad * 0.5, (q() - 0.5) * rad * 0.9 * sy, rad * (0.45 + q() * 0.4) * (0.6 + 0.4 * sy)]);
    for (const [dx, dy, k, rgb, al] of passes) for (const [px, py, rr] of puffs) puff(c, px + dx * rr, py + dy * rr, rr * k, rgb, al);
  }
  function puff(c, x, y, r, rgb, a) { // 一团：受光点偏左上
    const g = c.createRadialGradient(x - r * 0.2, y - r * 0.26, 0, x - r * 0.2, y - r * 0.26, r);
    g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(0.5, `rgba(${rgb},${(a * 0.75).toFixed(3)})`); g.addColorStop(1, `rgba(${rgb},0)`);
    c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
  }
  const CREAM = [[0.3, 0.38, 1, '84,46,52', 0.55], [0, 0, 1, '176,138,122', 0.94], [-0.14, -0.2, 0.62, '226,196,160', 0.78]]; // 奶油色的云的三遍：云底的阴影 / 云体 / 受光面
  function clouds(t, r, n, R, v0, v1, passes, sy = 1, a = 1, N = 7) {
    for (let i = 0; i < n; i++) {
      const rad = R * (0.7 + r() * 0.6), q = rng(t.seed * 7 + i);
      t.movers.push({ s: sprite('cloud:' + t.seed + ':' + i, rad * 6, rad * 4.2, 6, (c) => paintCloud(c, rad, q, passes, sy, N)), x: r() * W, y0: r() * 1400, v: v0 + r() * (v1 - v0), a, sway: [6 + r() * 10, 0.0002 + r() * 0.0003, r() * 6] });
    }
  }
  // 齿轮浮岛：底下一只缓缓转着的大齿轮（铁的、描着黄铜边），上面驮着一座穹顶小楼、一圈灯和几丛树（不转）
  const isleGear = (R) => sprite('isleGear:' + R, R * 2 + 4, R * 2 + 4, 2, (c) => {
    cog(c, 0, 0, R, R * 0.8, 12, 0.46);
    const g = c.createRadialGradient(-R * 0.3, -R * 0.3, 4, 0, 0, R);
    g.addColorStop(0, '#322a3a'); g.addColorStop(1, '#1a1622');
    c.fillStyle = g; c.fill(); c.strokeStyle = 'rgba(201,150,63,0.42)'; c.lineWidth = 1.3; c.stroke();
    for (let i = 0; i < 6; i++) { const a = i * TAU / 6 + 0.3; seg(c, [[Math.cos(a) * R * 0.3, Math.sin(a) * R * 0.3], [Math.cos(a) * R * 0.78, Math.sin(a) * R * 0.78]], 2, 'rgba(201,150,63,0.22)'); } // 轮辐
  });
  const isleTop = (R, seed) => {
    const q = rng(seed);
    return sprite('isleTop:' + R + ':' + seed, R * 2, R * 2, 2, (c) => {
      for (let i = 0; i < 8; i++) { const a = i * TAU / 8 + 0.2, x = Math.cos(a) * R * 0.6, y = Math.sin(a) * R * 0.6; blob(c, x, y, 7, '255,186,96', 0.3); circ(c, x, y, 1.1, 'rgba(255,206,134,0.85)'); } // 一圈灯
      for (let i = 0; i < 9; i++) { const a = q() * TAU, d = R * (0.5 + q() * 0.2); tree(c, Math.cos(a) * d, Math.sin(a) * d, 4 + q() * 4, '#1e2c22', '#2e4232'); } // 几丛树
      c.fillStyle = 'rgba(8,6,10,0.45)'; c.fillRect(-9 + 2, -8 + 2.4, 18, 16); // 小城堡：方形的楼 + 四角的角塔
      box(c, -9, -8, 18, 16, '#2c2430', 1.5); c.strokeStyle = 'rgba(201,150,63,0.5)'; c.lineWidth = 0.8; c.stroke();
      path(c, [[-7, -6.4], [7, -6.4], [0, 6]]); c.fillStyle = '#3a3038'; c.fill();
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) { circ(c, sx * 9, sy * 8, 3.2, '#2c2430'); ring(c, sx * 9, sy * 8, 3.2, 'rgba(201,150,63,0.5)', 0.7); circ(c, sx * 9, sy * 8, 0.9, 'rgba(255,206,134,0.85)'); }
    });
  };
  function isles(t, list) { // list: [x, y0, R]
    list.forEach(([x, y0, R], i) => {
      const g = isleGear(R), top = isleTop(R, t.seed * 13 + i);
      t.movers.push({ s: g, top, x, y0, v: 1.15, a: 1, rot: [i % 2 ? 0.00014 : -0.00012, 0] });
    });
  }
  // 飞艇（俯瞰，艇艏朝上）：蒙皮的艇身 + 几道骨架 + 吊舱里点着灯，艇尾是尾翼和螺旋桨
  const airship = (key, len, col) => sprite(key, 30, len + 14, 4, (c) => {
    const h = len / 2;
    for (const [tx, ty] of [[-11, -h + 1], [11, -h + 1], [0, -h - 6]]) { path(c, [[0, -h + 9], [(tx) * 0.5, -h + 4], [tx, ty]]); c.fillStyle = col[2]; c.fill(); c.strokeStyle = INK; c.lineWidth = 0.7; c.stroke(); } // 尾翼
    circ(c, 0, -h - 3, 5, 'rgba(255,240,210,0.16)'); // 尾桨的桨盘
    path(c, [[0, -h], [7, -h + 8], [10, -h + 22], [10, h - 14], [6, h - 3], [0, h], [-6, h - 3], [-10, h - 14], [-10, -h + 22], [-7, -h + 8]]);
    const g = c.createLinearGradient(-10, 0, 10, 0);
    g.addColorStop(0, col[0]); g.addColorStop(0.5, col[1]); g.addColorStop(1, col[2]);
    c.fillStyle = g; c.fill(); c.strokeStyle = INK; c.lineWidth = 0.9; c.stroke();
    for (const y of [-h + 14, -h + 28, 0, h - 16, h - 8]) { c.save(); path(c, [[0, -h], [7, -h + 8], [10, -h + 22], [10, h - 14], [6, h - 3], [0, h], [-6, h - 3], [-10, h - 14], [-10, -h + 22], [-7, -h + 8]]); c.clip(); seg(c, [[-10, y], [10, y]], 0.6, 'rgba(40,30,26,0.35)'); c.restore(); } // 骨架
    box(c, -3.6, -6, 7.2, 15, '#241c1a', 2); // 吊舱
    c.fillStyle = 'rgba(255,206,134,0.85)'; for (const x of [-1.8, 1.8]) for (const y of [-2.5, 1.5, 5.5]) c.fillRect(x - 0.6, y - 0.5, 1.2, 1);
    blob(c, 0, h - 4, 7, '255,186,96', 0.3); circ(c, 0, h - 3, 1.1, 'rgba(255,214,150,0.85)'); // 艏灯
  });
  const airships = (t, list) => list.forEach(([x, y0], i) => t.movers.push({ s: airship('airship:' + t.seed + ':' + i, i % 2 ? 46 : 56, ['#9a8872', '#685a4c', '#40362e']), x, y0, v: 0.62, a: 0.86, sway: [9, 0.00016, i * 2.4] }));
  // 列车：车头（锅炉 + 烟囱 + 驾驶室，前面是黄铜的排障器）与客车各成一个精灵，一节节贴着铁轨摆（见 FX.fields）
  const loco = () => sprite('loco', 16, 32, 3, (c) => {
    for (const x of [-3.4, 0, 3.4]) for (const y of [-8, -1, 11.5]) circ(c, x, y, 1.6, '#0c0c0e'); // 车轮（露在车身外的一圈）
    path(c, [[-6, -11], [6, -11], [0, -15.5]]); c.fillStyle = BRASS; c.fill(); c.strokeStyle = INK; c.lineWidth = 0.7; c.stroke(); // 排障器
    const g = c.createLinearGradient(-5, 0, 5, 0); // 锅炉
    g.addColorStop(0, '#3c5a48'); g.addColorStop(0.5, '#1e3228'); g.addColorStop(1, '#0e1a14');
    box(c, -5, -11.5, 10, 17, '#1e3228', 4); c.fillStyle = g; c.fill(); c.strokeStyle = INK; c.lineWidth = 0.8; c.stroke();
    for (const y of [-6, 1]) seg(c, [[-5, y], [5, y]], 1, BRASS_D);
    ball(c, 0, -7.5, 2.3, '#5a565c', '#2a282c', '#141214'); // 烟囱
    ball(c, 0, -0.5, 1.9); // 汽包
    box(c, -5.6, 5, 11.2, 10, '#3a2a24', 1.5); c.strokeStyle = INK; c.lineWidth = 0.8; c.stroke(); // 驾驶室
    c.fillStyle = 'rgba(255,206,134,0.9)'; c.fillRect(-3.6, 7.6, 2.4, 2.6); c.fillRect(1.2, 7.6, 2.4, 2.6);
  });
  const coach = (key, col) => sprite(key, 13, 22, 3, (c) => { // 客车：车顶刷成相间的颜色，两排点着灯的车窗
    for (const y of [-7, 7]) for (const x of [-5.4, 5.4]) circ(c, x, y, 1.3, '#0c0c0e');
    box(c, -5, -10, 10, 20, col, 2); c.strokeStyle = INK; c.lineWidth = 0.8; c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.12)'; c.fillRect(-5, -10, 1.6, 20);
    seg(c, [[-5, 0], [5, 0]], 0.7, 'rgba(230,189,88,0.6)');
    c.fillStyle = 'rgba(255,206,134,0.85)'; for (const y of [-7, -3.5, 3.5, 7]) { c.fillRect(-4.4, y, 1.3, 1.6); c.fillRect(3.1, y, 1.3, 1.6); }
  });
  // 热气球（从正上方看）：相间两色的瓜瓣 + 吊篮里一盏灯
  const balloon = (key, cols) => sprite(key, 30, 38, 3, (c) => {
    for (let i = 0; i < 8; i++) {
      const a0 = i * TAU / 8 - TAU / 16, a1 = (i + 1) * TAU / 8 - TAU / 16;
      c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, 12, a0, a1); c.closePath(); c.fillStyle = cols[i % 2]; c.fill();
    }
    const g = c.createRadialGradient(-4.5, -5, 1, 0, 0, 12);
    g.addColorStop(0, 'rgba(255,255,255,0.3)'); g.addColorStop(0.5, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(0,0,0,0.3)');
    circ(c, 0, 0, 12, g); ring(c, 0, 0, 12, INK, 0.8);
    for (const x of [-2.4, 2.4]) seg(c, [[x, 11.4], [x * 1.05, 13.6]], 0.5, '#2a1c10'); // 吊索
    circ(c, 0, 0, 2.6, '#1c1008'); ring(c, 0, 0, 2.6, '#8a6420', 0.6); // 球口的环
    box(c, -2.6, 13.5, 5.2, 5.2, '#4a3420', 1); // 吊篮
    blob(c, 0, 16, 5, '255,206,134', 0.35); circ(c, 0, 16, 1, 'rgba(255,224,170,0.9)');
  });
  // 明轮汽船（俯瞰，船头朝上）：深色的船身、米白的上层甲板、两舷的明轮罩、两根黄铜色的烟囱、一排舷窗
  const steamer = (key) => sprite(key, 28, 76, 4, (c) => {
    path(c, [[0, -33], [8, -24], [10, -10], [10, 24], [7, 31], [-7, 31], [-10, 24], [-10, -10], [-8, -24]]);
    const g = c.createLinearGradient(-10, 0, 10, 0);
    g.addColorStop(0, '#3c3430'); g.addColorStop(0.5, '#1c1816'); g.addColorStop(1, '#0e0c0c');
    c.fillStyle = g; c.fill(); c.strokeStyle = 'rgba(170,180,180,0.5)'; c.lineWidth = 0.8; c.stroke();
    box(c, -5.5, -23, 11, 48, '#c9b89a', 4); // 上层甲板
    c.fillStyle = 'rgba(0,0,0,0.14)'; c.fillRect(0, -23, 5.5, 48);
    for (const s of [-1, 1]) { // 两舷的明轮罩
      const x = s * 10.5;
      circ(c, x, 3, 6.4, '#a83428'); ring(c, x, 3, 6.4, BRASS, 1); ring(c, x, 3, 3.4, 'rgba(240,204,116,0.6)', 0.7);
      for (let k = 0; k < 4; k++) { const a = k * TAU / 4 + 0.4; seg(c, [[x, 3], [x + Math.cos(a) * 6, 3 + Math.sin(a) * 6]], 0.7, 'rgba(60,16,12,0.6)'); }
    }
    for (const y of [-15, 1]) { box(c, -2.5, y, 5, 10, '#c9963f', 1.5); c.fillStyle = '#1a1614'; c.fillRect(-2.5, y, 5, 2.6); } // 两根烟囱
    c.fillStyle = 'rgba(255,206,134,0.85)'; for (let y = -9; y < 22; y += 4.5) { c.fillRect(-4.7, y, 1.2, 1.6); c.fillRect(3.5, y, 1.2, 1.6); } // 舷窗
    blob(c, 0, -28, 6, '255,206,134', 0.4); circ(c, 0, -28, 1.1, '#fff0c8'); // 艏灯
  });
  const barge = (key) => sprite(key, 16, 40, 3, (c) => { // 运煤的驳船（船头朝上）
    path(c, [[0, -17], [6, -12], [6.5, 14], [-6.5, 14], [-6, -12]]);
    c.fillStyle = '#1c1a1a'; c.fill(); c.strokeStyle = 'rgba(170,180,180,0.45)'; c.lineWidth = 0.7; c.stroke();
    for (let k = 0; k < 4; k++) circ(c, (k - 1.5) * 0.6, -5 + k * 4.2, 4.4 - Math.abs(k - 1.5) * 0.5, '#0e0e10'); // 煤堆
    blob(c, 0, -13, 5, '255,206,134', 0.35); circ(c, 0, -13, 0.9, 'rgba(255,224,170,0.85)');
  });
  function wake(x, y, A) { // 航行中的船：船头的 V 形舷波 + 船尾拖出来的白沫
    const a = ctx.globalAlpha;
    ctx.globalAlpha = a * A * 0.22; ctx.strokeStyle = '#dce8e4'; ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(x - 6, y - 22); ctx.lineTo(x - 20, y + 14); ctx.moveTo(x + 6, y - 22); ctx.lineTo(x + 20, y + 14); ctx.stroke();
    ctx.globalAlpha = a * A * 0.5;
    for (let k = 0; k < 5; k++) { const u = k / 5; circ(ctx, x + Math.sin(k * 2.1) * 2.5, y + 34 + u * 34, 2.5 + u * 4.5, `rgba(222,232,228,${(0.5 * (1 - u)).toFixed(3)})`); }
    ctx.globalAlpha = a;
  }
  const onLayer = (y0, s) => { const y = ((y0 + s) % TH + TH) % TH; return y > H + 60 ? y - TH : y; }; // 图层上的纵坐标 → 画面上的纵坐标（贴着地面走的东西用）
  // 各片空域的逐帧效果
  const FX = {
    fields(t, time, A) { // 列车：车头在前，一节节车厢顺着铁轨排下去；煤烟从烟囱拖到后面
      const s = BG.scroll, a = ctx.globalAlpha, P = H + 200, y0 = ((t.train.y0 + s * 0.74) % P + P) % P - 40, off = ((s % TH) + TH) % TH;
      for (let k = 5; k >= 0; k--) {
        const y = y0 + k * 19;
        if (y < -20 || y > H + 20) continue;
        const yl = ((y - off) % TH + TH) % TH, sp = k ? t.coaches[(k - 1) % t.coaches.length] : t.loco;
        ctx.save(); ctx.globalAlpha = a * A;
        ctx.translate(xAt(t.track, yl), y); ctx.rotate(Math.atan2(xAt(t.track, yl - 3) - xAt(t.track, yl + 3), 6));
        ctx.drawImage(sp.cv, -sp.w / 2, -sp.h / 2, sp.w, sp.h);
        ctx.restore();
      }
      for (let k = 0; k < 6; k++) { // 煤烟
        const u = k / 6, y = y0 - 7 + u * 52;
        if (y < -10 || y > H + 10) continue;
        ctx.globalAlpha = a * A * 0.5 * (1 - u);
        circ(ctx, xAt(t.track, ((y - off) % TH + TH) % TH) + Math.sin(time * 0.002 + k * 1.3) * 1.5 + u * 7, y, 2.4 + u * 4.6, '#8c847c');
      }
      ctx.globalAlpha = a;
    },
    harbor(t, time, A) { // 灯塔的光柱缓缓扫过航道
      const s = BG.scroll, a = ctx.globalAlpha;
      for (const [lx, ly] of t.lights) {
        const y = onLayer(ly, s);
        if (y < -20 || y > H + 20) continue;
        const ang = Math.PI / 2 + Math.sin(time * 0.0006 + ly) * 0.95, L = 320; // 朝下扫，左右各摆约 55°
        const g = ctx.createLinearGradient(lx, y, lx + Math.cos(ang) * L, y + Math.sin(ang) * L);
        g.addColorStop(0, 'rgba(255,240,200,0.26)'); g.addColorStop(1, 'rgba(255,240,200,0)');
        ctx.globalAlpha = a * A; ctx.fillStyle = g;
        ctx.beginPath(); ctx.moveTo(lx, y); ctx.lineTo(lx + Math.cos(ang - 0.06) * L, y + Math.sin(ang - 0.06) * L); ctx.lineTo(lx + Math.cos(ang + 0.06) * L, y + Math.sin(ang + 0.06) * L); ctx.closePath(); ctx.fill();
      }
      ctx.globalAlpha = a;
    },
    isles(t, time, A) { // 嵌在岛边的齿轮缓缓转；瀑布的水往下淌
      const s = BG.scroll, a = ctx.globalAlpha;
      ctx.globalAlpha = a * A;
      for (const g of t.gears) { const y = onLayer(g.y0, s); if (y < -30 || y > H + 30) continue; blit(g.s, g.x, y, time * 0.0005 * g.dir); }
      for (const f of t.falls) {
        const y0 = onLayer(f.y0, s);
        if (y0 < -20 || y0 > H + 20) continue;
        for (let k = 0; k < 4; k++) {
          const u = (time * 0.0011 + k / 4) % 1;
          ctx.globalAlpha = a * A * 0.6 * (1 - u);
          circ(ctx, f.x + Math.sin(time * 0.004 + k * 2) * 1.2, y0 + u * f.len, 1.1, '#eef6fc');
        }
      }
      ctx.globalAlpha = a;
    },
    furnaces(t, time, A) { // 驳船顺着运河开；烟囱口上方的烟被炉火映得一明一暗，火星往上飘
      const s = BG.scroll, a = ctx.globalAlpha, off = ((s % TH) + TH) % TH, P = H + 120;
      for (const b of t.barges) {
        const y = ((b.y0 + s * 0.8) % P + P) % P - 40;
        if (y < -30 || y > H + 30) continue;
        const yl = ((y - off) % TH + TH) % TH, x = xAt(t.canal, yl);
        ctx.globalAlpha = a * A;
        ctx.save(); ctx.translate(x, y); ctx.rotate(Math.atan2(xAt(t.canal, yl - 3) - xAt(t.canal, yl + 3), 6) * 0.5); ctx.drawImage(b.s.cv, -b.s.w / 2, -b.s.h / 2, b.s.w, b.s.h); ctx.restore();
      }
      for (const [fx, fy] of t.fires) {
        const y = onLayer(fy, s);
        if (y < -40 || y > H + 40) continue;
        glow(fx + 7, y - 12, 30 + Math.sin(time * 0.013 + fy) * 6, '#ff7a1a', 0.3 + 0.1 * Math.sin(time * 0.017 + fy * 0.3));
      }
      ctx.fillStyle = '#ffb060';
      for (let j = 0; j < 16; j++) { // 火星
        const u = ((time * 0.034 + j * 0.618) % 1 + 1) % 1;
        ctx.globalAlpha = a * A * 0.7 * Math.sin(u * Math.PI);
        ctx.beginPath(); ctx.arc((((j * 97) % 480) + Math.sin(time * 0.003 + j) * 6 + 480) % 480, 740 - u * 780, 0.9, 0, TAU); ctx.fill();
      }
      ctx.globalAlpha = a;
    },
    night(t, time, A) { // 冰晶一闪一闪地掠过
      const s = BG.scroll, a = ctx.globalAlpha;
      ctx.fillStyle = '#ffffff';
      for (let j = 0; j < 18; j++) {
        const k = 0.5 + 0.5 * Math.sin(time * 0.006 + j * 1.9);
        ctx.globalAlpha = a * A * 0.6 * k;
        ctx.beginPath(); ctx.arc((((j * 151) % 480) + Math.sin(time * 0.0012 + j) * 9 + 480) % 480, (((j * 211 + s * 1.6) % 760) + 760) % 760 - 20, 0.5 + k * 0.6, 0, TAU); ctx.fill();
      }
      ctx.globalAlpha = a;
    }
  };
  const VIOLET = [[0.3, 0.38, 1, '60,44,84', 0.5], [0, 0, 1, '164,146,170', 0.9], [-0.14, -0.2, 0.62, '220,204,222', 0.75]]; // 暮紫的天色里的云
  const SILVER = [[0.3, 0.38, 1, '36,52,92', 0.55], [0, 0, 1, '104,122,158', 0.92], [-0.14, -0.2, 0.62, '176,194,222', 0.8]]; // 月光下的银色云顶
  const SOOT = [[0.3, 0.38, 1, '28,22,20', 0.5], [0, 0, 1, '92,80,74', 0.82], [-0.14, -0.2, 0.6, '136,120,108', 0.5]]; // 煤烟
  const balloons = (t, list) => list.forEach(([x, y0], i) => t.movers.push({ s: balloon('balloon:' + t.seed + ':' + i, i % 2 ? ['#b23a2e', '#e6d2a8'] : ['#c9963f', '#8a2a22']), x, y0, v: 0.52, a: 0.95, sway: [12, 0.00014, i * 2.1] })); // 比地面慢 = 顺风飘着
  // 六片空域：paint 画地面图层；setup 摆比地面流得快 / 慢的东西（movers）；fx 逐帧画光柱 / 瀑布 / 炉火这类效果
  const THEMES = [
    { name: '暮色都城', paint: PAINT.dusk, setup(t, r) {
      isles(t, r() < 0.5 ? [[64, 300, 50], [402, 1010, 44]] : [[416, 260, 50], [62, 980, 44]]);
      clouds(t, r, 5, 26, 1.5, 1.9, CREAM);
      airships(t, [[118, 520], [366, 1190]]);
    } },
    { name: '原野铁道', paint: PAINT.fields, setup(t, r) {
      t.train = { y0: r() * 1400 }; t.loco = loco(); t.coaches = ['#5a2a24', '#2a4a44', '#6a5a2a', '#2a3a5a'].map((col, i) => coach('coach:' + t.seed + ':' + i, col));
      balloons(t, [[300, 420], [150, 1080]]);
      clouds(t, r, 2, 44, 1.4, 1.7, [[0, 0, 1, '214,196,160', 0.16]], 0.5, 1, 3); // 高空的薄云
    }, fx: FX.fields },
    { name: '雾港夜航', paint: PAINT.harbor, setup(t, r) {
      for (const [x, y0, v] of [[222, 300, 0.8], [262, 1040, 0.78]]) t.movers.push({ s: steamer('steamer:' + t.seed + ':' + y0), x, y0, v, a: 1, wake: true, smoke: 5 });
      clouds(t, r, 4, 34, 1.2, 1.5, [[0, 0, 1, '150,180,180', 0.15]], 0.6, 1, 5); // 雾
    }, fx: FX.harbor },
    { name: '齿轮浮岛', paint: PAINT.isles, setup(t, r) {
      for (const g of t.gears) g.s = isleGear(g.R);
      balloons(t, [[330, 180], [140, 900]]);
      airships(t, [[250, 560]]);
      clouds(t, r, 4, 26, 1.5, 1.9, VIOLET);
    }, fx: FX.isles },
    { name: '熔炉工群', paint: PAINT.furnaces, setup(t, r) { // 厂房烟囱的位置已由 paint 记在 t.fires 上（随图纸层走）
      t.barges = [260, 980].map((y0, i) => ({ y0, s: barge('barge:' + t.seed + ':' + i) }));
      clouds(t, r, 3, 34, 1.3, 1.6, SOOT, 0.7, 0.9, 6);
    }, fx: FX.furnaces },
    { name: '星夜云海', paint: PAINT.night, setup(t, r) {
      airships(t, [[150, 400], [340, 1100]]);
      clouds(t, r, 3, 30, 1.5, 1.8, SILVER);
      clouds(t, r, 3, 40, 2.1, 2.5, [[0, 0, 1, '190,204,232', 0.3]], 0.35, 1, 3); // 掠过的云丝
    }, fx: FX.night }
  ];
  function buildTheme(t) {
    const r = rng(t.seed);
    t.layers = { ground: makeLayer(W, TH, (c) => { c.lineJoin = 'round'; c.lineCap = 'round'; t.pal.paint(c, r, t); }) };
    t.movers = [];
    if (t.pal.setup) t.pal.setup(t, r);
  }
  function drawTheme(t, time, A) {
    scrollLayer(t.layers.ground, BG.scroll);
    const s = BG.scroll, a = ctx.globalAlpha;
    for (const m of t.movers) { // 云比地面流得快（离镜头近），飞艇 / 齿轮浮岛比地面慢（在向前飞 / 飘）
      const h = m.s.h, P = H + h + 80, y = ((m.y0 + s * m.v) % P + P) % P - h / 2 - 40, x = m.x + (m.sway ? Math.sin(time * m.sway[1] + m.sway[2]) * m.sway[0] : 0);
      ctx.globalAlpha = A * m.a;
      if (m.rot) { ctx.save(); ctx.translate(x, y); ctx.rotate(m.rot[0] * time + m.rot[1]); ctx.drawImage(m.s.cv, -m.s.w / 2, -m.s.h / 2, m.s.w, m.s.h); ctx.restore(); }
      else ctx.drawImage(m.s.cv, x - m.s.w / 2, y - m.s.h / 2, m.s.w, m.s.h);
      if (m.top) ctx.drawImage(m.top.cv, x - m.top.w / 2, y - m.top.h / 2, m.top.w, m.top.h);
      if (m.wake) wake(x, y, A * m.a);
      ctx.globalAlpha = a;
      if (m.smoke) for (let k = 0; k < m.smoke; k++) { // 烟囱的烟拖在后面
        const u = k / m.smoke;
        ctx.globalAlpha = a * A * m.a * 0.42 * (1 - u);
        circ(ctx, x + Math.sin(time * 0.002 + k * 1.3) * 1.2 + u * 4, y + 8 + u * 44, 2.2 + u * 4.6, '#2a2628');
      }
      ctx.globalAlpha = a;
    }
    if (t.pal.fx) t.pal.fx(t, time, A);
    ctx.globalAlpha = a;
  }
  BG.addStyle('steampunk', { cycle: true, vignette: false, themes: THEMES.map((pal, i) => ({ name: pal.name, pal, seed: 101 + i * 137, build: buildTheme, update() {}, draw: drawTheme })) });
  GFX.addStyle({
    id: 'steampunk', name: '蒸汽朋克', tag: '蒸汽',
    init, invalidate,
    player, option, bolt, eb, powerup, enemy, ENEMY_ART, BOSS_ART,
    flame, glow, bossCore, particle, grazeRing, playerFx,
    playerLights: [[-29.5, -1.8], [29.5, -1.8]], // 主翼两端的翼灯（螺旋桨飞机没有喷口：排气的烟由 playerFx 画，playerJets 用不上）
    hoverCore: false, optionRing: false, // 悬浮炮的炉火窥孔由本包的 fx 画；僚机是一枚黄铜浮筒，不画陀螺环
    iconScale: 0.38, iconStep: 27 // HUD 命数小飞机：双翼机的翼展宽，缩得比别的画风小一点
  });
})();
