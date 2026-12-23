/*
 * 飞机大战 —— 背景主题（backgrounds.js）
 * 背景主题的图层绘制与切换管理（内建的是"精致"画风的六套主题）；机体造型等不在这里，见 gfx.js。
 *
 * 不持有游戏状态：只依赖 gfx.js 的绘图工具（全局 GFX），以及 game.js 启动时经 BG.init() 注入的
 * 画布上下文 / 逻辑尺寸 / 配置 / 飘字函数 floatText（切到新背景时提示玩家）。
 * 其余画风（styles/ 下的画风包）经 BG.addStyle() 登记各自的主题表，与内建主题走同一套切换管理。
 * 须按 gfx.js → backgrounds.js → styles/ 下的画风包 → game.js 的顺序加载；对外的全部接口是文件末尾的 window.BG。
 */
(() => {
  'use strict';

  // 取用 gfx.js 的绘图工具与精灵分组接口（gfx.js 须先于本文件加载）
  const { tint, poly, dot, spr, drawGlow, makeLayer, scrollLayer, putSprite, rand, beginGroup, endGroup, dropGroup } = GFX;
  // 由 game.js 启动时经 BG.init() 注入
  let ctx, W, H, CONFIG, floatText;

  // ================= BACKGROUND（背景主题）=================
  // 每套主题 = 静态天幕 + 若干纵向循环卷动的图层 + 漂移物件 + 近景粒子。图层首次使用时才预渲染（惰性构建），
  // 切走后释放显存；每击败一个 Boss 推进一套并交叉淡入。全部保持低亮度低饱和——弹幕与机体的可读性优先。

  // 可复现伪随机（构建图层用：同一地形可反复对照调参）
  function seeded(seed) {
    return () => {
      seed = (seed + 0x6D2B79F5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  // 柔光斑：画进任意 2D 上下文（构建图层用）
  function blob(c, x, y, r, hex, alpha) {
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, tint(hex, 0, alpha)); g.addColorStop(1, tint(hex, 0, 0));
    c.fillStyle = g;
    c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill();
  }
  // 絮状星云：围绕中心撒许多小而淡的扁圆柔光斑（叠出絮状），再压几道暗尘带；上下各补画一份 → 图层纵向无缝
  function nebula(c, R, cx, cy, rad, cols, n, th) {
    const scatter = (count, col, a0, a1, r0, r1) => {
      for (let i = 0; i < count; i++) {
        const a = R() * Math.PI * 2, d = Math.pow(R(), 0.7) * rad;
        const x = cx + Math.cos(a) * d * 1.6, y = cy + Math.sin(a) * d, r = rad * (r0 + R() * (r1 - r0));
        for (const yy of [y, y - th, y + th]) {
          c.save(); c.translate(x, yy); c.scale(1.6, 1);
          blob(c, 0, 0, r, typeof col === 'string' ? col : col[i % col.length], a0 + R() * (a1 - a0));
          c.restore();
        }
      }
    };
    scatter(n, cols, 0.022, 0.05, 0.08, 0.3);
    scatter(8, '#02030a', 0.16, 0.3, 0.1, 0.22); // 暗尘带
  }
  function starSprite() { // 近景星：柔光核心 + 四向十字光芒
    return spr('star', 32, 32, 0, (c) => {
      blob(c, 0, 0, 15, '#bfe0ff', 0.5);
      const g = c.createLinearGradient(-16, 0, 16, 0);
      g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.5, 'rgba(255,255,255,0.95)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = g; c.fillRect(-16, -0.5, 32, 1);
      c.save(); c.rotate(Math.PI / 2); c.fillRect(-16, -0.5, 32, 1); c.restore();
      dot(c, 0, 0, 1.6, '#ffffff');
    });
  }
  // 三层视差星光（深空星云 / 小行星带共用）：远两层是小方点，近层用星形精灵并缓慢闪烁
  function makeStars(R, counts) {
    return counts.map((n, k) => Array.from({ length: n }, () => ({
      x: R() * W, y: R() * H, v: [0.35, 0.95, 2.1][k] * (0.8 + R() * 0.4), s: [1, 1.4, 2.1][k] * (0.7 + R() * 0.6),
      a: [0.3, 0.5, 0.85][k] * (0.6 + R() * 0.4), p: R() * 6.28
    })));
  }
  function updateStars(stars, dt) {
    for (const layer of stars) for (const s of layer) { s.y += s.v * dt; if (s.y > H) { s.y -= H; s.x = Math.random() * W; } }
  }
  function drawStars(stars, time, A) {
    ctx.fillStyle = '#ffffff';
    for (let k = 0; k < 2; k++) for (const s of stars[k]) { ctx.globalAlpha = A * s.a; ctx.fillRect(s.x, s.y, s.s, s.s); }
    const sp = starSprite();
    for (const s of stars[2]) {
      ctx.globalAlpha = A * s.a * (0.75 + 0.25 * Math.sin(time * 0.004 + s.p));
      const r = s.s * 3.4;
      ctx.drawImage(sp.cv, s.x - r, s.y - r, r * 2, r * 2);
    }
    ctx.globalAlpha = A;
  }

  // ---- 1. 深空星云：絮状星云天幕（极慢漂移）+ 三层视差星光 + 偶发流星 ----
  function buildNebula(t) {
    const R = seeded(t.layoutSeed), L = t.layers = {}, th = 1440;
    L.base = makeLayer(W, H, (c) => { // 静止的天幕底色
      const g = c.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#0a0e27'); g.addColorStop(1, '#02030a');
      c.fillStyle = g; c.fillRect(0, 0, W, H);
    }, 1);
    L.sky = makeLayer(W, th, (c) => {
      nebula(c, R, 130, 300, 220, ['#5a3fb8', '#7a4fc8'], 130, th);
      nebula(c, R, 370, 900, 240, ['#1a7f9a', '#2a5aa8'], 125, th);
      nebula(c, R, 260, 1250, 140, ['#b04a8a'], 45, th);
    }, 1);
    t.stars = makeStars(R, [90, 55, 22]);
    t.shoot = null; t.shootAt = 180 + R() * 360;
  }
  function updateNebula(t, dt) {
    updateStars(t.stars, dt);
    if (t.shoot) {
      t.shoot.x += t.shoot.vx * dt; t.shoot.y += t.shoot.vy * dt;
      if ((t.shoot.life -= 0.022 * dt) <= 0) { t.shoot = null; t.shootAt = 260 + Math.random() * 520; }
    } else if ((t.shootAt -= dt) <= 0) {
      t.shoot = { x: rand(60, W - 60), y: rand(20, 280), vx: rand(-2.4, 2.4), vy: rand(6, 9), life: 1 };
    }
  }
  function drawNebula(t, time, A) {
    ctx.drawImage(t.layers.base.cv, 0, 0, W, H);
    scrollLayer(t.layers.sky, bgScroll * 0.04);
    drawStars(t.stars, time, A);
    const s = t.shoot;
    if (s) { // 流星：沿行进方向拖出渐隐的光尾
      const len = 90 * Math.sin(Math.PI * s.life), d = Math.hypot(s.vx, s.vy), tx = s.x - s.vx / d * len, ty = s.y - s.vy / d * len;
      const g = ctx.createLinearGradient(s.x, s.y, tx, ty);
      g.addColorStop(0, 'rgba(255,255,255,0.9)'); g.addColorStop(1, 'rgba(200,220,255,0)');
      ctx.globalAlpha = A; ctx.strokeStyle = g; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(tx, ty); ctx.stroke();
    }
  }

  // ---- 2. 月夜洋面：月光洒在海面的粼粼波光 + 岛屿礁盘 + 云影与低云 + 小舟尾迹 ----
  function islandSprite(t, k, R) { // 岛屿：礁盘浅滩 + 不规则陆地 + 植被斑块 + 沙滩边 + 零星村灯
    const r = 34 + R() * 34, p = [];
    for (let i = 0; i < 10; i++) { const a = i * Math.PI * 2 / 10, rr = r * (0.66 + R() * 0.42); p.push(Math.cos(a) * rr, Math.sin(a) * rr * 0.84); }
    const d = Math.ceil(r * 3.1), h = d / 2;
    return spr('isle' + t.seed + '_' + k, d, d, 0, (c) => {
      const ring = (k2, col, al) => { c.save(); c.scale(k2, k2); poly(c, p); c.globalAlpha = al; c.fillStyle = col; c.fill(); c.restore(); };
      ring(1.42, '#0f4a58', 0.6); ring(1.24, '#177a86', 0.5); ring(1.1, '#2aa0a0', 0.42); // 礁盘浅滩
      poly(c, p);
      const g = c.createLinearGradient(0, -h, 0, h);
      g.addColorStop(0, '#1c3122'); g.addColorStop(1, '#0b150e');
      c.fillStyle = g; c.fill(); c.lineWidth = 2.2; c.lineJoin = 'round'; c.strokeStyle = '#8a8468'; c.stroke(); // 沙滩边
      for (let i = 0; i < 9; i++) { // 植被 / 山地
        const a = R() * 6.28, dd = R() * r * 0.55;
        blob(c, Math.cos(a) * dd, Math.sin(a) * dd * 0.8, 7 + R() * 12, i % 3 ? '#264a2a' : '#3d2e22', 0.75);
      }
      for (let i = 0; i < 3; i++) { // 村灯
        const a = R() * 6.28, dd = r * (0.3 + R() * 0.4), x = Math.cos(a) * dd, y = Math.sin(a) * dd * 0.8;
        blob(c, x, y, 5, '#ffcf6b', 0.55); dot(c, x, y, 1, '#fff1c8');
      }
    });
  }
  function cloudSprite(key, hex, seed) { // 云：多个柔边圆团聚成一朵（key 区分亮云 / 云影）
    return spr('cloud' + key, 220, 130, 0, (c) => {
      const R = seeded(seed);
      for (let i = 0; i < 11; i++) blob(c, (R() - 0.5) * 170, (R() - 0.5) * 64, 24 + R() * 30, hex, 0.42);
    });
  }
  const isleX = (o) => rand(o.s.w * 0.32, W - o.s.w * 0.32); // 岛屿横坐标：礁盘不出左右边界
  function boatSprite() { // 小舟：深色尖头船身 + 白色驾驶舱 + 桅灯
    return spr('boat', 16, 24, 2, (c) => {
      poly(c, [0, -10, 3.2, -4, 3.2, 8, -3.2, 8, -3.2, -4]);
      const g = c.createLinearGradient(-3, 0, 3, 0);
      g.addColorStop(0, '#5a7088'); g.addColorStop(1, '#141f2c');
      c.fillStyle = g; c.fill(); c.lineWidth = 1; c.lineJoin = 'round'; c.strokeStyle = '#c8dcee'; c.stroke();
      c.fillStyle = '#eef4fb'; c.fillRect(-1.6, -1, 3.2, 4.5);
      dot(c, 0, -7, 1.2, '#fff4d0');
    });
  }
  function buildOcean(t) {
    const R = seeded(t.layoutSeed), L = t.layers = {};
    const wave = (c, h, n, x0, spread, col, a0, a1, len) => { // 短弧波纹（上下补画 → 无缝）
      c.strokeStyle = col; c.lineCap = 'round';
      for (let i = 0; i < n; i++) {
        const x = x0 + (R() + R() - 1) * spread, y = R() * h, l = len * (0.5 + R()), bend = (R() - 0.5) * 4;
        c.globalAlpha = a0 + R() * (a1 - a0); c.lineWidth = 0.8 + R() * 0.8;
        for (const yy of [y, y - h, y + h]) { c.beginPath(); c.moveTo(x - l / 2, yy); c.quadraticCurveTo(x, yy + bend, x + l / 2, yy); c.stroke(); }
      }
      c.globalAlpha = 1;
    };
    L.water = makeLayer(W, 960, (c) => {
      c.fillStyle = '#07182e'; c.fillRect(0, 0, W, 960);
      for (let i = 0; i < 26; i++) { // 深浅相间的水色
        const x = R() * W, y = R() * 960, r = 90 + R() * 120;
        for (const yy of [y, y - 960, y + 960]) blob(c, x, yy, r, i % 2 ? '#0b2a4a' : '#04101f', 0.4);
      }
      wave(c, 960, 520, W / 2, W * 0.75, '#4f8fc0', 0.05, 0.14, 22);
    });
    L.glint = makeLayer(W, 1280, (c) => wave(c, 1280, 300, 330, 100, '#e6f3ff', 0.12, 0.55, 7), 1); // 月光带：单独一层以便呼吸闪烁
    t.isles = [0, 1, 2].map((i) => { const o = { s: islandSprite(t, i, R), y: i * 400 - 300 + R() * 200, v: 1, k: 1 }; o.x = isleX(o); return o; });
    t.shadows = [0, 1, 2].map(() => ({ s: cloudSprite('Dark', '#020810', 3), x: R() * W, y: R() * H, v: 1, k: 0.5 + R() * 0.5 }));
    t.clouds = [0, 1, 2, 3].map(() => ({ s: cloudSprite('Lit', '#e6eef8', 7), x: R() * W, y: R() * H, v: 1.7 + R() * 0.5, k: 0.7 + R() * 0.9, a: 0.1 + R() * 0.1 }));
    t.boats = [0, 1].map(() => ({ x: R() * W, y: R() * H, v: 0.35 + R() * 0.3 }));
  }
  function updateOcean(t, dt) {
    for (const o of t.isles) { o.y += o.v * dt; if (o.y > H + o.s.h / 2) { o.y = -o.s.h / 2 - rand(120, 620); o.x = isleX(o); o.k = -o.k; } }
    for (const list of [t.shadows, t.clouds]) for (const o of list) {
      o.y += o.v * dt; if (o.y > H + 90) { o.y = -90 - rand(0, 260); o.x = rand(60, W - 60); }
    }
    for (const o of t.boats) { o.y += o.v * dt; if (o.y > H + 70) { o.y = -70 - rand(0, 500); o.x = rand(30, W - 30); } }
  }
  function drawOcean(t, time, A) {
    scrollLayer(t.layers.water, bgScroll);
    ctx.globalAlpha = A * (0.75 + 0.25 * Math.sin(time * 0.0012)); // 月光带缓慢呼吸
    scrollLayer(t.layers.glint, bgScroll);
    for (const o of t.isles) { ctx.globalAlpha = A; ctx.save(); ctx.translate(o.x, o.y); ctx.scale(o.k, 1); ctx.drawImage(o.s.cv, -o.s.w / 2, -o.s.h / 2, o.s.w, o.s.h); ctx.restore(); }
    for (const o of t.shadows) { ctx.globalAlpha = A * 0.5; putSprite(o.s, o.x, o.y, o.k); } // 云影：与海面同层
    ctx.globalAlpha = A;
    ctx.lineCap = 'round';
    for (const o of t.boats) { // 小舟：比海面流得慢 = 在水里向前航行，尾迹拖在船后（向下）
      const g = ctx.createLinearGradient(0, o.y + 6, 0, o.y + 70); // 尾迹：船尾浓、远处散
      g.addColorStop(0, 'rgba(220,236,255,0.55)'); g.addColorStop(1, 'rgba(220,236,255,0)');
      ctx.strokeStyle = g; ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.moveTo(o.x - 2.5, o.y + 8); ctx.lineTo(o.x - 15, o.y + 68); ctx.moveTo(o.x + 2.5, o.y + 8); ctx.lineTo(o.x + 15, o.y + 68); ctx.stroke();
      ctx.globalAlpha = A * 0.4; ctx.lineWidth = 3.5; // 尾流
      ctx.beginPath(); ctx.moveTo(o.x, o.y + 9); ctx.lineTo(o.x, o.y + 52); ctx.stroke();
      ctx.globalAlpha = A;
      putSprite(boatSprite(), o.x, o.y);
    }
    for (const o of t.clouds) { ctx.globalAlpha = A * o.a; putSprite(o.s, o.x, o.y, o.k); } // 低云：更靠近镜头，流速更快
    ctx.globalAlpha = A;
  }

  // ---- 3. 霓虹都市：俯瞰夜之城——街区网格 + 2.5D 楼顶 + 霓虹招牌与街灯 + 紫雾 + 空中车流 + 雨 ----
  function buildCity(t) {
    const R = seeded(t.layoutSeed), L = t.layers = {};
    const GX = 80, GY = 96, TH = GY * 12; // 街区间隔（横向 / 纵向）；图层高取纵向周期的整数倍 → 上下无缝
    const ROOFS = ['#111426', '#151830', '#0f1226', '#171a30'], NEON = ['#ff4fd8', '#4ff0ff', '#ffb84f', '#8a6bff'];
    L.city = makeLayer(W, TH, (c) => {
      c.fillStyle = '#05050c'; c.fillRect(0, 0, W, TH); // 街道（沥青）
      for (let by = 0; by <= 12; by++) for (let bx = 0; bx < 6; bx++) { // 街区基底
        c.fillStyle = '#0c0b19'; c.fillRect(bx * GX + 7, by * GY + 7, GX - 14, GY - 14);
      }
      for (let bx = 0; bx <= 6; bx++) for (let y = 0; y < TH; y += 32) { // 纵向街道的街灯
        const x = Math.min(bx * GX, W);
        dot(c, x, y, 1.1, '#ffcf8a'); blob(c, x, y, 8, '#ff9a4a', 0.22);
      }
      for (let by = 0; by <= 12; by++) for (let x = 16; x < W; x += 32) { dot(c, x, by * GY, 1.1, '#ffcf8a'); blob(c, x, by * GY, 8, '#ff9a4a', 0.22); } // 横向街道
      for (let by = 0; by < 12; by++) for (let bx = 0; bx < 6; bx++) { // 楼宇：楼顶相对楼脚整体上移，露出下方的背光正面
        const x0 = bx * GX + 7, y0 = by * GY + 7, bw = GX - 14, bh = GY - 14;
        const cols = R() < 0.5 ? 1 : 2, rows = R() < 0.6 ? 1 : 2;
        for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
          const w = bw / cols - 6 - R() * 10, h = bh / rows - 6 - R() * 10;
          const x = x0 + i * (bw / cols) + 3 + R() * 4, y = y0 + j * (bh / rows) + 3 + R() * 4;
          const ht = 4 + R() * 9, base = ROOFS[(R() * 4) | 0];
          c.fillStyle = '#03030a'; c.fillRect(x, y + h - ht, w, ht);
          const g = c.createLinearGradient(x, y - ht, x + w, y - ht + h);
          g.addColorStop(0, tint(base, 0.16)); g.addColorStop(1, tint(base, -0.12));
          c.fillStyle = g; c.fillRect(x, y - ht, w, h);
          c.strokeStyle = 'rgba(160,170,210,0.2)'; c.lineWidth = 1; c.strokeRect(x + 0.5, y - ht + 0.5, w - 1, h - 1);
          for (let k = 0, n = 1 + ((R() * 3) | 0); k < n; k++) { // 屋顶设备
            c.fillStyle = '#2a2e45'; c.fillRect(x + 3 + R() * (w - 10), y - ht + 3 + R() * (h - 10), 3 + R() * 3, 3 + R() * 3);
          }
          if (w > 30 && h > 30 && R() < 0.18) { // 停机坪
            c.strokeStyle = '#4a5070'; c.lineWidth = 1.2; c.beginPath(); c.arc(x + w / 2, y - ht + h / 2, 8, 0, Math.PI * 2); c.stroke();
            c.fillStyle = '#6a7296'; c.font = 'bold 9px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
            c.fillText('H', x + w / 2, y - ht + h / 2 + 0.5);
          }
          if (R() < 0.4) { // 霓虹招牌
            const col = NEON[(R() * 4) | 0], nx = x + 4 + R() * (w - 16), ny = y - ht + 4 + R() * (h - 8);
            blob(c, nx + 4, ny + 1.5, 13, col, 0.3); c.fillStyle = col; c.fillRect(nx, ny, 8 + R() * 5, 3);
          }
          if (R() < 0.25) { // 天线 + 航空障碍灯
            const ax = x + 4 + R() * (w - 8), ay = y - ht + 4 + R() * (h - 8);
            c.strokeStyle = '#3a3f58'; c.lineWidth = 1; c.beginPath(); c.moveTo(ax, ay); c.lineTo(ax, ay - 6); c.stroke();
            dot(c, ax, ay - 6, 1.2, '#ff4d4d');
          }
        }
      }
    });
    L.haze = makeLayer(W, H, (c) => { // 城市光雾：底部泛紫、顶部压暗（画在楼宇之上）
      const g = c.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, 'rgba(5,3,14,0.55)'); g.addColorStop(0.35, 'rgba(40,10,60,0)'); g.addColorStop(1, 'rgba(60,14,80,0.34)');
      c.fillStyle = g; c.fillRect(0, 0, W, H);
    }, 1);
    t.cars = Array.from({ length: 5 }, () => ({ x: R() * W, y: R() * H, vx: (R() < 0.5 ? -1 : 1) * (0.9 + R() * 0.9), c: R() < 0.5 ? '#ff4d6d' : '#fff4d0' }));
    t.rain = Array.from({ length: 46 }, () => ({ x: R() * W, y: R() * H, v: 6 + R() * 4, l: 9 + R() * 10, a: 0.08 + R() * 0.12 }));
  }
  function updateCity(t, dt) {
    for (const o of t.cars) {
      o.x += o.vx * dt; o.y += 1.5 * dt;
      if (o.y > H + 20) { o.y = -20 - rand(0, 240); o.x = rand(0, W); o.vx = (Math.random() < 0.5 ? -1 : 1) * rand(0.9, 1.8); }
      if (o.x < -40) o.x = W + 40; else if (o.x > W + 40) o.x = -40;
    }
    for (const r of t.rain) { r.y += r.v * dt; r.x -= r.v * 0.16 * dt; if (r.y > H + 20) { r.y -= H + 40; r.x = rand(0, W + 60); } }
  }
  function drawCity(t, time, A) {
    scrollLayer(t.layers.city, bgScroll);
    ctx.drawImage(t.layers.haze.cv, 0, 0, W, H);
    for (const o of t.cars) { // 空中车流：车灯 + 拖出的光轨
      drawGlow(o.c, o.x, o.y, 9, 0.8 * A);
      ctx.strokeStyle = o.c; ctx.globalAlpha = A * 0.3; ctx.lineWidth = 1.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(o.x, o.y); ctx.lineTo(o.x - Math.sign(o.vx) * 16, o.y); ctx.stroke();
      ctx.globalAlpha = A; dot(ctx, o.x, o.y, 1.5, '#ffffff');
    }
    ctx.strokeStyle = '#cfd8ff'; ctx.lineWidth = 1;
    for (const r of t.rain) { ctx.globalAlpha = A * r.a; ctx.beginPath(); ctx.moveTo(r.x, r.y); ctx.lineTo(r.x + r.l * 0.16, r.y - r.l); ctx.stroke(); }
    ctx.globalAlpha = A;
  }

  // ---- 4. 熔岩裂谷：玄武岩板块 + 蜿蜒的熔岩河（明暗呼吸）+ 飞舞的火星 ----
  function buildVolcano(t) {
    const R = seeded(t.layoutSeed), L = t.layers = {}, TH = 1152;
    // 熔岩河中线：y 的周期函数（周期 = 图层高）→ 上下无缝
    const X0 = 150 + R() * 180, A1 = 60 + R() * 40, A2 = 22 + R() * 14, F1 = 2 + ((R() * 2) | 0), F2 = 5 + ((R() * 3) | 0), P1 = R() * 6.28, P2 = R() * 6.28;
    const riverX = (y) => X0 + A1 * Math.sin(Math.PI * 2 * F1 * y / TH + P1) + A2 * Math.sin(Math.PI * 2 * F2 * y / TH + P2);
    L.rock = makeLayer(W, TH, (c) => {
      c.fillStyle = '#120c0b'; c.fillRect(0, 0, W, TH);
      c.lineJoin = 'round';
      for (let i = 0; i < 170; i++) { // 岩板：深浅不一的随机多边形（上下补画 → 无缝）
        const cx = R() * W, cy = R() * TH, r = 16 + R() * 46, n = 5 + ((R() * 4) | 0), p = [];
        for (let k = 0; k < n; k++) { const a = k * Math.PI * 2 / n + R() * 0.5, rr = r * (0.6 + R() * 0.5); p.push([Math.cos(a) * rr, Math.sin(a) * rr]); }
        const col = ['#1a1210', '#201512', '#17100e', '#241a16'][(R() * 4) | 0];
        for (const yy of [cy, cy - TH, cy + TH]) {
          poly(c, p.map(([px, py]) => [px + cx, py + yy]).flat());
          c.fillStyle = col; c.fill(); c.lineWidth = 1.2; c.strokeStyle = '#090504'; c.stroke();
        }
      }
    });
    L.lava = makeLayer(W, TH, (c) => { // 熔岩单独一层：绘制时叠在岩板上并做明暗呼吸
      const path = (pts) => { c.beginPath(); c.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]); };
      const river = [];
      for (let y = -24; y <= TH + 24; y += 6) river.push([riverX(y), y]);
      const veins = []; // 支流：从主河向两侧随机游走裂开的熔岩裂缝
      for (let i = 0; i < 6; i++) {
        const y = R() * TH, dir = R() < 0.5 ? -1 : 1, v = [[riverX(y), y]];
        let x = riverX(y), yy = y;
        for (let k = 0; k < 7; k++) { x += dir * (8 + R() * 16); yy += (R() - 0.5) * 30; v.push([x, yy]); }
        veins.push(v);
      }
      c.lineJoin = 'round'; c.lineCap = 'round';
      const stroke = (pts, w, col) => { path(pts); c.lineWidth = w; c.strokeStyle = col; c.stroke(); };
      stroke(river, 46, 'rgba(255,80,16,0.14)'); // 辉光
      stroke(river, 34, '#3a1408');               // 冷却的熔岩岸
      stroke(river, 27, '#5c1a06');
      stroke(river, 21, '#8a2408');
      stroke(river, 15, '#c4340a');
      stroke(river, 9, '#e85514');
      stroke(river, 4, '#ff8a2a');                // 炽热内核（窄，避免与黄色子弹混淆）
      for (const v of veins) { stroke(v, 8, '#3a1408'); stroke(v, 3, '#a82c08'); }
      for (let i = 0; i < 4; i++) { // 熔岩潭
        const y = R() * TH, x = riverX(y) + (R() - 0.5) * 30, r = 12 + R() * 16;
        for (const yy of [y, y - TH, y + TH]) {
          c.beginPath(); c.ellipse(x, yy, r, r * 0.7, 0, 0, Math.PI * 2); c.fillStyle = '#3a1408'; c.fill();
          c.beginPath(); c.ellipse(x, yy, r * 0.72, r * 0.5, 0, 0, Math.PI * 2); c.fillStyle = '#c4340a'; c.fill();
        }
      }
    }, 1);
    t.embers = Array.from({ length: 34 }, () => ({ x: R() * W, y: R() * H, v: 1.6 + R() * 1.4, s: 0.8 + R() * 1.4, p: R() * 6.28 }));
  }
  function updateVolcano(t, dt, time) {
    for (const e of t.embers) {
      e.y += e.v * dt; e.x += Math.sin(time * 0.003 + e.p) * 0.5 * dt;
      if (e.y > H + 6) { e.y -= H + 12; e.x = Math.random() * W; }
    }
  }
  function drawVolcano(t, time, A) {
    scrollLayer(t.layers.rock, bgScroll);
    ctx.globalAlpha = A * (0.74 + 0.16 * Math.sin(time * 0.0021)); // 熔岩明暗呼吸
    scrollLayer(t.layers.lava, bgScroll);
    for (const e of t.embers) { // 火星：忽明忽暗地飘过
      const a = 0.45 + 0.55 * Math.sin(time * 0.012 + e.p * 3);
      ctx.globalAlpha = A * Math.max(0.15, a);
      ctx.fillStyle = '#ff9a3b'; ctx.fillRect(e.x, e.y, e.s, e.s);
    }
    ctx.globalAlpha = A;
  }

  // ---- 5. 极地冰海：暗色海水上的漂浮冰盘 + 水面极光倒影（流动的绿 / 紫柔光）+ 飘雪 ----
  function floeSprite(t, k, R) { // 冰盘：冰壁投影 + 受光冰面 + 裂纹雪斑 + 左上高光边（保持中等亮度，不抢弹幕）
    const r = 17 + R() * 26, p = [];
    for (let i = 0, n = 7 + ((R() * 4) | 0); i < n; i++) { const a = i * Math.PI * 2 / n, rr = r * (0.7 + R() * 0.4); p.push(Math.cos(a) * rr, Math.sin(a) * rr * 0.85); }
    const d = Math.ceil(r * 2.7);
    return spr('floe' + t.seed + '_' + k, d, d, 0, (c) => {
      poly(c, p.map((v, i) => v + (i % 2 ? 3 : 2.5))); c.fillStyle = '#021016'; c.fill(); // 冰壁投影
      poly(c, p);
      const g = c.createLinearGradient(0, -r, 0, r);
      g.addColorStop(0, '#7fa2b8'); g.addColorStop(1, '#4f7088');
      c.fillStyle = g; c.fill(); c.lineWidth = 1.2; c.lineJoin = 'round'; c.strokeStyle = '#2a4f64'; c.stroke();
      for (let i = 0; i < 7; i++) { // 雪斑
        const a = R() * 6.28, dd = R() * r * 0.6;
        blob(c, Math.cos(a) * dd, Math.sin(a) * dd * 0.8, 6 + R() * 12, '#c8dce6', 0.22);
      }
      c.save(); poly(c, p); c.clip(); // 裂纹只画在冰盘内
      c.strokeStyle = 'rgba(30,66,86,0.7)'; c.lineWidth = 0.9; c.lineCap = 'round';
      for (let i = 0; i < 4; i++) { // 裂纹：从冰面内一点折向边缘
        let x = (R() - 0.5) * r, y = (R() - 0.5) * r * 0.6, a = R() * 6.28;
        c.beginPath(); c.moveTo(x, y);
        for (let k = 0; k < 3; k++) { a += (R() - 0.5) * 0.9; x += Math.cos(a) * r * 0.3; y += Math.sin(a) * r * 0.3; c.lineTo(x, y); }
        c.stroke();
      }
      c.restore();
      c.save(); c.beginPath(); c.rect(-d / 2, -d / 2, d, d * 0.42); c.clip(); // 只在左上保留的高光边
      poly(c, p); c.lineWidth = 2.2; c.strokeStyle = 'rgba(230,244,250,0.8)'; c.stroke();
      c.restore();
    });
  }
  function buildArctic(t) {
    const R = seeded(t.layoutSeed), L = t.layers = {};
    L.water = makeLayer(W, 960, (c) => {
      c.fillStyle = '#05161d'; c.fillRect(0, 0, W, 960);
      for (let i = 0; i < 24; i++) { // 深浅相间的水色
        const x = R() * W, y = R() * 960, r = 80 + R() * 130;
        for (const yy of [y, y - 960, y + 960]) blob(c, x, yy, r, i % 2 ? '#0a2a33' : '#030c11', 0.4);
      }
      c.strokeStyle = '#6fb8c8'; c.lineWidth = 0.8; c.lineCap = 'round';
      for (let i = 0; i < 260; i++) { // 细碎波纹
        const x = R() * W, y = R() * 960, l = 6 + R() * 16;
        c.globalAlpha = 0.05 + R() * 0.1;
        for (const yy of [y, y - 960, y + 960]) { c.beginPath(); c.moveTo(x - l / 2, yy); c.quadraticCurveTo(x, yy + 1.5, x + l / 2, yy); c.stroke(); }
      }
      c.globalAlpha = 1;
    });
    t.floes = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => {
      const o = { s: floeSprite(t, i % 6, R), y: i * 120 - 160 + R() * 140, rot: (R() - 0.5) * 0.6 };
      o.x = rand(o.s.w * 0.3, W - o.s.w * 0.3);
      return o;
    });
    t.aurora = ['#3dffb0', '#3dffb0', '#7a5cff', '#2ad8ff', '#3dffb0'].map((col, i) => ({ col, x: R() * W, y: i * 170 + R() * 120, r: 90 + R() * 70, p: R() * 6.28, w: 0.6 + R() * 0.8 }));
    t.snow = Array.from({ length: 46 }, () => ({ x: R() * W, y: R() * H, v: 2 + R() * 1.4, s: 1 + R() * 1.6, a: 0.35 + R() * 0.45, p: R() * 6.28 }));
  }
  function updateArctic(t, dt, time) {
    for (const o of t.floes) { o.y += dt; if (o.y > H + o.s.h / 2) { o.y = -o.s.h / 2 - rand(20, 260); o.x = rand(o.s.w * 0.3, W - o.s.w * 0.3); o.rot = rand(-0.3, 0.3); } }
    for (const o of t.aurora) { o.y += dt; o.x += Math.sin(time * 0.0007 + o.p) * o.w * dt; if (o.y > H + o.r) { o.y = -o.r - rand(0, 200); o.x = Math.random() * W; } }
    for (const s of t.snow) { s.y += s.v * dt; s.x += Math.sin(time * 0.002 + s.p) * 0.5 * dt; if (s.y > H + 4) { s.y -= H + 8; s.x = Math.random() * W; } }
  }
  function drawArctic(t, time, A) {
    scrollLayer(t.layers.water, bgScroll);
    for (const o of t.aurora) { // 极光倒影：横向拉长的光带，明暗起伏，只落在开阔水面上
      ctx.save(); ctx.translate(o.x, o.y); ctx.scale(2.3, 1);
      drawGlow(o.col, 0, 0, o.r, A * (0.17 + 0.09 * Math.sin(time * 0.0011 + o.p)));
      ctx.restore();
    }
    ctx.globalAlpha = A;
    for (const o of t.floes) putSprite(o.s, o.x, o.y, 1, o.rot);
    ctx.fillStyle = '#ffffff';
    for (const s of t.snow) { ctx.globalAlpha = A * s.a; ctx.fillRect(s.x, s.y, s.s, s.s); } // 飘雪：近景，流速最快
    ctx.globalAlpha = A;
  }

  // ---- 6. 小行星带：暗紫天幕 + 星光 + 三层视差小行星（各自自转）----
  function rockSprite(t, k, R) { // 小行星：受光渐变的岩体 + 环形山 + 左上轮廓高光
    const r = 24, p = [];
    for (let i = 0; i < 11; i++) { const a = i * Math.PI * 2 / 11, rr = r * (0.72 + R() * 0.36); p.push(Math.cos(a) * rr, Math.sin(a) * rr); }
    return spr('rock' + t.seed + '_' + k, 64, 64, 2, (c) => {
      poly(c, p);
      const g = c.createLinearGradient(-14, -22, 14, 22);
      g.addColorStop(0, '#7a6e66'); g.addColorStop(0.5, '#48403a'); g.addColorStop(1, '#1c1715');
      c.fillStyle = g; c.fill();
      c.save(); c.clip();
      poly(c, p); c.lineWidth = 3; c.lineJoin = 'round'; c.strokeStyle = 'rgba(255,236,210,0.5)'; c.stroke(); // 轮廓受光
      const d = c.createLinearGradient(-r, -r, r, r); // 背光侧压暗（只留左上受光）
      d.addColorStop(0, 'rgba(0,0,0,0)'); d.addColorStop(1, 'rgba(0,0,0,0.6)'); c.fillStyle = d; c.fillRect(-34, -34, 68, 68);
      for (let i = 0; i < 6; i++) { // 环形山：暗坑 + 下缘亮边
        const a = R() * 6.28, dd = R() * r * 0.6, x = Math.cos(a) * dd, y = Math.sin(a) * dd, cr = 2 + R() * 4.5;
        c.beginPath(); c.ellipse(x, y, cr, cr * 0.8, 0, 0, Math.PI * 2); c.fillStyle = 'rgba(20,14,12,0.55)'; c.fill();
        c.beginPath(); c.arc(x, y + 0.6, cr, 0.25, Math.PI - 0.25); c.strokeStyle = 'rgba(220,200,180,0.35)'; c.lineWidth = 0.9; c.stroke();
      }
      c.restore();
      poly(c, p); c.lineWidth = 1.4; c.lineJoin = 'round'; c.strokeStyle = '#0c0908'; c.stroke();
    });
  }
  function buildAsteroid(t) {
    const R = seeded(t.layoutSeed), L = t.layers = {};
    L.base = makeLayer(W, H, (c) => {
      const g = c.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#0d0716'); g.addColorStop(1, '#030206');
      c.fillStyle = g; c.fillRect(0, 0, W, H);
    }, 1);
    L.sky = makeLayer(W, 1440, (c) => { // 绛红 + 靛紫的暗星云
      nebula(c, R, 330, 260, 210, ['#8a2a5a', '#5a2a8a'], 100, 1440);
      nebula(c, R, 120, 1000, 230, ['#4a2a8a', '#2a3a9a'], 95, 1440);
    }, 1);
    t.stars = makeStars(R, [70, 40, 14]);
    const rocks = [0, 1, 2, 3, 4].map((k) => rockSprite(t, k, R));
    const spawn = (n, k0, k1, v, a) => Array.from({ length: n }, () => ({ s: rocks[(R() * 5) | 0], x: R() * W, y: R() * H, k: k0 + R() * (k1 - k0), v, a, rot: R() * 6.28, spin: (R() - 0.5) * 0.012 }));
    t.far = spawn(9, 0.2, 0.42, 0.5, 0.55);
    t.mid = spawn(5, 0.5, 0.9, 1, 0.85);
    t.near = spawn(2, 1.3, 1.9, 1.8, 1);
  }
  function updateAsteroid(t, dt) {
    updateStars(t.stars, dt);
    for (const list of [t.far, t.mid, t.near]) for (const o of list) {
      o.y += o.v * dt; o.rot += o.spin * dt;
      if (o.y > H + 40 * o.k) { o.y = -40 * o.k - rand(0, 360); o.x = Math.random() * W; }
    }
  }
  function drawAsteroid(t, time, A) {
    ctx.drawImage(t.layers.base.cv, 0, 0, W, H);
    scrollLayer(t.layers.sky, bgScroll * 0.04);
    drawStars(t.stars, time, A);
    for (const list of [t.far, t.mid, t.near]) { // 远 → 近：越大越亮、转得越快
      ctx.globalAlpha = A;
      for (const o of list) { ctx.globalAlpha = A * o.a; putSprite(o.s, o.x, o.y, o.k, o.rot); }
    }
    ctx.globalAlpha = A;
  }

  const BACKGROUNDS = [
    { key: 'nebula',   name: '深空星云', build: buildNebula,   update: updateNebula,   draw: drawNebula },
    { key: 'ocean',    name: '月夜洋面', build: buildOcean,    update: updateOcean,    draw: drawOcean },
    { key: 'city',     name: '霓虹都市', build: buildCity,     update: updateCity,     draw: drawCity },
    { key: 'volcano',  name: '熔岩裂谷', build: buildVolcano,  update: updateVolcano,  draw: drawVolcano },
    { key: 'arctic',   name: '极地冰海', build: buildArctic,   update: updateArctic,   draw: drawArctic },
    { key: 'asteroid', name: '小行星带', build: buildAsteroid, update: updateAsteroid, draw: drawAsteroid }
  ];
  // 空域进度：每击败一个 Boss +1，重开一局归零。不按画风的套数取模——各画风的套数不同（内建六套、简约只有一片），
  // 取过模再经套数少的画风切回来，进度就丢了、找不回原来那片景；取主题时才按当前画风的套数绕回（themeAt）
  let bgStep = 0;
  let bgVisit = 0;     // 到访序号：每推进一片 / 重开一局 +1。内建主题靠它认出"新的一次到访"（见 bgTheme）
  let bgPrev = null;   // 淡出中的上一套（切换期间两套同画）
  let bgFade = 1;      // 新背景淡入进度 0→1（帧累计 → 暂停安全）
  let bgScroll = 0;    // 背景卷动距离（像素 / 帧累计）
  let warp = [];       // 切换瞬间冲屏而过的速度线
  let warpRnd = Math.random; // 速度线用的随机数（随画风定，见 switchBackground）
  let VIG = null;      // 暗角图层

  // ---- 画风包的背景 ----
  // 精致画风的六套主题（BACKGROUNDS）是内建的；其余画风（经 styles/*.js 登记）各带一套主题表，与内建主题同一套接口：
  //   themes = [{ name, build(t), update(t, dt, time), draw(t, time, A) }]（t 是主题对象，构建结果挂在 t 上，释放时 t.layers 置空）
  //   cycle = false：全程只有一片景——进度照常推进，但不换景、不飘「进入新空域」、不预生成
  //   vignette = false：不压暗角（像素类画风不叠平滑渐变）
  const PACK_BGS = {};
  function addStyle(id, bg) {
    if (PACK_BGS[id]) throw new Error('背景重复登记：' + id);
    PACK_BGS[id] = bg;
  }
  // reseed：每次到访换随机种子（取两次 Math.random，见 bgTheme）——只有内建主题这么做，画风包的背景须自带固定种子的随机数，
  // 不去动游戏逻辑的随机流
  const bgDef = () => PACK_BGS[style] || { themes: BACKGROUNDS, cycle: true, vignette: true, reseed: true };
  // 画风由 game.js 按用户设置经 BG.setStyle() 注入；未登记的 id 落回 'modern'。切换时释放全部主题图层，新画风下次绘制时重建。
  // 空域进度原样留着：新画风按自己的套数绕回，切走再切回来还是原来那片景
  let style = 'modern';
  function setStyle(id) {
    id = PACK_BGS[id] ? id : 'modern';
    if (id === style) return;
    style = id;
    releaseBackground();
  }

  // 进度 → 当前画风的主题。一律在这里按套数绕回：套数随画风变，直接拿进度当下标会取不到主题、每帧都抛错——
  // 主循环一抛错就停，表现为僵死
  const themeAt = (step) => { const list = bgDef().themes; return list[step % list.length]; };
  // 取主题并按需构建（惰性）。内建主题每次到访换随机种子 → 重访同一主题时地形 / 岛屿也是新的；同一趟里把图层释放后重建
  // （切换画风 / 显示精度变化）则沿用原种子，切走再切回来还是原来那片景。预生成的下一套算下一次到访
  function bgTheme(step) {
    const t = themeAt(step), visit = t === themeAt(bgStep) ? bgVisit : bgVisit + 1;
    if (bgDef().reseed && t.visit !== visit) { // 新的一次到访：记下序号，换种子（还没构建的才换——已构建的照旧沿用）
      // seed 用在精灵缓存的键上，layoutSeed 用在图层与漂移物的布局上。两次取值的先后与次数不要动：动了就跟旧版的随机流错位，
      // 逐帧比对全成了假差异
      if (!t.built) { t.seed = (Math.random() * 1e6) | 0; t.layoutSeed = (Math.random() * 1e9) | 0; }
      t.visit = visit;
    }
    if (!t.built) {
      beginGroup();
      t.build(t);
      t.keys = endGroup();
      t.built = true;
    }
    return t;
  }
  // 释放主题的图层与精灵（背景切走 / 重开一局时调用，控制显存占用）
  function dropTheme(t) {
    if (!t.built) return;
    dropGroup(t.keys);
    t.layers = null; t.built = false;
  }
  // 趁 Boss 登场预生成下一套背景的图层，击败后切换零卡顿
  function prebuildBackground() { if (bgDef().cycle) bgTheme(bgStep + 1); } // 不换景的画风不必预生成
  // 击败 Boss 后推进到下一套背景：旧背景保留做交叉淡出，淡入完成后释放
  function switchBackground() {
    const def = bgDef();
    if (!def.cycle) { bgStep++; bgVisit++; return; } // 不换景的画风：进度照常推进，但不换景、不飘字
    bgPrev = bgTheme(bgStep);
    bgStep++; bgVisit++;
    const cur = bgTheme(bgStep);
    bgFade = 0;
    // 速度线：精致画风照旧取 Math.random（保持既有行为）；画风包的背景不去动游戏随机流，改用固定种子的伪随机数
    warpRnd = def.reseed ? Math.random : seeded(917);
    warp = Array.from({ length: 22 }, () => ({ x: warpRnd() * W, y: warpRnd() * H, v: 14 + warpRnd() * 16, l: 60 + warpRnd() * 120, a: 0.25 + warpRnd() * 0.5 }));
    floatText(W / 2, H / 2 - 36, '进入新空域 · ' + cur.name, '#9fd0ff');
  }
  function resetBackground() {
    const cur = themeAt(bgStep);
    if (bgPrev) dropTheme(bgPrev);
    if (cur !== themeAt(0)) dropTheme(cur); // 上一局停留的主题不再需要（按当前画风的主题表取：画风包的套数与内建的不同）
    bgPrev = null; warp = [];
    bgStep = 0; bgVisit++; bgFade = 1;
    bgTheme(0);
  }

  function updateBackground(dt, time) {
    bgScroll += dt;
    const cur = bgTheme(bgStep);
    cur.update(cur, dt, time);
    if (!bgPrev) return;
    if (bgFade < 1) { // 交叉淡入中：旧背景继续滚动，速度线冲屏
      bgFade = Math.min(1, bgFade + dt / CONFIG.background.fadeFrames);
      bgPrev.update(bgPrev, dt, time);
      for (const w of warp) { w.y += w.v * dt; if (w.y > H + w.l) w.y = -w.l - warpRnd() * 200; }
    } else {
      dropTheme(bgPrev); bgPrev = null; warp = [];
    }
  }
  function drawTheme(t, time, A) {
    ctx.globalAlpha = A;
    t.draw(t, time, A);
    ctx.globalAlpha = 1;
  }
  function drawBackground(time) {
    const def = bgDef();
    const ease = bgFade * bgFade * (3 - 2 * bgFade); // 平滑淡入曲线
    if (bgPrev) drawTheme(bgPrev, time, 1);
    drawTheme(bgTheme(bgStep), time, bgPrev ? ease : 1);
    if (bgPrev && ease < 0.65) { // 速度线：切换前半段掠过，营造跃迁感
      const k = Math.sin(Math.PI * ease / 0.65);
      ctx.strokeStyle = '#cfe6ff';
      if (GFX.grid) { // 像素类画风：一格宽的竖线，压在格线上
        const g = GFX.grid;
        ctx.lineWidth = g; ctx.lineCap = 'butt';
        for (const w of warp) {
          ctx.globalAlpha = w.a * k;
          const x = Math.round(w.x / g) * g, y = Math.round(w.y / g) * g;
          ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - Math.round(w.l / g) * g); ctx.stroke();
        }
      } else {
        ctx.lineCap = 'round'; ctx.lineWidth = 1.4;
        for (const w of warp) { ctx.globalAlpha = w.a * k; ctx.beginPath(); ctx.moveTo(w.x, w.y); ctx.lineTo(w.x, w.y - w.l); ctx.stroke(); }
      }
      ctx.globalAlpha = 1;
    }
    // 暗角：四周压暗，视线聚焦画面中央，也让贴边机体的轮廓更清楚（不压暗角的画风跳过）
    if (def.vignette !== false) {
      if (!VIG) VIG = makeLayer(W, H, (c) => {
        const g = c.createRadialGradient(W / 2, H * 0.46, H * 0.34, W / 2, H * 0.5, H * 0.8);
        g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.4)');
        c.fillStyle = g; c.fillRect(0, 0, W, H);
      }, 1);
      ctx.drawImage(VIG.cv, 0, 0, W, H);
    }
    ctx.imageSmoothingEnabled = true; // 像素类画风的主题会关掉平滑画低分辨率图层，这里统一复位
  }

  // ---- 接入 ----
  // 由 game.js 启动时调用一次：注入画布上下文 / 逻辑尺寸 / 配置（交叉淡入帧数）/ 飘字函数
  function init(deps) {
    ({ ctx, W, H, CONFIG, floatText } = deps);
  }
  const dropAll = (list) => { for (const t of list) dropTheme(t); };
  // 绘制缩放变化（或切换画风）后调用：全部主题图层按旧精度缓存，一并释放；当前主题下次绘制时重建
  function releaseBackground() {
    dropAll(BACKGROUNDS);
    for (const id in PACK_BGS) dropAll(PACK_BGS[id].themes);
    bgPrev = null; warp = [];
    bgFade = 1;
    VIG = null;
  }

  // ---- 对外接口（game.js 只经由这里取用）----
  // updateBackground / drawBackground 每帧调用；switchBackground 击败 Boss 后调用；
  // resetBackground 每局开始调用；prebuildBackground 在 Boss 登场时预生成下一套；releaseBackground 见上；
  // setStyle 由 game.js 在画风设置变化时调用（画风 id）；addStyle 由 styles/ 下的画风包加载时登记自己的主题表；
  // scroll = 背景已卷动的逻辑像素数（画风包的主题按它卷动，每帧 +1）
  window.BG = { init, updateBackground, drawBackground, switchBackground, resetBackground, prebuildBackground, releaseBackground, setStyle, addStyle,
    get scroll() { return bgScroll; } };
})();
