/*
 * 画风包 —— 军事写实（styles/military.js）
 * 现代军事题材：单发喷气战机（镀金座舱、翼尖挂弹、加力尾焰）对迷彩涂装的敌机——侦察机 / 战斗机 / 武装直升机 / 四轴武装无人机 /
 * 自杀式无人机，Boss 是飞翼轰炸机 / 涵道风扇炮艇 / 可变后掠翼歼击轰炸机，弹幕是曳光弹与高炮弹，道具是空投补给箱；
 * 六片空域（阴云公海 / 荒漠戈壁 / 丛林三角洲 / 港口工业区 / 极地冰原 / 夜袭灯火）各是一张俯瞰的循环图层，上面飘着云、
 * 开着船与车队，夜里有探照灯和高炮弹幕。造型取自画风探索的示意稿（docs/style-exploration，分支 feature/style-exploration 上的 military.js）。
 *
 * 画风包只用 GFX / BG 的对外接口，不读游戏状态；须在 gfx.js、backgrounds.js 之后、game.js 之前加载。
 * 这里用到的项：player / option / bolt / eb / powerup / enemy 各精灵 · ENEMY_ART（喷口 + fx）/ BOSS_ART ·
 * flame / glow / bossCore / particle / grazeRing 画法 · playerJets / playerLights · hoverCore / optionRing 关 · iconScale / iconStep ·
 * 背景（经 BG.addStyle）。
 * 随机数全部用自带种子的伪随机数，不占用游戏逻辑的随机流。
 * 灰蓝的阴天底色上的取舍：敌机的识别靠红色机头与迷彩，敌弹是白边的高炮弹（橙心），玩家弹是黄心曳光弹（僚机小弹同色、更细）；
 * Boss 的受击 / 蓄力闪换成"蒙皮闪白、蒙皮线不动"的白闪版（见 repaint）——整只变白会一直发虚，丢掉蒙皮线与涂装。
 * 开销：逐帧只贴预渲染的精灵（机体 / 尾焰 / 旋翼桨盘 / 云 / 地面图层）与缓存的柔光，整层的贴图吸附到设备像素。
 */
