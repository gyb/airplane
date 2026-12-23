/*
 * 画风包 —— Q 版卡通（styles/cartoon.js）
 * 明快的卡通（玩具飞机 / Parodius 那一路）：白昼碧海等六片明亮的空域，圆滚滚的机体、深色粗描边、平涂上色（赛璐璐），
 * 敌机一律带"凶眼"，Boss 是鲨鱼嘴轰炸机 / 独眼刺鲀 / 蝠鲼。造型取自画风探索的示意稿（docs/style-exploration，分支
 * feature/style-exploration 上的 cartoon.js）。
 *
 * 画风包只用 GFX / BG 的对外接口，不读游戏状态；须在 gfx.js、backgrounds.js 之后、game.js 之前加载。
 * 这里用到的项：player / option / bolt / eb / powerup / enemy 各精灵 · ENEMY_ART（喷口 + fx）/ BOSS_ART ·
 * flame / glow / bossCore / particle / grazeRing 画法 · playerJets / playerLights · hoverCore / optionRing 关 · iconScale / iconStep ·
 * 背景（经 BG.addStyle）：六片空域各是一张不透明的循环图层 + 几朵飘过的云（云影 / 雪 / 雾）。
 * 随机数全部用自带种子的伪随机数，不占用游戏逻辑的随机流。
 * 描边的做法：先用描边色把所有部件"加粗一圈"画一遍，再逐个上色——得到没有内描边的外轮廓（见 draw）。
 * 开销：逐帧只贴预渲染的精灵（机体 / 喷焰 / 螺旋桨 / 云）与缓存的柔光，描边只留给粒子这类会变形的小件。
 */
