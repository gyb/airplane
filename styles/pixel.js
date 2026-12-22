/*
 * 画风包 —— 像素复古（styles/pixel.js）
 * 90 年代街机竖版射击的味道：内部分辨率降到 240×360（逻辑分辨率的一半），全部用整数矩形作画、自动勾黑边，
 * 再最近邻放大 2 倍。造型取自画风探索的示意稿（docs/style-exploration，分支 feature/style-exploration 上的 pixel.js）。
 *
 * 画风包只用 GFX / BG 的对外接口，不读游戏状态；须在 gfx.js、backgrounds.js 之后、game.js 之前加载。
 * 这里用到的项：grid（像素对齐）· player / option / bolt / eb / powerup / enemy 各精灵 · ENEMY_ART（喷口 + fx）/ BOSS_ART ·
 * flame / glow / bossCore / particle / grazeRing 画法 · playerJets / playerLights · hoverCore / optionRing 关 · iconScale / iconStep ·
 * 背景（经 BG.addStyle）：深空 + 抖动星云 + 远星 + 月亮 + 近星，六套配色各一片"空域"。
 * 随机数全部用自带种子的伪随机数，不占用游戏逻辑的随机流。
 */
(() => {
  'use strict';
  const { spr, blit, whiteOf, tint, clamp, drawGlow } = GFX; // drawGlow 会转到本包的 glow()（gfx.js 按当前画风分派）
  const G = 2; // 一个"像素"占 2×2 逻辑像素：内部按 240×360 作画
  const INK = '#130d1f';
  const TAU = Math.PI * 2;
  const lerp = (a, b, k) => a + (b - a) * k;
  let ctx, W, H, CONFIG, ENEMY_TYPES, POWERUP_TYPES;
  function init(deps) { ({ ctx, W, H, CONFIG, ENEMY_TYPES, POWERUP_TYPES } = deps); }

  // 固定种子的伪随机数（mulberry32）：只用来摆星星、打闪电
  function rng(seed) {
    let s = (seed >>> 0) || 1;
    return () => {
      s = (s + 0x6D2B79F5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  let zseed = 88;
  const zrand = () => (zseed = zseed * 16807 % 2147483647) / 2147483647;
  const mk = (w, h) => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; return [cv, cv.getContext('2d')]; };

  // 勾线：给不透明像素的外侧补一圈轮廓色，返回四周各大 1 像素的新画布
  function outline(cv, color) {
    const w = cv.width, h = cv.height, src = cv.getContext('2d').getImageData(0, 0, w, h).data;
    const [out, c] = mk(w + 2, h + 2), img = c.createImageData(w + 2, h + 2), d = img.data, n = parseInt(color.slice(1), 16);
    const r = n >> 16 & 255, g = n >> 8 & 255, b = n & 255;
    const solid = (x, y) => x >= 0 && y >= 0 && x < w && y < h && src[(y * w + x) * 4 + 3] > 127;
    for (let y = -1; y <= h; y++) for (let x = -1; x <= w; x++) {
      if (solid(x, y) || !(solid(x + 1, y) || solid(x - 1, y) || solid(x, y + 1) || solid(x, y - 1))) continue;
      const i = ((y + 1) * (w + 2) + x + 1) * 4;
      d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255;
    }
    c.putImageData(img, 0, 0);
    c.drawImage(cv, 1, 1);
    return out;
  }
  // 把一张低分辨率画布勾线后最近邻放大 G 倍，居中画进精灵画布 c（bake = true 时才勾线）
  function bake(c, cv, bake = true) {
    const src = bake ? outline(cv, INK) : cv, w = src.width * G, h = src.height * G;
    c.imageSmoothingEnabled = false;
    c.drawImage(src, -w / 2, -h / 2, w, h);
  }
  // 像素精灵：draw(R, Q) 里 R(x, y, 宽, 高, 颜色) / Q(...) 都是画整数矩形（原点在画面左上角，宽高单位是像素）。
  // sym=true 时 R 只画左半（宽度须为偶数）、右半自动镜像；Q 左右各画各的（给单侧受光用）。
  // 完成后自动勾线、放大 G 倍，交给 GFX.spr 缓存。返回的精灵宽高为 (w+2)G × (h+2)G，中心即机身中心
  function px(key, w, h, draw, sym = true) {
    return spr('pixel.' + key, (w + 2) * G, (h + 2) * G, 0, (c) => {
      const [cv, cc] = mk(w, h);
      const Q = (x, y, ww, hh, col) => { cc.fillStyle = col; cc.fillRect(x, y, ww, hh); };
      draw(sym ? (x, y, ww, hh, col) => { Q(x, y, ww, hh, col); Q(w - x - ww, y, ww, hh, col); } : Q, Q);
      bake(c, cv);
    });
  }
  // 像素圆盘：逐行画横条
  const disc = (R, cx, cy, r, col) => {
    for (let dy = -r; dy < r; dy++) { const hw = Math.floor(Math.sqrt(r * r - dy * dy)); R(cx - hw, cy + dy, hw * 2, 1, col); }
  };
  // 画一个压在像素格上的方块（逻辑坐标，自动吸附到格线上）
  const block = (x, y, w, h, col) => { ctx.fillStyle = col; ctx.fillRect(Math.round(x / G) * G, Math.round(y / G) * G, w, h); };
  // 像素圆盘 / 圆环（逻辑坐标，半径按像素计）
  function pixelDisc(x, y, r, col) {
    ctx.fillStyle = col;
    const cy = Math.round(y / G) * G, x0 = Math.round(x / G) * G, n = Math.ceil(r);
    for (let dy = -n; dy < n; dy++) {
      const hw = Math.floor(Math.sqrt(Math.max(0, r * r - (dy + 0.5) ** 2)));
      if (hw > 0) ctx.fillRect(x0 - hw * G, cy + dy * G, hw * 2 * G, G);
    }
  }
  function pixelRing(x, y, r, w) {
    const n = Math.max(12, Math.ceil(r * 6.3)), x0 = Math.round(x / G) * G, y0 = Math.round(y / G) * G;
    for (let i = 0; i < n; i++) {
      const t = i * TAU / n;
      ctx.fillRect(x0 + Math.round(Math.cos(t) * r) * G, y0 + Math.round(Math.sin(t) * r) * G, w, w);
    }
  }

  const C = {
    white: '#f8fdff', yel: '#ffd84a', red: '#ff3355', pink: '#ff9fb8', org: '#ff9a1a',
    eL: '#d5dcea', eM: '#8792ad', eD: '#4c5470', bL: '#c4a0f0', bM: '#7a52b0', bD: '#452c78',
    metal: '#b9c2dc', metalD: '#2b3048'
  };

  // ---- 玩家机（24×30，机头朝上）：配色跟着涂装走（双人版 P2 即银白机）——机身取 body，左缘提亮、右缘压暗 ----
  function player(skin) {
    const P = { L: tint(skin.body, 0.5), M: skin.body, D: tint(skin.body, -0.4), glass: skin.glass[3] || '#0c2a52', glassL: skin.glass[1] || '#b8f4ff' };
    return px('player:' + skin.key, 24, 30, (R, Q) => {
      const prof = [1, 1, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3]; // 机身每行半宽
      prof.forEach((hw, y) => R(12 - hw, y, hw, 1, P.M));
      prof.forEach((hw, y) => { if (y > 1 && y < 20) { Q(12 - hw, y, 1, 1, P.L); Q(11 + hw, y, 1, 1, P.D); } }); // 左缘受光、右缘背光
      R(9, 4, 3, 7, P.glass); Q(9, 4, 1, 1, C.white); Q(9, 5, 1, 5, P.glassL);                               // 座舱：左半亮
      const wing = [[12, 7], [13, 4], [14, 2], [15, 0], [16, 0], [17, 1], [18, 3], [19, 5], [20, 8]];        // 主翼（后掠）：[行, 起点 x]
      for (const [y, x0] of wing) R(x0, y, 12 - x0, 1, y < 17 ? P.M : P.D);
      for (const [y, x0] of wing.slice(0, 4)) R(x0, y, 1, 1, P.L);
      R(5, 14, 3, 1, C.yel); R(0, 15, 1, 2, C.white); R(0, 14, 1, 1, C.red);                                 // 识别条、翼尖导弹
      R(9, 21, 1, 9, P.L);                                                                                    // 尾部亮条
      R(4, 22, 4, 6, P.D); R(4, 22, 1, 6, P.M); R(4, 28, 4, 2, C.metal); R(5, 29, 2, 1, C.metalD);            // 发动机短舱 + 喷口
    });
  }
  // 僚机：蓝圆 + 浅色圆心
  const option = () => px('option', 8, 8, (R) => { disc(R, 4, 4, 4, '#1f4f9c'); disc(R, 4, 4, 3, '#8fe0ff'); R(3, 3, 2, 2, C.white); }, false);
  // 玩家弹：细长的双色条（主弹金黄、僚机小弹青色），不勾线——保持明亮
  function bolt(w, h, hex) {
    const aw = Math.max(2, Math.floor(w / G)), ah = Math.max(3, Math.round(h / G)); // 像素尺寸：主弹 2×8、小弹 2×5
    return spr('pixel.bolt' + w + 'x' + h + hex, aw * G, ah * G, 0, (c) => {
      const F = (x, y, ww, hh, col) => { c.fillStyle = col; c.fillRect((x - aw / 2) * G, (y - ah / 2) * G, ww * G, hh * G); };
      F(0, 0, aw, ah, ah > 5 ? hex : tint(hex, 0.25));
      F(0, 1, aw, ah > 5 ? 5 : 1, '#ffffff');
    });
  }
  // 敌弹：红圆 + 白心 + 一点粉
  const eb = () => px('eb', 8, 8, (R) => { disc(R, 4, 4, 4, C.red); R(3, 3, 2, 2, C.white); R(2, 5, 1, 1, C.pink); }, false);
  // 道具：带字的徽章（P 火力 / S 护盾 / B 炸弹）
  const GLYPH = { P: ['110', '101', '110', '100', '100'], S: ['011', '100', '010', '001', '110'], B: ['110', '101', '110', '101', '110'] };
  const BADGE = { P: [C.yel, '#b07a00'], S: ['#3fe0c0', '#0f8a74'], B: [C.org, '#a84a00'] };
  function powerup(type) {
    const k = POWERUP_TYPES[type].label, [col, dark] = BADGE[k] || BADGE.P;
    return px('powerup:' + k, 14, 14, (R) => {
      R(0, 2, 14, 10, col); R(2, 0, 10, 14, col); R(1, 1, 12, 12, col); R(0, 11, 14, 3, dark); R(1, 10, 12, 3, dark);
      R(3, 3, 8, 8, C.white);
      GLYPH[k].forEach((row, y) => [...row].forEach((ch, x) => { if (ch === '1') R(x + 5, y + 5, 1, 1, INK); }));
    }, false);
  }

  // ---- 敌机（机头朝下）：灰蓝装甲的侦察机 / 战斗机 / 重型机、橙色自爆机、红核悬浮炮 ----
  const ENEMY_SPR = {
    scout: () => px('enemy:scout', 16, 14, (R) => {
      R(6, 1, 2, 12, C.eM); R(6, 1, 1, 12, C.eL);
      const wing = [[3, 5], [4, 3], [5, 1], [6, 0], [7, 2], [8, 4]];
      for (const [y, x0] of wing) R(x0, y, 8 - x0, 1, y < 7 ? C.eM : C.eD);
      for (const [y, x0] of wing.slice(0, 4)) R(x0, y, 1, 1, C.eL);
      R(3, 0, 1, 3, C.eD); R(7, 5, 1, 2, C.pink); R(7, 11, 1, 2, C.red); // 尾翼、座舱、机头警示灯
    }),
    fighter: () => px('enemy:fighter', 22, 18, (R) => {
      R(9, 2, 2, 12, C.eM); R(9, 2, 1, 12, C.eL);
      const wing = [[6, 7], [7, 5], [8, 3], [9, 1], [10, 0], [11, 2], [12, 4], [13, 7]];
      for (const [y, x0] of wing) R(x0, y, 11 - x0, 1, y < 11 ? C.eM : C.eD);
      for (const [y, x0] of wing.slice(0, 5)) R(x0, y, 1, 1, C.eL);
      R(10, 5, 1, 4, C.red); R(9, 14, 2, 3, C.red); R(9, 14, 1, 1, C.pink);
      R(6, 0, 3, 2, C.eD); R(6, 0, 2, 1, C.org); R(2, 10, 2, 1, C.yel); // 喷口、翼上识别条
    }),
    heavy: () => px('enemy:heavy', 30, 24, (R) => {
      R(12, 2, 3, 20, C.eM); R(12, 2, 1, 20, C.eL);
      const wing = [[8, 9], [9, 6], [10, 3], [11, 0], [12, 0], [13, 0], [14, 2], [15, 5]];
      for (const [y, x0] of wing) R(x0, y, 15 - x0, 1, y < 12 ? C.eM : C.eD);
      for (const [y, x0] of wing.slice(0, 4)) R(x0, y, 1, 1, C.eL);
      R(3, 9, 4, 7, C.eD); R(3, 9, 1, 7, C.eM); R(3, 8, 4, 1, C.org); // 翼上发动机短舱
      R(10, 0, 2, 4, C.eD); R(13, 6, 2, 3, C.red); // 双垂尾、座舱
      R(13, 17, 2, 2, C.pink); R(7, 12, 2, 2, C.pink); // 炮塔
    }),
    turret: () => px('enemy:turret', 24, 24, (R) => {
      disc(R, 12, 12, 12, C.eM); disc(R, 13, 13, 12, C.eD); disc(R, 12, 12, 8, C.eM); disc(R, 12, 12, 6, C.eD); disc(R, 12, 12, 4, C.red);
    }),
    diver: () => px('enemy:diver', 16, 16, (R) => {
      const dia = [1, 2, 3, 4, 5, 6, 7, 7, 6, 5, 4, 3, 2];
      dia.forEach((hw, i) => { R(8 - hw, i + 1, hw, 1, C.org); R(8 - hw, i + 1, 1, 1, '#ffd36a'); });
      R(2, 6, 6, 1, INK); R(4, 9, 4, 1, INK); R(7, 12, 1, 2, C.red); // 警示条纹、机头
    })
  };
  const enemy = (type) => ENEMY_SPR[type]();
  // 逐帧的小部件（在敌机自己的坐标系里）：悬浮炮 = 绕圈的四颗粉点 + 闪烁的白心；自爆机 = 机头白色频闪
  function turretFx(e, time) {
    for (let i = 0; i < 4; i++) { const a = time * 0.0022 + i * Math.PI / 2; block(Math.cos(a) * 26, Math.sin(a) * 26, G, G, C.pink); }
    if (Math.floor(time / 100) % 8 < 4) block(-4, -4, 4, 4, C.white);
  }
  function diverFx(e, time) { if (Math.floor(time / 100) % 6 < 3) block(-4, -6, 4, 4, C.white); }
  const ENEMY_ART = { // jets：喷口 [x, y, 焰宽]（逻辑坐标，画在机身上层之下）
    scout: { jets: [[0, -16, 5]], },
    fighter: { jets: [[-8, -20, 5], [8, -20, 5]] },
    heavy: { jets: [[-22, -26, 6], [20, -26, 6]] },
    diver: { jets: [], fx: diverFx },
    turret: { jets: [], fx: turretFx }
  };

  // ---- Boss ----
  // 核心弱点：深色方座 + 阶梯式脉冲的同心圆 + 白心，外圈一点像素柔光
  function bossCore(x, y, r, phase, t) {
    const core = phase === 3 ? '#ff3b3b' : phase === 2 ? '#ff7a3b' : '#ffb13b';
    const pulse = Math.round((1 + Math.sin(t * 0.12) * 0.15) * 4) / 4; // 脉冲量化成四级：大小一格一格地跳
    const ra = r / G * pulse;
    glow(x, y, r * 2.2, core, 0.5);
    pixelDisc(x, y, ra + 1.5, '#1c2029');
    pixelDisc(x, y, ra, core);
    pixelDisc(x, y, ra * 0.55, tint(core, 0.55));
    block(x - G, y - G, 2 * G, 2 * G, '#ffffff');
  }
  // 旗舰：紫色战列舰（80×52 像素，舰艏朝下），舰艏是发光核心
  const flagship = () => px('flagship', 80, 52, (R, Q) => {
    const hw = (y) => y < 4 ? 22 : y < 19 ? 22 + ((y - 4) * 9 / 14 | 0) : y < 32 ? 31 : y < 39 ? 31 - ((y - 32) * 4 / 6 | 0) : Math.max(1, 27 - ((y - 39) * 26 / 12 | 0)); // 每行半宽
    for (let y = 0; y < 52; y++) { const h = hw(y); R(40 - h, y, h, 1, C.bM); R(40 - h, y, 4, 1, C.bD); R(40 - h, y, 1, 1, C.bL); } // 舰体、两舷装甲
    for (const y of [10, 21, 31]) Q(40 - hw(y) + 5, y, (hw(y) - 5) * 2, 1, C.bD); // 横向舱缝
    [7, 14, 21, 28, 35].forEach((y, i) => R(40 - hw(y) + 5, y, 1, 1, i % 2 ? C.red : C.yel)); // 舷灯
    R(35, 5, 5, 33, C.bD); R(37, 14, 3, 10, C.bL); R(38, 16, 2, 4, '#b8f4ff'); R(37, 21, 3, 1, C.bD); // 中央甲板 + 舰桥
    for (let y = 24; y < 33; y += 2) R(36, y, 1, 1, C.yel); // 甲板舷窗
    R(24, 12, 8, 13, C.bD); R(25, 13, 6, 11, '#2e1d52'); R(25, 13, 6, 1, C.bL); // 两舷机库
    R(26, 35, 5, 4, C.eD); R(27, 36, 3, 2, C.metalD); // 舰艏导弹舱
    R(17, 21, 4, 4, C.eM); R(17, 21, 1, 4, C.eL); R(18, 25, 2, 3, C.eL); // 副炮塔
    R(11, 0, 5, 4, C.metalD); R(12, 0, 3, 3, C.eD); R(20, 0, 5, 4, C.metalD); R(21, 0, 3, 3, C.eD); // 引擎喷口
    disc(R, 40, 44, 5, C.bD); disc(R, 40, 44, 3, C.red); R(39, 43, 2, 2, C.white); // 舰艏核心
  });
  // 环堡：12 段装甲环 + 8 个炮位（外环）· 辐条 · 轮毂。各是 76×76 像素的独立精灵，转动时分别叠加
  function ringSprite(part) {
    const S = 76, cx = 38;
    if (part === 'outer') return spr('pixel.ringOuter', (S + 2) * G, (S + 2) * G, 0, (c) => {
      const [cv, cc] = mk(S, S), img = cc.createImageData(S, S), d = img.data;
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { // 装甲环：上亮下暗，12 段之间留缝
        const dx = x + 0.5 - cx, dy = y + 0.5 - cx, r = Math.hypot(dx, dy);
        if (r < 30 || r >= 36) continue;
        const seg = Math.atan2(dy, dx) * 12 / TAU;
        let col = dy < -14 ? [122, 136, 168] : dy < 14 ? [74, 85, 112] : [42, 49, 66];
        if (Math.abs(seg - Math.round(seg)) * (TAU / 12) * r < 0.8) col = [13, 17, 25];
        const i = (y * S + x) * 4; d[i] = col[0]; d[i + 1] = col[1]; d[i + 2] = col[2]; d[i + 3] = 255;
      }
      cc.putImageData(img, 0, 0);
      for (let i = 0; i < 8; i++) { // 8 个炮位：方块 + 伸出去的炮管
        const a = i * Math.PI / 4, pxx = Math.round(cx + Math.cos(a) * 33), py = Math.round(cx + Math.sin(a) * 33);
        cc.fillStyle = '#8a97b8';
        if (i % 2 === 0) {
          cc.fillRect(pxx - 3, py - 2, 7, 5);
          cc.fillStyle = C.metalD;
          if (i === 0) cc.fillRect(pxx + 3, py - 1, 3, 2); else if (i === 2) cc.fillRect(pxx - 1, py + 3, 2, 3);
          else if (i === 4) cc.fillRect(pxx - 6, py - 1, 3, 2); else cc.fillRect(pxx - 1, py - 6, 2, 3);
        } else {
          cc.fillRect(pxx - 3, py - 3, 6, 6);
          cc.fillStyle = C.metalD;
          cc.fillRect(pxx + (Math.cos(a) > 0 ? 3 : -5), py + (Math.sin(a) > 0 ? 3 : -5), 2, 2);
        }
      }
      bake(c, cv);
    });
    if (part === 'spokes') return spr('pixel.ringSpokes', (S + 2) * G, (S + 2) * G, 0, (c) => {
      const [cv, cc] = mk(S, S);
      for (let i = 0; i < 4; i++) {
        cc.save(); cc.translate(cx, cx); cc.rotate(i * Math.PI / 2);
        cc.fillStyle = '#3a4258'; cc.fillRect(-2, 14, 4, 15);
        cc.fillStyle = '#7a88a8'; cc.fillRect(-2, 14, 1, 15);
        cc.fillStyle = '#7fd0ff'; cc.fillRect(-1, 23, 2, 2);
        cc.restore();
      }
      bake(c, cv);
    });
    return spr('pixel.ringHub', (S + 2) * G, (S + 2) * G, 0, (c) => { // 轮毂
      const [cv, cc] = mk(S, S), R = (x, y, w, h, col) => { cc.fillStyle = col; cc.fillRect(x, y, w, h); };
      disc(R, cx, cx, 12, '#2a3142'); disc(R, cx, cx - 3, 10, '#5a6480'); disc(R, cx, cx, 4, '#1c2029');
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + Math.PI / 8; R(Math.round(cx + Math.cos(a) * 9), Math.round(cx + Math.sin(a) * 9), 1, 1, '#c8d2e6'); }
      bake(c, cv);
    });
  }
  // 掠袭者：紫色重装突击机（74×36 像素，机头朝下）——大后掠主翼走霓虹洋红翼缘，前掠小前翼，双引擎吊舱
  const ramer = () => px('ramer', 74, 36, (R, Q) => {
    const N = '#e06bff';
    for (let x = 0; x < 33; x++) { // 主翼：翼尖在上方外侧，前缘（下缘）向后下方斜到翼根
      const yb = 9 + Math.round(18 * x / 32);
      R(x, 3, 1, yb - 3, x < 2 ? '#3a1650' : '#5a2572');
      R(x, yb - 2, 1, 1, '#8a2aa8'); R(x, yb - 1, 1, 1, N);
    }
    for (let x = 20; x < 33; x++) { // 前掠小前翼
      const ye = 31 - Math.round(7 * (32 - x) / 12);
      R(x, ye - 2, 1, 2, '#6a2f88'); R(x, ye - 1, 1, 1, N);
    }
    for (let k = 0; k < 3; k++) R(12 + k * 6, 15 + k * 3, 4, 2, '#3a1650'); // 翼面箭纹
    for (let y = 0; y < 33; y++) { R(33, y, 4, 1, '#9a4ad0'); } Q(33, 2, 1, 29, '#c48ae8'); // 机身（左侧亮）
    R(34, 33, 3, 2, '#9a4ad0'); R(36, 35, 1, 1, '#9a4ad0'); // 机头收尖
    R(27, 0, 4, 12, '#8a8f9c'); Q(30, 1, 1, 9, '#4a4f5c'); R(28, 10, 2, 2, '#100a18'); // 发动机吊舱（右侧暗 + 进气口）
    Q(36, 21, 3, 3, '#1c0a28'); // 感应器眼座
  });
  // 各型号的逐帧绘制；hurt 为战损部位（阶段 2 起从这里冒烟、起火闪烁）
  const BOSS_ART = {
    flagship: { boom: '#7a52b0', hurt: [[-44, -10], [42, -30], [-14, 22], [58, -36]], draw(b, time) {
      const s = flagship();
      const flick = Math.sin(time * 0.12) * 2 + Math.sin(time * 0.05) * 1.5;
      flame(b.x - 52, b.y - 54, 15 + flick, 10, '#ff9a4a', -1); flame(b.x - 34, b.y - 54, 13 + Math.sin(time * 0.1 + 2) * 2, 8, '#ff9a4a', -1);
      flame(b.x + 34, b.y - 54, 13 + flick, 8, '#ff9a4a', -1); flame(b.x + 52, b.y - 54, 15 + Math.sin(time * 0.1 + 2) * 2, 10, '#ff9a4a', -1);
      // 舷灯追逐：沿两舷由舰尾向舰艏流动
      const step = Math.floor(b.t / 7), SIDE = [[7, -34], [14, -46], [21, -52], [28, -52], [35, -48]], n = SIDE.length; // [行, 到中轴的横向距离]
      for (const sgn of [1, -1]) for (let i = 0; i < n; i++) {
        const k = 1 - (((step - i) % n) + n) % n / (n - 1);
        drawGlow('#ffcf6b', b.x + sgn * SIDE[i][1], b.y - 26 + SIDE[i][0] * G, 6, 0.25 + k * 0.6);
      }
      blit(s, b.x, b.y);
      bossCore(b.x, b.y, 12, b.phase, b.t);
      // 炮口闪光：nextFire 在开火瞬间被置为 time+interval，可反推上次开火时刻，其后 140ms 内衰减
      const since = time - (b.nextFire - b.def.phases[b.phase - 1].interval);
      if (b.entered && since >= 0 && since < 140) {
        const a = 1 - since / 140;
        for (const sgn of [1, -1]) { drawGlow('#ffd9a0', b.x + sgn * 23, b.y + 30, 6 + 14 * a, a); block(b.x + sgn * 23 - 4, b.y + 26, 8, 8, '#ffffff'); }
      }
      if (Math.floor(time / 300) % 2 === 0) drawGlow('#ff4d4d', b.x, b.y - 54, 7, 0.9); // 舰尾警示灯
      if (b.phase >= 2) { // 战损：阶段 2 起受损部位起火闪烁，阶段 3 火势更大
        for (const [fx, fy] of this.hurt) drawGlow('#ff6a2a', b.x + fx, b.y + fy, 8 + Math.sin(time * 0.2 + fx) * 3 + (b.phase === 3 ? 5 : 0), 0.5);
      }
      if (b.flash > 0) blit(s, b.x, b.y, 0, b.flash * 0.32, whiteOf(s)); // 受击白闪
    } },
    ring: { boom: '#4a5570', hurt: [[30, -22], [-34, 16], [-8, -40]], draw(b, time) {
      const spin = b.t * 0.02, q = (a) => Math.round(a / (Math.PI / 8)) * (Math.PI / 8); // 旋转量化成 16 步：像素画转动时不发虚
      const sO = ringSprite('outer'), sS = ringSprite('spokes'), sH = ringSprite('hub');
      blit(sO, b.x, b.y, q(spin)); // 外环顺转
      blit(sS, b.x, b.y, q(-b.t * 0.013)); // 辐条逆转
      blit(sH, b.x, b.y);
      // 炮位红光：临近开火 0.4s 内充能变亮（可视预警；位置随外环旋转）
      const charge = b.entered ? clamp(1 - (b.nextFire - time) / 400, 0, 1) : 0;
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4 + spin;
        drawGlow('#ff5a4a', b.x - Math.sin(a) * 66, b.y + Math.cos(a) * 66, 7 + charge * 12, 0.35 + charge * 0.6);
      }
      // 阶段 3：相邻炮位之间跳动的高压电弧（折线用像素块画；抖动取自带种子的随机数，不碰游戏随机流）
      if (b.phase === 3) {
        ctx.globalAlpha = 0.85; ctx.fillStyle = '#ff96aa';
        for (let i = 0; i < 8; i++) {
          if (zrand() > 0.6) continue;
          const a0 = i * Math.PI / 4 + spin;
          let px0 = b.x - Math.sin(a0) * 62, py0 = b.y + Math.cos(a0) * 62;
          for (let k = 1; k <= 4; k++) {
            const am = a0 + (Math.PI / 4) * k / 4, rr = 62 + (zrand() - 0.5) * 10;
            const x1 = b.x - Math.sin(am) * rr, y1 = b.y + Math.cos(am) * rr, steps = Math.max(1, Math.ceil(Math.hypot(x1 - px0, y1 - py0) / G));
            for (let s = 0; s <= steps; s++) block(lerp(px0, x1, s / steps), lerp(py0, y1, s / steps), G, G, '#ff96aa');
            px0 = x1; py0 = y1;
          }
        }
        ctx.globalAlpha = 1;
      }
      bossCore(b.x, b.y, 14, b.phase, b.t);
      if (b.flash > 0) { // 受击白闪
        blit(sO, b.x, b.y, q(spin), b.flash * 0.32, whiteOf(sO));
        blit(sS, b.x, b.y, q(-b.t * 0.013), b.flash * 0.32, whiteOf(sS));
        blit(sH, b.x, b.y, 0, b.flash * 0.32, whiteOf(sH));
      }
    } },
    ramer: { boom: '#5a2572', hurt: [[-40, -22], [38, -24]], draw(b, time) {
      const s = ramer();
      // 冲刺残影：沿最近的轨迹位置画半透明白影（纯位置记录，表现速度感）
      for (let i = 0; i < b.trail.length; i++) blit(s, b.trail[i].x, b.trail[i].y, 0, 0.2 * (i + 1) / b.trail.length, whiteOf(s));
      const dashing = b.state === 'dash', charging = b.state === 'charge';
      const flick = Math.sin(time * 0.14) * 1.6;
      const len = dashing ? 30 + flick : charging ? 15 + flick * 1.5 : 10 + flick; // 冲刺 / 蓄力时喷焰拉长
      flame(b.x - 17, b.y - 38, len, 8, '#c86bff', -1);
      flame(b.x + 17, b.y - 38, len + Math.sin(time * 0.11 + 2) * 1.5, 8, '#c86bff', -1);
      if (charging) { const k = Math.min(1, b.stateT / 30); drawGlow('#e06bff', b.x, b.y - 30, 18 + k * 30, 0.55 * k); } // 蓄力聚光
      blit(s, b.x, b.y);
      drawGlow('#ff5cf0', b.x, b.y + 10, 11, 0.8); // 感应器眼
      block(b.x - 2, b.y + 8, 4, 4, '#ffffff');
      drawGlow('#e06bff', b.x + (Math.floor(time / 260) % 2 === 0 ? -71 : 71), b.y - 24, 8, 0.9); // 翼尖灯交替闪
      if (b.phase >= 2) { // 战损起火
        for (const [fx, fy] of this.hurt) drawGlow('#ff6a2a', b.x + fx, b.y + fy, 7 + Math.sin(time * 0.2 + fx) * 3 + (b.phase === 3 ? 4 : 0), 0.5);
      }
      if (b.flash > 0) blit(s, b.x, b.y, 0, b.flash * (charging ? 0.85 : 0.32), whiteOf(s)); // 蓄力预警强闪 / 受击白闪
    } }
  };

  // ---- 逐帧画法 ----
  // 柔光 → 像素光晕：三层同心菱形，半径量化到整像素，按"颜色 + 半径"缓存
  function glow(x, y, r, hex, alpha = 1) {
    if (!(r > 0)) return; // 半径不是正数（如调用方给了 NaN）就不画——与精致画风的 drawGlow 行为一致，不让一次坏参数中断整帧
    const ra = Math.max(1, Math.round(r / G));
    const s = spr('pixel.glow:' + hex + ':' + ra, ra * 2 * G, ra * 2 * G, 0, (c) => {
      for (const [k, a] of [[1, 0.16], [0.62, 0.24], [0.3, 0.5]]) {
        const rr = Math.max(1, Math.round(ra * k));
        c.fillStyle = tint(hex, k < 0.5 ? 0.45 : 0, a);
        for (let j = -rr; j < rr; j++) { const hw = Math.ceil(rr - Math.abs(j + 0.5)); c.fillRect(-hw * G, j * G, hw * 2 * G, G); }
      }
    });
    blit(s, x, y, 0, alpha);
  }
  // 喷焰：几行整格的色条（靠喷口一行最亮，末两行偏暗并收窄），颜色跟着调用方给的色走
  function flame(x, y, len, wid, hex, dir = 1, alpha = 1) {
    const n = Math.max(2, Math.round(len / G)), w = clamp(Math.round(wid / 2.5), 1, 4); // 行数与列数（单位：像素）
    const a = ctx.globalAlpha, x0 = Math.round((x - w * G / 2) / G) * G;
    ctx.globalAlpha = a * alpha;
    for (let k = 0; k < n; k++) {
      const ww = k === n - 1 && w > 1 ? w - 1 : w;
      ctx.fillStyle = k === 0 ? tint(hex, 0.65) : k < n - 2 ? hex : tint(hex, -0.35);
      ctx.fillRect(x0 + ((w - ww) * G) / 2, dir > 0 ? y + k * G : y - (k + 1) * G, ww * G, G);
    }
    ctx.globalAlpha = a;
  }
  // 粒子：一律画成压在像素格上的方块 / 像素圆环；闪光返回 false——它调用的 drawGlow 已经是像素画法
  function particle(p, a) {
    const k = p.kind;
    if (k === 'flash') return false;
    if (k === 'ring') { // 冲击波：像素圆环向外扩散
      const r = (p.r0 + (p.size - p.r0) * (1 - p.life)) / G, s = r > 60 ? 2 * G : G;
      ctx.globalAlpha = a * 0.85;
      pixelRing(p.x, p.y, r, s);
      return true;
    }
    if (k === 'spark') { // 火花：沿速度方向的三格
      for (let i = 0; i < 3; i++) { ctx.globalAlpha = a * (1 - i * 0.3); block(p.x - p.vx * i * 0.9, p.y - p.vy * i * 0.9, G, G, p.color); }
      return true;
    }
    const w = k === 'smoke' ? Math.max(G, Math.round(p.size * (2 - p.life) / G) * 2 * G) : Math.max(G, Math.round(p.size * (0.4 + 0.6 * p.life) / G) * 2 * G);
    ctx.globalAlpha = a * (k === 'smoke' ? 0.5 : 1);
    block(p.x - w / 2, p.y - w / 2, w, w, p.color); // 烟团 / 火点 / 光尘 / 碎片：随生命收缩的方块
    if (k === 'mote') block(p.x - G / 2, p.y - G / 2, G, G, '#eaffff');
    return true;
  }
  // 擦弹圈闪光：沿擦弹圈的一圈像素点，向外扩着淡出
  function grazeRing(x, y, r, f) {
    const a = ctx.globalAlpha;
    ctx.globalAlpha = a * f * 0.9;
    pixelRing(x, y, r / G, G);
    ctx.globalAlpha = a;
  }

  // ---- 背景：深空 + 抖动星云带（预渲染成两屏高的循环图）+ 远星，月亮极慢，近星逐帧画（会闪）。六套配色各一片"空域" ----
  const PALS = [
    { name: '深空星云', base: '#0a0d24', bands: ['#221a55', '#3a2c86', '#6a3f9e', '#12566b'], stars: ['#ffffff', '#9fd8ff', '#ffe9a8'], orb: ['#4f4880', '#7d74b8', '#5f5798', '#6e66a8'] },
    { name: '碧海星云', base: '#061020', bands: ['#0f2a55', '#1a4a86', '#2a6f9e', '#12566b'], stars: ['#ffffff', '#bfe8ff', '#e8f4ff'], orb: ['#3a4a80', '#5a6aa8', '#444f8a', '#4f5c98'] },
    { name: '霓虹星云', base: '#0c0716', bands: ['#3a1055', '#5a1a7a', '#8a2a8a', '#1a2a6a'], stars: ['#ffffff', '#ffb8e0', '#9fd8ff'], orb: ['#5a2a6a', '#8a4a8a', '#6a3a7a', '#7a4488'] },
    { name: '赤焰星云', base: '#160a0c', bands: ['#4a1414', '#7a2414', '#9a3a1a', '#2a0a14'], stars: ['#ffe9a8', '#ffb86a', '#ffffff'], orb: ['#5a2a2a', '#8a4a3a', '#6a3428', '#7a4030'] },
    { name: '极光星云', base: '#06141c', bands: ['#0e3a4a', '#1a5a6a', '#2a8a8a', '#1a2a5a'], stars: ['#ffffff', '#d8f4ff', '#9fd8ff'], orb: ['#3a5a70', '#5a7a98', '#48657e', '#54718c'] },
    { name: '陨石星云', base: '#0d0716', bands: ['#2a1a4a', '#4a2a6a', '#6a3a5a', '#1a1a3a'], stars: ['#ffffff', '#e8d8ff', '#ffe9a8'], orb: ['#4a3a2a', '#6a5a48', '#584838', '#645242'] }
  ];
  const TH = 720; // 星云图的高度（像素）：两屏，纵向无缝
  const dith = (col, sparse) => { const [cv, c] = mk(2, 2); c.fillStyle = col; c.fillRect(0, 0, 1, 1); if (!sparse) c.fillRect(1, 1, 1, 1); return cv; };
  function buildTheme(t) {
    const p = t.pal, r = rng(t.seed), L = t.layers = {};
    const [neb, nc] = mk(240, TH);
    nc.fillStyle = p.base; nc.fillRect(0, 0, 240, TH);
    const pxEllipse = (cx, cy, rx, ry) => {
      for (let dy = -ry; dy < ry; dy++) { const hw = Math.floor(rx * Math.sqrt(1 - (dy / ry) ** 2)); nc.fillRect(cx - hw, cy + dy, hw * 2, 1); }
    };
    // 一条沿正弦线斜贯全屏、首尾相接的星云带：逐层叠抖动色块
    const band = (n, spread, w0, w1, h0, h1) => Array.from({ length: n }, () => {
      const y = r() * TH;
      return [Math.round(120 + 62 * Math.sin(TAU * y / TH + 0.6) + (r() - 0.5) * spread), Math.round(y), Math.round(lerp(w0, w1, r())), Math.round(lerp(h0, h1, r()))];
    });
    const cloud = (col, sparse, list) => {
      nc.fillStyle = nc.createPattern(dith(col, sparse), 'repeat');
      for (const [x, y, rx, ry] of list) for (const dy of [-TH, 0, TH]) pxEllipse(x, y + dy, rx, ry);
    };
    cloud(p.bands[0], false, band(16, 70, 46, 80, 26, 44));
    cloud(p.bands[1], false, band(14, 56, 24, 52, 16, 30));
    cloud(p.bands[2], true, band(14, 44, 14, 34, 9, 18));
    cloud(p.bands[3], true, band(8, 220, 30, 60, 18, 34));
    [[p.stars[0], 34], [p.stars[1], 40], [p.stars[2], 22]].forEach(([col, n]) => { // 远星：画进星云图
      nc.fillStyle = col;
      for (let i = 0; i < n; i++) nc.fillRect(Math.floor(r() * 240), Math.floor(r() * TH), 1, 1);
    });
    L.neb = neb;
    // 月亮：压暗（背景要低亮度，弹幕可读性优先），只露出左上一角
    const [moon, mc] = mk(52, 52), mR = (x, y, w, h, col) => { mc.fillStyle = col; mc.fillRect(x, y, w, h); };
    disc(mR, 26, 26, 25, p.orb[0]);
    disc(mR, 25, 25, 25, p.orb[1]);
    for (const [x, y, cr] of [[18, 18, 6], [32, 30, 5], [15, 33, 4], [36, 14, 3], [26, 40, 3]]) { disc(mR, x, y, cr, p.orb[2]); disc(mR, x + 1, y + 1, cr - 1, p.orb[3]); }
    L.moon = moon;
    const r2 = rng(t.seed + 12);
    L.near = Array.from({ length: 46 }, () => [Math.floor(r2() * 240), r2() * 360, r2()]); // 近星：横坐标、初始纵坐标、亮度档
  }
  function drawTheme(t, time) {
    const L = t.layers, s = BG.scroll, fr = Math.floor(time / 125), yo = Math.floor(s * 0.15) % TH; // 卷动：星云慢、近星快
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(L.neb, 0, (yo - TH) * G, W, TH * G);
    ctx.drawImage(L.neb, 0, yo * G, W, TH * G);
    ctx.drawImage(L.moon, -16 * G, (30 + Math.floor(s * 0.02) % 380) * G, 52 * G, 52 * G);
    for (const [x, y0, v] of L.near) {
      if (v > 0.85 && (fr + x) % 5 === 0) continue; // 一成半的近星会闪
      ctx.fillStyle = v < 0.6 ? t.pal.stars[0] : v < 0.85 ? t.pal.stars[1] : t.pal.stars[2];
      ctx.fillRect(x * G, Math.floor(y0 + s * 1.1) % 360 * G, G, G);
    }
    ctx.imageSmoothingEnabled = true;
  }
  BG.addStyle('pixel', {
    cycle: true, vignette: false,
    themes: PALS.map((pal, i) => ({ name: pal.name, pal, seed: 11 + i * 101, build: buildTheme, update() {}, draw: drawTheme }))
  });

  GFX.addStyle({
    id: 'pixel', name: '像素复古', tag: '像素',
    grid: G, init,
    player, option, bolt, eb, powerup, enemy, ENEMY_ART, BOSS_ART,
    flame, glow, bossCore, particle, grazeRing,
    playerJets: [[-12, 32], [12, 32]], playerLights: [[-22, 0], [22, 0]], // 发动机短舱在两翼根部、航行灯在翼尖导弹上
    hoverCore: false, optionRing: false, // 悬浮炮红核、僚机陀螺环由自己画（像素不自转）
    iconScale: 0.5, iconStep: 26 // HUD 命数小飞机：半个逻辑像素一个像素才清晰
  });
})();
