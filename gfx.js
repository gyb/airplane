/*
 * 飞机大战 —— 绘图工具与机体造型（gfx.js）
 * 纯 Canvas 路径绘制、无外部资源。两部分内容：
 *   绘图工具   绘制缩放（DPR）、颜色 / 路径工具、柔光、喷焰、预渲染精灵（spr / blit）与精灵分组、离屏图层
 *   造型       玩家机（playerSprite(skin) 可换涂装）/ 僚机 / 弹幕 / 道具的预渲染精灵，敌机造型表 ENEMY_ART、Boss 造型表 BOSS_ART
 *              精致（'modern'）是内建的缺省画风；其余画风（简约 / 像素复古…）各是一个"画风包"，放在 styles/ 下、
 *              经 GFX.addStyle() 登记，由 GFX.setStyle() 切换
 *
 * 不持有游戏状态：只依赖 game.js 启动时经 GFX.init() 注入的画布 / 逻辑尺寸 / 配置 / 类型表
 * （敌机与道具的尺寸、配色在类型表里）。须先于 backgrounds.js、styles/ 下的画风包、game.js 加载；
 * 对外的全部接口是文件末尾的 window.GFX。背景主题不在这里，见 backgrounds.js。
 */
(() => {
  'use strict';

  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const rand = (a, b) => a + Math.random() * (b - a);

  // 由 game.js 启动时经 GFX.init() 注入
  let canvas, ctx, W, H, CONFIG, ENEMY_TYPES, POWERUP_TYPES;

  // ---- 画风 ----
  // 'modern'（精致）是内建的缺省画风；其余画风各是一个"画风包"（styles/*.js，在本文件与 backgrounds.js 之后、
  // game.js 之前加载，经 GFX.addStyle() 登记）。由 game.js 按用户设置经 GFX.setStyle() 注入，随时可切。
  // 包里的各项都是可选的，没给的落到精致画风的实现；各画风的精灵各按自己的键缓存（画风包的键带 "<id>." 前缀），
  // 切换即时生效、切回来也不用重建。造型表、几何参数与各项钩子都随画风走，经 getter 现取（见文件末尾）。
  //   包可以给出的项：
  //     精灵      player(skin) / option() / bolt(w, h, hex) / eb() / powerup(type) / enemy(type) → { cv, w, h }
  //     造型表    ENEMY_ART（paint(c, d) + jets 喷口 [x, y, 焰宽]，可带 fx(e, time) 画逐帧的小部件）/ BOSS_ART（boom / hurt / draw(b, time)）
  //     画法      flame(...) / glow(x, y, r, hex, alpha)（= drawGlow）/ bossCore(...) / particle(p, life) / grazeRing(x, y, r, f)
  //     几何      playerJets [[x, y] × 2] / playerLights [[x, y] × 2]（喷口、航行灯的位置；缺省是精致画风的机身）
  //     逐帧部件  playerFx(e, time, over)（玩家机身上逐帧画的小部件，在玩家机的局部坐标系里：over=0 画在机身之下（如排气管的烟），
  //               over=1 画在机身之上（如螺旋桨）。e 是玩家实体（包只应读它的涂装 e.skin）；双人版标题页放大展示时传 { skin }）
  //     生命周期  init(deps)（game.js 注入画布 / 尺寸 / 配置 / 类型表时转交）/ invalidate()（绘制缩放变化、缓存作废时）
  //     开关      grid（> 0 = 像素类画风：精灵对齐到 grid 逻辑像素的格子上，并关掉会糊掉像素的缩放 / 斜切 / 自转）
  //               hoverCore / optionRing（悬浮炮红核、僚机陀螺环是否仍由 game.js 画）/ grazeSparks（擦弹是否出火花）
  //               iconScale / iconStep（HUD 命数小飞机的大小与间距）
  let style = 'modern';
  const PACKS = {}; // id → 画风包
  const STYLES = [{ id: 'modern', name: '精致', tag: '精致' }];
  const pack = () => PACKS[style];
  function addStyle(p) {
    if (!p || !p.id || p.id === 'modern' || PACKS[p.id]) throw new Error('画风登记无效：' + (p && p.id));
    PACKS[p.id] = p;
    STYLES.push({ id: p.id, name: p.name || p.id, tag: p.tag || p.name || p.id });
  }
  function setStyle(id) { style = PACKS[id] ? id : 'modern'; return style; } // 未登记的 id 落回 'modern'；返回实际生效的 id
  // 像素类画风的格宽（逻辑像素），0 = 不是像素类画风
  const grid = () => (pack() || 0).grid || 0;

  // 画面按"实际显示精度"放大绘制：绘制缩放 DPR = 设备像素比 × 画布的 CSS 放大倍率（下限 1、封顶
  // gfx.maxPixelRatio），即每个逻辑像素占多少设备像素——高分屏、或窗口比 480×720 大而被 CSS 拉伸时都不发虚。
  // 逻辑坐标仍是 480×720（每帧 render 开头 setTransform）；指针换算走 CSS 尺寸，不受影响
  let DPR = 1;
  function applyRenderScale() {
    const need = (window.devicePixelRatio || 1) * (canvas.getBoundingClientRect().width / W);
    const next = clamp(need, 1, CONFIG.gfx.maxPixelRatio);
    if (Math.abs(next - DPR) < 0.01) return;
    DPR = next;
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
  }

  // ---- 颜色工具：以 #rrggbb 为基色向白(t>0)/黑(t<0) 混合，a 为透明度 ----
  function tint(hex, t, a = 1) {
    const n = parseInt(hex.slice(1), 16), w = t > 0 ? 255 : 0, k = Math.abs(t);
    const ch = (v) => Math.round(v + (w - v) * k);
    return `rgba(${ch(n >> 16 & 255)},${ch(n >> 8 & 255)},${ch(n & 255)},${a})`;
  }

  // ---- 路径工具 ----
  // poly：画多边形（扁平数组 [x0,y0,x1,y1…]）；mirror：把"右半边由前到后"的关键点镜像成左右对称的闭合轮廓
  function poly(c, p) {
    c.beginPath(); c.moveTo(p[0], p[1]);
    for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
    c.closePath();
  }
  function mirror(p) {
    const out = p.slice();
    for (let i = p.length - 2; i >= 0; i -= 2) out.push(-p[i], p[i + 1]);
    return out;
  }
  // 装甲板：上亮下暗的渐变 + 深色描边（世界光来自上方，各机型体积感统一）
  function plate(c, p, base, lw = 1.2) {
    let y0 = Infinity, y1 = -Infinity;
    for (let i = 1; i < p.length; i += 2) { if (p[i] < y0) y0 = p[i]; if (p[i] > y1) y1 = p[i]; }
    const g = c.createLinearGradient(0, y0, 0, y1);
    g.addColorStop(0, tint(base, 0.38)); g.addColorStop(0.5, base); g.addColorStop(1, tint(base, -0.32));
    poly(c, p);
    c.fillStyle = g; c.fill();
    c.lineJoin = 'round'; c.lineWidth = lw; c.strokeStyle = tint(base, -0.66); c.stroke();
  }
  function line(c, x1, y1, x2, y2, color, w = 1) {
    c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2);
    c.lineCap = 'round'; c.lineWidth = w; c.strokeStyle = color; c.stroke();
  }
  function dot(c, x, y, r, color) {
    c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fillStyle = color; c.fill();
  }
  // 柔光团：白心→基色→透明的径向渐变，按颜色缓存后缩放着画（代替逐帧 shadowBlur，帧内开销极低）
  const GLOWS = {};
  function drawGlow(hex, x, y, r, alpha = 1) {
    const p = pack(); if (p && p.glow) { p.glow(x, y, r, hex, alpha); return; } // 画风包自己的柔光画法
    let cv = GLOWS[hex];
    if (!cv) {
      cv = GLOWS[hex] = document.createElement('canvas');
      cv.width = cv.height = 64;
      const c = cv.getContext('2d'), g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
      g.addColorStop(0, tint(hex, 0.6, 0.9)); g.addColorStop(0.35, tint(hex, 0, 0.42)); g.addColorStop(1, tint(hex, 0, 0));
      c.fillStyle = g; c.fillRect(0, 0, 64, 64);
    }
    const a = ctx.globalAlpha;
    ctx.globalAlpha = a * alpha;
    ctx.drawImage(cv, x - r, y - r, r * 2, r * 2);
    ctx.globalAlpha = a;
  }

  // ---- 预渲染精灵 ----
  // painter 在"以 (0,0) 为中心、w×h、四周外扩 pad"的逻辑坐标系里作画，结果缓存为离屏画布；
  // 每帧只 drawImage——机身细节（渐变/铆钉/舷窗）画得再细也不占帧预算，动态部分（喷焰/核心/炮塔）在帧内叠加
  const SPRITES = {};
  function spr(key, w, h, pad, painter) {
    if (SPRITES[key]) return SPRITES[key];
    if (building) building.push(key); // 背景构建中：登记键，主题释放时连同清掉
    const lw = w + pad * 2, lh = h + pad * 2;
    const cv = document.createElement('canvas');
    cv.width = Math.ceil(lw * DPR); cv.height = Math.ceil(lh * DPR);
    const c = cv.getContext('2d');
    c.scale(DPR, DPR); c.translate(lw / 2, lh / 2);
    painter(c);
    return (SPRITES[key] = { cv, w: lw, h: lh });
  }
  // 精灵的纯白剪影（受击白闪 / 自爆机蓄力白热）
  function whiteOf(s) {
    if (!s.white) {
      const cv = document.createElement('canvas');
      cv.width = s.cv.width; cv.height = s.cv.height;
      const c = cv.getContext('2d');
      c.drawImage(s.cv, 0, 0);
      c.globalCompositeOperation = 'source-in';
      c.fillStyle = '#ffffff'; c.fillRect(0, 0, cv.width, cv.height);
      s.white = cv;
    }
    return s.white;
  }
  // 把精灵以 (x,y) 为中心画出（可带旋转/透明度）；from 传入白剪影即画整机的白闪。
  // 像素类画风（grid > 0）：不旋转时把精灵的左上角吸附到像素格上，并关掉平滑——画面不发虚
  function blit(s, x, y, rot = 0, alpha = 1, from) {
    const cv = from || s.cv, a = ctx.globalAlpha, g = grid();
    if (alpha !== 1) ctx.globalAlpha = a * alpha;
    if (g) ctx.imageSmoothingEnabled = false;
    if (rot) {
      ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
      ctx.drawImage(cv, -s.w / 2, -s.h / 2, s.w, s.h);
      ctx.restore();
    } else {
      if (g) { x = s.w / 2 + Math.round((x - s.w / 2) / g) * g; y = s.h / 2 + Math.round((y - s.h / 2) / g) * g; }
      ctx.drawImage(cv, x - s.w / 2, y - s.h / 2, s.w, s.h);
    }
    if (g) ctx.imageSmoothingEnabled = true;
    ctx.globalAlpha = a;
  }
  // 给 game.js 用：把实体原点 (x, y) 吸附到像素格上（让以它为中心 blit 的精灵正好压在格线上）；非像素类画风原样返回
  function snap(x, y, s) {
    const g = grid();
    return g ? [s.w / 2 + Math.round((x - s.w / 2) / g) * g, s.h / 2 + Math.round((y - s.h / 2) / g) * g] : [x, y];
  }

  // 精灵分组：一组精灵（如某套背景主题用到的）在构建期间登记到一起，释放时整组删掉
  let building = null; // 构建期间收集新建的精灵键（主题释放时一并清掉）
  function beginGroup() { building = []; }
  function endGroup() { const keys = building; building = null; return keys; }
  function dropGroup(keys) { for (const k of keys) delete SPRITES[k]; }

  // 柔边烟团：中心浓、边缘散的灰色圆团，按颜色缓存（战损冒烟 / 爆炸余烟）
  function puffSprite(hex) {
    return spr('puff:' + hex, 32, 32, 0, (c) => {
      const g = c.createRadialGradient(0, 0, 2, 0, 0, 16);
      g.addColorStop(0, tint(hex, 0.25, 0.8)); g.addColorStop(0.55, tint(hex, 0, 0.42)); g.addColorStop(1, tint(hex, 0, 0));
      dot(c, 0, 0, 16, g);
    });
  }

  // 引擎喷焰：外焰/内焰/白芯三层水滴形 + 柔光。dir=1 向下喷（玩家机尾在下），-1 向上喷（敌机机头朝下）
  function flame(x, y, len, wid, hex, dir = 1, alpha = 1) {
    const p = pack(); if (p && p.flame) { p.flame(x, y, len, wid, hex, dir, alpha); return; } // 画风包自己的喷焰
    drawGlow(hex, x, y + dir * 2, wid * 1.5, 0.55 * alpha); // 柔光在世界坐标里画，不随下面的翻转
    ctx.save();
    ctx.translate(x, y); ctx.scale(1, dir); ctx.globalAlpha *= alpha;
    const tear = (w, l, col) => {
      ctx.beginPath(); ctx.moveTo(-w / 2, 0);
      ctx.quadraticCurveTo(-w * 0.45, l * 0.6, 0, l);
      ctx.quadraticCurveTo(w * 0.45, l * 0.6, w / 2, 0);
      ctx.closePath(); ctx.fillStyle = col; ctx.fill();
    };
    tear(wid, len, tint(hex, -0.1, 0.8));
    tear(wid * 0.58, len * 0.62, tint(hex, 0.55, 0.9));
    tear(wid * 0.28, len * 0.34, '#ffffff');
    ctx.restore();
  }

  // ---- 离屏图层与精灵摆放（背景主题、HUD 图层共用）----
  // 离屏图层：painter 在 0..w × 0..h 逻辑坐标系（原点左上）作画；scale=1 用于纯柔光图层（省显存）
  function makeLayer(w, h, painter, scale = DPR) {
    const cv = document.createElement('canvas');
    cv.width = Math.ceil(w * scale); cv.height = Math.ceil(h * scale);
    const c = cv.getContext('2d');
    c.scale(scale, scale);
    painter(c);
    return { cv, w, h };
  }
  // 纵向循环卷动：offset 为已卷动像素，吸附到设备像素（细线不发虚、不抖动）。offset 越大图层越往下走——与云、船、敌弹
  // 同一个方向（飞机朝画面上方飞，地面从脚下向后退）。2026-12-24 之前这里的符号是反的：整层的地面在往上卷，
  // 只有岛屿、云这些逐帧累加的漂移物在往下走——静态截图看不出来，逐帧截图比对才暴露
  function scrollLayer(l, offset) {
    const th = l.h;
    let y = ((((offset % th) + th) % th) * DPR | 0) / DPR - th; // 图层顶边 = 卷动量 − 一个图层高（落在 (−图层高, 0] 里）
    for (; y < H; y += th) ctx.drawImage(l.cv, 0, y, l.w, l.h);
  }
  // 以 (x,y) 为中心按缩放 k 画精灵
  function putSprite(s, x, y, k = 1, rot = 0) {
    if (rot) {
      ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(k, k);
      ctx.drawImage(s.cv, -s.w / 2, -s.h / 2, s.w, s.h);
      ctx.restore();
    } else {
      const w = s.w * k, h = s.h * k;
      ctx.drawImage(s.cv, x - w / 2, y - h / 2, w, h);
    }
  }

  // ---- 玩家机涂装：机身明暗与描边由 body 推算，机翼取 wing；edge 翼前缘高光、stripe 翼面识别条、
  //      intake 进气口、glass 座舱玻璃渐变（上 → 下）与描边、engine 尾喷口辉光；flame 喷焰与 bullet 主弹
  //      供调用方按涂装取用。缺省即单人版的蓝白涂装；精灵按 key 缓存，换涂装时 key 不能重复 ----
  const playerSkin = {
    key: 'blue', body: '#4aa3ff', wing: '#2f78cc', edge: 'rgba(190,228,255,0.8)', stripe: '#9fd8ff', intake: '#12305a',
    glass: ['#f4fbff', '#7cc4ff', '#1d5ba8', '#0c2b52'], engine: '#5ec8ff', flame: '#4aa3ff', bullet: '#ffe066'
  };

  // 玩家机的喷口与航行灯位置（精致画风的机身；画风包可按自己的机身改，见 GFX.playerJets / GFX.playerLights）
  const PLAYER_JETS = [[-2.6, 22], [2.6, 22]], PLAYER_LIGHTS = [[-20, 14.5], [20, 14.5]];
  // 擦弹圈闪光环（精致画风的画法：一道细环）；f 为闪光强度 0..1。画风包可换成自己的画法，或不画
  function grazeRing(x, y, r, f) {
    ctx.save();
    ctx.globalAlpha = f * 0.75;
    ctx.strokeStyle = '#7fd0ff';
    ctx.lineWidth = 1 + f * 1.6;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // ---- 玩家机：喷气战机（机头朝上）。w/h 取自 CONFIG.player；skin 缺省为蓝白涂装 ----
  function playerSprite(skin = playerSkin) {
    const p = pack(); if (p && p.player) return p.player(skin);
    const B = skin.body; // 机身主色
    return spr('player:' + skin.key, CONFIG.player.width, CONFIG.player.height, 10, (c) => {
      const wing = (p) => plate(c, mirror(p), skin.wing, 1.2);
      wing([2.5, -4, 21, 13, 21, 16.5, 4, 17.5]);            // 主翼（后掠三角翼）
      wing([2, 13.5, 11, 24.5, 9.5, 25, 2, 19.5]);           // 尾翼
      wing([2, -13, 11.5, -5.5, 10, -3.5, 2.5, -8]);         // 鸭翼
      // 翼面细节：前缘高光 + 斜向识别条（左右各一）
      for (const sgn of [1, -1]) {
        line(c, sgn * 2.5, -4, sgn * 21, 13, skin.edge, 1);
        poly(c, [sgn * 6, 4.5, sgn * 18, 13.2, sgn * 18, 14.6, sgn * 6, 6.4]);
        c.fillStyle = skin.stripe; c.fill();
        // 进气口
        c.fillStyle = skin.intake; c.fillRect(sgn > 0 ? 4.8 : -7.4, -1, 2.6, 10);
      }
      // 机身（圆柱明暗：受光侧亮、背光侧暗）
      const g = c.createLinearGradient(-6, 0, 6, 0);
      g.addColorStop(0, tint(B, 0.62)); g.addColorStop(0.35, tint(B, 0.2)); g.addColorStop(0.75, B); g.addColorStop(1, tint(B, -0.35));
      poly(c, [0, -25, 3.2, -17, 5.2, -8, 6, 2, 5.2, 14, 4, 21, -4, 21, -5.2, 14, -6, 2, -5.2, -8, -3.2, -17]);
      c.fillStyle = g; c.fill();
      c.lineJoin = 'round'; c.lineWidth = 1.2; c.strokeStyle = tint(B, -0.66); c.stroke();
      line(c, 0, -22, 0, -15, 'rgba(255,255,255,0.6)', 0.8); // 机脊高光
      line(c, -4.6, 9, 4.6, 9, tint(B, -0.5, 0.7), 0.8);    // 舱段接缝
      // 座舱盖：玻璃渐变 + 高光点
      c.save(); c.translate(0, -9); c.scale(1, 2.1);
      const cg = c.createLinearGradient(0, -3, 0, 3);
      cg.addColorStop(0, skin.glass[0]); cg.addColorStop(0.5, skin.glass[1]); cg.addColorStop(1, skin.glass[2]);
      dot(c, 0, 0, 3, cg);
      c.beginPath(); c.arc(0, 0, 3, 0, Math.PI * 2); c.lineWidth = 0.8; c.strokeStyle = skin.glass[3]; c.stroke();
      c.restore();
      c.beginPath(); c.ellipse(-0.9, -12, 0.9, 1.9, 0, 0, Math.PI * 2); c.fillStyle = 'rgba(255,255,255,0.85)'; c.fill();
      // 双发尾喷口
      for (const sgn of [1, -1]) { dot(c, sgn * 2.6, 20.5, 2.6, '#1b2733'); dot(c, sgn * 2.6, 20.8, 1.5, skin.engine); }
    });
  }

  // ---- 僚机：短翼 + 发光球核的小型浮游炮 ----
  function optionSprite() {
    const p = pack(); if (p && p.option) return p.option();
    return spr('option', 14, 14, 4, (c) => {
      plate(c, [-4, -1, -9, 2, -9, 4.5, -4, 4], '#2b6cb0', 1);
      plate(c, [4, -1, 9, 2, 9, 4.5, 4, 4], '#2b6cb0', 1);
      const g = c.createRadialGradient(-1.5, -2, 0.5, 0, 0, 7);
      g.addColorStop(0, '#ffffff'); g.addColorStop(0.4, '#9fdcff'); g.addColorStop(1, '#2b6cb0');
      dot(c, 0, 0, 6.5, g);
      c.beginPath(); c.arc(0, 0, 6.5, 0, Math.PI * 2); c.lineWidth = 1; c.strokeStyle = '#0c2b52'; c.stroke();
    });
  }

  // ---- 能量弹：白芯 + 本体 + 柔光（玩家弹金黄、僚机弹青色），按尺寸/颜色缓存 ----
  function boltSprite(w, h, hex) {
    const p = pack(); if (p && p.bolt) return p.bolt(w, h, hex);
    return spr('bolt' + w + 'x' + h + hex, w, h, 10, (c) => {
      const g = c.createLinearGradient(0, -h / 2, 0, h / 2);
      g.addColorStop(0, '#fffbe6'); g.addColorStop(0.45, hex); g.addColorStop(1, tint(hex, -0.25, 0.75));
      if (c.roundRect) c.roundRect(-w / 2, -h / 2, w, h, w / 2); else c.rect(-w / 2, -h / 2, w, h);
      c.fillStyle = g; c.fill();
      c.fillStyle = 'rgba(255,255,255,0.9)';
      c.fillRect(-w * 0.16, -h / 2 + 1, w * 0.32, h * 0.55);
    });
  }

  // ---- 敌弹：白边 + 洋红渐变弹体 + 高光 + 柔光晕。白边保证它在任何背景上都看得清 ----
  function ebSprite() {
    const p = pack(); if (p && p.eb) return p.eb();
    return spr('ebullet', 16, 16, 6, (c) => {
      const halo = c.createRadialGradient(0, 0, 2, 0, 0, 10);
      halo.addColorStop(0, 'rgba(255,91,110,0.5)'); halo.addColorStop(1, 'rgba(255,91,110,0)');
      dot(c, 0, 0, 10, halo);
      dot(c, 0, 0, 5.4, '#ffe9ec');
      const g = c.createRadialGradient(-0.8, -1, 0.5, 0, 0, 4.6);
      g.addColorStop(0, '#ffb3bd'); g.addColorStop(0.55, '#ff4d63'); g.addColorStop(1, '#d4173a');
      dot(c, 0, 0, 4.6, g);
      dot(c, -1.4, -1.6, 1.3, 'rgba(255,255,255,0.9)');
    });
  }

  // ---- 道具：金属外环 + 玻璃质感彩盘 + 描边字母 ----
  function powerupSprite(type) {
    const d = POWERUP_TYPES[type];
    const p = pack(); if (p && p.powerup) return p.powerup(type);
    return spr('powerup:' + type, 26, 26, 4, (c) => {
      const ring = c.createLinearGradient(-13, -13, 13, 13);
      ring.addColorStop(0, '#f4f7fb'); ring.addColorStop(0.5, '#9aa7b8'); ring.addColorStop(1, '#566275');
      dot(c, 0, 0, 13, ring);
      dot(c, 0, 0, 10.6, tint(d.color, -0.55));
      const g = c.createRadialGradient(-3.5, -4, 1, 0, 0, 11);
      g.addColorStop(0, d.inner); g.addColorStop(0.55, d.color); g.addColorStop(1, tint(d.color, -0.28));
      dot(c, 0, 0, 10.2, g);
      c.font = 'bold 15px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.lineJoin = 'round'; c.lineWidth = 3; c.strokeStyle = 'rgba(255,255,255,0.85)'; c.strokeText(d.label, 0, 1);
      c.fillStyle = d.ink; c.fillText(d.label, 0, 1);
      c.beginPath(); c.arc(0, 0, 8.4, Math.PI * 1.12, Math.PI * 1.58);
      c.lineCap = 'round'; c.lineWidth = 1.6; c.strokeStyle = 'rgba(255,255,255,0.5)'; c.stroke();
    });
  }

  // ---- 敌机造型表：paint 画出机身（机头朝下，坐标以 (0,0) 为中心、范围 w×h），
  //      jets 为喷口位置 [x, y, 焰宽]（喷焰逐帧叠加，不进缓存）。配色取自 ENEMY_TYPES ----
  const ENEMY_ART = {
    // 侦察机：深红后掠翼 + 橙红机身的轻型镖机
    scout: { jets: [[0, -14, 5]], paint(c, d) {
      plate(c, mirror([1.5, 2, 17, -4, 16, -9, 6, -13, 1.5, -10]), d.color2, 1.2); // 后掠主翼
      for (const sgn of [1, -1]) {
        line(c, sgn * 1.5, 2, sgn * 17, -4, tint(d.color, 0.45, 0.8), 0.9);        // 前缘亮线
        dot(c, sgn * 15.6, -6.5, 1.1, '#ffd9a0');                                     // 翼尖灯
      }
      plate(c, [0, 16, 3.2, 6, 3.8, -8, 2.4, -14, -2.4, -14, -3.8, -8, -3.2, 6], d.color, 1.2); // 机身
      line(c, 0, 12, 0, -10, tint(d.color, -0.45, 0.8), 0.8);                         // 中轴线
      c.beginPath(); c.ellipse(0, 3, 1.9, 3.6, 0, 0, Math.PI * 2); c.fillStyle = d.cockpit; c.fill();
      dot(c, -0.5, 1.6, 0.7, 'rgba(255,255,255,0.8)');
      dot(c, 0, -13.5, 2.2, '#2a1414');                                               // 喷口
    } },
    // 战斗机：前掠主翼 + 后掠尾翼成 X 形的紫色双发拦截机
    fighter: { jets: [[3.2, -17, 5], [-3.2, -17, 5]], paint(c, d) {
      plate(c, mirror([2, -2, 21, 10, 20, 14.5, 3, 6.5]), d.color2, 1.2);            // 前掠主翼
      plate(c, mirror([2.5, -8, 15.5, -19.5, 16.5, -16, 4, -5]), d.color2, 1.2);     // 后掠尾翼
      for (const sgn of [1, -1]) {
        line(c, sgn * 2, -2, sgn * 21, 10, tint(d.color, 0.4, 0.85), 0.9);           // 前缘亮线
        poly(c, [sgn * 6, 1.5, sgn * 19, 10, sgn * 19, 11.4, sgn * 6, 3.4]);          // 翼面识别条
        c.fillStyle = tint(d.color, 0.25); c.fill();
        dot(c, sgn * 20.4, 12, 1.2, '#ffd0ff');                                       // 翼尖灯
      }
      plate(c, [0, 21, 3.5, 12, 4.6, -2, 4, -16.5, -4, -16.5, -4.6, -2, -3.5, 12], d.color, 1.2); // 机身
      c.beginPath(); c.ellipse(0, 8, 2.4, 4.8, 0, 0, Math.PI * 2); c.fillStyle = d.cockpit; c.fill();
      dot(c, -0.6, 6.2, 0.8, 'rgba(255,220,255,0.85)');
      line(c, 0, 21, 0, 14, tint(d.color, -0.5), 1.6);                                // 机炮
      dot(c, 3.2, -16.5, 2.6, '#1c1024'); dot(c, -3.2, -16.5, 2.6, '#1c1024');        // 双发喷口
    } },
    // 重型机：厚直翼 + 翼上发动机吊舱的绿色炮艇，腹下 5 联装炮管对应它的 5 发扇形弹幕
    heavy: { jets: [[20, -15.5, 6], [-20, -15.5, 6]], paint(c, d) {
      plate(c, mirror([7, -8, 30, -12, 30, 3, 26, 7, 8, 10]), d.color2, 1.4);        // 厚直翼
      for (const sgn of [1, -1]) {
        line(c, sgn * 8, 10, sgn * 26, 7, tint(d.color, 0.4, 0.8), 1);                // 前缘亮线
        const x0 = sgn * 20 - 4.5, g = c.createLinearGradient(x0, 0, x0 + 9, 0);      // 发动机吊舱
        g.addColorStop(0, '#8a9a86'); g.addColorStop(0.5, '#556652'); g.addColorStop(1, '#2b382a');
        c.beginPath(); if (c.roundRect) c.roundRect(x0, -15, 9, 23, 4); else c.rect(x0, -15, 9, 23);
        c.fillStyle = g; c.fill(); c.lineWidth = 1.1; c.strokeStyle = '#141d14'; c.stroke();
        c.fillStyle = '#10180f'; c.fillRect(sgn * 20 - 3, 6, 6, 2.4);                 // 进气口
        dot(c, sgn * 20, -15, 3, '#1a241a');                                          // 喷口
      }
      plate(c, [0, 28, 7, 24, 10, 10, 10, -16, 7, -26, -7, -26, -10, -16, -10, 10, -7, 24], d.color, 1.4); // 粗机身
      poly(c, [-7, -23, 7, -23, 8, -12, -8, -12]);                                    // 背部装甲板
      c.fillStyle = tint(d.color, -0.18); c.fill(); c.lineWidth = 0.8; c.strokeStyle = tint(d.color, -0.55); c.stroke();
      for (const yy of [-6, 2]) line(c, -9, yy, 9, yy, tint(d.color, -0.5, 0.7), 0.8); // 舱段接缝
      for (const sgn of [1, -1]) for (const yy of [-20, -16, -3, 5]) dot(c, sgn * 8.3, yy, 0.7, tint(d.color, 0.5, 0.9)); // 铆钉
      c.beginPath(); c.ellipse(0, 12.5, 2.7, 3.8, 0, 0, Math.PI * 2); c.fillStyle = d.cockpit; c.fill();
      dot(c, -0.7, 11, 0.8, 'rgba(190,255,200,0.8)');
      poly(c, [-6, 15, 6, 15, 4.5, 27, -4.5, 27]);                                    // 腹部炮舱
      c.fillStyle = '#26331f'; c.fill(); c.lineWidth = 1; c.strokeStyle = '#0f160b'; c.lineJoin = 'round'; c.stroke();
      for (const xx of [-6, -3, 0, 3, 6]) {                                            // 5 联装炮管
        line(c, xx * 0.8, 21, xx * 1.35, 28.5, '#141c10', 2.2); dot(c, xx * 1.35, 28.3, 0.9, '#c8d8b8');
      }
    } },
    // 自爆机：针状机身 + 后掠小翼的琥珀色飞镖，机头随行进方向旋转
    diver: { jets: [[0, -14, 6]], paint(c, d) {
      plate(c, mirror([3.6, -3, 15, -12, 15, -15.5, 3.8, -10]), d.color2, 1.1);      // 后掠小翼
      plate(c, [0, 17, 2.6, 10, 4.3, -4, 4.3, -13.5, -4.3, -13.5, -4.3, -4, -2.6, 10], d.color, 1.2); // 针状机身
      for (const yy of [-6, -10.5]) {                                                 // 环形识别带
        c.beginPath(); c.ellipse(0, yy, 4.2, 1.2, 0, 0, Math.PI * 2); c.fillStyle = d.color2; c.fill();
      }
      c.beginPath(); c.ellipse(0, 6.5, 1.5, 3, 0, 0, Math.PI * 2); c.fillStyle = d.cockpit; c.fill();
      dot(c, -0.4, 5.6, 0.6, 'rgba(255,255,255,0.85)');
      dot(c, 0, 14.5, 1.2, '#fff1d0');                                                // 机头感应器
      dot(c, 0, -13.8, 2.4, '#2a1800');                                               // 喷口
    } },
    // 悬浮炮：X 形稳定鳍 + 分段装甲环 + 核心座的浮空炮台（整体缓慢自转，红色核心逐帧发光）
    turret: { jets: [], paint(c, d) {
      const R = 17;
      for (let i = 0; i < 4; i++) {
        c.save(); c.rotate(Math.PI / 4 + i * Math.PI / 2);
        poly(c, [-4, R - 3, 0, 23, 4, R - 3]);                                         // 稳定鳍
        c.fillStyle = d.color2; c.fill(); c.lineWidth = 1.1; c.lineJoin = 'round'; c.strokeStyle = tint(d.color2, -0.6); c.stroke();
        dot(c, 0, 19.5, 1.3, '#ff5a4a');
        c.restore();
      }
      for (let i = 0; i < 8; i++) {                                                   // 分段装甲外环
        c.beginPath(); c.arc(0, 0, R, i * Math.PI / 4 + 0.07, (i + 1) * Math.PI / 4 - 0.07);
        c.arc(0, 0, R - 6, (i + 1) * Math.PI / 4 - 0.07, i * Math.PI / 4 + 0.07, true); c.closePath();
        const g = c.createLinearGradient(0, -R, 0, R);
        g.addColorStop(0, tint(d.color, 0.3)); g.addColorStop(1, tint(d.color, -0.3));
        c.fillStyle = g; c.fill(); c.lineWidth = 1; c.strokeStyle = tint(d.color, -0.6); c.stroke();
      }
      const g = c.createRadialGradient(-2, -3, 1, 0, 0, R - 5);                       // 内盘
      g.addColorStop(0, tint(d.color2, 0.35)); g.addColorStop(1, tint(d.color2, -0.45));
      dot(c, 0, 0, R - 5.5, g);
      dot(c, 0, 0, 9.5, '#1c2233');                                                   // 核心座
      c.beginPath(); c.arc(0, 0, 9.5, 0, Math.PI * 2); c.lineWidth = 1.4; c.strokeStyle = tint(d.color, 0.3); c.stroke();
    } }
  };
  function enemySprite(type) {
    const d = ENEMY_TYPES[type], p = pack();
    if (p && p.enemy) return p.enemy(type);
    return spr((p ? p.id + '.' : '') + 'enemy:' + type, d.w, d.h, 14, (c) => (p ? p.ENEMY_ART : ENEMY_ART)[type].paint(c, d));
  }
  // ---- Boss 造型：静态机身预渲染成精灵，喷焰/核心/炮塔光/舷灯等动态部件逐帧叠加 ----
  // 核心弱点：随阶段 琥珀→橙→红，脉冲呼吸 + 柔光 + 白热中心
  function bossCore(x, y, r, phase, t) {
    const pulse = 1 + Math.sin(t * 0.12) * 0.15;
    const core = phase === 3 ? '#ff3b3b' : phase === 2 ? '#ff7a3b' : '#ffb13b';
    const p = pack(); if (p && p.bossCore) return p.bossCore(x, y, r, phase, t); // 画风包自己的核心画法
    drawGlow(core, x, y, r * 2.6 * pulse, 0.85);
    const g = ctx.createRadialGradient(x, y, r * 0.1, x, y, r * pulse);
    g.addColorStop(0, '#fff7e6'); g.addColorStop(0.45, core); g.addColorStop(1, tint(core, -0.35));
    dot(ctx, x, y, r * pulse, g);
    dot(ctx, x, y, r * pulse * 0.38, '#fff7e6');
  }

  // 旗舰：暗红涂装重型战列机——后掠宽翼 + 双引擎吊舱 + 双层六边形装甲 + 舰桥 + 双联主炮
  function flagshipSprite() {
    return spr('boss:flagship', 160, 110, 12, (c) => {
      const W = '#4a1d28', H = '#7d2d40', gold = '#d9a441';
      plate(c, mirror([26, -30, 78, -46, 80, -30, 64, -4, 40, 16, 26, 10]), W, 1.4); // 主翼
      for (const sgn of [1, -1]) {
        // 金色饰边（沿翼前缘内侧）
        poly(c, [sgn * 27, 10.5, sgn * 40, 16.5, sgn * 64, -3.5, sgn * 80, -29.5,
                 sgn * 77.5, -31.5, sgn * 62, -6.5, sgn * 39, 12.8, sgn * 27, 7.5]);
        c.fillStyle = gold; c.fill();
        line(c, sgn * 32, -26, sgn * 72, -38, tint(W, 0.35, 0.7), 1);              // 翼面接缝
        line(c, sgn * 36, -12, sgn * 66, -19, tint(W, 0.35, 0.5), 1);
        dot(c, sgn * 50, -16, 7.5, '#2a0f16');                                       // 机徽
        c.beginPath(); c.arc(sgn * 50, -16, 7.5, 0, Math.PI * 2); c.lineWidth = 1.3; c.strokeStyle = gold; c.stroke();
        dot(c, sgn * 50, -16, 3, gold);
        for (let k = 0; k < 3; k++) { c.fillStyle = '#2a0f16'; c.fillRect(sgn * 30 - 5, -24 + k * 5, 10, 2.4); } // 散热格栅
        const x0 = sgn * 58 - 7, g = c.createLinearGradient(x0, 0, x0 + 14, 0);      // 引擎吊舱
        g.addColorStop(0, '#8a8f9c'); g.addColorStop(0.5, '#4a4f5c'); g.addColorStop(1, '#252a35');
        c.beginPath(); if (c.roundRect) c.roundRect(x0, -51, 14, 30, 5); else c.rect(x0, -51, 14, 30);
        c.fillStyle = g; c.fill(); c.lineWidth = 1.2; c.lineJoin = 'round'; c.strokeStyle = '#10141b'; c.stroke();
        c.fillStyle = '#ff9a4a'; c.fillRect(x0 + 2, -36, 10, 2.2);                   // 状态灯带
        dot(c, sgn * 58, -50, 5, '#14181f'); dot(c, sgn * 58, -50, 3.2, '#3a2a22');  // 喷口
      }
      for (const sgn of [1, -1]) plate(c, [sgn * 12, 36, sgn * 36, 26, sgn * 39, 41, sgn * 20, 49, sgn * 13, 44], '#5c2230', 1.3); // 前伸炮臂
      plate(c, mirror([0, 50, 38, 34, 50, -6, 30, -40]), H, 1.5);                    // 主体（六边形）
      plate(c, mirror([0, 39, 30, 27, 38, -6, 22, -31]), '#93374d', 1.1);           // 内层装甲板
      for (const sgn of [1, -1]) {                                                   // 铆钉 + 舷窗
        for (let k = 0; k < 4; k++) dot(c, sgn * (34 - k * 1.5), 22 - k * 9, 1, 'rgba(255,220,200,0.55)');
        for (let k = 0; k < 4; k++) { c.fillStyle = k === 2 ? '#3a141c' : '#ffcf6b'; c.fillRect(sgn * 26 - 2, 4 - k * 7, 4, 2.6); }
      }
      const bg = c.createLinearGradient(0, -48, 0, -22);                             // 舰桥
      bg.addColorStop(0, '#8a8f9c'); bg.addColorStop(1, '#3a3f4c');
      c.beginPath(); if (c.roundRect) c.roundRect(-17, -47, 34, 22, 3); else c.rect(-17, -47, 34, 22);
      c.fillStyle = bg; c.fill(); c.lineWidth = 1.2; c.strokeStyle = '#10141b'; c.stroke();
      for (let k = 0; k < 5; k++) { c.fillStyle = '#ffcf6b'; c.fillRect(-12 + k * 5.5, -43, 3, 2.4); }
      line(c, 0, -47, 0, -53, '#8a8f9c', 1.5); dot(c, 0, -53, 1.6, '#c0c6d0');       // 桅杆
      for (const sgn of [1, -1]) {                                                   // 双联主炮
        const x0 = sgn * 30 - 9, g = c.createLinearGradient(x0, 0, x0 + 18, 0);
        g.addColorStop(0, '#7d8494'); g.addColorStop(1, '#2a303d');
        c.beginPath(); if (c.roundRect) c.roundRect(x0, 20, 18, 20, 4); else c.rect(x0, 20, 18, 20);
        c.fillStyle = g; c.fill(); c.lineWidth = 1.2; c.strokeStyle = '#10141b'; c.stroke();
        const b = c.createLinearGradient(x0 + 4.5, 0, x0 + 13.5, 0);
        b.addColorStop(0, '#7d8494'); b.addColorStop(0.5, '#3a3f4c'); b.addColorStop(1, '#1c2029');
        c.fillStyle = b; c.fillRect(x0 + 4.5, 34, 9, 20);
        c.fillStyle = '#ff9a4a'; c.fillRect(x0 + 4.5, 40, 9, 1.8);                   // 警示条
        c.fillStyle = '#10141b'; c.fillRect(x0 + 3.5, 50, 11, 3.4);                  // 炮口环
      }
      dot(c, 0, 0, 22, '#1c2029');                                                   // 核心座
      c.beginPath(); c.arc(0, 0, 21.5, 0, Math.PI * 2); c.lineWidth = 2; c.strokeStyle = gold; c.stroke();
      c.beginPath(); c.arc(0, 0, 17, 0, Math.PI * 2); c.lineWidth = 1; c.strokeStyle = '#0d1016'; c.stroke();
    });
  }

  // 环堡：12 段装甲外环 + 8 个炮位（顺转）· 辐条 + 散热鳍（逆转）· 核心座 · 固定方向的受光层
  function ringSprite(part) {
    if (part === 'outer') return spr('boss:ringOuter', 150, 150, 8, (c) => {
      for (let i = 0; i < 12; i++) {
        const a0 = i * Math.PI / 6 + 0.035, a1 = (i + 1) * Math.PI / 6 - 0.035;
        c.beginPath(); c.arc(0, 0, 56, a0, a1); c.arc(0, 0, 44, a1, a0, true); c.closePath();
        const g = c.createRadialGradient(0, 0, 44, 0, 0, 56);                        // 外缘亮、内缘暗：各向同性，旋转时明暗不跟着走
        g.addColorStop(0, '#2a3142'); g.addColorStop(0.55, '#4a5570'); g.addColorStop(1, '#9aa7c0');
        c.fillStyle = g; c.fill(); c.lineWidth = 1.2; c.lineJoin = 'round'; c.strokeStyle = '#0d1119'; c.stroke();
        const am = (a0 + a1) / 2;
        dot(c, Math.cos(am) * 50, Math.sin(am) * 50, 1.3, '#c8d2e6');                // 螺栓
      }
      for (let i = 0; i < 8; i++) {
        c.save(); c.rotate(i * Math.PI / 4); c.translate(0, 54);                     // 局部 +y = 径向向外
        c.beginPath(); if (c.roundRect) c.roundRect(-9, -8, 18, 15, 3); else c.rect(-9, -8, 18, 15);
        const g = c.createLinearGradient(0, -8, 0, 7);
        g.addColorStop(0, '#7d8494'); g.addColorStop(1, '#2a303d');
        c.fillStyle = g; c.fill(); c.lineWidth = 1.2; c.strokeStyle = '#0d1119'; c.stroke();
        c.fillStyle = '#1c2029'; c.fillRect(-3, 6, 6, 6.5);                          // 炮管
        dot(c, 0, 12, 2.2, '#ff5a4a');                                               // 炮口红光
        c.restore();
      }
    });
    if (part === 'spokes') return spr('boss:ringSpokes', 100, 100, 4, (c) => {
      for (let i = 0; i < 4; i++) {
        c.save(); c.rotate(i * Math.PI / 2);
        poly(c, [-4.5, 20, -2.5, 45, 2.5, 45, 4.5, 20]);                             // 辐条
        c.fillStyle = '#3a4258'; c.fill(); c.lineWidth = 1.1; c.lineJoin = 'round'; c.strokeStyle = '#0d1119'; c.stroke();
        line(c, -2, 23, -1, 43, 'rgba(200,210,230,0.5)', 0.9);
        dot(c, 0, 36, 1.6, '#7fd0ff');                                               // 导能灯
        c.restore();
      }
      for (let i = 0; i < 8; i++) {                                                  // 核心座外的散热鳍
        c.save(); c.rotate(i * Math.PI / 4 + Math.PI / 8);
        poly(c, [-3.5, 19, -2, 30, 2, 30, 3.5, 19]);
        c.fillStyle = '#4a5570'; c.fill(); c.lineWidth = 1; c.lineJoin = 'round'; c.strokeStyle = '#0d1119'; c.stroke();
        c.restore();
      }
    });
    if (part === 'hub') return spr('boss:ringHub', 70, 70, 4, (c) => {
      const g = c.createRadialGradient(-4, -6, 2, 0, 0, 26);
      g.addColorStop(0, '#5a6480'); g.addColorStop(0.7, '#2a3142'); g.addColorStop(1, '#161b26');
      dot(c, 0, 0, 25, g);
      c.beginPath(); c.arc(0, 0, 24.5, 0, Math.PI * 2); c.lineWidth = 2.2; c.strokeStyle = '#8a97b8'; c.stroke();
      c.beginPath(); c.arc(0, 0, 19.5, 0, Math.PI * 2); c.lineWidth = 1.2; c.strokeStyle = '#0d1119'; c.stroke();
      for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; dot(c, Math.cos(a) * 22, Math.sin(a) * 22, 1.5, '#c8d2e6'); }
    });
    return spr('boss:ringLight', 150, 150, 8, (c) => {                               // 受光层：上亮下暗，盖在旋转的外环上
      c.beginPath(); c.arc(0, 0, 57, 0, Math.PI * 2); c.arc(0, 0, 43, Math.PI * 2, 0, true); c.closePath();
      const g = c.createLinearGradient(0, -57, 0, 57);
      g.addColorStop(0, 'rgba(255,255,255,0.2)'); g.addColorStop(0.5, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(0,0,0,0.3)');
      c.fillStyle = g; c.fill();
    });
  }

  // 掠袭者：紫色重装突击机——大后掠主翼 + 前掠刀刃前翼，翼缘走霓虹洋红光，双发吊舱
  function ramerSprite() {
    return spr('boss:ramer', 150, 70, 12, (c) => {
      const W = '#5a2572', F = '#9a4ad0';
      plate(c, mirror([4, 8, 74, -16, 75, -27, 10, -28]), W, 1.4);                   // 主翼
      plate(c, mirror([3, -4, 37, 12, 39, 5.5, 5, -13]), '#6a2f88', 1.2);            // 前掠前翼
      for (const sgn of [1, -1]) {
        for (const [w, a] of [[3.4, 0.3], [1.2, 1]]) {                               // 霓虹翼缘：宽晕 + 细芯
          line(c, sgn * 5, 7, sgn * 74, -16, `rgba(224,107,255,${a})`, w);
          line(c, sgn * 4, -3, sgn * 37, 12, `rgba(224,107,255,${a})`, w);
        }
        poly(c, [sgn * 22, -6, sgn * 46, -14.5, sgn * 40, -22, sgn * 18, -14]);     // 翼面暗色箭纹
        c.fillStyle = 'rgba(20,6,30,0.5)'; c.fill();
        dot(c, sgn * 73, -21, 1.6, '#ffd0ff');                                       // 翼尖灯
      }
      for (const sgn of [1, -1]) plate(c, [sgn * 6, -27, sgn * 9, -38, sgn * 11.5, -27], '#3a1650', 1.1); // 尾鳍
      plate(c, [0, 35, 4, 22, 7, 0, 7, -30, -7, -30, -7, 0, -4, 22], F, 1.4);        // 机身
      line(c, 0, 30, 0, -26, tint(F, 0.45, 0.7), 1);                                 // 脊线高光
      c.beginPath(); c.ellipse(0, 16, 3.8, 5.6, 0, 0, Math.PI * 2); c.fillStyle = '#1c0a28'; c.fill(); // 感应器眼座
      c.lineWidth = 1; c.strokeStyle = '#e06bff'; c.stroke();
      for (const sgn of [1, -1]) {                                                   // 发动机吊舱
        const x0 = sgn * 14 - 5, g = c.createLinearGradient(x0, 0, x0 + 10, 0);
        g.addColorStop(0, '#8a8f9c'); g.addColorStop(0.5, '#4a4f5c'); g.addColorStop(1, '#252a35');
        c.beginPath(); if (c.roundRect) c.roundRect(x0, -34, 10, 26, 4); else c.rect(x0, -34, 10, 26);
        c.fillStyle = g; c.fill(); c.lineWidth = 1.1; c.strokeStyle = '#100a18'; c.stroke();
        c.fillStyle = '#100a18'; c.fillRect(x0 + 2, -12, 6, 3);                      // 进气口
        dot(c, sgn * 14, -34, 3.6, '#100a18');
      }
    });
  }
  // 各型号的逐帧绘制；hurt 为战损部位（阶段 2 起从这里冒烟、起火闪烁）
  const FLAG_EDGE = [[30, 12], [40, 14.5], [50, 8], [60, 0.5], [70, -10], [78, -22]]; // 旗舰右翼前缘舷灯采样点
  const BOSS_ART = {
    flagship: { boom: '#7d2d40', hurt: [[-44, -10], [42, -30], [-14, 22], [58, -36]], draw(b, time) {
      const s = flagshipSprite();
      ctx.save(); ctx.translate(b.x, b.y);
      // 引擎喷焰（机尾朝上）
      const flick = Math.sin(time * 0.12) * 2 + Math.sin(time * 0.05) * 1.5;
      flame(-58, -51, 15 + flick, 10, '#ff9a4a', -1);
      flame(58, -51, 15 + Math.sin(time * 0.1 + 2) * 2, 10, '#ff9a4a', -1);
      // 舷灯追逐：沿主翼前缘由内向外流动（右翼采样点左右镜像）
      const step = Math.floor(b.t / 7), n = FLAG_EDGE.length;
      for (const sgn of [1, -1]) {
        for (let i = 0; i < n; i++) {
          const k = 1 - (((step - i) % n) + n) % n / (n - 1);
          drawGlow('#ffcf6b', sgn * FLAG_EDGE[i][0], FLAG_EDGE[i][1] + 2.5, 6, 0.25 + k * 0.6);
        }
      }
      blit(s, 0, 0);
      // 核心外的机械光阑叶片（缓慢旋转）
      ctx.save(); ctx.rotate(b.t * 0.01);
      for (let i = 0; i < 6; i++) {
        ctx.rotate(Math.PI / 3);
        poly(ctx, [5, -19, 13, -15, 11, -9, 4, -12]);
        ctx.fillStyle = '#232833'; ctx.fill(); ctx.lineWidth = 0.8; ctx.lineJoin = 'round'; ctx.strokeStyle = '#0d1016'; ctx.stroke();
      }
      ctx.restore();
      bossCore(0, 0, 12, b.phase, b.t);
      // 炮口闪光：nextFire 在开火瞬间被置为 time+interval，可反推上次开火时刻，其后 140ms 内衰减
      const since = time - (b.nextFire - b.def.phases[b.phase - 1].interval);
      if (b.entered && since >= 0 && since < 140) {
        const a = 1 - since / 140;
        for (const sgn of [1, -1]) { drawGlow('#ffd9a0', sgn * 30, 56, 6 + 18 * a, a); dot(ctx, sgn * 30, 54, 3 + 3 * a, '#ffffff'); }
      }
      if (Math.floor(time / 300) % 2 === 0) drawGlow('#ff4d4d', 0, -53, 7, 0.9); // 桅顶警示灯
      // 战损：阶段 2 起受损部位起火闪烁，阶段 3 火势更大
      if (b.phase >= 2) {
        for (const [fx, fy] of this.hurt) drawGlow('#ff6a2a', fx, fy, 8 + Math.sin(time * 0.2 + fx) * 3 + (b.phase === 3 ? 5 : 0), 0.5);
      }
      if (b.flash > 0) blit(s, 0, 0, 0, b.flash * 0.32, whiteOf(s)); // 受击白闪
      ctx.restore();
    } },
    ring: { boom: '#4a5570', hurt: [[30, -22], [-34, 16], [-8, -40]], draw(b, time) {
      ctx.save(); ctx.translate(b.x, b.y);
      drawGlow('#5fa8ff', 0, 10, 80, 0.2); // 浮空辉光
      const sO = ringSprite('outer');
      blit(sO, 0, 0, b.t * 0.02);       // 外环顺转
      blit(ringSprite('light'), 0, 0);  // 受光层（方向固定 → 明暗不随旋转走）
      const sS = ringSprite('spokes');
      blit(sS, 0, 0, -b.t * 0.013);     // 辐条逆转
      const sH = ringSprite('hub');
      blit(sH, 0, 0);
      // 炮位红光：临近开火 0.4s 内充能变亮（可视预警；位置随外环旋转）
      const charge = b.entered ? clamp(1 - (b.nextFire - time) / 400, 0, 1) : 0;
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4 + b.t * 0.02;
        drawGlow('#ff5a4a', -Math.sin(a) * 66, Math.cos(a) * 66, 7 + charge * 12, 0.35 + charge * 0.6);
      }
      // 阶段 3：相邻炮位之间跳动的高压电弧
      if (b.phase === 3) {
        ctx.strokeStyle = 'rgba(255,150,170,0.75)'; ctx.lineWidth = 1.2; ctx.lineJoin = 'round';
        for (let i = 0; i < 8; i++) {
          if (Math.random() > 0.4) continue;
          const a0 = i * Math.PI / 4 + b.t * 0.02, a1 = a0 + Math.PI / 4;
          ctx.beginPath(); ctx.moveTo(-Math.sin(a0) * 62, Math.cos(a0) * 62);
          for (let k = 1; k < 4; k++) {
            const am = a0 + (a1 - a0) * k / 4, rr = 62 + rand(-5, 5);
            ctx.lineTo(-Math.sin(am) * rr, Math.cos(am) * rr);
          }
          ctx.lineTo(-Math.sin(a1) * 62, Math.cos(a1) * 62);
          ctx.stroke();
        }
      }
      bossCore(0, 0, 14, b.phase, b.t);
      if (b.flash > 0) { // 受击白闪
        blit(sO, 0, 0, b.t * 0.02, b.flash * 0.32, whiteOf(sO));
        blit(sS, 0, 0, -b.t * 0.013, b.flash * 0.32, whiteOf(sS));
        blit(sH, 0, 0, 0, b.flash * 0.32, whiteOf(sH));
      }
      ctx.restore();
    } },
    ramer: { boom: '#5a2572', hurt: [[-40, -22], [38, -24]], draw(b, time) {
      const s = ramerSprite();
      // 冲刺残影：沿最近的轨迹位置画半透明白影（纯位置记录，表现速度感）
      for (let i = 0; i < b.trail.length; i++) blit(s, b.trail[i].x, b.trail[i].y, 0, 0.2 * (i + 1) / b.trail.length, whiteOf(s));
      ctx.save(); ctx.translate(b.x, b.y);
      const dashing = b.state === 'dash', charging = b.state === 'charge';
      const flick = Math.sin(time * 0.14) * 1.6;
      const len = dashing ? 30 + flick : charging ? 15 + flick * 1.5 : 10 + flick; // 冲刺 / 蓄力时喷焰拉长
      flame(-14, -34, len, 8, '#c86bff', -1);
      flame(14, -34, len + Math.sin(time * 0.11 + 2) * 1.5, 8, '#c86bff', -1);
      if (charging) { const k = Math.min(1, b.stateT / 30); drawGlow('#e06bff', 0, -30, 18 + k * 30, 0.55 * k); } // 蓄力聚光
      blit(s, 0, 0);
      drawGlow('#ff5cf0', 0, 16, 11, 0.8); // 感应器眼
      dot(ctx, 0, 16, 2.2, '#ffffff');
      drawGlow('#e06bff', Math.floor(time / 260) % 2 === 0 ? -73 : 73, -21, 8, 0.9); // 翼尖灯交替闪
      if (b.phase >= 2) { // 战损起火
        for (const [fx, fy] of this.hurt) drawGlow('#ff6a2a', fx, fy, 7 + Math.sin(time * 0.2 + fx) * 3 + (b.phase === 3 ? 4 : 0), 0.5);
      }
      if (b.flash > 0) blit(s, 0, 0, 0, b.flash * (charging ? 0.85 : 0.32), whiteOf(s)); // 蓄力预警强闪 / 受击白闪
      ctx.restore();
    } }
  };

  // ---- 接入与缓存管理 ----
  // 由 game.js 启动时调用一次：注入画布 / 逻辑尺寸 / 配置 / 类型表，并按当前显示精度设置画布
  function init(deps) {
    ({ canvas, ctx, W, H, CONFIG, ENEMY_TYPES, POWERUP_TYPES } = deps);
    for (const id in PACKS) if (PACKS[id].init) PACKS[id].init(deps); // 画风包比本文件后加载、比这一步先加载：注入项在这里转交
    applyRenderScale();
  }
  // 重算绘制缩放（窗口尺寸变化后调用），返回缩放是否发生了变化
  function rescale() {
    const before = DPR;
    applyRenderScale();
    return Math.abs(before - DPR) >= 0.01;
  }
  // 作废全部精灵与柔光缓存（绘制缩放变化后调用：旧缓存是按旧精度画的，下次用到时重建）
  function invalidate() {
    for (const k of Object.keys(SPRITES)) delete SPRITES[k];
    for (const k of Object.keys(GLOWS)) delete GLOWS[k];
    for (const id in PACKS) if (PACKS[id].invalidate) PACKS[id].invalidate(); // 画风包自己缓存的、按旧精度画的东西也要作废
  }

  // ---- 对外接口（game.js 与 backgrounds.js 只经由这里取用）----
  window.GFX = {
    init, rescale, invalidate,
    get dpr() { return DPR; }, // 当前绘制缩放（窗口变化后可能改变，故经 getter 读取）
    // 画风：addStyle 登记画风包；setStyle 随时可切、返回实际生效的 id；styles = [{ id, name, tag }]（tag 是选择条上的短名）
    addStyle, setStyle, styles: STYLES,
    get style() { return style; },
    // 随画风走的造型表 / 几何 / 钩子：调用方每次经 GFX.xxx 现取，不要解构后长期持有。没有画风包或包里没给时是精致画风的缺省值
    get ENEMY_ART() { const p = pack(); return p && p.ENEMY_ART ? p.ENEMY_ART : ENEMY_ART; },
    get BOSS_ART() { const p = pack(); return p && p.BOSS_ART ? p.BOSS_ART : BOSS_ART; },
    get grid() { return grid(); },
    get crisp() { return grid() > 0; }, // 像素类画风：game.js 据此关掉会糊掉像素的缩放 / 斜切 / 自转
    get playerJets() { return (pack() && pack().playerJets) || PLAYER_JETS; },
    get playerLights() { return (pack() && pack().playerLights) || PLAYER_LIGHTS; },
    get playerFx() { return (pack() && pack().playerFx) || null; }, // 玩家机的逐帧小部件（螺旋桨 / 排气）；null = 没有
    get hoverCore() { return !(pack() && pack().hoverCore === false); },
    get optionRing() { return !(pack() && pack().optionRing === false); },
    get grazeSparks() { return !(pack() && pack().grazeSparks === false); },
    get iconScale() { return (pack() && pack().iconScale) || 0.42; },
    get iconStep() { return (pack() && pack().iconStep) || 22; },
    get particle() { return pack() && pack().particle; },                      // 未定义 = 粒子按 game.js 的默认画法
    get grazeRing() { const p = pack(); return p ? p.grazeRing || null : grazeRing; }, // null = 不画擦弹圈闪光环
    // 精灵分组
    beginGroup, endGroup, dropGroup,
    // 绘图工具
    clamp, rand, tint, poly, mirror, plate, line, dot, drawGlow, spr, whiteOf, blit, snap, puffSprite, flame,
    makeLayer, scrollLayer, putSprite,
    // 造型（playerSkin = 缺省涂装，playerSprite(skin) 换涂装）
    playerSkin, playerSprite, optionSprite, boltSprite, ebSprite, powerupSprite, enemySprite,
    bossCore
  };
})();