(() => {
  'use strict';
  const { spr, blit, tint, clamp, dot, makeLayer, scrollLayer } = GFX;
  const K = 'cartoon.'; // 精灵键前缀
  const TAU = Math.PI * 2;
  const INK = '#243052'; // 描边色
  // 色板：主角机红机身 + 奶油色机翼 + 天蓝座舱；敌机紫灰一系；喷焰橙黄
  const RED = '#ef4a4a', RED_D = '#c62f3f', CREAM = '#fff3d6', CREAM_D = '#e3cc9c', CAN = '#5ac8ff', CAN_D = '#2d8fd8', YEL = '#ffd84a', ORG = '#ff9a2a';
  const EP = '#5d528f', EP_D = '#403768', EG = '#9a92c4', ERED = '#ff4b5c', MOUTH = '#3a2a5a';
  let ctx, W, H, POWERUP_TYPES; // 由 game.js 启动时经 GFX.init() 注入
  function init(deps) { ({ ctx, W, H, POWERUP_TYPES } = deps); }

  // 固定种子的伪随机数（mulberry32）：只用来摆背景里的浪花、岛屿、云
  function rng(seed) {
    let s = (seed >>> 0) || 1;
    return () => {
      s = (s + 0x6D2B79F5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  let zseed = 61;
  const zrand = () => (zseed = zseed * 16807 % 2147483647) / 2147483647; // 刺鲀阶段 3 的电弧用（不碰游戏随机流）

  // ---- 卡通形体的小工具 ----
  // 一个部件 = (画法, 颜色, 不描边)。draw() 先用描边色把要描边的部件"加粗一圈"画一遍——得到整只机体的外轮廓，部件之间没有内描边；
  // 再按顺序上色。G(...) 是子组：等外层画完后连同自己的描边一起画（座舱、眼睛这种要单独勾线的部分用）
  const P = (fn, col, noink) => ({ fn, col, noink }), G = (list) => ({ group: list });
  let FLASH = false; // 生成"受击白闪版"精灵期间为 true：填充一律变白，墨线不动（见 flashOf）
  function draw(c, list, out, ink = INK) {
    for (const p of list) if (!p.noink && !p.group) p.fn(c, out, ink);
    for (const p of list) { if (p.group) draw(c, p.group, out, ink); else p.fn(c, 0, FLASH && p.col !== INK ? '#ffffff' : p.col); }
  }
  const path = (c, pts) => { c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]))); c.closePath(); };
  // 过点的平滑闭合曲线（Catmull-Rom 转贝塞尔）：画圆滚滚的有机形体
  function smooth(c, pts) {
    const n = pts.length, g = (a, b) => pts[((a % n) + n) % n][b];
    c.beginPath(); c.moveTo(pts[0][0], pts[0][1]);
    for (let i = 0; i < n; i++) {
      c.bezierCurveTo(g(i, 0) + (g(i + 1, 0) - g(i - 1, 0)) / 6, g(i, 1) + (g(i + 1, 1) - g(i - 1, 1)) / 6,
        g(i + 1, 0) - (g(i + 2, 0) - g(i, 0)) / 6, g(i + 1, 1) - (g(i + 2, 1) - g(i, 1)) / 6, g(i + 1, 0), g(i + 1, 1));
    }
    c.closePath();
  }
  const mir = (pts) => pts.concat(pts.slice().reverse().map(([x, y]) => [-x, y])); // 一侧的关键点 → 左右对称的闭合轮廓
  const poly = (pts, soft) => (c, g, col) => {
    if (soft) smooth(c, pts); else path(c, pts);
    c.fillStyle = col; c.fill();
    if (g) { c.strokeStyle = col; c.lineWidth = g * 2; c.stroke(); }
  };
  const oval = (x, y, rx, ry, rot = 0) => (c, g, col) => { c.beginPath(); c.ellipse(x, y, rx + g, ry + g, rot, 0, TAU); c.fillStyle = col; c.fill(); };
  const circ = (x, y, r) => (c, g, col) => { c.beginPath(); c.arc(x, y, r + g, 0, TAU); c.fillStyle = col; c.fill(); };
  const cap = (pts, r) => (c, g, col) => { path(c, pts); c.strokeStyle = col; c.lineWidth = (r + g) * 2; c.stroke(); };
  // 渐细的胶囊形：脊柱上每个点带自己的半径（机身、机翼这种一头粗一头细的圆头形状）
  const tcap = (sp) => (c, g, col) => {
    const L = [], R = [];
    sp.forEach((p, i) => {
      const a = sp[Math.max(0, i - 1)], b = sp[Math.min(sp.length - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1, r = p[2] + g;
      L.push([p[0] - dy / d * r, p[1] + dx / d * r]);
      R.push([p[0] + dy / d * r, p[1] - dx / d * r]);
    });
    path(c, L.concat(R.reverse()));
    c.fillStyle = col; c.fill();
    for (const p of sp) { c.beginPath(); c.arc(p[0], p[1], p[2] + g, 0, TAU); c.fill(); }
  };
  const star = (cx, cy, r) => Array.from({ length: 10 }, (_, i) => {
    const a = -Math.PI / 2 + i * Math.PI / 5, k = i % 2 ? 0.46 : 1;
    return [cx + Math.cos(a) * r * k, cy + Math.sin(a) * r * k];
  });
  // 一对凶眼：白眼球 + 朝玩家（下方）的瞳孔 + 向中间压的眉毛
  const angry = (cx, cy, gap, r) => G([
    P(oval(cx - gap, cy, r, r * 1.12), '#ffffff'), P(oval(cx + gap, cy, r, r * 1.12), '#ffffff'),
    P(oval(cx - gap, cy + r * 0.38, r * 0.52, r * 0.6), INK, true), P(oval(cx + gap, cy + r * 0.38, r * 0.52, r * 0.6), INK, true),
    P(cap([[cx - gap - r * 1.1, cy - r * 1.25], [cx - gap + r * 0.5, cy - r * 0.72]], 1.3), INK, true),
    P(cap([[cx + gap + r * 1.1, cy - r * 1.25], [cx + gap - r * 0.5, cy - r * 0.72]], 1.3), INK, true)
  ]);
  // 精灵：painter 在以中心为原点的坐标系里作画（线端 / 线连接一律圆头）
  const PAINTERS = {}; // key → painter（生成受击白闪版时再画一遍）
  function sprite(key, w, h, pad, painter) {
    PAINTERS[key] = painter;
    return spr(K + key, w, h, pad, (c) => { c.lineJoin = 'round'; c.lineCap = 'round'; painter(c); });
  }
  // 受击白闪版：只把填充闪白、墨线保留——Boss 在持续火力下大半时间都在闪，整只变白会一直发虚、丢掉卡通的墨线（按需生成，挂在精灵上）
  function flashOf(s, key) {
    if (!s.flash) {
      const cv = document.createElement('canvas');
      cv.width = s.cv.width; cv.height = s.cv.height;
      const c = cv.getContext('2d'), k = GFX.dpr; // 与 sprite() 同一套变换（精灵是按当前显示精度画的，两版才对得上）
      c.scale(k, k); c.translate(s.w / 2, s.h / 2); c.lineJoin = 'round'; c.lineCap = 'round';
      FLASH = true; try { PAINTERS[key](c); } finally { FLASH = false; }
      s.flash = cv;
    }
    return s.flash;
  }

  // ---- 逐帧画法 ----
  // 柔光：白心 → 基色 → 透明的径向渐变，按颜色缓存后缩放着画。明亮的底色上加色混合只会发白，所以用普通混合
  const GLOWS = {};
  function glow(x, y, r, hex, alpha = 1) {
    if (!(r > 0)) return; // 半径不是正数（如调用方给了 NaN）就不画，不让一次坏参数中断整帧
    let cv = GLOWS[hex];
    if (!cv) {
      cv = GLOWS[hex] = document.createElement('canvas');
      cv.width = cv.height = 64;
      const c = cv.getContext('2d'), g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
      g.addColorStop(0, tint(hex, 0.55, 0.9)); g.addColorStop(0.45, tint(hex, 0.1, 0.5)); g.addColorStop(1, tint(hex, 0, 0));
      c.fillStyle = g; c.fillRect(0, 0, 64, 64);
    }
    const a = ctx.globalAlpha;
    ctx.globalAlpha = a * alpha;
    ctx.drawImage(cv, x - r, y - r, r * 2, r * 2);
    ctx.globalAlpha = a;
  }
  function invalidate() { for (const k of Object.keys(GLOWS)) delete GLOWS[k]; }
  // 喷焰：墨边的橙色焰 + 黄芯，一律橙黄（game.js 传进来的是各机在精致画风下的颜色，这里不用）。
  // 焰体预渲染成"单位长度"的精灵（按焰宽缓存），每帧只贴图并按实际长度纵向缩放
  const FL = 12; // 单位长度（逻辑像素）
  function flame(x, y, len, wid, hex, dir = 1, alpha = 1) {
    if (!(len > 0)) return;
    const w = wid * 1.3;
    const s = sprite('flame:' + w, w + 8, FL, 4, (c) => {
      const tear = (k, col) => {
        c.beginPath(); c.moveTo(-w / 2 * k, 0);
        c.bezierCurveTo(-w * 0.68 * k, FL * 0.4, -w * 0.3 * k, FL * 0.86, 0, FL * (1 - (1 - k) * 0.14));
        c.bezierCurveTo(w * 0.3 * k, FL * 0.86, w * 0.68 * k, FL * 0.4, w / 2 * k, 0);
        c.closePath(); c.fillStyle = col; c.fill();
      };
      tear(1, ORG); c.strokeStyle = INK; c.lineWidth = 2; c.stroke();
      tear(0.54, '#ffe45c');
    });
    const a = ctx.globalAlpha;
    ctx.globalAlpha = a * alpha;
    ctx.save();
    ctx.translate(x, y); ctx.scale(1, dir * len / FL); // 焰体从喷口 (0,0) 向 +y 伸出去
    ctx.drawImage(s.cv, -s.w / 2, -s.h / 2, s.w, s.h);
    ctx.restore();
    ctx.globalAlpha = a;
  }
  // Boss 核心弱点：阶段配色（琥珀 → 橙 → 红）与脉冲节奏和精致画风一致（这是玩法提示），画成墨边的圆珠 + 白高光
  function bossCore(x, y, r, phase, t) {
    if (!(r > 0)) return;
    const col = phase === 3 ? '#ff3b3b' : phase === 2 ? '#ff7a3b' : '#ffb13b';
    const k = r * (1 + Math.sin(t * 0.12) * 0.15);
    glow(x, y, r * 2.6, col, 0.55);
    ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(x, y, k + 2, 0, TAU); ctx.fill();
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, k, 0, TAU); ctx.fill();
    ctx.fillStyle = tint(col, 0.5); ctx.beginPath(); ctx.arc(x, y, k * 0.5, 0, TAU); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(x - k * 0.3, y - k * 0.34, k * 0.2, 0, TAU); ctx.fill();
  }
  // 粒子：火点 = 墨边实心圆，冲击波 = 墨线夹一道亮环，烟团 = 墨边的圆团，碎片 = 墨边小三角。
  // 闪光 / 光尘 / 火花返回 false：它们的默认画法只调柔光或画短线，在这里已经合用
  function particle(p, a) {
    const k = p.kind;
    if (k === 'flash' || k === 'mote' || k === 'spark') return false;
    const ga = ctx.globalAlpha;
    ctx.lineJoin = 'round';
    if (k === 'ring') { // 冲击波：由 r0 扩散到 size，越扩越细越淡
      ctx.globalAlpha = ga * a * 0.85;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r0 + (p.size - p.r0) * (1 - p.life), 0, TAU);
      ctx.strokeStyle = INK; ctx.lineWidth = 3.9 + p.life * 3; ctx.stroke();
      ctx.strokeStyle = p.color; ctx.lineWidth = 1.5 + p.life * 3; ctx.stroke();
    } else if (k === 'smoke') { // 烟团：渐大渐淡
      const r = p.size * (2 - p.life) * 1.7;
      ctx.globalAlpha = ga * a * 0.85;
      ctx.drawImage(puff(p.color).cv, p.x - r, p.y - r, r * 2, r * 2);
    } else if (k === 'shard') { // 碎片：自转的小三边形
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.globalAlpha = ga * a;
      ctx.beginPath(); ctx.moveTo(p.size + 1, 0); ctx.lineTo(-p.size * 0.7 - 0.5, p.size * 0.55 + 0.6); ctx.lineTo(-p.size * 0.4, -p.size * 0.6 - 0.6); ctx.closePath();
      ctx.fillStyle = INK; ctx.fill();
      ctx.beginPath(); ctx.moveTo(p.size, 0); ctx.lineTo(-p.size * 0.7, p.size * 0.55); ctx.lineTo(-p.size * 0.4, -p.size * 0.6); ctx.closePath();
      ctx.fillStyle = p.color; ctx.fill();
      ctx.restore();
    } else { // 火点：随生命收缩
      const r = p.size * (0.4 + 0.6 * p.life) * 1.15;
      ctx.globalAlpha = ga * a; ctx.fillStyle = INK;
      ctx.beginPath(); ctx.arc(p.x, p.y, r + 0.9, 0, TAU); ctx.fill();
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = ga;
    return true;
  }
  // 烟团精灵：几个圆叠成一团，外圈细墨边（浅色——深灰的一团在明亮的画面上像块污渍；按颜色缓存）
  function puff(hex) {
    return sprite('puff:' + hex, 34, 34, 4, (c) => {
      draw(c, [...[[-9, 3, 8], [0, -3, 10], [9, 4, 7.5], [0, 7, 8]].map(([x, y, r]) => P(circ(x, y, r), tint(hex, 0.4))), P(oval(-3, -6, 6, 4), tint(hex, 0.68), true)], 1.3);
    });
  }
  // 擦弹圈闪光：沿擦弹圈的一道墨边白环，向外荡开时淡去
  function grazeRing(x, y, r, f) {
    const a = ctx.globalAlpha;
    ctx.globalAlpha = a * f * 0.9;
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU);
    ctx.strokeStyle = INK; ctx.lineWidth = 4; ctx.stroke();
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2; ctx.stroke();
    ctx.globalAlpha = a;
  }

  // ---- 玩家机（机头朝上）：红机身 + 奶油色机翼 + 天蓝座舱，翼上白星。配色跟着涂装走（双人版 P2 即银白机：白机身 + 浅蓝机翼）----
  const PLAYER_PAL = {
    blue: { body: RED, bodyD: RED_D, wing: CREAM, wingD: CREAM_D, glass: CAN, glassD: CAN_D, band: YEL, star: '#ffffff' },
    silver: { body: '#f4f8fd', bodyD: '#b9c7da', wing: '#8cc6f6', wingD: '#5f9fd8', glass: '#7fe8d0', glassD: '#3fb8a8', band: '#5ac8ff', star: '#ffffff' }
  };
  function player(skin) {
    const p = PLAYER_PAL[skin.key] || PLAYER_PAL.blue;
    return sprite('player:' + skin.key, 50, 54, 6, (c) => {
      c.scale(0.68, 0.78); // 示意稿的机体按命中框（42×50）收一收
      draw(c, [
        P(tcap([[-5, 1, 8.5], [-28, 15, 4.6]]), p.wing), P(tcap([[5, 1, 8.5], [28, 15, 4.6]]), p.wing),           // 主翼
        P(tcap([[-10, 10, 3.4], [-27, 17.6, 1.8]]), p.wingD, true), P(tcap([[10, 10, 3.4], [27, 17.6, 1.8]]), p.wingD, true), // 翼下阴影
        P(tcap([[-3, 20, 4.2], [-16, 26.5, 3]]), p.wing), P(tcap([[3, 20, 4.2], [16, 26.5, 3]]), p.wing),           // 尾翼
        P(tcap([[0, -28, 2.2], [0, -20, 6.2], [0, -6, 9.6], [0, 10, 9.6], [0, 24, 7]]), p.body),                     // 机身
        P(tcap([[2.8, -16, 4.2], [3.8, 6, 5.6], [3.2, 22, 4.6]]), p.bodyD, true),                                   // 背光面
        P(tcap([[-4.4, -18, 1.4], [-5.8, -4, 1.7]]), 'rgba(255,255,255,0.65)', true),                                // 高光
        P(tcap([[-8, 14, 2], [8, 14, 2]]), p.band, true),                                                           // 识别带
        G([P(poly(star(-17.5, 11.5, 6)), p.star)]), G([P(poly(star(17.5, 11.5, 6)), p.star)]),                       // 翼上白星
        G([P(oval(0, -10, 6.2, 8.6), p.glass), P(oval(0.6, -7.6, 5.4, 5.6), p.glassD, true), P(oval(-2.2, -14, 2.5, 1.9, -0.5), '#ffffff', true)]), // 座舱
        G([P(tcap([[0, 25.5, 4.4]]), '#8a93a8'), P(tcap([[0, 26.3, 2.5]]), '#3f4a66', true)])                        // 喷口
      ], 3);
    });
  }
  // 僚机：天蓝的小圆球
  const option = () => sprite('option', 17, 17, 4, (c) => {
    c.scale(0.82, 0.82);
    draw(c, [P(circ(0, 0, 7), CAN), P(circ(0.8, 1.6, 5.2), CAN_D, true), P(circ(-2.2, -2.6, 2.2), '#ffffff', true)], 2.6);
  });
  // 玩家弹：墨边的胶囊——主弹金黄（P2 银白机的是银白）、僚机小弹白色（浅蓝的弹在碧海上认不出）
  const BOLT_COL = { '#ffe066': [YEL, '#efa02a'], '#7fd0ff': ['#ffffff', CAN], '#cfe2ff': ['#f4f8ff', '#8fb4e6'] };
  function bolt(w, h, hex) {
    const [col, shade] = BOLT_COL[hex] || [hex, tint(hex, -0.25)];
    const r = w / 2 + 0.6;
    return sprite('bolt' + w + 'x' + h + col, w, h, 6, (c) => {
      draw(c, [
        P(tcap([[0, -h / 2 + r, r], [0, h / 2 - r, r]]), col),
        P(tcap([[w * 0.2, -h / 2 + r + 0.6, r * 0.36], [w * 0.2, h / 2 - r - 0.4, r * 0.36]]), shade, true),
        P(tcap([[-w * 0.18, -h / 2 + r + 0.4, r * 0.26], [-w * 0.18, h / 2 - r - 0.4, r * 0.26]]), '#ffffff', true)
      ], 2);
    });
  }
  // 敌弹：一圈很淡的白晕 + 墨边红珠 + 白高光——白晕让它在深色的 Boss 机身前也跳得出来
  const eb = () => sprite('eb', 20, 20, 6, (c) => {
    const g = c.createRadialGradient(0, 0, 3, 0, 0, 10);
    g.addColorStop(0, 'rgba(255,255,255,0.5)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g; c.fillRect(-16, -16, 32, 32);
    draw(c, [P(circ(0, 0, 4.6), ERED), P(oval(0.6, 2.4, 3.6, 2.4), '#d92f45', true), P(oval(-1.6, -1.7, 1.7, 1.3, -0.6), '#ffffff', true)], 2);
  });
  // 道具：带投影的圆徽章，字母白字墨边；配色取道具类型自己的（P 黄 / S 青 / B 橙）
  function powerup(type) {
    const d = POWERUP_TYPES[type];
    return sprite('powerup:' + d.label, 32, 32, 2, (c) => {
      c.fillStyle = 'rgba(20,30,60,0.24)';
      c.beginPath(); c.ellipse(0, 3, 14.6, 14.2, 0, 0, TAU); c.fill();
      draw(c, [P(circ(0, 0, 13.4), d.color), P(oval(-3.6, -4, 7.6, 6, -0.5), d.inner, true)], 2.6);
      c.font = '800 17px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.lineWidth = 3.6; c.strokeStyle = INK; c.strokeText(d.label, 0, 1.5);
      c.fillStyle = '#ffffff'; c.fillText(d.label, 0, 1.5);
    });
  }

  // ---- 敌机（机头朝下）：紫灰色系，一律带凶眼。示意稿的形体按各自的命中框缩放 ----
  const ENEMY_SPR = {
    scout: () => sprite('enemy:scout', 37, 34, 6, (c) => { // 圆三角翼
      c.scale(0.8, 0.8);
      draw(c, [P(poly(mir([[0, 20], [8, 11], [20, 4], [13, -8], [4, -15], [0, -16]]), true), EG), P(poly(mir([[0, 20], [5, 12], [0, 7]]), true), ERED, true), P(oval(0, -2, 8, 7.4), EP), angry(0, -2, 4.2, 2.5)], 3);
    }),
    fighter: () => sprite('enemy:fighter', 48, 42, 6, (c) => { // 蝙蝠翼
      c.scale(0.75, 0.92);
      draw(c, [
        P(poly(mir([[0, 19], [7, 10], [24, 7], [28, -2], [10, -9], [5, -18], [0, -18]]), true), EP), P(poly(mir([[0, 19], [4, 12], [0, 8]]), true), ERED, true),
        P(tcap([[-6, -3, 1.6], [-21, 1, 1.6]]), EG, true), P(tcap([[6, -3, 1.6], [21, 1, 1.6]]), EG, true), // 翼面亮条
        P(oval(0, -4, 7.4, 8.6), EP_D), angry(0, -3, 4.8, 3)
      ], 3);
    }),
    heavy: () => sprite('enemy:heavy', 64, 58, 6, (c) => {
      c.scale(0.68, 0.78);
      draw(c, [
        P(tcap([[-7, -4, 11], [-36, 9, 6.5]]), EP), P(tcap([[7, -4, 11], [36, 9, 6.5]]), EP),                   // 宽机翼
        P(tcap([[-21, -6, 4.6], [-21, -15, 4.6]]), EG), P(tcap([[21, -6, 4.6], [21, -15, 4.6]]), EG),           // 翼上发动机
        P(poly(mir([[0, 33], [10, 26], [14.5, 8], [13, -20], [7, -31], [0, -33]]), true), EP),                  // 粗机身
        P(poly(mir([[0, 33], [5, 27], [0, 21]]), true), ERED, true),                                           // 红机头
        P(tcap([[-11, 0, 2], [11, 0, 2]]), YEL, true), P(tcap([[-12, -7, 1.4], [12, -7, 1.4]]), YEL, true),     // 识别条
        angry(0, 16, 5.6, 3.8),
        G([P(oval(0, -16, 8, 9), EP_D), P(oval(0, -13, 6.4, 6.4), MOUTH, true)])                                // 背部炮塔
      ], 3);
    }),
    turret: () => sprite('enemy:turret', 56, 56, 0, (c) => { // 碟身 + 四片鳍：game.js 让整只悬浮炮缓慢自转，所以这一层只能是旋转对称的圆 + 鳍
      c.scale(0.66, 0.66);
      const list = [P(circ(0, 0, 25), EG)];
      for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; list.push(P(cap([[Math.cos(a) * 24, Math.sin(a) * 24], [Math.cos(a) * 32, Math.sin(a) * 32]], 3.2), EP_D)); }
      draw(c, list, 3);
    }),
    diver: () => sprite('enemy:diver', 30, 38, 5, (c) => { // 黄色小火箭，机头随行进方向旋转
      c.scale(0.8, 0.8);
      draw(c, [
        P(poly(mir([[9, -4], [15, -8], [15, -14], [9, -12]])), '#e6b02e'),                                      // 尾翼
        P(poly(mir([[0, 21], [8, 12], [9.5, -5], [6, -15], [0, -19]]), true), YEL),                            // 弹体
        P(poly(mir([[0, 21], [4.5, 14], [0, 9]]), true), ERED, true),                                          // 红头
        P(poly([[-8.6, -6], [8.6, -6], [6.6, -10.5], [-6.6, -10.5]]), INK, true)                               // 警示黑带
      ], 3);
    })
  };
  const enemy = (type) => ENEMY_SPR[type]();
  // 逐帧的小部件（在敌机自己的坐标系里、机身之上）。悬浮炮的眼珠与明暗在这一层：game.js 转过多少就转回去，眼珠保持端正
  function turretFx(e, time) {
    ctx.rotate(-(e.t || 0) * 0.012);
    blit(sprite('turretEye', 40, 40, 4, (c) => {
      c.scale(0.66, 0.66);
      draw(c, [P(oval(0.8, 2.6, 20, 17), '#6f68a3', true), P(oval(0, 0, 14.5, 13.5), EP),
        G([P(oval(0, 0, 9, 9), '#ffffff'), P(oval(0, 1.2, 5.2, 5.2), ERED, true), P(oval(0, 1.8, 2.4, 2.8), INK, true), P(oval(-2.6, -2.8, 2.2, 1.6, -0.6), '#ffffff', true)])], 3);
    }), 0, 0);
    if (!e.leaving && e.nextFire !== undefined && time > e.nextFire - 350) { // 充能警示：game.js 在外圈画一道细红线，底下垫一道宽的浅色环
      const p = clamp((time - (e.nextFire - 350)) / 350, 0, 1);
      ctx.globalAlpha = 0.85 - p * 0.45; ctx.strokeStyle = '#ffe9ec'; ctx.lineWidth = 5.5;
      ctx.beginPath(); ctx.arc(0, 0, e.w * 0.55 + (1 - p) * 14, 0, TAU); ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }
  function diverFx(e, time) { if (Math.floor(time / 130) % 2) glow(0, 14, 8, ERED, 0.8); } // 机头警示灯频闪
  const ENEMY_ART = { // jets：喷口 [x, y, 焰宽]（逻辑坐标，画在机身上层之下）
    scout: { jets: [[0, -11, 4]] },
    fighter: { jets: [[0, -15, 4.5]] },
    heavy: { jets: [[-14.3, -14, 5], [14.3, -14, 5]] },
    diver: { jets: [[0, -14, 4]], fx: diverFx },
    turret: { jets: [], fx: turretFx }
  };

  // ---- Boss ----
  // 旗舰：鲨鱼嘴轰炸机（机头朝下）——一对大凶眼 + 两排白牙 + 四台螺旋桨。示意稿的形体缩到命中框 160×110
  const FX = 0.72, FY = 0.66, FY0 = -5, fx = (x, y) => [x * FX, y * FY + FY0];
  const teeth = [];
  for (let i = 0; i < 6; i++) {
    const x0 = -24 + i * 8;
    teeth.push(P(poly([[x0, 30.5], [x0 + 8, 30.5], [x0 + 4, 36.8]]), '#ffffff', true));
    teeth.push(P(poly([[x0 + 8, 44.5], [x0, 44.5], [x0 + 4, 38]]), '#ffffff', true));
  }
  const flagship = () => sprite('flagship', 170, 120, 10, (c) => {
    c.scale(FX, FY); c.translate(0, FY0 / FY);
    draw(c, [
      P(tcap([[-14, -16, 24], [-100, 14, 12]]), EP), P(tcap([[14, -16, 24], [100, 14, 12]]), EP),                 // 大翼
      P(tcap([[-22, -2, 8], [-94, 20, 4.5]]), EP_D, true), P(tcap([[22, -2, 8], [94, 20, 4.5]]), EP_D, true),     // 翼下阴影
      P(tcap([[-8, -46, 5.5], [-27, -64, 3.6]]), EP_D), P(tcap([[8, -46, 5.5], [27, -64, 3.6]]), EP_D),           // 双垂尾
      P(tcap([[-48, -14, 7.5], [-48, 12, 7.5]]), EP_D), P(tcap([[48, -14, 7.5], [48, 12, 7.5]]), EP_D),           // 内侧发动机
      P(tcap([[-84, -6, 7], [-84, 18, 7]]), EP_D), P(tcap([[84, -6, 7], [84, 18, 7]]), EP_D),                      // 外侧发动机
      P(tcap([[0, -58, 13], [0, -36, 27], [0, -4, 34], [0, 32, 37], [0, 64, 27]]), EP),                           // 粗机身
      P(tcap([[19, -32, 12], [21, 20, 13]]), EP_D, true),                                                         // 右侧背光面
      P(tcap([[-17, -36, 6], [-25, -8, 5]]), 'rgba(255,255,255,0.16)', true),                                     // 左上高光
      angry(0, 0, 18, 9.5),                                                                                       // 大凶眼
      G([P(poly([[-26, 29], [0, 19], [26, 29], [23, 46], [0, 57], [-23, 46]], true), '#d93a4a'),                  // 鲨鱼嘴：红嘴唇
        P(poly([[-21.5, 31.5], [0, 23], [21.5, 31.5], [19, 44], [0, 52.5], [-19, 44]], true), MOUTH, true), ...teeth]), // 口腔 + 牙
      G([P(circ(-66, 8, 8.5), EG), P(cap([[-66, 8], [-66, 21]], 2.2), EP_D)]),                                    // 翼上炮塔
      G([P(circ(66, 8, 8.5), EG), P(cap([[66, 8], [66, 21]], 2.2), EP_D)])
    ], 4);
  });
  const PROPS = [-84, -48, 48, 84].map((x) => fx(x, 22)); // 四台螺旋桨的位置
  const propDisc = () => sprite('propDisc', 26, 26, 2, (c) => { // 桨盘：半透明白盘 + 细圈
    c.fillStyle = 'rgba(255,255,255,0.55)'; c.beginPath(); c.arc(0, 0, 11, 0, TAU); c.fill();
    c.strokeStyle = 'rgba(36,48,82,0.5)'; c.lineWidth = 1.6; c.stroke();
  });
  const propBlade = () => sprite('propBlade', 26, 26, 2, (c) => { // 三片桨叶 + 黄色桨毂
    c.strokeStyle = INK; c.lineWidth = 2.2; c.beginPath();
    for (let i = 0; i < 3; i++) { const a = i * TAU / 3; c.moveTo(0, 0); c.lineTo(Math.cos(a) * 10, Math.sin(a) * 10); }
    c.stroke(); dot(c, 0, 0, 2.8, YEL);
  });
  const FLAG_EDGE = [[22, 11], [40, 15], [58, 19], [76, 22.5], [94, 26.5]].map(([x, y]) => fx(x, y)); // 主翼前缘舷灯采样点
  // 刺鲀（环堡）：外圈八根带红尖的长刺顺转 · 轮缘八枚圆钉逆转 · 圆身 + 独眼（核心就是它的眼珠）+ 露齿的嘴
  const spikes = (list, r0, r1, w0, w1, col) => {
    for (let i = 0; i < 8; i++) { const a = i * TAU / 8; list.push(P(tcap([[Math.cos(a) * r0, Math.sin(a) * r0, w0], [Math.cos(a) * r1, Math.sin(a) * r1, w1]]), col)); }
  };
  const ringSprite = (part) => {
    if (part === 'outer') return sprite('ring:outer', 150, 150, 4, (c) => {
      const list = []; spikes(list, 36, 56, 9, 5.5, EP);
      draw(c, list, 3);
      for (let i = 0; i < 8; i++) { const a = i * TAU / 8; dot(c, Math.cos(a) * 56.5, Math.sin(a) * 56.5, 3.4, ERED); } // 炮刺的红尖
    });
    if (part === 'studs') return sprite('ring:studs', 150, 150, 4, (c) => {
      for (let i = 0; i < 8; i++) { const a = i * TAU / 8; dot(c, Math.cos(a) * 39, Math.sin(a) * 39, 4.4, i % 2 ? '#857ab8' : '#6f64a6'); }
    });
    return sprite('ring:hub', 150, 150, 4, (c) => {
      draw(c, [
        P(circ(0, 0, 42), EP), P(oval(-11, -14, 24, 17), 'rgba(255,255,255,0.1)', true),                           // 圆身 + 左上高光
        P(circ(-31, 12, 2.8), EP_D, true), P(circ(31, 12, 2.8), EP_D, true), P(circ(-24, -27, 2.4), EP_D, true), P(circ(24, -27, 2.4), EP_D, true), // 身上的斑点
        G([P(circ(0, -1, 20), '#ffffff')]),                                                                       // 眼白（眼珠 = 核心，逐帧画）
        G([P(cap([[-25, -25], [-5, -14]], 3), INK, true), P(cap([[25, -25], [5, -14]], 3), INK, true)]),          // 压下来的眉毛
        G([P(poly([[-12, 24], [0, 20], [12, 24], [10, 30], [0, 33.5], [-10, 30]], true), MOUTH),                   // 露齿的嘴
          P(poly([[-9, 24.2], [-5.5, 28], [-2, 23.4]]), '#ffffff', true), P(poly([[2, 23.4], [5.5, 28], [9, 24.2]]), '#ffffff', true)])
      ], 3);
    });
  };
  // 蝠鲼（掠袭者）：紫色的宽三角身子，前缘一道浅色带，一对凶眼 + 露齿的嘴，尾部两台喷口（机头朝下，冲刺时横着滑）
  const ramer = () => sprite('ramer', 156, 76, 8, (c) => {
    draw(c, [
      P(poly(mir([[0, 34], [14, 29], [30, 22], [48, 11], [62, -1], [74, -16], [68, -23], [50, -24], [30, -27], [14, -30], [0, -31]]), true), EP),
      P(poly(mir([[0, 34], [14, 29], [30, 22], [48, 11], [60, 0], [52, 3], [30, 13], [14, 19], [0, 22]]), true), EG, true),        // 前缘浅色带
      P(poly(mir([[0, -31], [14, -30], [30, -27], [50, -24], [68, -23], [74, -16], [60, -12], [30, -15], [14, -18], [0, -20]]), true), EP_D, true), // 后缘背光
      P(oval(-34, -6, 7, 4, 0.3), EG, true), P(oval(36, -7, 6, 3.6, -0.3), EG, true), P(oval(-16, -6, 3.5, 2.4), EG, true), P(oval(17, -7, 3.2, 2.2), EG, true), // 背上斑点
      angry(0, 6, 17, 6.5),
      G([P(poly([[-21, 19], [0, 25], [21, 19], [17, 25], [0, 31], [-17, 25]], true), MOUTH),                                     // 嘴
        P(poly([[-15, 20.5], [-11, 25], [-7, 21.3]]), '#ffffff', true), P(poly([[-4, 22.2], [0, 26.6], [4, 22.2]]), '#ffffff', true), P(poly([[7, 21.3], [11, 25], [15, 20.5]]), '#ffffff', true)]),
      G([P(circ(-12, -29, 3.6), '#8a93a8'), P(circ(-12, -29, 2), '#3f4a66', true)]), G([P(circ(12, -29, 3.6), '#8a93a8'), P(circ(12, -29, 2), '#3f4a66', true)]) // 尾喷口
    ], 3);
  });
  // 各型号的逐帧绘制；hurt 为战损部位（阶段 2 起从这里冒烟、起火闪烁）
  const BOSS_ART = {
    flagship: { boom: EP, hurt: [[-40, -2], [46, -4], [-16, 26], [60, 6]], draw(b, time) {
      const s = flagship(), x = b.x, y = b.y, flick = Math.sin(time * 0.12) * 2;
      flame(x - 34.6, y - 18, 7 + flick * 0.6, 4.5, 0, -1); flame(x + 34.6, y - 18, 7 + Math.sin(time * 0.1 + 2) * 1.2, 4.5, 0, -1); // 发动机尾喷（机尾朝上）
      flame(x - 60.5, y - 13, 6 + Math.sin(time * 0.09 + 1) * 1.2, 4, 0, -1); flame(x + 60.5, y - 13, 6 + flick * 0.5, 4, 0, -1);
      // 舷灯追逐：沿主翼前缘由内向外流动（右翼采样点左右镜像）
      const step = Math.floor(b.t / 7), n = FLAG_EDGE.length;
      for (const sgn of [1, -1]) for (let i = 0; i < n; i++) {
        const k = 1 - (((step - i) % n) + n) % n / (n - 1);
        glow(x + sgn * FLAG_EDGE[i][0], y + FLAG_EDGE[i][1], 5.5, '#ffe066', 0.2 + k * 0.7);
        dot(ctx, x + sgn * FLAG_EDGE[i][0], y + FLAG_EDGE[i][1], 1.5 + k, k > 0.5 ? '#ffffff' : '#ffe066');
      }
      blit(s, x, y);
      const pd = propDisc(), pb = propBlade();
      for (const [px, py] of PROPS) { blit(pd, x + px, y + py); blit(pb, x + px, y + py, time * 0.026 + px); } // 螺旋桨：桨盘 + 转动的桨叶（画在机身前面）
      bossCore(x, y + 45, 10.5, b.phase, b.t); // 核心弱点 = 机腹炮口（弹幕从这里出来）
      // 炮口闪光：nextFire 在开火瞬间被置为 time+interval，可反推上次开火时刻，其后 140ms 内衰减
      const since = time - (b.nextFire - b.def.phases[b.phase - 1].interval);
      if (b.entered && since >= 0 && since < 140) { const a = 1 - since / 140; glow(x, y + 45, 8 + 16 * a, '#ffe066', a); dot(ctx, x, y + 45, 3 + 3 * a, '#ffffff'); }
      if (Math.floor(time / 300) % 2 === 0) glow(x, y - 52, 6.5, '#ff4d4d', 0.9); // 尾顶警示灯
      if (b.phase >= 2) { // 战损：阶段 2 起受损部位起火闪烁，阶段 3 火势更大
        for (const [hx, hy] of this.hurt) glow(x + hx, y + hy, 8 + Math.sin(time * 0.2 + hx) * 3 + (b.phase === 3 ? 5 : 0), '#ff6a2a', 0.55);
      }
      if (b.flash > 0) blit(s, x, y, 0, b.flash * 0.5, flashOf(s, 'flagship')); // 受击白闪（填充闪白、墨线保留）
    } },
    ring: { boom: EP, hurt: [[26, -30], [-34, 14], [-6, -40]], draw(b, time) {
      const x = b.x, y = b.y, spin = b.t * 0.02, sO = ringSprite('outer'), sS = ringSprite('studs'), sH = ringSprite('hub');
      glow(x, y + 10, 72, INK, 0.22); // 浮空的投影
      blit(sO, x, y, spin);        // 长刺顺转
      blit(sH, x, y);              // 圆身 + 脸
      blit(sS, x, y, -b.t * 0.013); // 轮缘圆钉逆转
      // 炮刺红光：临近开火 0.4s 内充能变亮（可视预警；位置随刺环旋转）
      const charge = b.entered ? clamp(1 - (b.nextFire - time) / 400, 0, 1) : 0;
      for (let i = 0; i < 8; i++) { const a = spin + i * TAU / 8; glow(x + Math.cos(a) * 57, y + Math.sin(a) * 57, 7 + charge * 11, ERED, 0.3 + charge * 0.6); }
      // 阶段 3：相邻刺尖之间跳动的高压电弧（抖动取自带种子的随机数，不碰游戏随机流）
      if (b.phase === 3) {
        ctx.strokeStyle = '#ffd9a0'; ctx.lineWidth = 2; ctx.lineJoin = 'round';
        for (let i = 0; i < 8; i++) {
          if (zrand() > 0.6) continue;
          const a0 = spin + i * TAU / 8, pts = [[x + Math.cos(a0) * 60, y + Math.sin(a0) * 60]];
          for (let k = 1; k <= 4; k++) { const am = a0 + (TAU / 8) * k / 4, rr = 60 + (zrand() - 0.5) * 10; pts.push([x + Math.cos(am) * rr, y + Math.sin(am) * rr]); }
          ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]); ctx.stroke();
        }
      }
      bossCore(x, y, 13.5, b.phase, b.t); // 核心弱点 = 眼珠
      dot(ctx, x, y + 1, 5.2, INK);
      ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.beginPath(); ctx.arc(x + 4.5, y + 8, 1.8, 0, TAU); ctx.fill(); // 瞳孔里的一点反光
      if (b.flash > 0) { // 受击白闪
        blit(sO, x, y, spin, b.flash * 0.5, flashOf(sO, 'ring:outer'));
        blit(sS, x, y, -b.t * 0.013, b.flash * 0.5, flashOf(sS, 'ring:studs'));
        blit(sH, x, y, 0, b.flash * 0.5, flashOf(sH, 'ring:hub'));
      }
    } },
    ramer: { boom: EP, hurt: [[-40, -14], [40, -16]], draw(b, time) {
      const s = ramer(), x = b.x, y = b.y;
      // 冲刺残影：沿最近的轨迹位置画半透明白影（纯位置记录，表现速度感）
      for (let i = 0; i < b.trail.length; i++) blit(s, b.trail[i].x, b.trail[i].y, 0, 0.3 * (i + 1) / b.trail.length, flashOf(s, 'ramer'));
      const dashing = b.state === 'dash', charging = b.state === 'charge';
      const flick = Math.sin(time * 0.14) * 1.6, len = dashing ? 26 + flick : charging ? 14 + flick * 1.5 : 8 + flick; // 冲刺 / 蓄力时喷焰拉长
      flame(x - 12, y - 30, len, 6, 0, -1);
      flame(x + 12, y - 30, len + Math.sin(time * 0.11 + 2) * 1.5, 6, 0, -1);
      blit(s, x, y);
      glow(x + (Math.floor(time / 260) % 2 === 0 ? -72 : 72), y - 17, 7, ERED, 0.9); // 翼尖灯交替闪
      if (b.phase >= 2) { // 战损起火
        for (const [hx, hy] of this.hurt) glow(x + hx, y + hy, 7 + Math.sin(time * 0.2 + hx) * 3 + (b.phase === 3 ? 4 : 0), '#ff6a2a', 0.55);
      }
      if (b.flash > 0) blit(s, x, y, 0, b.flash * (charging ? 0.9 : 0.5), flashOf(s, 'ramer')); // 蓄力预警强闪 / 受击白闪（填充闪白、墨线保留）
      if (charging) { const k = Math.min(1, b.stateT / 30); for (const sgn of [1, -1]) glow(x + sgn * 17, y + 6, 9 + k * 9, ERED, 0.45 + 0.5 * k); } // 蓄力：眼睛发红（画在白闪之上）
    } }
  };

  // ---- 背景：六片明亮的空域。地面是一张不透明的循环图层（480×1440，纵向无缝），上面另有一层飘过的云 / 云影 / 雾 / 雪 ----
  // 背景里的描边一律用同色系加深，不用机体的墨色——背景的线不能比机体抢眼。飘过的东西位置只由"卷动距离 + 时间"算出（不逐帧累加）：
  // 切走再切回来、或缩放窗口后重建，画面与切走前逐像素相同
  const TH = 1440;
  // 在以 (0, y) 为原点的坐标系里画 fn；离上 / 下边缘不到 m（这件东西的半高，给够就行）的，在另一头再画一份 → 图层上下无缝。
  // 中间的东西不补画：建图层的耗时主要花在这上面
  function each(c, y, fn, m = 150) {
    c.save(); c.translate(0, y); fn(); c.restore();
    c.save(); c.translate(0, y + TH); if (y < m) fn(); c.restore();
    c.save(); c.translate(0, y - TH); if (y > TH - m) fn(); c.restore();
  }
  const tri = (c, r, n, fn, m) => { for (let i = 0; i < n; i++) { const x = r() * W, y = r() * TH, a = r(); each(c, y, () => fn(x, a), m); } };
  const line = (c, pts) => { c.beginPath(); c.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]); };
  const stroke = (c, pts, w, col) => { line(c, pts); c.lineWidth = w; c.lineCap = 'round'; c.lineJoin = 'round'; c.strokeStyle = col; c.stroke(); };
  const fill = (c, pts, col, lw, edge) => { smooth(c, pts); c.fillStyle = col; c.fill(); if (lw) { c.lineWidth = lw; c.strokeStyle = edge; c.stroke(); } };
  const blob = (cx, cy, R, q, n = 9, sy = 1) => Array.from({ length: n }, (_, i) => { const a = TAU * i / n, k = R * (0.86 + q() * 0.28); return [cx + Math.cos(a) * k, cy + Math.sin(a) * k * sy]; });
  // "微笑"形浪花 / 深浅水色斑块（随机数在 each() 之外取完，补画的三份才一样）
  const smiles = (c, r, n, col, lw) => { c.strokeStyle = col; c.lineWidth = lw; c.lineCap = 'round'; tri(c, r, n, (x, a) => { c.beginPath(); c.arc(x, 0, 6 + a * 4, 0.15 * Math.PI, 0.85 * Math.PI); c.stroke(); }, 12); };
  const blotches = (c, r, n, col) => { c.fillStyle = col; tri(c, r, n, (x, a) => { c.beginPath(); c.ellipse(x, 0, 50 + a * 90, 26 + a * 40, 0, 0, TAU); c.fill(); }); };
  const sea = (c, r, cols) => { // 海面：首尾同色的渐变（循环处不露馅）+ 斑块 + 浪花
    const g = c.createLinearGradient(0, 0, 0, TH);
    g.addColorStop(0, cols[0]); g.addColorStop(0.5, cols[1]); g.addColorStop(1, cols[0]);
    c.fillStyle = g; c.fillRect(0, 0, W, TH);
    blotches(c, r, 16, cols[2]); smiles(c, r, 220, cols[3], 2.2);
  };
  function island(c, x, R, seed, col, q) { // 岛：浅滩 + 沙滩 + 两层草地 + 几棵树
    fill(c, blob(x + 3, 4, R + 16, rng(seed + 1)), col[0]);
    fill(c, blob(x, 0, R, rng(seed)), col[1], 2, tint(col[1], -0.22));
    fill(c, blob(x - 2, -3, R * 0.72, rng(seed + 2)), col[2], 1.6, tint(col[2], -0.3));
    fill(c, blob(x - 5, -6, R * 0.5, rng(seed + 3)), col[3]);
    for (let i = 0; i < 5; i++) { // 树
      const tx = x + (q() - 0.5) * R, ty = (q() - 0.5) * R * 0.8, k = 5 + q() * 5;
      c.fillStyle = col[4]; c.beginPath(); c.arc(tx + 2, ty + 3, k, 0, TAU); c.fill();
      c.fillStyle = col[5]; c.beginPath(); c.arc(tx, ty, k, 0, TAU); c.fill();
    }
    if (col[6]) for (let i = 0; i < 3; i++) { c.fillStyle = col[6]; c.beginPath(); c.arc(x + (q() - 0.5) * R * 0.5, (q() - 0.5) * R * 0.4, 1.6, 0, TAU); c.fill(); } // 村灯
  }
  function boat(c, x, d) { // 小帆船（俯瞰）：白船身 + 一面斜着的白帆
    c.fillStyle = 'rgba(10,40,80,0.18)'; c.beginPath(); c.ellipse(x + 2, 3, 7, 13, 0, 0, TAU); c.fill();
    c.beginPath(); c.moveTo(x, -12); c.quadraticCurveTo(x + 5.5, -4, x + 4, 9); c.quadraticCurveTo(x, 12, x - 4, 9); c.quadraticCurveTo(x - 5.5, -4, x, -12); c.closePath();
    c.fillStyle = '#ffffff'; c.fill(); c.lineWidth = 1.6; c.strokeStyle = '#3f4a66'; c.stroke();
    c.beginPath(); c.moveTo(x, -7); c.quadraticCurveTo(x + d * 5, -1, x + d * 5, 6); c.lineTo(x, 5); c.closePath(); c.fillStyle = '#ffffff'; c.fill(); c.stroke();
  }
  function river(c, r, bank, water) { // 蜿蜒的河：中线是图层高的周期函数 → 上下无缝
    const X0 = 150 + r() * 180, A1 = 60 + r() * 40, A2 = 22 + r() * 14, F1 = 2 + ((r() * 2) | 0), F2 = 5 + ((r() * 3) | 0), P1 = r() * 6.28, P2 = r() * 6.28, pts = [];
    for (let y = -30; y <= TH + 30; y += 6) pts.push([X0 + A1 * Math.sin(TAU * F1 * y / TH + P1) + A2 * Math.sin(TAU * F2 * y / TH + P2), y]);
    stroke(c, pts, 40, bank); stroke(c, pts, 28, water);
    stroke(c, pts.map(([x, y]) => [x + 5, y]), 3, 'rgba(255,255,255,0.45)');
  }
  const FIELDS = ['#8fd36a', '#6cc357', '#a5dc7a', '#57b98a', '#7ac48a', '#5fb85a'];
  function field(c, w, h, col, v) { // 一块田：圆角矩形 + 顺着长边的垄线
    c.beginPath(); if (c.roundRect) c.roundRect(-w / 2, -h / 2, w, h, 10); else c.rect(-w / 2, -h / 2, w, h);
    c.fillStyle = col; c.fill();
    c.save(); c.clip();
    c.strokeStyle = tint(col, -0.12); c.lineWidth = 2; c.beginPath();
    for (let k = -w / 2; k < w / 2; k += 9) { if (v) { c.moveTo(k, -h / 2); c.lineTo(k, h / 2); } else { c.moveTo(-w / 2, k); c.lineTo(w / 2, k); } }
    c.stroke(); c.restore();
  }
  const bush = (c, x, y, k, body, top) => { c.fillStyle = body; c.beginPath(); c.arc(x, y, k, 0, TAU); c.fill(); c.fillStyle = top; c.beginPath(); c.arc(x - k * 0.22, y - k * 0.24, k * 0.66, 0, TAU); c.fill(); };
  const tree = (c, x, k) => { c.fillStyle = '#2f7a3a'; c.beginPath(); c.arc(x, 0, k + 1.6, 0, TAU); c.fill(); bush(c, x, 0, k, '#3f9d4a', '#6fc466'); }; // 田角的树：深色一圈 + 两个绿
  const sheep = (c, x, d) => { // 小羊（俯瞰）：白团 + 深色的头
    c.beginPath(); c.ellipse(x, 0, 5, 3.6, 0, 0, TAU); c.fillStyle = '#ffffff'; c.fill(); c.lineWidth = 1; c.strokeStyle = '#7a8598'; c.stroke();
    c.fillStyle = '#4a5468'; c.beginPath(); c.arc(x + d * 4.4, -1, 1.9, 0, TAU); c.fill();
  };
  function cabin(c, x, roof, snowy) { // 小木屋（俯瞰）：屋顶（ snowy = 屋顶积雪，否则是亮瓦）+ 院坝
    fill(c, blob(x, 0, 22, rng(5), 8, 0.8), '#e4e2d2');
    c.beginPath(); if (c.roundRect) c.roundRect(x - 9, -7, 18, 14, 3); else c.rect(x - 9, -7, 18, 14);
    c.fillStyle = roof; c.fill(); c.lineWidth = 1.6; c.strokeStyle = tint(roof, -0.35); c.stroke();
    c.fillStyle = snowy ? '#ffffff' : tint(roof, 0.25); c.beginPath(); c.ellipse(x - 2, -2, 6.5, 4.2, -0.2, 0, TAU); c.fill();
    c.fillStyle = '#6b4a3a'; c.fillRect(x + 3, 1, 3.4, 3.4);
  }
  const PAINT = {
    // 1. 碧海晴空：示意稿的那片海——浪花 + 卡通小岛 + 小帆船
    sea(c, r) {
      sea(c, r, ['#2aa9e0', '#3cbbe9', 'rgba(255,255,255,0.07)', 'rgba(255,255,255,0.45)']);
      const ISLE = ['rgba(255,255,255,0.3)', '#f6e3aa', '#93d870', '#6cc357', '#358a3c', '#4fa850'];
      for (const [x, y, R, seed] of [[96, 250, 62, 3], [392, 700, 80, 7], [140, 1160, 56, 11], [330, 980, 42, 15], [60, 1390, 36, 19], [430, 180, 30, 23]]) each(c, y, () => island(c, x, R, seed, ISLE, rng(seed + 9)));
      for (let i = 0; i < 4; i++) { const x = 40 + r() * 400, y = r() * TH, d = r() < 0.5 ? 1 : -1; each(c, y, () => boat(c, x, d), 14); }
    },
    // 2. 翡翠田园：拼布一样的田块 + 田角的树 + 蜿蜒的河 + 小木屋
    fields(c, r) {
      c.fillStyle = '#4a9448'; c.fillRect(0, 0, W, TH); // 田埂
      const trees = [];
      for (let y = 0; y < TH;) {
        const h = 96 + r() * 60;
        for (let x = -30 - r() * 60; x < W;) {
          const w = 100 + r() * 130, col = FIELDS[(r() * FIELDS.length) | 0], v = r() < 0.5, cx = x + w / 2, cy = y + h / 2;
          each(c, cy, () => { c.translate(cx, 0); field(c, w - 8, h - 8, col, v); });
          if (r() < 0.6) trees.push([x + w, cy + h / 2 - 2, 7 + r() * 4]);
          x += w;
        }
        y += h;
      }
      for (const [x, y, k] of trees) each(c, y, () => tree(c, x, k), 14);
      for (let i = 0; i < 14; i++) { const x = 20 + r() * 440, y = r() * TH, d = r() < 0.5 ? 1 : -1; each(c, y, () => sheep(c, x, d), 7); } // 田里的小羊
      river(c, r, '#d9eec6', '#5ac8ff');
      for (let i = 0; i < 3; i++) { const x = 60 + r() * 360, y = r() * TH; each(c, y, () => cabin(c, x, '#b06a4a', false), 24); }
    },
    // 3. 珊瑚泻湖：绿松石的浅海 + 沙洲 + 紫色的珊瑚 + 海草 + 小鱼群
    lagoon(c, r) {
      sea(c, r, ['#2fc4cf', '#4ad6dc', 'rgba(20,150,180,0.22)', 'rgba(255,255,255,0.32)']);
      const CORAL = ['#9a7ad8', '#7a5cc4', '#b49ae8'];
      for (let i = 0; i < 5; i++) { // 沙洲
        const x = r() * W, y = r() * TH, R = 46 + r() * 44, q = rng(100 + i);
        each(c, y, () => { fill(c, blob(x, 0, R + 16, q, 10, 0.7), 'rgba(255,255,255,0.3)'); fill(c, blob(x, 0, R, q, 10, 0.7), '#f3e9c4', 2, '#d8c890'); });
      }
      tri(c, r, 90, (x, a) => { c.strokeStyle = 'rgba(16,140,160,0.75)'; c.lineWidth = 2.6; c.lineCap = 'round'; c.beginPath(); c.moveTo(x, 8); c.quadraticCurveTo(x + (a - 0.5) * 12, 0, x + (a - 0.5) * 16, -10 - a * 8); c.stroke(); }, 20); // 海草
      for (let i = 0; i < 16; i++) { // 珊瑚丛：几个圆叠成一丛
        const x = r() * W, y = r() * TH, col = CORAL[(r() * 3) | 0], q = rng(200 + i), parts = Array.from({ length: 4 + ((q() * 3) | 0) }, () => [(q() - 0.5) * 30, (q() - 0.5) * 22, 7 + q() * 8]);
        each(c, y, () => { c.fillStyle = col; c.strokeStyle = '#5a44a0'; c.lineWidth = 1.6; for (const [px, py, k] of parts) { c.beginPath(); c.arc(x + px, py, k, 0, TAU); c.fill(); c.stroke(); } }, 32);
      }
      for (let i = 0; i < 44; i++) { const x = r() * W, y = r() * TH, k = 1.6 + r() * 2.6; each(c, y, () => { c.strokeStyle = 'rgba(255,255,255,0.4)'; c.lineWidth = 1.2; c.beginPath(); c.arc(x, 0, k, 0, TAU); c.stroke(); }, 6); } // 气泡
      for (let i = 0; i < 6; i++) { // 小鱼群
        const x = r() * W, y = r() * TH, d = r() < 0.5 ? 1 : -1, q = rng(300 + i), school = Array.from({ length: 6 }, () => [(q() - 0.5) * 44, (q() - 0.5) * 30]);
        each(c, y, () => { c.fillStyle = '#5a6ad0'; for (const [fx, fy] of school) { c.beginPath(); c.ellipse(x + fx, fy, 5, 2.6, 0, 0, TAU); c.fill(); c.beginPath(); c.moveTo(x + fx - d * 4, fy); c.lineTo(x + fx - d * 8, fy - 3); c.lineTo(x + fx - d * 8, fy + 3); c.closePath(); c.fill(); } }, 30);
      }
    },
    // 4. 糖霜雪原：近白的雪地 + 浅蓝的雪影 + 冻住的池塘 + 顶着雪的圆树 + 小木屋（雪花逐帧飘）
    snow(c, r) {
      c.fillStyle = '#eef6fc'; c.fillRect(0, 0, W, TH);
      for (const [n, col] of [[12, '#ddeefb'], [10, '#cfe4f5']]) tri(c, r, n, (x, a) => fill(c, blob(x, 0, 60 + a * 80, rng(400 + ((x * 7 + a * 1000) | 0)), 9, 0.6), col)); // 雪堆的影子
      for (let i = 0; i < 4; i++) { // 冰面
        const x = r() * W, y = r() * TH, R = 40 + r() * 34, q = rng(500 + i), cracks = Array.from({ length: 4 }, () => [(q() - 0.5) * R * 1.2, (q() - 0.5) * R * 0.7, (q() - 0.5) * R * 1.2, (q() - 0.5) * R * 0.7]);
        each(c, y, () => {
          fill(c, blob(x, 0, R, q, 9, 0.75), '#ffffff'); fill(c, blob(x, 0, R - 6, rng(600 + i), 9, 0.75), '#a8d8f4', 1.6, '#8fc4ea');
          c.strokeStyle = 'rgba(255,255,255,0.7)'; c.lineWidth = 1.4; c.lineCap = 'round';
          for (const [ax, ay, bx, by] of cracks) { c.beginPath(); c.moveTo(x + ax, ay); c.lineTo(x + bx, by); c.stroke(); }
        });
      }
      tri(c, r, 46, (x, a) => bush(c, x, 0, 7 + a * 5, '#3f8f7e', '#ffffff'), 13);
      for (let i = 0; i < 3; i++) { const x = 60 + r() * 360, y = r() * TH; each(c, y, () => cabin(c, x, '#8a6fd0', true), 24); }
    },
    // 5. 薰衣草暮色：淡紫色的傍晚海面 + 深紫色的岛（岛上有村灯）
    dusk(c, r) {
      sea(c, r, ['#8a80d6', '#a096e4', 'rgba(255,255,255,0.08)', 'rgba(255,255,255,0.3)']);
      const ISLE = ['rgba(255,255,255,0.2)', '#e4d6f2', '#6e62b4', '#5a4f9e', '#3f3580', '#544aa0', '#ffe9a0'];
      for (const [x, y, R, seed] of [[110, 300, 66, 31], [380, 820, 76, 37], [150, 1250, 52, 41], [400, 160, 40, 43]]) each(c, y, () => island(c, x, R, seed, ISLE, rng(seed + 9)));
    },
    // 6. 翠绿雨林：俯瞰的树冠（一圈圈深浅不一的圆）+ 蜿蜒的河
    jungle(c, r) {
      c.fillStyle = '#1f6e4e'; c.fillRect(0, 0, W, TH);
      for (let i = 0; i < 3; i++) { const x = r() * W, y = r() * TH, R = 40 + r() * 30; each(c, y, () => fill(c, blob(x, 0, R, rng(700 + i), 9, 0.8), '#9fd8a0')); } // 林间空地
      const CANOPY = ['#3f9d5a', '#4fae66', '#5fbf74', '#6fcf84'], LIGHT = ['#5fbf74', '#6fcf84', '#84dc94', '#9ae8a6'];
      const crowns = Array.from({ length: 150 }, () => [r() * W, r() * TH, 16 + r() * 24, (r() * 4) | 0]).sort((a, b) => b[2] - a[2]); // 大的先画，小的叠在上面
      for (const [x, y, k, i] of crowns) each(c, y, () => bush(c, x, 0, k, CANOPY[i], LIGHT[i]));
      river(c, r, '#bfe0d0', '#2a7fc0');
    }
  };
  const THEMES = [
    { name: '碧海晴空', paint: PAINT.sea, drift: { n: 5, R: 36, v: 1.7, col: '#ffffff', shade: '#b9dff5', edge: '#8cc4ec' } },
    { name: '翡翠田园', paint: PAINT.fields, drift: { n: 5, R: 46, v: 1.5, col: '#1d5a38', a: 0.24 } },
    { name: '珊瑚泻湖', paint: PAINT.lagoon, drift: { n: 4, R: 42, v: 1.5, col: '#0a5a78', a: 0.2 } },
    { name: '糖霜雪原', paint: PAINT.snow, drift: { kind: 'snow' } },
    { name: '薰衣草暮色', paint: PAINT.dusk, drift: { n: 5, R: 36, v: 1.5, col: '#cfc4f4', a: 0.9, shade: '#7a6fc4', edge: '#8a7fd0' } },
    { name: '翠绿雨林', paint: PAINT.jungle, drift: { n: 4, R: 62, v: 1.3, col: '#ffffff', a: 0.3 } }
  ];
  // 云：几个圆叠成一朵，画成不透明的精灵，透明度只在贴图时给一次（云影 / 雾）。几个圆走同一条路径一次填充——分开填会在重叠处叠深
  function cloudSprite(key, R, seed, o) {
    const q = rng(seed);
    const pts = Array.from({ length: 7 }, (_, i) => [(i + 0.5) / 7 * R * 3.4 - R * 1.7 + (q() - 0.5) * R * 0.3, (q() - 0.5) * R * 0.7, R * (0.5 + q() * 0.38)]);
    return sprite('cloud:' + key, R * 5.2, R * 3.4, 6, (c) => {
      const union = (dx, dy) => { c.beginPath(); for (const [x, y, k] of pts) { c.moveTo(x + dx + k, y + dy); c.arc(x + dx, y + dy, k, 0, TAU); } };
      if (o.shade) { union(R * 0.1, R * 0.26); c.fillStyle = o.shade; c.fill(); }
      if (o.edge) draw(c, pts.map(([x, y, k]) => P(circ(x, y, k), o.col)), R * 0.07, o.edge); // 描边色加粗一圈 + 白色 = 只在外圈有一道浅蓝的线
      union(0, 0); c.fillStyle = o.col; c.fill();
    });
  }
  function buildTheme(t) {
    const d = t.pal.drift, r = rng(t.seed), L = t.layers = {};
    L.ground = makeLayer(W, TH, (c) => t.pal.paint(c, r)); // 地面：不透明循环图层
    if (d.kind === 'snow') L.flakes = Array.from({ length: 46 }, () => [r() * W, r() * 760, 1.6 + r() * 2, r() * 6.28]); // 雪花：横坐标 / 初始纵坐标 / 半径 / 相位
    else L.clouds = Array.from({ length: d.n }, (_, i) => { const R = d.R * (0.75 + r() * 0.6); return { s: cloudSprite(t.seed + '_' + i, R, t.seed * 7 + i, d), x: r() * W, y: r() * 1100, v: d.v * (0.85 + r() * 0.3) }; });
  }
  function drawTheme(t, time, A) {
    const L = t.layers, s = BG.scroll, d = t.pal.drift;
    scrollLayer(L.ground, s);
    if (d.kind === 'snow') { // 雪：比地面快一倍多，左右轻轻飘
      ctx.fillStyle = '#ffffff';
      for (const [x0, y0, rr, ph] of L.flakes) {
        ctx.globalAlpha = A * 0.9;
        ctx.beginPath(); ctx.arc(x0 + Math.sin(time * 0.0012 + ph) * 9, ((y0 + s * 2.2) % 760 + 760) % 760 - 20, rr, 0, TAU); ctx.fill();
      }
      return;
    }
    for (const cl of L.clouds) { // 云比地面流得快 = 更靠近镜头
      const y = ((cl.y + s * cl.v) % 1100 + 1100) % 1100 - 200;
      ctx.globalAlpha = A * (d.a || 1);
      ctx.drawImage(cl.s.cv, cl.x - cl.s.w / 2, y - cl.s.h / 2, cl.s.w, cl.s.h);
    }
  }
  BG.addStyle('cartoon', {
    cycle: true, vignette: false, // 明亮的画面不压暗角
    themes: THEMES.map((pal, i) => ({ name: pal.name, pal, seed: 23 + i * 131, build: buildTheme, update() {}, draw: drawTheme }))
  });

  GFX.addStyle({
    id: 'cartoon', name: 'Q 版卡通', tag: '卡通',
    init, invalidate,
    player, option, bolt, eb, powerup, enemy, ENEMY_ART, BOSS_ART,
    flame, glow, bossCore, particle, grazeRing,
    playerJets: [[-1.7, 22.4], [1.7, 22.4]], playerLights: [[-19, 11.5], [19, 11.5]], // 机尾正中那一个喷口（两小簇并排）、主翼翼尖
    hoverCore: false, optionRing: false, // 悬浮炮的眼珠由本包的 fx 画（要端正在碟身正中）；僚机只是颗小圆球，不画陀螺环
    iconScale: 0.5, iconStep: 26 // HUD 命数小飞机：粗描边的机体放大一点才看得清
  });
})();