(() => {
  'use strict';
  const { spr, blit, tint, clamp, dot, makeLayer, scrollLayer } = GFX;
  const K = 'mil.'; // 精灵键前缀
  const TAU = Math.PI * 2;
  const RED = '#c93a3a', CAMO = ['#3f473d', '#6b7460', '#2e342c']; // 敌机的红色识别 / 迷彩色
  let ctx, W, H, POWERUP_TYPES; // 由 game.js 启动时经 GFX.init() 注入
  function init(deps) { ({ ctx, W, H, POWERUP_TYPES } = deps); }

  // 固定种子的伪随机数（mulberry32）：只用来摆迷彩、背景里的云、沙垄、船
  function rng(seed) {
    let s = (seed >>> 0) || 1;
    return () => {
      s = (s + 0x6D2B79F5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  let zseed = 67;
  const zrand = () => (zseed = zseed * 16807 % 2147483647) / 2147483647; // 环堡阶段 3 的电弧用（不碰游戏随机流）

  // ---- 机体的小工具 ----
  const path = (c, pts) => { c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]))); c.closePath(); };
  const mir = (pts) => pts.concat(pts.slice().reverse().map(([x, y]) => [-x, y])); // 一侧的关键点 → 左右对称的闭合轮廓
  const seg = (c, pts, w, col) => { c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]))); c.lineWidth = w; c.strokeStyle = col; c.stroke(); };
  const circ = (c, x, y, r, col) => { c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill(); };
  const ring = (c, x, y, r, col, w) => { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.arc(x, y, r, 0, TAU); c.stroke(); };
  const oval = (c, x, y, rx, ry, col) => { c.fillStyle = col; c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, TAU); c.fill(); };
  const box = (c, x, y, w, h, col, rad = 1) => { c.beginPath(); if (c.roundRect) c.roundRect(x, y, w, h, rad); else c.rect(x, y, w, h); c.fillStyle = col; c.fill(); };
  // 金属蒙皮：从左上（受光）到右下（背光）的渐变，可选迷彩斑块，外加一圈细暗边。g 是机体的尺度（迷彩斑块的大小随它走）
  function skin(c, pts, a, b, camo, seed, g = 46) {
    path(c, pts);
    if (FLASH) c.fillStyle = '#f6f8fb';
    else {
      const gr = c.createLinearGradient(-g * 0.87, -g, g * 0.87, g * 1.2);
      gr.addColorStop(0, a); gr.addColorStop(1, b);
      c.fillStyle = gr;
    }
    c.fill();
    if (camo && !FLASH) {
      c.save(); c.clip();
      const q = rng(seed);
      for (let i = 0; i < 14; i++) {
        const x = (q() - 0.5) * g * 2.2, y = (q() - 0.5) * g * 2.2, n = 5 + ((q() * 3) | 0), R = g * (0.15 + q() * 0.3), p = [];
        for (let k = 0; k < n; k++) p.push([x + Math.cos(k / n * TAU) * R * 1.4, y + Math.sin(k / n * TAU) * R]);
        path(c, p); c.fillStyle = camo[i % camo.length]; c.fill();
      }
      c.restore(); path(c, pts);
    }
    c.strokeStyle = 'rgba(14,18,24,0.75)'; c.lineWidth = 0.9; c.stroke();
  }
  // 座舱玻璃：左亮右暗的渐变 + 细框。GOLD = 镀金座舱（主角机），BLUE = 敌机的蓝灰玻璃
  const GOLD = ['#f0d27a', '#b98a2e', '#4a3410'], BLUE = ['#8fb6cc', '#4a7a96', '#1e3340'];
  function glass(c, x, y, rx, ry, cols) {
    const g = c.createLinearGradient(x - rx, 0, x + rx, 0);
    g.addColorStop(0, cols[0]); g.addColorStop(0.5, cols[1]); g.addColorStop(1, cols[2]);
    c.fillStyle = g; c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, TAU); c.fill();
    c.strokeStyle = 'rgba(14,18,24,0.7)'; c.lineWidth = 0.7; c.stroke();
  }
  // 低可视度机徽：外圈深、内圈浅
  const roundel = (c, x, y, r, col, inn) => { circ(c, x, y, r, col); circ(c, x, y, r * 0.47, inn); };

  // 精灵：painter 在以中心为原点的坐标系里作画
  const PAINTERS = {}; // key → painter（生成白闪版 / 调色剪影时再画一遍）
  function sprite(key, w, h, pad, painter) {
    PAINTERS[key] = painter;
    return spr(K + key, w, h, pad, (c) => { c.lineJoin = 'round'; c.lineCap = 'round'; painter(c); });
  }
  let FLASH = false; // 重画白闪版期间为 true：蒙皮一律闪白，蒙皮线与涂装标记不动
  // 重画一遍，按需生成、挂在精灵上：'flash' = 白闪版；'tint' = 调色剪影（掠袭者的冲刺残影）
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
  // 柔光：白心 → 基色 → 透明的径向渐变，按颜色缓存后缩放着画（灯光在镜头里的光晕）。灰蓝的底色上加色混合只会发白，所以用普通混合
  const GLOWS = {};
  function glow(x, y, r, hex, alpha = 1) {
    if (!(r > 0)) return; // 半径不是正数（如调用方给了 NaN）就不画，不让一次坏参数中断整帧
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
  // 尾焰：加力喷焰——外层橙焰、内芯青白、三节激波菱形，预渲染成"单位长度"的精灵（按焰宽缓存），每帧只贴图并按实际长度纵向缩放。
  // 一律军用的橙焰（game.js 传进来的是各机在精致画风下的颜色，这里不用；只认双人版 P2 银白机的那一种——它的内芯偏蓝）
  const FL = 12; // 单位长度（逻辑像素）
  function flame(x, y, len, wid, hex, dir = 1, alpha = 1) {
    if (!(len > 0)) return;
    const cool = hex === '#9fdcff';
    const s = sprite('flame:' + wid + (cool ? 'b' : ''), wid + 8, FL, 4, (c) => {
      const tear = (w, k, g) => {
        c.beginPath(); c.moveTo(-w / 2, -FL / 2);
        c.quadraticCurveTo(-w * 0.45, -FL / 2 + FL * k * 0.6, 0, -FL / 2 + FL * k);
        c.quadraticCurveTo(w * 0.45, -FL / 2 + FL * k * 0.6, w / 2, -FL / 2);
        c.closePath(); c.fillStyle = g; c.fill();
      };
      const g = c.createLinearGradient(0, -FL / 2, 0, FL / 2);
      g.addColorStop(0, 'rgba(255,236,200,0.95)'); g.addColorStop(0.35, 'rgba(255,160,70,0.8)'); g.addColorStop(1, 'rgba(255,90,30,0)');
      tear(wid * 0.95, 1, g);
      const g2 = c.createLinearGradient(0, -FL / 2, 0, FL / 2);
      g2.addColorStop(0, cool ? 'rgba(214,238,255,0.95)' : 'rgba(245,250,255,0.95)'); g2.addColorStop(1, cool ? 'rgba(110,180,255,0)' : 'rgba(150,200,255,0)');
      tear(wid * 0.5, 0.7, g2);
      for (let i = 1; i <= 3; i++) { c.fillStyle = 'rgba(255,255,255,0.85)'; c.beginPath(); c.ellipse(0, -FL / 2 + FL * 0.12 * i, wid * 0.2 * (1 - i * 0.14), 1.2, 0, 0, TAU); c.fill(); } // 激波菱形
    });
    const a = ctx.globalAlpha;
    ctx.globalAlpha = a * alpha;
    ctx.save();
    ctx.translate(x, y); ctx.scale(1, dir * len / FL); // 焰体从喷口 (0,0) 向 +y 伸出去
    ctx.drawImage(s.cv, -s.w / 2, -s.h / 2, s.w, s.h);
    ctx.restore();
    ctx.globalAlpha = a;
  }
  // Boss 核心弱点：阶段配色（琥珀 → 橙 → 红）与脉冲节奏和精致画风一致（这是玩法提示），画成金属座圈里的镜头 / 发光镜头
  function bossCore(x, y, r, phase, t) {
    if (!(r > 0)) return;
    const col = phase === 3 ? '#ff3b3b' : phase === 2 ? '#ff7a3b' : '#ffb13b';
    const k = r * (1 + Math.sin(t * 0.12) * 0.15);
    glow(x, y, r * 2.6, col, 0.55);
    circ(ctx, x, y, r + 2.4, '#1c2028');
    ring(ctx, x, y, r + 1.5, '#8a94a4', 1);
    const g = ctx.createRadialGradient(x - k * 0.3, y - k * 0.3, k * 0.1, x, y, k);
    g.addColorStop(0, '#fff7e6'); g.addColorStop(0.45, col); g.addColorStop(1, tint(col, -0.4));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, k, 0, TAU); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(x - k * 0.3, y - k * 0.36, k * 0.18, 0, TAU); ctx.fill();
  }
  // 火点：三个阶段的火团（亮黄白 → 橙 → 暗红，带柔边），按阶段缓存后缩放着画
  function fire(stage) {
    return sprite('fire:' + stage, 20, 20, 0, (c) => {
      const a = [['#ffffff', '#ffe08a', 'rgba(255,150,40,0)'], ['#ffd24a', '#ff8a2a', 'rgba(220,60,20,0)'], ['#ff8a3a', '#c8401a', 'rgba(120,30,10,0)']][stage];
      const g = c.createRadialGradient(0, 0, 0, 0, 0, 10);
      g.addColorStop(0, a[0]); g.addColorStop(0.42, a[1]); g.addColorStop(1, a[2]);
      c.fillStyle = g; c.fillRect(-10, -10, 20, 20);
    });
  }
  // 粒子：只有火点换成火团——game.js 给的火点颜色是各机在精致画风下的配色（紫、绿），军用题材的爆炸一律是火色。
  // 烟团 / 冲击波 / 闪光 / 光尘 / 火花 / 碎片返回 false：默认画法（灰烟、白环、暗色碎片）在这里已经合用
  function particle(p, a) {
    if (p.kind) return false;
    const ga = ctx.globalAlpha, s = fire(p.life > 0.66 ? 0 : p.life > 0.33 ? 1 : 2), r = p.size * (0.6 + 0.8 * p.life) * 2.6;
    ctx.globalAlpha = ga * a;
    ctx.drawImage(s.cv, p.x - r, p.y - r, r * 2, r * 2);
    ctx.globalAlpha = ga;
    return true;
  }
  // 擦弹圈闪光：沿擦弹圈的一道白环（精致画风是发光的白圈），向外荡开时淡去
  function grazeRing(x, y, r, f) {
    const a = ctx.globalAlpha;
    ctx.globalAlpha = a * f * 0.7;
    ring(ctx, x, y, r, '#ffffff', 1.6);
    ctx.globalAlpha = a;
  }

  // ---- 玩家机（机头朝上）：单发喷气战机——边条 + 后掠翼 + 镀金座舱，翼尖挂弹。示意稿的机体按命中框（42×50）收一收。
  // P1 是灰色制式涂装 + 红色垂尾识别带，双人版 P2 银白机是灰白涂装 + 蓝色识别带 ----
  const PLAYER_PAL = {
    blue: { wing: ['#a9b2bd', '#7b8794'], tail: ['#9aa4b0', '#737e8b'], body: ['#b6bfc9', '#828d9a'], fin: '#6f7a87', nose: '#5d6773', band: RED, roundel: ['#6e7986', '#b4bdc8'] },
    silver: { wing: ['#c6d4e2', '#8ea2b8'], tail: ['#b6c4d2', '#8496aa'], body: ['#dae4ee', '#a2b3c5'], fin: '#8a9aac', nose: '#74828f', band: '#2f6fb8', roundel: ['#5a7aa4', '#c8dcf0'] }
  };
  function player(skinDef) {
    const p = PLAYER_PAL[skinDef.key] || PLAYER_PAL.blue;
    return sprite('player:' + skinDef.key, 46, 54, 6, (c) => {
      c.scale(0.8, 0.8);
      for (const s of [-1, 1]) {
        skin(c, [[s * 5, 19.5], [s * 17.5, 29], [s * 17.5, 32.5], [s * 4, 28.5]], p.tail[0], p.tail[1]); // 平尾
        skin(c, [[s * 7.5, -2], [s * 26, 15], [s * 26.5, 20.5], [s * 7.5, 16.5]], p.wing[0], p.wing[1]); // 主翼
        seg(c, [[s * 9, 8], [s * 25, 17.5]], 0.6, 'rgba(0,0,0,0.18)'); seg(c, [[s * 9, 13.5], [s * 25.2, 19.6]], 0.6, 'rgba(0,0,0,0.18)'); // 舵面缝
        roundel(c, s * 15.5, 9.5, 3.4, p.roundel[0], p.roundel[1]); // 低可视度机徽
        box(c, s * 26.5 - 1.1, 8, 2.2, 11, '#e4e7ea', 1); // 翼尖导弹
        path(c, [[s * 26.5 - 1.1, 8], [s * 26.5, 5], [s * 26.5 + 1.1, 8]]); c.fillStyle = p.nose; c.fill();
      }
      skin(c, mir([[0, -33], [2.2, -25], [3.4, -12], [8.2, -3], [8.2, 14], [6, 26], [3.4, 28.5], [0, 28.5]]), p.body[0], p.body[1]); // 机身
      path(c, mir([[0, -33], [2.2, -25], [0, -24.5]])); c.fillStyle = p.nose; c.fill(); // 雷达罩
      for (const s of [-1, 1]) oval(c, s * 3.7, -5.5, 1.3, 3.2, '#39424d'); // 进气口
      glass(c, 0, -15, 3.7, 8.2, GOLD); // 镀金座舱
      c.strokeStyle = 'rgba(255,245,210,0.65)'; c.lineWidth = 0.8; c.beginPath(); c.ellipse(-1, -15, 2.1, 6.2, 0, 0, TAU); c.stroke();
      box(c, -1.3, 6, 2.6, 17, p.fin, 0.5); box(c, -1.3, 23, 2.6, 2.6, p.band, 0); // 垂尾（俯视是一条窄带）+ 识别带
      circ(c, 0, 28.6, 3.4, '#2b3038'); ring(c, 0, 28.6, 3.4, '#8c96a2', 1); // 尾喷口
    });
  }
  // 僚机：无人僚机——小三角翼 + 蓝色测控灯
  const option = () => sprite('option', 18, 18, 4, (c) => {
    skin(c, [[0, -9], [8.5, 6.5], [3.2, 4.8], [0, 7], [-3.2, 4.8], [-8.5, 6.5]], '#b9c2cc', '#76828f', 0, 0, 10);
    seg(c, [[0, -6], [0, 4]], 0.6, 'rgba(0,0,0,0.25)');
    circ(c, 0, 2, 1.7, '#dff0ff'); ring(c, 0, 0, 3, '#4aa3ff', 0.8);
  });
  // 玩家弹：曳光弹——白热的弹头 + 黄橙的曳光拖尾（P2 银白机的是银白曳光）；僚机小弹同色、更细更短
  const BOLT_COL = { '#ffe066': ['#fffbe0', '#ffd24a', 'rgba(255,150,30,0)'], '#7fd0ff': ['#fffbe0', '#ffd24a', 'rgba(255,150,30,0)'], '#cfe2ff': ['#ffffff', '#d6e6ff', 'rgba(150,190,255,0)'] };
  function bolt(w, h, hex) {
    const col = BOLT_COL[hex] || BOLT_COL['#ffe066'];
    return sprite('bolt' + w + 'x' + h + col[1], w, h, 6, (c) => {
      const tip = -h / 2, P = [[0, tip], [w / 2, tip + w * 1.6], [w / 2, h / 2 - 2], [w * 0.3, h / 2 + 5], [-w * 0.3, h / 2 + 5], [-w / 2, h / 2 - 2], [-w / 2, tip + w * 1.6]];
      seg(c, [[-w / 2, h / 2 - 9], [-w / 2, tip + w * 1.6], [0, tip], [w / 2, tip + w * 1.6], [w / 2, h / 2 - 9]], 1.1, 'rgba(40,26,8,0.42)'); // 弹体上半圈很淡的暗边：黄沙、雪原、白云上也分得开
      const g = c.createLinearGradient(0, tip, 0, h / 2 + 5);
      g.addColorStop(0, '#ffffff'); g.addColorStop(0.3, col[0]); g.addColorStop(0.62, col[1]); g.addColorStop(1, col[2]);
      path(c, P); c.fillStyle = g; c.fill();
    });
  }
  // 敌弹：高炮弹——橙心的弹体 + 白边 + 暖色的光晕（白边保证它在白云、黄沙、雪原上都看得清）
  const eb = () => sprite('eb', 16, 16, 4, (c) => {
    const halo = c.createRadialGradient(0, 0, 2, 0, 0, 11);
    halo.addColorStop(0, 'rgba(255,120,40,0.5)'); halo.addColorStop(1, 'rgba(255,120,40,0)');
    circ(c, 0, 0, 11, halo);
    const g = c.createRadialGradient(-1.2, -1.2, 0.5, 0, 0, 4.9);
    g.addColorStop(0, '#fff6e0'); g.addColorStop(0.45, '#ffb02a'); g.addColorStop(1, '#e8401a');
    circ(c, 0, 0, 4.9, g);
    ring(c, 0, 0, 4.5, 'rgba(255,255,255,0.9)', 1.1);
  });
  // 道具：空投补给箱——军绿六角箱 + 遮光布的缝线 + 色环 + 白字（P 黄 / S 青 / B 橙）
  const CRATE = { P: '#ffd84a', S: '#3fd6b8', B: '#ff8a3a' };
  function powerup(type) {
    const d = POWERUP_TYPES[type], col = CRATE[d.label] || CRATE.P;
    return sprite('powerup:' + d.label, 32, 32, 2, (c) => {
      const hex = (r) => Array.from({ length: 6 }, (_, i) => [Math.cos(TAU * i / 6 - Math.PI / 2) * r, Math.sin(TAU * i / 6 - Math.PI / 2) * r]);
      path(c, hex(14).map(([x, y]) => [x + 1.5, y + 2.5])); c.fillStyle = 'rgba(0,0,0,0.3)'; c.fill(); // 投影
      path(c, hex(14));
      const g = c.createLinearGradient(-12, -12, 12, 12);
      g.addColorStop(0, '#9ca272'); g.addColorStop(1, '#565c3e');
      c.fillStyle = g; c.fill(); c.strokeStyle = '#23261b'; c.lineWidth = 1.4; c.stroke();
      c.strokeStyle = 'rgba(20,24,16,0.35)'; c.lineWidth = 0.8;
      for (const [x, y] of hex(14)) { c.beginPath(); c.moveTo(x * 0.3, y * 0.3); c.lineTo(x * 0.96, y * 0.96); c.stroke(); } // 箱盖的缝线
      path(c, hex(10.5)); c.strokeStyle = col; c.lineWidth = 2.2; c.stroke();
      c.font = '800 15px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#f4f1dc'; c.fillText(d.label, 0, 1);
    });
  }

  // ---- 敌机（机头朝下）：迷彩绿灰 + 红色识别。示意稿的形体按各自的命中框缩放 ----
  const ENEMY_SPR = {
    scout: () => sprite('enemy:scout', 36, 34, 5, (c) => { // 三角翼的轻型侦察机
      c.scale(0.86, 0.8);
      for (const s of [-1, 1]) skin(c, [[s * 4, -6], [s * 19, 6], [s * 19, 10.5], [s * 4, 8]], '#7d8580', '#535a56', CAMO, 5);
      skin(c, mir([[0, 21], [3.4, 14], [4, -2], [3, -16], [0, -19]]), '#8a928c', '#5a615c', CAMO, 9);
      path(c, mir([[0, 21], [3.2, 14.5], [0, 13]])); c.fillStyle = RED; c.fill(); // 红色机头
      oval(c, 0, 4, 2.2, 4.6, '#1e2a38');
    }),
    fighter: () => sprite('enemy:fighter', 46, 44, 5, (c) => { // 双垂尾的双发战斗机，翼尖挂弹
      c.scale(0.82, 0.84);
      for (const s of [-1, 1]) {
        skin(c, [[s * 4, -13], [s * 15, -20.5], [s * 15, -17], [s * 4, -9.5]], '#7f8a74', '#4c5444'); // 平尾
        skin(c, [[s * 5, -9], [s * 25, 4], [s * 25.5, 9.5], [s * 5, 6]], '#7f8a74', '#4e5646', CAMO, 11); // 主翼
        box(c, s * 25.5 - 1.1, -1, 2.2, 9.5, '#d8dadc', 1); // 翼尖导弹
        box(c, s * 3.3 - 0.7, -10, 1.4, 9.5, '#5d6773', 0.5); box(c, s * 3.3 - 0.7, -2.5, 1.4, 2, RED, 0); // 双垂尾 + 红色识别
      }
      skin(c, mir([[0, 25], [4.2, 16], [5, 0], [4.4, -18], [2.6, -24], [0, -25]]), '#89947c', '#535b49', CAMO, 13);
      path(c, mir([[0, 25], [3.9, 16.5], [0, 15]])); c.fillStyle = RED; c.fill();
      glass(c, 0, 4, 2.6, 5.4, BLUE);
    }),
    heavy: () => sprite('enemy:heavy', 60, 58, 8, (c) => { // 武装直升机（俯瞰）：尾梁 + 垂尾 + 尾桨，短翼挂火箭巢，串列座舱，机头机炮
      skin(c, [-2.4, -4, -1.7, -27, 1.7, -27, 2.4, -4], '#6b755e', '#454c3d', 0, 0, 14); // 尾梁
      skin(c, [[-1.8, -22], [-8.5, -30.5], [-8.5, -27.5], [-1.8, -20.5]], '#5d6752', '#3b4234', 0, 0, 10); // 垂尾
      circ(c, -8, -29, 5.2, 'rgba(214,226,236,0.16)'); ring(c, -8, -29, 5.2, 'rgba(30,36,42,0.4)', 0.6); circ(c, -8, -29, 1.1, '#2a2f36'); // 尾桨（转得快，只见桨盘）
      for (const s of [-1, 1]) {
        skin(c, [[s * 5, 2.5], [s * 28, 5.5], [s * 28, 12], [s * 5, 14.5]], '#66705a', '#434a3b', 0, 0, 20); // 短翼
        box(c, s * 22.5 - 5, 3, 10, 15.5, '#2f3529', 2.5); // 火箭巢
        c.fillStyle = '#141812';
        for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) { c.beginPath(); c.arc(s * 22.5 - 2.3 + i * 4.6, 5.6 + j * 5, 1.35, 0, TAU); c.fill(); }
      }
      skin(c, mir([[0, 28], [5.5, 23], [7.6, 12], [7.6, -3], [5, -9], [0, -10]]), '#7a8469', '#4b5241', CAMO, 21, 22); // 机身
      glass(c, 0, 17.5, 5.2, 8.6, BLUE); seg(c, [[-5.2, 17.5], [5.2, 17.5]], 0.7, 'rgba(20,30,36,0.7)'); // 串列座舱
      box(c, -1.6, 24.5, 3.2, 4.5, '#2a3038', 1); seg(c, [[0, 27], [0, 31]], 1.4, '#1c2128'); // 机头机炮
      circ(c, 0, 0, 2.6, '#2a2f36'); ring(c, 0, 0, 2.6, '#8a949e', 0.6); // 旋翼轴
    }),
    turret: () => sprite('enemy:turret', 56, 56, 0, (c) => { // 四轴武装无人机：X 形机臂 + 机身。game.js 让整只悬浮炮缓慢自转，所以是四面对称的
      const P = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
      for (const [sx, sy] of P) {
        seg(c, [[sx * 4, sy * 4], [sx * 16.5, sy * 16.5]], 4, '#2c3138');
        seg(c, [[sx * 4 - sy * 0.9, sy * 4 + sx * 0.9], [sx * 16.5 - sy * 0.9, sy * 16.5 + sx * 0.9]], 1.4, '#4a515a'); // 机臂受光的一侧
        circ(c, sx * 16.5, sy * 16.5, 3.4, '#1f2328'); ring(c, sx * 16.5, sy * 16.5, 3.4, '#6a737e', 0.7); // 电机座
      }
      skin(c, mir([[0, 10.5], [7, 5.5], [7, -5.5], [0, -10.5]]), '#565d66', '#31363d', 0, 0, 14); // 机身
      for (const [sx, sy] of P) circ(c, sx * 4.6, sy * 3.4, 0.7, '#9aa4ae'); // 螺栓
    }),
    diver: () => sprite('enemy:diver', 30, 36, 5, (c) => { // 自杀式无人机（三角翼），机头随行进方向旋转
      c.scale(0.9, 0.9);
      skin(c, mir([[0, 19], [8, 9], [15, 5], [8, -4], [5, -15], [0, -18]]), '#949a92', '#5c635c', CAMO, 29, 20);
      path(c, mir([[0, 19], [5.5, 10], [0, 7.5]])); c.fillStyle = RED; c.fill(); // 红色机头
      box(c, -6.4, -9, 12.8, 2.6, RED, 0.5); box(c, -5, -3.5, 10, 2.2, '#e4e6dc', 0.5); // 警示条
    })
  };
  const enemy = (type) => ENEMY_SPR[type]();
  // 旋翼：桨盘（半透明的圆盘 + 几道拖影似的弧 + 细圈）与桨叶各成一个精灵，桨叶逐帧转。转速取得慢（主旋翼一转约 0.7 秒）——
  // 真转速下每帧转过大半圈，看着只是乱抖
  function rotorDisc(r) {
    return sprite('rotorDisc:' + r, r * 2 + 2, r * 2 + 2, 1, (c) => {
      const g = c.createRadialGradient(0, 0, r * 0.15, 0, 0, r);
      g.addColorStop(0, 'rgba(214,226,236,0.05)'); g.addColorStop(0.72, 'rgba(214,226,236,0.17)'); g.addColorStop(1, 'rgba(214,226,236,0.06)');
      c.fillStyle = g; c.beginPath(); c.arc(0, 0, r, 0, TAU); c.fill();
      const q = rng((r * 97) | 0);
      c.strokeStyle = 'rgba(232,240,246,0.14)'; c.lineWidth = 1;
      for (let i = 0; i < 9; i++) { const a = q() * TAU, w = 0.25 + q() * 0.5; c.beginPath(); c.arc(0, 0, r * (0.3 + q() * 0.68), a, a + w); c.stroke(); }
      ring(c, 0, 0, r, 'rgba(30,36,42,0.4)', 0.7);
    });
  }
  function rotorBlade(n, r) {
    return sprite('rotorBlade:' + n + 'x' + r, r * 2 + 4, r * 2 + 4, 0, (c) => {
      for (let i = 0; i < n; i++) { const a = i * TAU / n; seg(c, [[0, 0], [Math.cos(a) * r * 0.95, Math.sin(a) * r * 0.95]], Math.max(1.2, r * 0.07), 'rgba(28,33,38,0.8)'); }
      circ(c, 0, 0, Math.max(1.6, r * 0.13), '#2a2f36'); ring(c, 0, 0, Math.max(1.6, r * 0.13), '#8a949e', 0.6);
    });
  }
  // 逐帧的小部件（在敌机自己的坐标系里、机身之上）。直升机的主旋翼：桨盘 + 四片桨叶
  function heavyFx(e, time) {
    blit(rotorDisc(26), 0, 0); blit(rotorBlade(4, 26), 0, 0, time * 0.009);
    if (Math.floor(time / 90) % 6 === 0) glow(-8, -29, 5, '#ffffff', 0.9); // 尾桨后的白色频闪灯
    if (Math.floor(time / 420) % 2 === 0) dot(ctx, -7.6, -29.6, 1.2, '#ff5a4a');
  }
  // 翼尖航行灯：左红右绿交替亮（位置是各机型自己的翼尖）——深色的机体压在夜色、海面上时，先看见的是这几粒灯
  const navFx = (tx, ty) => (e, time) => {
    const on = Math.floor(time / 420) % 2 === 0;
    dot(ctx, -tx, ty, 1.2, on ? '#ff5a4a' : '#6a2420'); dot(ctx, tx, ty, 1.2, on ? '#5aff9a' : '#1c5a38');
  };
  // 四轴无人机：四副旋翼对角同向、互为反向；正中是红色的感应镜头（game.js 转过多少它都在正中）
  function turretFx(e, time) {
    const d = rotorDisc(11), b = rotorBlade(2, 11), spin = time * 0.02;
    for (const [sx, sy] of [[1, -1], [1, 1], [-1, -1], [-1, 1]]) { blit(d, sx * 16.5, sy * 16.5); blit(b, sx * 16.5, sy * 16.5, spin * sx * sy); }
    const k = 1 + Math.sin(time / 130) * 0.12;
    glow(0, 0, 15 * k, '#ff3a2a', 0.6);
    const g = ctx.createRadialGradient(-1, -1.5, 0.5, 0, 0, 4.4 * k);
    g.addColorStop(0, '#fff0ec'); g.addColorStop(0.45, '#ff5a4a'); g.addColorStop(1, '#a80f1e');
    circ(ctx, 0, 0, 4.4 * k, g);
  }
  // 自杀式无人机：机尾的推进螺旋桨；锁定后机头的感应器频闪，并加一圈红环（那几帧 game.js 让整机闪白，光靠白闪认不出"锁定"）
  function diverFx(e, time) {
    blit(rotorDisc(6.5), 0, -16); blit(rotorBlade(2, 6.5), 0, -16, time * 0.03);
    if (e.locked) {
      const a = ctx.globalAlpha;
      if (Math.floor(time / 80) % 2 === 0) { ctx.globalAlpha = a * 0.9; ring(ctx, 0, 0, 17, RED, 2.2); }
      glow(0, 15, 10, '#ff3a2a', 0.9);
      ctx.globalAlpha = a;
    } else if (Math.floor(time / 125) % 2) glow(0, 15, 7, '#ff3a2a', 0.8);
  }
  const ENEMY_ART = { // jets：喷口 [x, y, 焰宽]（逻辑坐标，画在机身上层之下）；直升机与两架无人机没有喷口
    scout: { jets: [[0, -13, 3.4]], fx: navFx(15.5, 6.4) },
    fighter: { jets: [[0, -18.5, 4]], fx: navFx(20.5, 3.8) },
    heavy: { jets: [], fx: heavyFx },
    diver: { jets: [], fx: diverFx },
    turret: { jets: [], fx: turretFx }
  };

  // ---- Boss ----
  // 旗舰：飞翼轰炸机（机头朝下），后缘是 W 形的锯齿。示意稿的翼身占满 160×110 的命中框，但血条压着悬停中的 Boss 的上沿
  // （Boss 巡航在 y≈120±8，血条占 y 77–95 ≈ 机体的 −47…−17）：翼身收到命中框的下 86 像素里（机头贴下沿），锯齿才露得出血条底下；
  // 命中框顶上那一段空着不要紧——玩家弹从下方来，到不了那里
  const FW = mir([[0, 55], [12, 49], [78, -18], [80, -24], [76, -31], [64, -15], [58, -31], [47, -13], [38, -30], [20, -14], [0, -29]]);
  const CORE_Y = 40; // 核心弱点 = 机头的传感器转塔（炮弹从它前方的 y+49 出膛）
  // 蒙皮上一道平行于 a→b、向机身内侧退 k 像素的缝线（两头各收一点）
  function inner(c, a, b, k, col) {
    const dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
    let nx = -uy, ny = ux; if (ny < 0) { nx = -nx; ny = -ny; } // 法线取朝下（指向翼身内侧）的那一头
    seg(c, [[a[0] + ux * 2.5 + nx * k, a[1] + uy * 2.5 + ny * k], [b[0] - ux * 2.5 + nx * k, b[1] - uy * 2.5 + ny * k]], 0.7, col);
  }
  const FLAG_TAIL = [[80, -24], [76, -31], [64, -15], [58, -31], [47, -13], [38, -30], [20, -14], [0, -29]]; // 右翼后缘（自翼尖向内）
  const flagship = () => sprite('flagship', 164, 100, 10, (c) => {
    skin(c, FW, '#5a606a', '#31363e', 0, 0, 150);
    c.save(); path(c, FW); c.clip();
    if (!FLASH) {
      for (const s of [-1, 1]) { // 平行于前缘的蒙皮线
        for (const u of [0.3, 0.55, 0.78]) { const L = 95 * (1 - u), y0 = 55 - 84 * u; seg(c, [[0, y0], [s * L * 0.702, y0 - L * 0.712]], 0.8, 'rgba(0,0,0,0.22)'); }
        path(c, [[s * 7, 2], [s * 11, 0], [s * 11, 12], [s * 7, 14]]); c.fillStyle = '#1c2027'; c.fill(); // 进气口
        path(c, [[s * 50, -7.2], [s * 58, -8.8], [s * 55, -12.6], [s * 47.5, -10.6]]); c.fillStyle = RED; c.fill(); // 翼面识别条
      }
      c.fillStyle = 'rgba(255,255,255,0.07)'; c.fillRect(-5, -29, 10, 82); // 中央隆起的脊线
    }
    c.restore();
    for (const s of [-1, 1]) for (let i = 0; i < 7; i++) inner(c, [s * FLAG_TAIL[i][0], FLAG_TAIL[i][1]], [s * FLAG_TAIL[i + 1][0], FLAG_TAIL[i + 1][1]], 4, 'rgba(0,0,0,0.3)'); // 后缘襟翼的缝线
    c.strokeStyle = 'rgba(205,216,228,0.5)'; c.lineWidth = 1.4; c.beginPath(); c.moveTo(-78, -18); c.lineTo(0, 55); c.lineTo(78, -18); c.stroke(); // 前缘受光
    if (FLASH) return;
    for (const s of [-1, 1]) roundel(c, s * 36, 4, 5.5, '#3b4049', '#767d88'); // 低可视度机徽
    for (const s of [-1, 1]) { // 两台发动机的喷口
      box(c, s * 9 - 4, -19, 8, 7.5, '#12151a', 1); c.strokeStyle = '#6b727c'; c.lineWidth = 0.9; c.strokeRect(s * 9 - 4, -19, 8, 7.5);
    }
    glass(c, 0, 16, 3.4, 5.6, BLUE); // 座舱
  });
  // 环堡：涵道风扇炮艇——椭圆的环形整流罩（不动）里嵌一圈涵道，两级风扇反向转动，正中的整流鼓包是核心弱点。
  // 整流罩画到命中框（150×130）的上下左右沿：盘外的命中框角落是空的，玩家弹到了下沿就没了，盘太小会显得"打在空处"
  const FAN_R = 42; // 一级风扇的叶尖充能灯所在的半径
  // 极坐标描点：t 从涵道内缘（正圆 r 47）过渡到整流罩外缘（椭圆 72×62），a 为极角
  const rimPt = (t, a) => [47 * Math.cos(a) * (1 - t) + 72 * Math.cos(a) * t, 47 * Math.sin(a) * (1 - t) + 62 * Math.sin(a) * t];
  function rimBand(c, a0, a1, t0, t1, col) { // 整流罩上的一圈环带（警示带 / 识别带）
    const p = [];
    for (let i = 0; i <= 14; i++) p.push(rimPt(t0, a0 + (a1 - a0) * i / 14));
    for (let i = 14; i >= 0; i--) p.push(rimPt(t1, a0 + (a1 - a0) * i / 14));
    path(c, p); c.fillStyle = col; c.fill();
  }
  const blades = (c, n, r0, r1, pts, a, b) => { // n 片风扇叶片，沿转向带着后掠
    for (let i = 0; i < n; i++) { c.save(); c.rotate(i * TAU / n); skin(c, pts, a, b, 0, 0, r1); c.restore(); }
  };
  const ringSprite = (part) => {
    if (part === 'back') return sprite('ring:back', 150, 150, 2, (c) => { // 涵道内部
      const g = c.createRadialGradient(0, 0, 4, 0, 0, 48);
      g.addColorStop(0, '#1a1f27'); g.addColorStop(1, '#2c333d');
      circ(c, 0, 0, 48, g);
    });
    if (part === 'fan') return sprite('ring:fan', 96, 96, 0, (c) => blades(c, 9, 21, 44.5, [[-5, 21], [5, 21], [12, 44.5], [-3, 44.5]], '#9aa3ae', '#4c535d'));
    if (part === 'fan2') return sprite('ring:fan2', 60, 60, 0, (c) => blades(c, 6, 10.5, 27.5, [[3, 10.5], [-3, 10.5], [-7.5, 27.5], [2, 27.5]], '#767e89', '#343a44'));
    if (part === 'hub') return sprite('ring:hub', 28, 28, 2, (c) => { // 整流鼓包
      const g = c.createRadialGradient(-3.5, -4, 1, 0, 0, 10.5);
      g.addColorStop(0, '#a9b1bb'); g.addColorStop(1, '#3a404a');
      circ(c, 0, 0, 10.5, FLASH ? '#f6f8fb' : g); ring(c, 0, 0, 10.2, 'rgba(14,18,24,0.8)', 1);
      if (!FLASH) for (let i = 0; i < 8; i++) dot(c, Math.cos(i * TAU / 8) * 7.6, Math.sin(i * TAU / 8) * 7.6, 0.9, '#d5dbe2');
    });
    return sprite('ring:rim', 150, 150, 2, (c) => { // 整流罩：外缘椭圆、内缘正圆，再加面板缝 / 警示带 / 涵道口内阴影
      c.beginPath(); c.ellipse(0, 0, 72, 62, 0, 0, TAU); c.moveTo(47, 0); c.arc(0, 0, 47, 0, TAU);
      const g = c.createLinearGradient(-60, -60, 60, 60);
      g.addColorStop(0, FLASH ? '#f6f8fb' : '#8a929e'); g.addColorStop(1, FLASH ? '#f6f8fb' : '#3c434d');
      c.fillStyle = g; c.fill('evenodd');
      c.strokeStyle = 'rgba(14,18,24,0.8)'; c.lineWidth = 1.2; c.stroke();
      if (FLASH) return;
      for (let i = 0; i < 16; i++) { // 面板缝 + 螺栓
        const a = i * TAU / 16, p0 = rimPt(0.06, a), p1 = rimPt(0.94, a), pm = rimPt(0.55, a + 0.1);
        seg(c, [p0, p1], 0.8, 'rgba(0,0,0,0.25)'); dot(c, pm[0], pm[1], 0.9, 'rgba(214,222,230,0.75)');
      }
      for (const s of [0, Math.PI]) { // 左右两片的黄黑警示带
        c.save(); rimBand(c, s - 0.5, s + 0.5, 0.42, 0.78, '#000000'); c.clip();
        rimBand(c, s - 0.5, s + 0.5, 0.42, 0.78, '#c9a23a');
        c.fillStyle = '#1c1f25';
        for (let k = -70; k < 70; k += 9) { c.beginPath(); c.moveTo(k, -40); c.lineTo(k + 5, -40); c.lineTo(k + 5 + 32, 40); c.lineTo(k + 32, 40); c.closePath(); c.fill(); }
        c.restore();
      }
      rimBand(c, Math.PI / 2 - 0.55, Math.PI / 2 + 0.55, 0.45, 0.8, '#b8342f'); // 下片的红色识别带
      const sh = c.createRadialGradient(0, 0, 30, 0, 0, 47); // 涵道口内阴影：风扇陷在涵道里
      sh.addColorStop(0, 'rgba(0,0,0,0)'); sh.addColorStop(0.72, 'rgba(0,0,0,0)'); sh.addColorStop(1, 'rgba(0,0,0,0.6)');
      circ(c, 0, 0, 47, sh);
      ring(c, 0, 0, 47.6, 'rgba(205,216,228,0.35)', 1); // 涵道口受光的一圈
    });
  };
  // 掠袭者：可变后掠翼歼击轰炸机（机头朝下）。机翼是单独的精灵、绕翼根的转轴画：蓄力的那 30 帧里后掠角从 11° 收到 56°，冲刺时是一支镖
  const PX = 9, PY = -3; // 翼根转轴（机身坐标）
  const SWEEP = 0.78;    // 全后掠时绕转轴转过的角（弧度）
  const WING = [[5, 5.6], [36, 1.6], [62, -5.5], [65, -9.5], [60, -13], [5.3, -5.3]]; // 右翼（未后掠；原点 = 转轴，翼根是一段绕转轴的圆弧）
  const WX = 28.75, WY = -3.7; // 转轴在翼精灵里的位置（精灵以画布中心为原点，机翼偏在转轴的外侧）
  const ramerWing = () => sprite('ramer:wing', 76, 22, 0, (c) => {
    c.translate(-WX, -WY);
    const root = Array.from({ length: 9 }, (_, i) => [Math.cos(-Math.PI / 2 - i * Math.PI / 8) * 7.5, Math.sin(-Math.PI / 2 - i * Math.PI / 8) * 7.5]); // 翼根的半圆：转多少都被机身的套罩盖住
    skin(c, WING.concat(root), '#7a8570', '#454d3f', CAMO, 77, 30);
    if (!FLASH) {
      path(c, [[50, -7.4], [56.5, -8.4], [53.5, -12.2], [47, -11.2]]); c.fillStyle = RED; c.fill(); // 翼面识别条
      seg(c, [[10, 2.6], [40, -1.2]], 0.6, 'rgba(0,0,0,0.25)');
      roundel(c, 28, -4, 4, '#3b4049', '#9aa390');
    }
  });
  const ramerBody = () => sprite('ramer:body', 150, 70, 10, (c) => {
    for (const s of [-1, 1]) { // 双垂尾（俯视是两条细带，顶端一点红）
      skin(c, [[s * 8.2, -16], [s * 9.2, -31], [s * 10.8, -31], [s * 10, -16]], '#5d6773', '#39424d');
      box(c, s > 0 ? 9.05 : -10.95, -31, 1.9, 2.4, RED, 0);
    }
    skin(c, mir([[0, 35], [2.6, 30], [4.6, 20], [6.2, 10], [17.2, 5], [17.2, -9], [7.2, -13], [7, -26], [5, -34], [0, -34]]), '#89947c', '#4e5646', CAMO, 131, 40); // 机身 + 翼根的套罩（盖住机翼的转轴）
    path(c, mir([[0, 35], [2.6, 30], [0, 29.4]])); c.fillStyle = RED; c.fill(); // 红色机头
    glass(c, 0, 21, 3, 5.6, BLUE); // 座舱
    for (const s of [-1, 1]) {
      skin(c, [[s * 6, 12], [s * 10.4, 9.5], [s * 10.4, -9], [s * 6, -9]], '#39424d', '#232a33'); // 进气道
      skin(c, [[s * 1.8, -12], [s * 7.8, -15], [s * 7.8, -33], [s * 6.2, -37.5], [s * 1.8, -37.5]], '#6a727e', '#3a404a'); // 发动机短舱
      circ(c, s * 4.8, -36, 2.6, '#12151a'); ring(c, s * 4.8, -36, 2.6, '#8a949e', 0.8); // 尾喷口
    }
  });
  // 全后掠的整机：给冲刺残影当底稿（只用它的调色剪影）
  const ramerSwept = () => sprite('ramer:swept', 150, 110, 8, (c) => {
    const w = ramerWing();
    for (const sgn of [1, -1]) { c.save(); c.translate(sgn * PX, PY); c.scale(sgn, 1); c.rotate(-SWEEP); c.drawImage(w.cv, -w.w / 2 + WX, -w.h / 2 + WY, w.w, w.h); c.restore(); }
    PAINTERS['ramer:body'](c);
  });
  // 画一对机翼：绕翼根转轴转过 sw（右翼是基准，左翼是它的镜像）。from 换成白闪版即画白闪
  function wings(x, y, sw, from, alpha) {
    const w = ramerWing(), a = ctx.globalAlpha;
    ctx.globalAlpha = a * alpha;
    for (const sgn of [1, -1]) {
      ctx.save();
      ctx.translate(x + sgn * PX, y + PY); ctx.scale(sgn, 1); ctx.rotate(-sw);
      ctx.drawImage(from, -w.w / 2 + WX, -w.h / 2 + WY, w.w, w.h); // 精灵的中心相对转轴偏在外侧 (WX, WY)
      ctx.restore();
    }
    ctx.globalAlpha = a;
  }
  // 各型号的逐帧绘制；hurt 为战损部位（阶段 2 起从这里冒烟、起火闪烁）
  const BOSS_ART = {
    flagship: { boom: '#5a6270', hurt: [[-50, -2], [48, -6], [-24, 18], [28, 12]], draw(b, time) {
      const s = flagship(), x = b.x, y = b.y, flick = Math.sin(time * 0.12) * 2;
      blit(s, x, y);
      bossCore(x, y + CORE_Y, 10.5, b.phase, b.t); // 核心弱点 = 机头的传感器转塔
      // 炮口闪光：nextFire 在开火瞬间被置为 time+interval，可反推上次开火时刻，其后 140ms 内衰减
      const since = time - (b.nextFire - b.def.phases[b.phase - 1].interval);
      if (b.entered && since >= 0 && since < 140) { const a = 1 - since / 140; glow(x, y + 48, 8 + 16 * a, '#ffd9a0', a); dot(ctx, x, y + 48, 2 + 3 * a, '#ffffff'); }
      glow(x + (Math.floor(time / 260) % 2 === 0 ? -78 : 78), y - 22, 6.5, '#ff5a4a', 0.9); // 翼尖频闪灯：左右交替
      if (b.phase >= 2) { // 战损：阶段 2 起受损部位起火闪烁，阶段 3 火势更大
        for (const [hx, hy] of this.hurt) glow(x + hx, y + hy, 8 + Math.sin(time * 0.2 + hx) * 3 + (b.phase === 3 ? 5 : 0), '#ff6a2a', 0.55);
      }
      if (b.flash > 0) blit(s, x, y, 0, b.flash * 0.6, flashOf(s, 'flagship')); // 受击白闪（蒙皮闪白、蒙皮线保留）
      // 两台发动机的加力尾焰（机尾朝上）。画在机身之上：喷口开在翼面上，尾焰是贴着翼面向后喷出去的——
      // 画在机身之下的话，焰根到后缘那一段全被翼身盖住，只剩一两像素的焰尖，等于没有
      flame(x - 9, y - 18.5, 12 + flick, 6.5, 0, -1); flame(x + 9, y - 18.5, 12 + Math.sin(time * 0.1 + 2) * 2, 6.5, 0, -1);
    } },
    ring: { boom: '#4c535d', hurt: [[34, -18], [-36, 10], [-10, -36], [14, 32]], draw(b, time) {
      const x = b.x, y = b.y, spin = b.t * 0.02, back = b.t * -0.013;
      const sF = ringSprite('fan'), sF2 = ringSprite('fan2'), sR = ringSprite('rim'), sH = ringSprite('hub');
      blit(ringSprite('back'), x, y);
      blit(sF, x, y, spin);  // 一级风扇顺转
      blit(sF2, x, y, back); // 二级风扇逆转
      blit(sR, x, y);        // 整流罩（压在风扇的叶尖上）
      blit(sH, x, y);
      // 叶尖充能红光：临近开火 0.4s 内变亮（可视预警；位置随风扇旋转）
      const charge = b.entered ? clamp(1 - (b.nextFire - time) / 400, 0, 1) : 0;
      for (let i = 0; i < 9; i++) { const a = spin + i * TAU / 9; glow(x - Math.sin(a) * FAN_R, y + Math.cos(a) * FAN_R, 6 + charge * 10, '#ff5a4a', 0.3 + charge * 0.6); }
      // 阶段 3：相邻叶尖之间跳动的过热电弧（抖动取自带种子的随机数，不碰游戏随机流）
      if (b.phase === 3) {
        ctx.strokeStyle = '#ffd9a0'; ctx.lineWidth = 1.6; ctx.lineJoin = 'round';
        for (let i = 0; i < 9; i++) {
          if (zrand() > 0.6) continue;
          const a0 = spin + i * TAU / 9, pts = [[x - Math.sin(a0) * (FAN_R - 2), y + Math.cos(a0) * (FAN_R - 2)]];
          for (let k = 1; k <= 4; k++) { const am = a0 + (TAU / 9) * k / 4, rr = FAN_R - 2 - zrand() * 9; pts.push([x - Math.sin(am) * rr, y + Math.cos(am) * rr]); }
          ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]); ctx.stroke();
        }
      }
      bossCore(x, y, 12, b.phase, b.t); // 核心弱点 = 整流鼓包正中的镜头
      if (b.flash > 0) { // 受击白闪
        const a = b.flash * 0.6;
        blit(sF, x, y, spin, a, flashOf(sF, 'ring:fan')); blit(sF2, x, y, back, a, flashOf(sF2, 'ring:fan2'));
        blit(sR, x, y, 0, a, flashOf(sR, 'ring:rim')); blit(sH, x, y, 0, a, flashOf(sH, 'ring:hub'));
      }
    } },
    ramer: { boom: '#5a6270', hurt: [[-7, -24], [7, -26], [0, 4]], draw(b, time) {
      const x = b.x, y = b.y, body = ramerBody(), w = ramerWing(), sw = ramerSwept();
      const dash = b.state === 'dash', charge = b.state === 'charge';
      const k = dash ? 1 : charge ? Math.min(1, b.stateT / 30) : 0; // 后掠角进度：蓄力的 30 帧里从展开收到全后掠，一停顿就张开
      // 冲刺残影：沿最近的轨迹位置画全后掠机形的浅色剪影（纯位置记录，表现速度感）
      for (let i = 0; i < b.trail.length; i++) blit(sw, b.trail[i].x, b.trail[i].y, 0, 0.3 * (i + 1) / b.trail.length, tintOf(sw, 'ramer:swept', '#dbe6f2'));
      const flick = Math.sin(time * 0.14) * 1.6, len = dash ? 28 + flick : charge ? 15 + flick * 1.5 : 8 + flick; // 停顿时是小小的尾喷，蓄力时点全加力，冲刺时拉长
      wings(x, y, k * SWEEP, w.cv, 1);
      if (b.flash > 0) { // 蓄力预警强闪 / 受击白闪（蒙皮闪白、蒙皮线保留）
        const a = b.flash * (charge ? 0.85 : 0.5);
        wings(x, y, k * SWEEP, flashOf(w, 'ramer:wing'), a);
        blit(body, x, y); blit(body, x, y, 0, a, flashOf(body, 'ramer:body'));
      } else blit(body, x, y);
      // 两台发动机的加力尾焰（机尾朝上），从发动机短舱末端的喷口向后喷——画在机身之上，焰根才不会被短舱盖住
      flame(x - 4.8, y - 36.5, len, 5, 0, -1);
      flame(x + 4.8, y - 36.5, len + Math.sin(time * 0.11 + 2) * 1.5, 5, 0, -1);
      if (charge) for (const sgn of [1, -1]) glow(x + sgn * 4.8, y - 38, 8 + k * 14, '#ff9a3a', 0.3 + k * 0.5); // 蓄力：尾喷口越烧越亮
      // 炮口闪光（机头航炮）
      const since = time - (b.nextFire - b.def.phases[b.phase - 1].interval);
      if (b.entered && since >= 0 && since < 140 && !dash && !charge) { const a = 1 - since / 140; glow(x, y + 34, 6 + 12 * a, '#ffd9a0', a); dot(ctx, x, y + 35, 2 + 2.5 * a, '#ffffff'); }
      // 翼尖频闪灯：左右交替，位置跟着机翼的后掠角走
      const tx = 62 * Math.cos(k * SWEEP) - 5.5 * Math.sin(k * SWEEP), ty = -62 * Math.sin(k * SWEEP) - 5.5 * Math.cos(k * SWEEP), sgn = Math.floor(time / 260) % 2 === 0 ? 1 : -1;
      glow(x + sgn * (PX + tx), y + PY + ty, 6.5, '#ff5a4a', 0.9);
      if (b.phase >= 2) { // 战损起火
        for (const [hx, hy] of this.hurt) glow(x + hx, y + hy, 7 + Math.sin(time * 0.2 + hx) * 3 + (b.phase === 3 ? 4 : 0), '#ff6a2a', 0.55);
      }
    } }
  };

  // ---- 背景：六片空域。地面是一张不透明的循环图层（480×1440，纵向无缝），上面另有比地面流得快的云（离镜头近）、
  // 比地面流得慢的船与车队（在向前开），以及个别空域的逐帧效果（雪花 / 火光 / 探照灯 / 高炮弹幕）。
  // 位置只由"卷动距离 + 时间"算出（不逐帧累加）：切走再切回来、或缩放窗口后重建，画面与切走前逐像素相同。
  // 一律压成阴天似的低亮度低饱和——弹幕可读性优先：白云、黄沙会吃掉黄色曳光弹和灰绿机体的对比度 ----
  const TH = 1440;
  // 在以 (x, 0) 为原点的坐标系里画 fn；离上 / 下边缘不到 m 的，在另一头再画一份 → 图层上下无缝
  function each(c, y, fn, m = 150) {
    c.save(); c.translate(0, y); fn(); c.restore();
    c.save(); c.translate(0, y + TH); if (y < m) fn(); c.restore();
    c.save(); c.translate(0, y - TH); if (y > TH - m) fn(); c.restore();
  }
  // 撒 n 件东西：make 先把这件东西的随机数取完（上下补画的几份才一样），draw 在以 (o.x, 0) 为原点的坐标系里画
  function scatter(c, r, n, make, draw, m = 150) {
    for (let i = 0; i < n; i++) { const o = make(r); each(c, o.y, () => draw(c, o), m); }
  }
  const blob = (c, x, y, R, rgb, a) => { // 柔边的圆斑
    const g = c.createRadialGradient(x, y, 0, x, y, R);
    g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},0)`);
    c.fillStyle = g; c.beginPath(); c.arc(x, y, R, 0, TAU); c.fill();
  };
  const blotches = (c, r, n, dark, light, R) => scatter(c, r, n, (q) => { const d = q() < 0.5; return { x: q() * W, y: q() * TH, R: R * (0.6 + q() * 0.8), col: d ? dark : light, a: d ? 0.2 : 0.09 }; }, (c, o) => blob(c, o.x, 0, o.R, o.col, o.a), 260); // 深浅不一的底色
  // 蜿蜒的线：横坐标是纵坐标的周期函数（周期 = 图层高）→ 上下无缝
  function meander(r, X0, A1, A2, F1, F2, m = 60) {
    const P1 = r() * TAU, P2 = r() * TAU, pts = [];
    for (let y = -m; y <= TH + m; y += 6) pts.push([X0 + A1 * Math.sin(TAU * F1 * y / TH + P1) + A2 * Math.sin(TAU * F2 * y / TH + P2), y]);
    return pts;
  }
  const ROAD_X = 372, QUAY_X = 292, CHANNEL_X = 150; // 荒漠的公路 / 港口的岸线 / 冰原的航道（横坐标）
  const FIRES = [[112, 238], [202, 718], [44, 1100], [202, 1392]]; // 夜袭灯火：火场的位置（图层坐标；各占一个离河远的街区，街区 80×96）
  const CLEAR = [[150, 420, 34], [330, 1010, 40], [90, 1290, 28], [380, 200, 30], [250, 740, 36], [40, 900, 26]]; // 丛林三角洲：被炸开的空地（前三处着火）
  const road = (c, x) => { // 公路：深色路面 + 浅色边线 + 中央虚线
    c.fillStyle = '#3a3125'; c.fillRect(x - 7, 0, 14, TH);
    c.fillStyle = 'rgba(210,196,160,0.35)'; c.fillRect(x - 6.5, 0, 0.8, TH); c.fillRect(x + 5.7, 0, 0.8, TH);
    c.fillStyle = 'rgba(214,190,120,0.4)'; for (let y = 0; y < TH; y += 24) c.fillRect(x - 0.5, y, 1, 10);
  };
  // 云影：地面上三片压扁的柔边暗斑（贴着地面走，不另占逐帧的开销）
  const shade = (c, r) => scatter(c, r, 3, (q) => ({ x: q() * W, y: q() * TH, R: 50 + q() * 30 }), (c, o) => { c.save(); c.scale(1, 0.7); blob(c, o.x, 0, o.R, '6,10,18', 0.24); c.restore(); }, 110);
  const frac = (j, salt) => ((Math.imul(j ^ salt, 0x85ebca6b) ^ Math.imul(j + 0x9e3779b9, 0xc2b2ae35)) >>> 0) / 4294967296; // 整数散列 → 0..1（高炮弹幕的位置用）
  const PAINT = {
    // 1. 阴云公海：示意稿的那片海——钢蓝的海面 + 浪痕；货轮顶着卷动方向航行，云顶上飘着积云（见 setup）
    sea(c, r) {
      const g = c.createLinearGradient(0, 0, 0, TH);
      g.addColorStop(0, '#1a2f4a'); g.addColorStop(0.5, '#24415f'); g.addColorStop(1, '#1a2f4a');
      c.fillStyle = g; c.fillRect(0, 0, W, TH);
      blotches(c, r, 14, '10,22,40', '80,124,166', 110);
      scatter(c, r, 300, (q) => ({ x: q() * W, y: q() * TH, a: q() }), (c, o) => { // 浪痕
        const l = 10 + o.a * 40;
        c.strokeStyle = `rgba(170,200,225,${(0.03 + o.a * 0.07).toFixed(3)})`; c.lineWidth = 0.8 + o.a;
        c.beginPath(); c.moveTo(o.x - l / 2, 0); c.lineTo(o.x + l / 2, (o.a - 0.5) * 2); c.stroke();
      }, 4);
      groundClouds(c, r, 6, 21, CUMULUS); // 低云：贴着海面走
    },
    // 2. 荒漠戈壁：傍晚的沙地——沙垄、平顶的台地、干河床、一条公路（车队在开）和弹坑
    desert(c, r) {
      c.fillStyle = '#62533d'; c.fillRect(0, 0, W, TH);
      blotches(c, r, 14, '40,30,18', '160,140,102', 110);
      scatter(c, r, 110, (q) => ({ x: q() * W, y: q() * TH, l: 50 + q() * 170, bow: (q() - 0.5) * 26, tilt: (q() - 0.5) * 0.4, a: 0.12 + q() * 0.14 }), (c, o) => { // 沙垄：脊线受光、下侧背光
        const pts = [];
        for (let k = 0; k <= 10; k++) { const u = k / 10; pts.push([o.x - o.l / 2 + o.l * u, (u - 0.5) * o.l * o.tilt + Math.sin(u * Math.PI) * o.bow]); }
        seg(c, pts.map(([x, y]) => [x, y + 2.4]), 4, `rgba(40,29,16,${(o.a * 1.4).toFixed(3)})`);
        seg(c, pts, 1.4, `rgba(214,190,146,${o.a.toFixed(3)})`);
      }, 200);
      scatter(c, r, 10, (q) => { // 台地：平顶的暗色石山
        const n = 6 + ((q() * 3) | 0), R = 16 + q() * 30, p = [];
        for (let k = 0; k < n; k++) { const a = k * TAU / n + q() * 0.5, rr = R * (0.6 + q() * 0.5); p.push([Math.cos(a) * rr, Math.sin(a) * rr]); }
        return { x: 26 + q() * 270, y: q() * TH, p };
      }, (c, o) => { // 东南侧投影、西北缘受光
        path(c, o.p.map(([x, y]) => [o.x + x + 6, y + 7])); c.fillStyle = 'rgba(30,22,12,0.35)'; c.fill();
        path(c, o.p.map(([x, y]) => [o.x + x, y]));
        const g = c.createLinearGradient(o.x - 30, -30, o.x + 30, 30); g.addColorStop(0, '#6e5c40'); g.addColorStop(1, '#453823'); c.fillStyle = g; c.fill();
        c.strokeStyle = 'rgba(228,206,164,0.45)'; c.lineWidth = 1.2;
        o.p.forEach((p, k) => { const q2 = o.p[(k + 1) % o.p.length]; if (p[0] + p[1] + q2[0] + q2[1] < 0) { c.beginPath(); c.moveTo(o.x + p[0], p[1]); c.lineTo(o.x + q2[0], q2[1]); c.stroke(); } });
      }, 80);
      const wadi = meander(r, 110 + r() * 130, 50 + r() * 40, 16 + r() * 12, 1 + ((r() * 2) | 0), 4 + ((r() * 3) | 0)); // 干河床
      seg(c, wadi, 18, '#4e412b'); seg(c, wadi, 10, '#7e6b4a');
      shade(c, r);
      road(c, ROAD_X);
      scatter(c, r, 18, (q) => ({ x: q() * W, y: q() * TH, R: 5 + q() * 6 }), (c, o) => { // 弹坑
        circ(c, o.x, 0, o.R, 'rgba(34,26,14,0.55)');
        c.strokeStyle = 'rgba(214,192,150,0.3)'; c.lineWidth = 1; c.beginPath(); c.arc(o.x, 0, o.R + 1, Math.PI * 0.9, Math.PI * 1.9); c.stroke();
      }, 14);
    },
    // 3. 丛林三角洲：深绿的树冠、蜿蜒的河与支流、被炸开的空地（焦土上冒着烟，见 fx）
    jungle(c, r) {
      c.fillStyle = '#2c3e2b'; c.fillRect(0, 0, W, TH);
      const CAN = ['#33502f', '#2a4628', '#3a5a34', '#25402a', '#40613a'];
      scatter(c, r, 1100, (q) => ({ x: q() * W, y: q() * TH, k: 5 + q() * 12, col: CAN[(q() * 5) | 0] }), (c, o) => circ(c, o.x, 0, o.k, o.col), 18); // 树冠
      scatter(c, r, 160, (q) => ({ x: q() * W, y: q() * TH, k: 3 + q() * 5 }), (c, o) => circ(c, o.x, 0, o.k, 'rgba(120,160,96,0.16)'), 10); // 受光的树梢
      for (let i = 0; i < 2; i++) { const t = meander(r, 60 + r() * 360, 30 + r() * 30, 12 + r() * 10, 2 + ((r() * 3) | 0), 6 + ((r() * 3) | 0)); seg(c, t, 12, '#4e5638'); seg(c, t, 7, '#3f5457'); } // 支流
      const river = meander(r, 200 + r() * 120, 70 + r() * 40, 20 + r() * 14, 1 + ((r() * 2) | 0), 3 + ((r() * 3) | 0));
      seg(c, river, 46, '#4e5638'); seg(c, river, 36, '#3f5457'); // 岸 + 河
      for (let i = 0; i < 7; i++) { const k = 2 + ((r() * (river.length - 16)) | 0); seg(c, river.slice(k, k + 9).map(([x, y]) => [x + 7, y]), 7, '#7c7652'); } // 沙洲
      CLEAR.forEach(([x, y, R], i) => each(c, y, () => { // 空地：被炸开的焦土（位置固定；前三处着火，烟顺着风飘出去）
        const g = c.createRadialGradient(x, 0, 2, x, 0, R); g.addColorStop(0, '#33261a'); g.addColorStop(1, 'rgba(58,44,30,0)');
        circ(c, x, 0, R, g);
        c.strokeStyle = 'rgba(16,12,8,0.45)'; c.lineWidth = 1.6;
        for (let k = 0; k < 7; k++) { const a = k * 2.4; c.beginPath(); c.moveTo(x + Math.cos(a) * R * 0.15, Math.sin(a) * R * 0.15); c.lineTo(x + Math.cos(a) * R * 0.6, Math.sin(a) * R * 0.6); c.stroke(); } // 炸开的焦痕
        if (i < 3) plume(c, x, 0, '52,54,58');
      }, 160));
      groundClouds(c, r, 5, 40, [[0, 0, 1, '196,210,204', 0.15]], 0.5, 4); // 贴着林冠的低雾
    },
    // 4. 港口工业区：灰色的混凝土岸线 + 港池，岸桥、泊着的船、集装箱堆场 / 仓库 / 储罐、一条突堤；一列火车沿着岸线开（见 setup）
    harbor(c, r) {
      c.fillStyle = '#1e3147'; c.fillRect(0, 0, W, TH); // 港池
      scatter(c, r, 10, (q) => ({ x: QUAY_X + q() * (W - QUAY_X), y: q() * TH, R: 60 + q() * 80, col: q() < 0.5 ? '8,18,32' : '60,96,128' }), (c, o) => blob(c, o.x, 0, o.R, o.col, 0.14), 150);
      scatter(c, r, 260, (q) => ({ x: QUAY_X + 8 + q() * (W - QUAY_X - 16), y: q() * TH, l: 8 + q() * 22, a: 0.03 + q() * 0.06 }), (c, o) => seg(c, [[o.x - o.l / 2, 0], [o.x + o.l / 2, 0]], 1, `rgba(150,180,210,${o.a.toFixed(3)})`), 2); // 浪痕
      c.fillStyle = '#3f454b'; c.fillRect(0, 0, QUAY_X, TH); // 陆域
      c.save(); c.beginPath(); c.rect(0, 0, QUAY_X, TH); c.clip();
      scatter(c, r, 12, (q) => ({ x: q() * QUAY_X, y: q() * TH, R: 60 + q() * 90, col: q() < 0.5 ? '22,26,32' : '118,126,134' }), (c, o) => blob(c, o.x, 0, o.R, o.col, 0.14), 160);
      c.restore();
      shade(c, r);
      c.fillStyle = '#2c3136'; c.fillRect(22, 0, 12, TH); // 纵向道路
      c.fillStyle = '#2a2e33'; c.fillRect(48, 0, 10, TH);  // 铁路路基 + 铁轨 + 枕木
      c.fillStyle = '#3a3f46'; for (let y = 0; y < TH; y += 6) c.fillRect(48.5, y, 9, 1.6);
      c.fillStyle = '#6a7078'; c.fillRect(49.5, 0, 1, TH); c.fillRect(55.5, 0, 1, TH);
      c.fillStyle = '#5a6168'; c.fillRect(QUAY_X - 1.6, 0, 1.6, TH); c.fillStyle = 'rgba(6,12,20,0.45)'; c.fillRect(QUAY_X, 0, 5, TH); // 岸线受光的一边 + 岸壁在水里的影子
      const BOX = ['#6a5a4a', '#46586a', '#5a6a52', '#6a6f76'];
      for (let by = 0; by < 5; by++) { // 五个泊位（各 288 高）：横路 + 岸桥 + 堆场 / 仓库 / 储罐，外加泊在岸边的船
        const y0 = by * 288, cy = y0 + 74;
        c.fillStyle = '#2c3136'; c.fillRect(0, y0, QUAY_X, 10);
        c.fillStyle = 'rgba(10,16,24,0.3)'; c.fillRect(QUAY_X + 4, cy - 4, 142, 16); // 桥臂落在水面上的影子
        c.fillStyle = '#2c3036'; c.fillRect(QUAY_X - 26, cy - 15, 22, 30); c.fillRect(QUAY_X - 6, cy - 3.5, 150, 7); // 岸桥：机房 + 伸到水面上的桥臂
        c.fillStyle = '#565c64'; c.fillRect(QUAY_X - 6, cy - 3.5, 150, 1.4); c.fillRect(QUAY_X + 60, cy - 16, 8, 32);
        circ(c, QUAY_X + 144, cy, 1.6, '#ff5a4a');
        if (by % 2) ship(c, QUAY_X + 4, y0 + 200, 150);
        if (by === 3) continue; // 第 4 个泊位是突堤
        const top = y0 + 18, bot = y0 + 284;
        if (by % 3 === 0) { // 集装箱堆场
          for (let y = top, row = 0; y < bot - 8; y += 8, row++) { // 一排一色，隔几排 / 几列留出巷道
            const base = (r() * 4) | 0;
            for (let x = 64, k = 0; x < QUAY_X - 10; x += 14, k++) {
              if (r() < 0.08 || row % 6 === 5 || k % 5 === 4) continue;
              c.fillStyle = BOX[r() < 0.7 ? base : (r() * 4) | 0]; c.fillRect(x, y, 12, 6);
              c.fillStyle = 'rgba(255,255,255,0.12)'; c.fillRect(x, y, 12, 1.2);
            }
          }
        } else if (by % 3 === 1) { warehouse(c, 64, top, 104, bot - top - 10); warehouse(c, 180, top, 100, bot - top - 10); }
        else for (const [x, y] of [[104, y0 + 92], [176, y0 + 92], [248, y0 + 92], [140, y0 + 208], [212, y0 + 208]]) tank(c, x, y, 26);
      }
      const py = 3 * 288 + 128; // 突堤
      c.fillStyle = 'rgba(6,12,20,0.4)'; c.fillRect(QUAY_X + 4, py + 30, 146, 6);
      c.fillStyle = '#3f454b'; c.fillRect(QUAY_X, py, 150, 30);
      c.fillStyle = 'rgba(228,232,236,0.5)'; c.fillRect(QUAY_X, py, 150, 1.2); c.fillRect(QUAY_X, py + 28.8, 150, 1.2); c.fillRect(QUAY_X + 148.8, py, 1.2, 30);
      for (let x = QUAY_X + 14; x < QUAY_X + 146; x += 22) { circ(c, x, py + 4, 1.6, '#22262b'); circ(c, x, py + 26, 1.6, '#22262b'); }
      ship(c, QUAY_X + 4, py + 106, 140); // 泊在突堤下沿的船
    },
    // 5. 极地冰原：灰蓝的冰盖 + 裂开的水道 + 冰脊，一条破冰船犁出来的航道（船在开，见 setup）；雪花逐帧飘
    polar(c, r) {
      c.fillStyle = '#71869a'; c.fillRect(0, 0, W, TH);
      blotches(c, r, 16, '90,116,142', '184,198,212', 120);
      for (let i = 0; i < 5; i++) { // 水道：亮边 + 深色的水
        const t = meander(r, r() * W, 30 + r() * 40, 14 + r() * 10, 1 + ((r() * 3) | 0), 4 + ((r() * 3) | 0)), w = 4 + r() * 7;
        seg(c, t, w + 3, 'rgba(214,226,238,0.32)'); seg(c, t, w, '#2a4058');
      }
      scatter(c, r, 260, (q) => ({ x: q() * W, y: q() * TH, l: 4 + q() * 16, a: q() * TAU, col: `rgba(240,246,250,${(0.25 + q() * 0.45).toFixed(3)})` }), (c, o) => // 冰脊
        seg(c, [[o.x - Math.cos(o.a) * o.l / 2, -Math.sin(o.a) * o.l / 2], [o.x + Math.cos(o.a) * o.l / 2, Math.sin(o.a) * o.l / 2]], 1, o.col), 10);
      c.fillStyle = '#2a4058'; c.fillRect(CHANNEL_X - 5, 0, 10, TH); // 航道
      c.fillStyle = 'rgba(214,226,238,0.32)'; c.fillRect(CHANNEL_X - 6.5, 0, 1.5, TH); c.fillRect(CHANNEL_X + 5, 0, 1.5, TH);
      scatter(c, r, 70, (q) => ({ x: CHANNEL_X + (q() - 0.5) * 22, y: q() * TH, R: 1 + q() * 2.2 }), (c, o) => circ(c, o.x, 0, o.R, 'rgba(206,218,230,0.8)'), 4); // 航道上漂着的碎冰
    },
    // 6. 夜袭灯火：熄了灯的城区——很暗的街区与路网、零星的窗灯与路灯、一条河、几处烧塌的街区（火光 / 探照灯 / 高炮弹幕逐帧画，见 fx）
    night(c, r) {
      const GX = 80, GY = 96;
      c.fillStyle = '#0f1729'; c.fillRect(0, 0, W, TH);
      for (let by = 0; by < TH / GY; by++) for (let bx = 0; bx < W / GX; bx++) { c.fillStyle = (bx * 3 + by) % 2 ? '#17223c' : '#131c33'; c.fillRect(bx * GX + 7, by * GY + 7, GX - 14, GY - 14); } // 街区
      seg(c, meander(r, 360, 40, 14, 1, 5), 64, '#0a101c'); // 河
      scatter(c, r, 520, (q) => ({ x: ((q() * 6) | 0) * GX + 10 + q() * 60, y: ((q() * 15) | 0) * GY + 10 + q() * 76, a: 0.2 + q() * 0.35 }), (c, o) => box(c, o.x, -0.7, 1.4, 1.4, `rgba(255,214,150,${o.a.toFixed(3)})`, 0), 2); // 零星的窗灯
      c.fillStyle = 'rgba(255,210,140,0.6)';
      for (let bx = 0; bx <= 6; bx++) for (let y = 12; y < TH; y += 24) c.fillRect(bx * GX + 3, y, 1.6, 1.6); // 路灯
      for (let by = 0; by <= 15; by++) for (let x = 12; x < W; x += 24) c.fillRect(x, by * GY + 3, 1.6, 1.6);
      for (const [x, y] of FIRES) ruin(c, x, y);
    }
  };
  // 火场（夜袭）：烧塌的一个街区——焦土上几段断墙（被火光照亮的那几段是暖色），暖光罩着四周，烟顺着风朝左下飘。
// 只由坐标决定，重建后逐像素相同。初版是一个正圆的黑斑，远看像地上的黑洞
function ruin(c, x, y) {
  const g = c.createRadialGradient(x, y, 2, x, y, 56);
  g.addColorStop(0, 'rgba(255,140,50,0.4)'); g.addColorStop(0.45, 'rgba(255,130,45,0.15)'); g.addColorStop(1, 'rgba(255,120,40,0)');
  circ(c, x, y, 56, g);
  const q = rng(x * 7919 + y), sc = c.createRadialGradient(x, y, 6, x, y, 34);
  sc.addColorStop(0, 'rgba(14,10,8,0.95)'); sc.addColorStop(1, 'rgba(14,10,8,0)');
  circ(c, x, y, 34, sc);
  for (let i = 0; i < 9; i++) { // 断墙：贴地的矮墙残段，横竖都有
    const horiz = q() < 0.5, w = horiz ? 4 + q() * 10 : 2.4, h = horiz ? 2.4 : 4 + q() * 10, a = Math.round((x + (q() - 0.5) * 48 - w / 2) / 2) * 2, b = Math.round((y + (q() - 0.5) * 48 - h / 2) / 2) * 2;
    c.fillStyle = i % 3 ? 'rgba(168,140,108,0.55)' : 'rgba(4,4,6,0.9)'; c.fillRect(a, b, w, h);
  }
  plume(c, x, y, '70,76,90');
}
// 火场上飘出的烟：顺着风（朝左下）拖出去的一条，越远越淡。rgb 为烟色
  function plume(c, x, y, rgb) {
    const g = c.createLinearGradient(x, y, x - 90, y + 34);
    g.addColorStop(0, `rgba(${rgb},0.5)`); g.addColorStop(1, `rgba(${rgb},0)`);
    path(c, [[x - 9, y - 6], [x + 7, y - 7], [x - 74, y + 42], [x - 100, y + 36]]); c.fillStyle = g; c.fill();
  }
  // 背景里的几样东西：泊着的货轮（俯瞰，船头朝上；x 为左舷、y 为船身中心）/ 仓库（拱顶 + 天窗带）/ 储罐
  function ship(c, x, y, len) {
    const h = len / 2;
    path(c, [[x + 10, y - h], [x + 20, y - h + 12], [x + 20, y + h], [x, y + h], [x, y - h + 12]]);
    const g = c.createLinearGradient(x, 0, x + 20, 0); g.addColorStop(0, '#4a525c'); g.addColorStop(1, '#2a3038'); c.fillStyle = g; c.fill();
    c.strokeStyle = 'rgba(10,16,24,0.6)'; c.lineWidth = 0.8; c.stroke();
    for (let yy = y - h + 26; yy < y + h - 24; yy += 18) { c.fillStyle = '#5a636e'; c.fillRect(x + 3.5, yy, 13, 14); } // 舱盖
    c.fillStyle = '#c8ccd2'; c.fillRect(x + 4, y + h - 16, 12, 11); // 舰桥
    c.fillStyle = '#ff5a4a'; c.fillRect(x + 9, y - h + 2, 2, 2.4);
  }
  function warehouse(c, x, y, w, h) {
    c.fillStyle = 'rgba(10,16,24,0.3)'; c.fillRect(x + 5, y + 6, w, h);
    const g = c.createLinearGradient(x, 0, x + w, 0); g.addColorStop(0, '#8a9098'); g.addColorStop(0.5, '#70767e'); g.addColorStop(1, '#565c64');
    c.fillStyle = g; c.fillRect(x, y, w, h);
    c.strokeStyle = 'rgba(30,34,40,0.35)'; c.lineWidth = 0.7;
    for (let yy = y + 6; yy < y + h; yy += 9) { c.beginPath(); c.moveTo(x, yy); c.lineTo(x + w, yy); c.stroke(); } // 顶肋
    c.fillStyle = 'rgba(196,214,228,0.5)'; c.fillRect(x + w / 2 - 4, y + 5, 8, h - 10); // 天窗带
    c.strokeStyle = 'rgba(20,24,30,0.7)'; c.lineWidth = 1; c.strokeRect(x, y, w, h);
  }
  function tank(c, x, y, r) {
    circ(c, x, y, r + 5, '#3a3f46'); // 围堰
    const g = c.createRadialGradient(x - r * 0.35, y - r * 0.35, 1, x, y, r); g.addColorStop(0, '#a4aab2'); g.addColorStop(1, '#5a6068');
    circ(c, x, y, r, g); ring(c, x, y, r * 0.55, 'rgba(40,44,50,0.5)', 0.8); ring(c, x, y, r, 'rgba(20,24,30,0.7)', 1);
  }
  // 云：几团柔边的圆叠成一朵，按 passes 的顺序铺（先云底的阴影、再云体、最后受光面）。
  // 画进地面图层的云（低云、贴着林冠的雾）随地面走、不占逐帧开销；离镜头近的云单独成精灵（movers），比地面流得快——
  // 整片的半透明贴图在软件渲染下很贵，飘着的只留几朵。精灵画成不透明的，透明度只在贴图时给一次
  function paintCloud(c, x, y, rad, q, passes, sy = 1, N = 7) {
    const puffs = Array.from({ length: N }, (_, k) => [(k + 0.5) / N * rad * 3.4 - rad * 1.7 + (q() - 0.5) * rad * 0.5, (q() - 0.5) * rad * 0.9 * sy, rad * (0.45 + q() * 0.4) * (0.6 + 0.4 * sy)]);
    for (const [dx, dy, k, rgb, al] of passes) for (const [px, py, rr] of puffs) puff(c, x + px + dx * rr, y + py + dy * rr, rr * k, rgb, al);
  }
  const groundClouds = (c, r, n, R, passes, sy = 1, N = 7) => scatter(c, r, n, (q) => ({ x: q() * W, y: q() * TH, rad: R * (0.7 + q() * 0.6), k: (q() * 4294967296) | 0 }), (c, o) => paintCloud(c, o.x, 0, o.rad, rng(o.k), passes, sy, N), R * 3); // 压进地面图层的云
  function clouds(t, r, n, R, v0, v1, passes, sy = 1, a = 1, N = 7) {
    for (let i = 0; i < n; i++) {
      const rad = R * (0.7 + r() * 0.6), q = rng(t.seed * 7 + i);
      t.movers.push({ s: sprite('cloud:' + t.seed + ':' + i, rad * 6, rad * 4.2, 6, (c) => paintCloud(c, 0, 0, rad, q, passes, sy, N)), x: r() * W, y0: r() * 1400, v: v0 + r() * (v1 - v0), a });
    }
  }
  function puff(c, x, y, r, rgb, a) { // 一团：受光点偏左上
    const g = c.createRadialGradient(x - r * 0.2, y - r * 0.26, 0, x - r * 0.2, y - r * 0.26, r);
    g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(0.5, `rgba(${rgb},${(a * 0.75).toFixed(3)})`); g.addColorStop(1, `rgba(${rgb},0)`);
    c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
  }
  const CUMULUS = [[0.3, 0.38, 1, '70,90,120', 0.5], [0, 0, 1, '160,174,192', 0.9], [-0.14, -0.2, 0.6, '206,214,224', 0.7]]; // 积云的三遍：云底的阴影 / 云体 / 受光面
  // 航行中的船：船在上端（船头迎着卷动来的方向 = 在向前开），尾流拖在下面。比地面流得慢 = 在水里向前开
  function liner(key, hull, deck) {
    return sprite(key, 30, 180, 6, (c) => {
      const wg = c.createLinearGradient(0, -20, 0, 48);
      wg.addColorStop(0, 'rgba(206,226,244,0.3)'); wg.addColorStop(1, 'rgba(206,226,244,0)');
      path(c, [[-2.6, -20], [2.6, -20], [5.5, 48], [-5.5, 48]]); c.fillStyle = wg; c.fill(); // 尾流：船尾拖出的一条窄窄的翻花
      for (const s of [-1, 1]) { c.strokeStyle = 'rgba(214,232,248,0.26)'; c.lineWidth = 1.1; c.beginPath(); c.moveTo(s * 7.2, -54); c.lineTo(s * 17, -14); c.stroke(); } // 船头的 V 形舷波
      path(c, [[0, -70], [7, -58], [7.5, -22], [-7.5, -22], [-7, -58]]);
      const g = c.createLinearGradient(-7.5, 0, 7.5, 0); g.addColorStop(0, hull[0]); g.addColorStop(1, hull[1]); c.fillStyle = g; c.fill();
      c.strokeStyle = 'rgba(14,20,28,0.7)'; c.lineWidth = 0.9; c.stroke();
      deck(c);
    });
  }
  // 车队：三辆卡车首尾相接，各自拖着一条扬起的沙尘（在公路的右车道上向前开）
  const convoy = () => sprite('convoy', 18, 170, 4, (c) => {
    for (const y of [-78, -44, -10]) {
      const g = c.createLinearGradient(0, y + 12, 0, y + 34);
      g.addColorStop(0, 'rgba(206,184,140,0.42)'); g.addColorStop(1, 'rgba(206,184,140,0)');
      path(c, [[-3, y + 11], [3, y + 11], [7, y + 34], [-7, y + 34]]); c.fillStyle = g; c.fill();
      box(c, -3.2, y, 6.4, 13, '#4e5540', 1); box(c, -2.8, y, 5.6, 3.8, '#2e332a', 0.8); // 车厢 + 驾驶室
      c.fillStyle = 'rgba(255,255,255,0.14)'; c.fillRect(-3.2, y + 3.8, 1.8, 9.2);
    }
  });
  // 火车：一台机车拖着六节车皮（沿着岸线的铁路开）
  const train = () => sprite('train', 12, 196, 4, (c) => {
    box(c, -4, -94, 8, 18, '#5a2a24', 1.5); c.fillStyle = '#2a1c1a'; c.fillRect(-2.6, -90, 5.2, 4);
    ['#6a6f76', '#5a6a4a', '#7a4a3a', '#6a6f76', '#3a5a78', '#5a6a4a'].forEach((col, i) => {
      box(c, -3.6, -72 + i * 28, 7.2, 24, col, 1); c.fillStyle = 'rgba(255,255,255,0.12)'; c.fillRect(-3.6, -72 + i * 28, 1.6, 24);
    });
  });
  const smoke = () => sprite('smoke', 24, 24, 0, (c) => { // 高炮弹幕炸开后的一团灰烟
    const g = c.createRadialGradient(0, 0, 1, 0, 0, 12);
    g.addColorStop(0, 'rgba(74,84,106,0.9)'); g.addColorStop(0.6, 'rgba(74,84,106,0.55)'); g.addColorStop(1, 'rgba(74,84,106,0)');
    circ(c, 0, 0, 12, g);
  });
  // 六片空域：paint 画地面图层；setup 摆比地面流得快 / 慢的东西（movers）与逐帧效果要用的数据；fx 逐帧画火光、雪、探照灯、弹幕
  const THEMES = [
    { name: '阴云公海', paint: PAINT.sea, setup(t, r) {
      t.movers = [[372, 520, 0.78], [96, 1240, 0.72]].map(([x, y, v], i) => ({ s: liner('liner:' + i, ['#5c6470', '#2e343e'], (c) => {
        for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) { c.fillStyle = ['#6a5a4a', '#4a5a6a', '#5a6a5a'][(k + j) % 3]; c.fillRect(-5.6 + k * 3.9, -54 + j * 10, 3.2, 8.4); } // 甲板上的集装箱
        c.fillStyle = '#c9c2a8'; c.fillRect(-4, -34, 8, 9); // 舰桥
      }), x, y0: y, v, a: 1 }));
      clouds(t, r, 4, 24, 1.6, 2.1, CUMULUS); // 离镜头近的几朵：比海面流得快
    } },
    { name: '荒漠戈壁', paint: PAINT.desert, setup(t, r) {
      t.movers = [{ s: convoy(), x: ROAD_X + 3.4, y0: 300, v: 0.86, a: 1 }];
      clouds(t, r, 2, 38, 1.5, 1.9, [[0, 0, 1, '214,204,184', 0.14]], 0.4, 1, 3); // 高空的薄云
    } },
    { name: '丛林三角洲', paint: PAINT.jungle, setup(t, r) {
      t.movers = [];
      t.fires = CLEAR.slice(0, 3).map(([x, y], i) => ({ x, y0: y, ph: i * 2.1, r: 20 }));
    } },
    { name: '港口工业区', paint: PAINT.harbor, setup(t, r) {
      t.movers = [{ s: train(), x: 53, y0: 500, v: 0.82, a: 1 }];
    } },
    { name: '极地冰原', paint: PAINT.polar, setup(t, r) {
      t.movers = [{ s: liner('icebreaker', ['#b8483a', '#7a2a22'], (c) => {
        box(c, -5.2, -52, 10.4, 22, '#d8dde2', 1.5); box(c, -3.4, -62, 6.8, 9, '#c23a2e', 1.2); c.fillStyle = '#2a2f36'; c.fillRect(-1.2, -61, 2.4, 6); // 上层建筑 + 舰桥
        c.fillStyle = '#eef4f8';
        for (let i = 0; i < 8; i++) { c.beginPath(); c.arc(Math.sin(i * 2.4) * 7, -14 + i * 8, 1 + (i % 3) * 0.5, 0, TAU); c.fill(); } // 航道上犁开的碎冰
      }), x: CHANNEL_X, y0: 700, v: 0.8, a: 1 }];
      t.flakes = Array.from({ length: 46 }, () => [r() * W, r() * 760, 1.4 + r() * 1.8, r() * 6.28]); // 雪花：横坐标 / 初始纵坐标 / 半径 / 相位
    } },
    { name: '夜袭灯火', paint: PAINT.night, setup(t, r) {
      t.movers = [];
      t.fires = FIRES.map(([x, y], i) => ({ x, y0: y, ph: i * 2.1, r: 30 }));
      t.beams = [[60, 200, -1.9, 0.00042, 0.7, 0], [200, 640, -1.2, 0.00031, 0.6, 2], [250, 1100, -1.6, 0.0005, 0.8, 4]].map(([x, y, dir, w, amp, ph]) => ({ x, y0: y, dir, w, amp, ph })); // 探照灯：位置 / 朝向 / 摆动
    } }
  ];
  function fx(t, time, A) {
    const s = BG.scroll;
    for (const f of t.fires || []) { // 火场：一圈淡淡的暖光照着焦土，几处火头各自摇曳
      const y = ((f.y0 + s) % TH + TH) % TH;
      if (y < -50 || y > H + 50) continue;
      ctx.globalAlpha = A;
      glow(f.x, y, f.r * 1.7, '#ff7a1a', 0.3 + 0.08 * Math.sin(time * 0.013 + f.ph));
      for (let i = 0; i < 4; i++) {
        const k = 0.6 + 0.4 * Math.sin(time * (0.011 + i * 0.0037) + f.ph + i * 1.9), sp = fire(k > 0.82 ? 0 : 1), r = 3.5 + f.r * 0.22 * k;
        ctx.globalAlpha = A * (0.75 + 0.25 * k);
        ctx.drawImage(sp.cv, f.x + Math.cos(f.ph + i * 2.4) * f.r * 0.42 - r, y + Math.sin(f.ph + i * 2.4) * f.r * 0.42 - r, r * 2, r * 2);
      }
    }
    if (t.flakes) { // 雪：比地面快一倍多，左右轻轻飘
      ctx.fillStyle = '#ffffff';
      for (const [x0, y0, rr, ph] of t.flakes) {
        ctx.globalAlpha = A * 0.8;
        ctx.beginPath(); ctx.arc(x0 + Math.sin(time * 0.0012 + ph) * 9, ((y0 + s * 2.2) % 760 + 760) % 760 - 20, rr, 0, TAU); ctx.fill();
      }
    }
    for (const b of t.beams || []) { // 探照灯：一道缓缓摆动的光柱
      const y = ((b.y0 + s) % TH + TH) % TH;
      if (y < -20 || y > H + 20) continue;
      const a = b.dir + Math.sin(time * b.w + b.ph) * b.amp, L = 460;
      const g = ctx.createLinearGradient(b.x, y, b.x + Math.cos(a) * L, y + Math.sin(a) * L);
      g.addColorStop(0, 'rgba(200,220,255,0.22)'); g.addColorStop(1, 'rgba(200,220,255,0)');
      ctx.globalAlpha = A; ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(b.x, y); ctx.lineTo(b.x + Math.cos(a - 0.055) * L, y + Math.sin(a - 0.055) * L); ctx.lineTo(b.x + Math.cos(a + 0.055) * L, y + Math.sin(a + 0.055) * L); ctx.closePath(); ctx.fill();
      glow(b.x, y, 7.5, '#dfeaff', 0.5);
    }
    if (t.beams) { // 高炮弹幕：每 640ms 一发。炸开时一点短促的白闪，随后是一团慢慢散开的灰烟——不用橙色，橙色留给敌弹
      const j0 = Math.floor(time / 640), sp = smoke();
      for (let j = Math.max(1, j0 - 2); j <= j0; j++) {
        const age = time - j * 640, k = age / 1900, x = 30 + frac(j, 1) * (W - 60), y = ((frac(j, 2) * TH + s) % TH + TH) % TH + (frac(j, 3) - 0.5) * age * 0.012;
        if (y < -20 || y > H + 20) continue;
        if (age < 110) { ctx.globalAlpha = A * (1 - age / 110); dot(ctx, x, y, 2.8, '#fff4d0'); }
        const r = 4 + k * 12;
        ctx.globalAlpha = A * (1 - k) * 0.8;
        ctx.drawImage(sp.cv, x - r, y - r, r * 2, r * 2);
      }
    }
  }
  function buildTheme(t) {
    const r = rng(t.seed);
    t.layers = { ground: makeLayer(W, TH, (c) => { c.lineJoin = 'round'; c.lineCap = 'round'; t.pal.paint(c, r); }) };
    t.movers = [];
    if (t.pal.setup) t.pal.setup(t, r);
  }
  function drawTheme(t, time, A) {
    scrollLayer(t.layers.ground, BG.scroll);
    const s = BG.scroll;
    for (const m of t.movers) { // 云比地面流得快（离镜头近），船与车队比地面慢（在向前开）
      const h = m.s.h, P = H + h + 60, y = ((m.y0 + s * m.v) % P + P) % P - h / 2 - 30;
      ctx.globalAlpha = A * m.a;
      ctx.drawImage(m.s.cv, m.x - m.s.w / 2, y - m.s.h / 2, m.s.w, m.s.h);
    }
    if (t.pal.setup) fx(t, time, A);
    ctx.globalAlpha = A;
  }
  BG.addStyle('military', {
    cycle: true, // 六片战场轮换：漏了这一项就成了"不换景的画风"，击败 Boss 不换背景（2026-12-24 漏过一次，切换画风检查查出来的）
    vignette: false, // 不压暗角：整屏的半透明贴图在软件渲染下要 4ms 左右，六片空域本来就压成了阴天的中低亮度
    themes: THEMES.map((pal, i) => ({ name: pal.name, pal, seed: 101 + i * 137, build: buildTheme, update() {}, draw: drawTheme }))
  });

  GFX.addStyle({
    id: 'military', name: '军事写实', tag: '军事',
    init, invalidate,
    player, option, bolt, eb, powerup, enemy, ENEMY_ART, BOSS_ART,
    flame, glow, bossCore, particle, grazeRing,
    playerJets: [[-1.4, 24.6], [1.4, 24.6]], playerLights: [[-21.2, 10.4], [21.2, 10.4]], // 机尾喷口的出风口（两小簇并排；game.js 把喷焰画在机身之下，喷口圆盘占着 20–26，起点再往上焰根就被盖住了）、主翼翼尖的导弹
    hoverCore: false, optionRing: false, // 悬浮炮的红色感应镜头由本包的 fx 画；僚机是一架小无人机，不画陀螺环
    iconScale: 0.5, iconStep: 26 // HUD 命数小飞机：蒙皮线细，放大一点才看得清
  });
})();
