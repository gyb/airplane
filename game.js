/*
 * 飞机大战 —— HTML5 Canvas 原型
 * 竖屏卷轴 · 纯 Canvas 图形绘制 · 键盘 + 鼠标/触摸双控 · 自动开火
 *
 * 结构分区：
 *   CONFIG      游戏参数集中配置
 *   ENEMY_TYPES 敌机类型定义（血量/速度/火力/分数/配色）
 *   SETUP       画布与上下文
 *   GFX         绘图工具 + 预渲染素材（机体精灵 / Boss 造型 / 柔光 / 喷焰）
 *   BACKGROUND  背景主题（6 套，击败 Boss 后切换）
 *   AUDIO       WebAudio 合成音效 + BGM
 *   INPUT       统一输入系统（键盘 / 鼠标 / 触摸）
 *   STATE       游戏状态机（MENU / PLAYING / GAMEOVER）
 *   ENTITY      Player / Bullet / Option / Enemy / EnemyBullet / PowerUp / Particle
 *   UPDATE      每帧逻辑更新
 *   RENDER      每帧绘制
 *   LOOP        requestAnimationFrame 主循环
 */
(() => {
  'use strict';

  // ================= CONFIG =================
  const CONFIG = {
    width: 480,
    height: 720,
    player: {
      width: 42,
      height: 50,
      hitW: 14,             // 判定核宽（远小于视觉机身，更公平）
      hitH: 18,             // 判定核高
      speed: 6,             // 每帧（60fps 基准）移动像素
      fireInterval: 170,    // 自动开火间隔（毫秒）
      maxLives: 3,
      invincibleTime: 1500, // 受击后无敌时长（毫秒）
      hurtShieldDuration: 2500, // 受击后的缓冲护盾时长（毫秒）：可见护盾泡+倒计时条，给玩家喘息适应
      hurtShake: 12,        // 受击震屏幅度（像素，随时间快速衰减）
      maxPower: 5,          // 火力最高等级
      powerDecayInterval: 15000 // 火力每过这么久（毫秒）未拾取道具则降一级
    },
    option: {
      maxCount: 2,       // 僚机数量上限（满级吃 P 转化，先左后右各一）
      offsetX: 34,       // 跟玩家中心的水平间距
      offsetY: 30,       // 跟玩家中心的垂直后置距离
      followEase: 0.18,  // 跟随阻尼系数（每帧向目标点插值的比例，60fps 基准）
      bulletW: 3,        // 僚机小弹宽
      bulletH: 10        // 僚机小弹高
    },
    bullet: { width: 5, height: 16, speed: 11 },
    enemy: {
      spawnInterval: 820   // 基础生成间隔（毫秒），随分数递增而缩短
    },
    formation: {
      chance: 0.16,      // 刷怪点改出编队的概率（需过 minWave 且冷却结束）
      minWave: 2,        // 编队最早登场波次（各队形另有自己的 minWave）
      cooldown: 5200     // 两个编队之间的最小间隔（毫秒）
    },
    enemyBullet: {
      speed: 4.3           // 敌弹速度（比玩家子弹慢，便于躲避）
    },
    powerup: {
      dropChance: 0.12,   // 敌机被击毁时掉落火力道具的概率（重型机更高）
      fallSpeed: 1.6,     // 道具下落速度（每帧像素）
      bonusScore: 100     // 火力满级时拾取给予的奖励分
    },
    combo: {
      window: 1800,     // 连击维持窗口（毫秒）：距上次击杀超过即断
      maxCount: 20,     // 倍率封顶对应的连击数
      step: 0.1         // 每点连击增加的得分倍率（封顶 ×3）
    },
    ui: {
      restartDelay: 1500 // 结束画面接受重开输入前的静置时长（毫秒），保护结算统计可读
    },
    graze: {
      radius: 32,      // 擦弹圈半径（判定核之外、视觉机身一带的环形区域）
      score: 10,       // 每次擦弹得分（固定值，不吃连击倍率）
      bombEvery: 30    // 擦弹攒槽：每擦 N 次奖励 1 颗炸弹（满库存转奖励分）
    },
    skills: {
      shieldDuration: 6000, // 护盾持续时长（毫秒）
      bombDamage: 6,        // 炸弹对普通敌机的伤害
      bossBombDamage: 40,   // 炸弹对 Boss 的伤害
      bombInvuln: 1000,     // 引爆后玩家短暂无敌（毫秒）
      maxBombs: 3           // 炸弹最大库存
    },
    boss: {
      firstScore: 1200,    // 首个 Boss 登场的分数门槛
      gapScore: 1800,      // 击败后到下一个 Boss 需要再涨的基础分数
      gapStep: 600,        // 间隔分数的等差增量：第 n 个 Boss 的间隔 = gapScore + (n-1)*gapStep
                           // （后期分数涨速越来越快，固定间隔会让 Boss 出得越来越频繁）
      baseHp: 200,        // Boss 基础血量
      hpPerLevel: 80,     // 每个后续 Boss 额外血量
      score: 300,         // 击败基础奖励分
      scorePerLevel: 100, // 每个后续 Boss 额外奖励分
      dropCount: 3        // 击败后掉落的 P 道具数量
    },
    wave: {
      duration: 18000     // 每波时长（毫秒），到点进入下一波并提升难度
    },
    background: {
      fadeFrames: 110     // 击败 Boss 后新旧背景交叉淡入的时长（帧，60fps 基准；帧累计 → 暂停安全）
    },
    gfx: {
      maxPixelRatio: 2    // 绘制精度上限（每逻辑像素的设备像素数，下限 1；高分屏更锐利，低配设备卡顿可调回 1）
    }
  };

  // 各火力等级的子弹编排：ox=水平偏移，a=相对正上方的偏转角（弧度）
  const FIRE_PATTERNS = [
    [{ ox: 0, a: 0 }],                                                      // Lv1 单发
    [{ ox: -8, a: 0 }, { ox: 8, a: 0 }],                                    // Lv2 双发
    [{ ox: 0, a: 0 }, { ox: -10, a: -0.18 }, { ox: 10, a: 0.18 }],          // Lv3 三向
    [{ ox: -8, a: 0 }, { ox: 8, a: 0 }, { ox: -14, a: -0.22 }, { ox: 14, a: 0.22 }], // Lv4 四发带散射
    [{ ox: 0, a: 0 }, { ox: -10, a: -0.12 }, { ox: 10, a: 0.12 }, { ox: -16, a: -0.26 }, { ox: 16, a: 0.26 }] // Lv5 五向宽散射
  ];

  // 敌机类型：hp 血量 · speed 下落速度 · sway 摇摆幅度 · score 分数
  //   fireInterval 开火间隔(空则不开火) · fan 扇形弹幕(n 发/张角，空则单发瞄准)
  //   dive 自爆锁定(俯冲触发) · hover 悬浮炮悬停(入场→悬停开火→撤离)
  const ENEMY_TYPES = {
    scout:   { w: 34, h: 32, hp: 1, speed: 3.0, sway: 0.6, score: 10,
               color: '#ff6a4a', color2: '#a8311f', cockpit: '#3a0d12' },
    fighter: { w: 42, h: 42, hp: 3, speed: 1.9, sway: 0.4, score: 30,
               color: '#c060d8', color2: '#6a2a7a', cockpit: '#2a0d33', fireInterval: 1500 },
    heavy:   { w: 60, h: 56, hp: 7, speed: 1.1, sway: 0.25, score: 70,
               color: '#5fae5f', color2: '#2f5f2f', cockpit: '#102210', fireInterval: 2100,
               fan: { n: 5, spread: 0.55 } },
    diver:   { w: 30, h: 34, hp: 1, speed: 2.3, sway: 0.5, score: 20,
               color: '#ffb13b', color2: '#b35900', cockpit: '#331a00',
               // 侧翼突入：从屏幕侧面贴近玩家高度横向逼近（走在垂直火力线下方），
               // 接近后锁定玩家当前位置、闪烁蓄力 windup 帧再冲刺
               dive: { range: 110, speed: 6.5, windup: 18 } },
    turret:  { w: 50, h: 44, hp: 20, speed: 1.4, sway: 0, score: 150,
               color: '#8a97b8', color2: '#4a5570', cockpit: '#ff5a4a',
               fireInterval: 1300,
               hover: { yMin: 100, yMax: 210, frames: 460, ring: { n: 10, spin: 0.31 } } }
  };

  // 道具类型：power 火力 / shield 护盾 / bomb 炸弹
  const POWERUP_TYPES = {
    power:  { color: '#ffcc33', glow: '#ffd24a', inner: '#fff4d0', ink: '#7a5200', label: 'P' },
    shield: { color: '#39e6c8', glow: '#5fffe0', inner: '#d8fff7', ink: '#0a4a40', label: 'S' },
    bomb:   { color: '#ff7a3b', glow: '#ffb066', inner: '#ffe2cc', ink: '#5a1d00', label: 'B' }
  };

  // 编队定义：minWave 登场波次 · weight 抽取权重 · make() 生成成员表。
  // 成员字段：delay 入场延迟(毫秒) · x/y 入场位置 · vx 侧向速度 · speedMul 下落速度倍率
  //           · swayMul 摇摆倍率（编队成员调小/归零以保持队形） · type 敌机类型
  const FORMATIONS = [
    { key: 'wedge', minWave: 2, weight: 3, // V 字楔形：机头先行，双翼依次拖后
      make() {
        const cx = rand(W * 0.3, W * 0.7);
        return [
          { delay: 0,   x: cx,      type: 'scout', swayMul: 0.15 },
          { delay: 90,  x: cx - 30, type: 'scout', swayMul: 0.15 },
          { delay: 90,  x: cx + 30, type: 'scout', swayMul: 0.15 },
          { delay: 180, x: cx - 60, type: 'scout', swayMul: 0.15 },
          { delay: 180, x: cx + 60, type: 'scout', swayMul: 0.15 }
        ];
      } },
    { key: 'column', minWave: 3, weight: 3, // 纵列：同一 x 鱼贯而入（wave≥4 换成会开火的战斗机）
      make() {
        const x = rand(W * 0.2, W * 0.8);
        const type = wave >= 4 ? 'fighter' : 'scout';
        return [0, 1, 2, 3, 4].map(i => ({ delay: i * 240, x, type, swayMul: 0 }));
      } },
    { key: 'sweep', minWave: 3, weight: 2, // 侧向突入：从一侧斜切过屏幕上半部
      make() {
        const dir = Math.random() < 0.5 ? 1 : -1; // 1 = 从左向右
        const y = rand(90, 170);
        return [0, 1, 2, 3].map(i => ({
          delay: i * 230, x: dir > 0 ? -24 : W + 24, y,
          vx: dir * 2.4, speedMul: 0.45, type: 'scout', swayMul: 0
        }));
      } },
    { key: 'line', minWave: 4, weight: 2, // 横排封锁线：整排压下但必留一个缺口可穿
      make() {
        const n = 6, gap = (Math.random() * n) | 0, arr = [];
        for (let i = 0; i < n; i++) {
          if (i === gap) continue;
          arr.push({ delay: 0, x: W * (i + 0.5) / n, type: 'scout', swayMul: 0 });
        }
        return arr;
      } }
  ];

  // Boss 型号（按 bossLevel 轮换）：name 名称 · w/h 尺寸 · hpMul 血量系数（按命中窗口差异校准）
  //   move 移动模式（cruise 巡航 / drift 漂移 / dash 冲刺）· phases 各阶段攻击参数
  const BOSS_ORDER = ['flagship', 'ring', 'ramer'];
  const BOSS_TYPES = {
    flagship: {
      name: '旗舰', w: 160, h: 110, hpMul: 1.0, move: 'cruise',
      phases: [
        { interval: 1000, shots: [0] },                                       // 单发瞄准
        { interval: 820,  shots: [-0.3, 0, 0.3] },                            // 三向
        { interval: 680,  shots: [-0.4, -0.2, 0, 0.2, 0.4], vert: true }      // 五向宽扇 + 双垂直
      ]
    },
    ring: {
      name: '环堡', w: 150, h: 130, hpMul: 1.2, move: 'drift',
      phases: [
        { interval: 1600, ring: { n: 16, spin: 0.28 } },                      // 整圈（以玩家方向为基准逐轮旋转）
        { interval: 1400, ring: { n: 16, spin: 0.28 }, rings: 2 },            // 双圈相位差
        { interval: 1800, ring: { n: 14, spin: 0.2 },                         // 双臂螺旋流 + 高密圈弹
          spiral: { every: 7, step: 0.38, arms: 2 } }
      ]
    },
    ramer: {
      name: '掠袭者', w: 150, h: 70, hpMul: 0.85, move: 'dash',
      phases: [
        { interval: 900,  shots: [-0.25, 0, 0.25] },                          // 停顿边缘 3 连瞄准
        { interval: 900,  shots: [-0.25, 0, 0.25], trail: 1 },                // + 冲刺沿途撒单排弹
        { interval: 700,  shots: [-0.25, 0, 0.25], trail: 2, column: 3 }      // 双排撒弹 + 停顿弹幕柱
      ]
    }
  };

  // ================= SETUP =================
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const W = CONFIG.width, H = CONFIG.height;

  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const rand = (a, b) => a + Math.random() * (b - a);

  // 把屏幕坐标换算成画布内部坐标（处理 CSS 缩放）
  function toCanvasPos(clientX, clientY) {
    const r = canvas.getBoundingClientRect();
    return {
      x: (clientX - r.left) * (W / r.width),
      y: (clientY - r.top) * (H / r.height)
    };
  }

  // AABB 碰撞（实体以中心点 + 宽高表示）
  // 若实体定义了更小的 hitW/hitH（如玩家判定核），优先使用，避免视觉边缘误判
  function hit(a, b) {
    const aw = a.hitW || a.w, ah = a.hitH || a.h;
    const bw = b.hitW || b.w, bh = b.hitH || b.h;
    return Math.abs(a.x - b.x) < (aw + bw) / 2 &&
           Math.abs(a.y - b.y) < (ah + bh) / 2;
  }

  // 右下角炸弹按钮区域（供鼠标 / 触摸点击释放炸弹）
  const BOMB_BTN = { x: W - 46, y: H - 46, r: 32 };
  function inBombButton(x, y) { return Math.hypot(x - BOMB_BTN.x, y - BOMB_BTN.y) < BOMB_BTN.r; }

  // 环形弹幕：从 (x,y) 以基准角 base 整圈发射 n 发（悬浮炮 / 环堡 Boss 共用）
  function ringBurst(x, y, n, base) {
    const speed = CONFIG.enemyBullet.speed;
    for (let i = 0; i < n; i++) {
      const a = base + Math.PI * 2 * i / n;
      enemyBullets.push(new EnemyBullet(x, y, Math.cos(a) * speed, Math.sin(a) * speed));
    }
  }

  // 按当前波次加权选择敌机类型（波次越高，重型机/自爆机/悬浮炮越多）
  function pickEnemyType() {
    let w;
    if (wave < 3)      w = { scout: 0.82, fighter: 0.18 };
    else if (wave < 6) w = { scout: 0.50, fighter: 0.30, diver: 0.14, heavy: 0.06 };
    else               w = { scout: 0.34, fighter: 0.36, diver: 0.14, heavy: 0.10, turret: 0.06 };
    const r = Math.random();
    let acc = 0;
    for (const k of Object.keys(w)) { acc += w[k]; if (r <= acc) return k; }
    return 'scout';
  }

  // 自爆机侧翼突入：从屏幕左右侧、贴着玩家高度带横向往玩家方向逼近。
  // （若沿用顶部进场俯冲，1 血机身必然穿过玩家垂直火力线被自动拦截，自爆不成立）
  function spawnDiver() {
    const dir = Math.random() < 0.5 ? 1 : -1; // 1 = 从左向右
    const y = clamp(player.y - rand(60, 160), 150, H - 80);
    enemies.push(new Enemy('diver', {
      x: dir > 0 ? -20 : W + 20,
      y,
      vx: dir * 2.6,        // 横向巡航
      speedMul: 0.35,       // 缓慢下沉
      swayMul: 0.3
    }));
  }

  // 抽一个当前波次可用的编队，全部成员排入待入场队列
  function queueFormation() {
    const pool = FORMATIONS.filter(f => wave >= f.minWave);
    let total = 0;
    for (const f of pool) total += f.weight;
    let r = Math.random() * total;
    let pick = pool[0];
    for (const f of pool) { r -= f.weight; if (r <= 0) { pick = f; break; } }
    for (const m of pick.make()) pendingSpawns.push(m);
  }

  // ================= GFX（绘图工具与预渲染素材）=================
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
  applyRenderScale();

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
  // 把精灵以 (x,y) 为中心画出（可带旋转/透明度）；from 传入白剪影即画整机的白闪
  function blit(s, x, y, rot = 0, alpha = 1, from) {
    const cv = from || s.cv, a = ctx.globalAlpha;
    if (alpha !== 1) ctx.globalAlpha = a * alpha;
    if (rot) {
      ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
      ctx.drawImage(cv, -s.w / 2, -s.h / 2, s.w, s.h);
      ctx.restore();
    } else {
      ctx.drawImage(cv, x - s.w / 2, y - s.h / 2, s.w, s.h);
    }
    ctx.globalAlpha = a;
  }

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
    drawGlow(hex, x, y + dir * 2, wid * 1.5, 0.55 * alpha);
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

  // ---- 玩家机：蓝白涂装喷气战机（机头朝上）。w/h 取自 CONFIG.player ----
  function playerSprite() {
    const B = '#4aa3ff'; // 机身蓝
    return spr('player', CONFIG.player.width, CONFIG.player.height, 10, (c) => {
      const wing = (p) => plate(c, mirror(p), '#2f78cc', 1.2);
      wing([2.5, -4, 21, 13, 21, 16.5, 4, 17.5]);            // 主翼（后掠三角翼）
      wing([2, 13.5, 11, 24.5, 9.5, 25, 2, 19.5]);           // 尾翼
      wing([2, -13, 11.5, -5.5, 10, -3.5, 2.5, -8]);         // 鸭翼
      // 翼面细节：前缘高光 + 斜向识别条（左右各一）
      for (const sgn of [1, -1]) {
        line(c, sgn * 2.5, -4, sgn * 21, 13, 'rgba(190,228,255,0.8)', 1);
        poly(c, [sgn * 6, 4.5, sgn * 18, 13.2, sgn * 18, 14.6, sgn * 6, 6.4]);
        c.fillStyle = '#9fd8ff'; c.fill();
        // 进气口
        c.fillStyle = '#12305a'; c.fillRect(sgn > 0 ? 4.8 : -7.4, -1, 2.6, 10);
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
      cg.addColorStop(0, '#f4fbff'); cg.addColorStop(0.5, '#7cc4ff'); cg.addColorStop(1, '#1d5ba8');
      dot(c, 0, 0, 3, cg);
      c.beginPath(); c.arc(0, 0, 3, 0, Math.PI * 2); c.lineWidth = 0.8; c.strokeStyle = '#0c2b52'; c.stroke();
      c.restore();
      c.beginPath(); c.ellipse(-0.9, -12, 0.9, 1.9, 0, 0, Math.PI * 2); c.fillStyle = 'rgba(255,255,255,0.85)'; c.fill();
      // 双发尾喷口
      for (const sgn of [1, -1]) { dot(c, sgn * 2.6, 20.5, 2.6, '#1b2733'); dot(c, sgn * 2.6, 20.8, 1.5, '#5ec8ff'); }
    });
  }

  // ---- 僚机：短翼 + 发光球核的小型浮游炮 ----
  function optionSprite() {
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
    const d = ENEMY_TYPES[type];
    return spr('enemy:' + type, d.w, d.h, 14, (c) => ENEMY_ART[type].paint(c, d));
  }
  // ---- Boss 造型：静态机身预渲染成精灵，喷焰/核心/炮塔光/舷灯等动态部件逐帧叠加 ----
  // 核心弱点：随阶段 琥珀→橙→红，脉冲呼吸 + 柔光 + 白热中心
  function bossCore(x, y, r, phase, t) {
    const pulse = 1 + Math.sin(t * 0.12) * 0.15;
    const core = phase === 3 ? '#ff3b3b' : phase === 2 ? '#ff7a3b' : '#ffb13b';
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
  // ================= BACKGROUND（背景主题）=================
  // 每套主题 = 静态天幕 + 若干纵向循环卷动的图层 + 漂移物件 + 近景粒子。图层首次使用时才预渲染（惰性构建），
  // 切走后释放显存；每击败一个 Boss 推进一套并交叉淡入。全部保持低亮度低饱和——弹幕与机体的可读性优先。

  // 离屏图层：painter 在 0..w × 0..h 逻辑坐标系（原点左上）作画；scale=1 用于纯柔光图层（省显存）
  function makeLayer(w, h, painter, scale = DPR) {
    const cv = document.createElement('canvas');
    cv.width = Math.ceil(w * scale); cv.height = Math.ceil(h * scale);
    const c = cv.getContext('2d');
    c.scale(scale, scale);
    painter(c);
    return { cv, w, h };
  }
  // 纵向循环卷动：offset 为已卷动像素，吸附到设备像素（细线不发虚、不抖动）
  function scrollLayer(l, offset) {
    const th = l.h;
    let y = -((((offset % th) + th) % th) * DPR | 0) / DPR;
    for (; y < H; y += th) ctx.drawImage(l.cv, 0, y, l.w, l.h);
  }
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

  // ---- 1. 深空星云：絮状星云天幕（极慢漂移）+ 三层视差星光 + 偶发流星 ----
  function buildNebula(t) {
    const R = seeded((Math.random() * 1e9) | 0), L = t.layers = {}, th = 1440;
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
    const R = seeded((Math.random() * 1e9) | 0), L = t.layers = {};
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
    const R = seeded((Math.random() * 1e9) | 0), L = t.layers = {};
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
    const R = seeded((Math.random() * 1e9) | 0), L = t.layers = {}, TH = 1152;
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
    const R = seeded((Math.random() * 1e9) | 0), L = t.layers = {};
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
    const R = seeded((Math.random() * 1e9) | 0), L = t.layers = {};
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
  let bgIndex = 0;     // 当前背景序号：每击败一个 Boss 推进一套（循环）
  let bgPrev = null;   // 淡出中的上一套（切换期间两套同画）
  let bgFade = 1;      // 新背景淡入进度 0→1（帧累计 → 暂停安全）
  let bgScroll = 0;    // 背景卷动距离（像素 / 帧累计）
  let warp = [];       // 切换瞬间冲屏而过的速度线
  let building = null; // 构建期间收集新建的精灵键（主题释放时一并清掉）
  let VIG = null;      // 暗角图层

  // 取主题并按需构建（惰性）；每次重新构建换随机种子 → 重访同一主题时地形 / 岛屿也是新的
  function bgTheme(i) {
    const t = BACKGROUNDS[i];
    if (!t.built) {
      t.seed = (Math.random() * 1e6) | 0;
      building = [];
      t.build(t);
      t.keys = building; building = null;
      t.built = true;
    }
    return t;
  }
  // 释放主题的图层与精灵（背景切走 / 重开一局时调用，控制显存占用）
  function dropTheme(t) {
    if (!t.built) return;
    for (const k of t.keys) delete SPRITES[k];
    t.layers = null; t.built = false;
  }
  function nextBgIndex() { return (bgIndex + 1) % BACKGROUNDS.length; }
  // 击败 Boss 后推进到下一套背景：旧背景保留做交叉淡出，淡入完成后释放
  function switchBackground() {
    bgPrev = bgTheme(bgIndex);
    bgIndex = nextBgIndex();
    bgTheme(bgIndex);
    bgFade = 0;
    warp = Array.from({ length: 22 }, () => ({ x: Math.random() * W, y: Math.random() * H, v: 14 + Math.random() * 16, l: 60 + Math.random() * 120, a: 0.25 + Math.random() * 0.5 }));
    floatText(W / 2, H / 2 - 36, '进入新空域 · ' + BACKGROUNDS[bgIndex].name, '#9fd0ff');
  }
  function resetBackground() {
    if (bgPrev) dropTheme(bgPrev);
    if (bgIndex !== 0) dropTheme(BACKGROUNDS[bgIndex]); // 上一局停留的主题不再需要
    bgPrev = null; warp = [];
    bgIndex = 0; bgFade = 1;
    bgTheme(0);
  }
  // 窗口尺寸变化 → 显示精度可能变化：重算绘制缩放，并作废所有按旧精度缓存的精灵 / 图层（下次用到时重建）
  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      const before = DPR;
      applyRenderScale();
      if (Math.abs(before - DPR) < 0.01) return;
      for (const k of Object.keys(SPRITES)) delete SPRITES[k];
      for (const k of Object.keys(GLOWS)) delete GLOWS[k];
      for (const t of BACKGROUNDS) dropTheme(t);
      bgPrev = null; bgFade = 1; warp = [];
      VIG = null; HUD_BAND = null;
    }, 200);
  });

  function updateBackground(dt, time) {
    bgScroll += dt;
    const cur = bgTheme(bgIndex);
    cur.update(cur, dt, time);
    if (!bgPrev) return;
    if (bgFade < 1) { // 交叉淡入中：旧背景继续滚动，速度线冲屏
      bgFade = Math.min(1, bgFade + dt / CONFIG.background.fadeFrames);
      bgPrev.update(bgPrev, dt, time);
      for (const w of warp) { w.y += w.v * dt; if (w.y > H + w.l) w.y = -w.l - Math.random() * 200; }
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
    const ease = bgFade * bgFade * (3 - 2 * bgFade); // 平滑淡入曲线
    if (bgPrev) drawTheme(bgPrev, time, 1);
    drawTheme(bgTheme(bgIndex), time, bgPrev ? ease : 1);
    if (bgPrev && ease < 0.65) { // 速度线：切换前半段掠过，营造跃迁感
      const k = Math.sin(Math.PI * ease / 0.65);
      ctx.strokeStyle = '#cfe6ff'; ctx.lineCap = 'round'; ctx.lineWidth = 1.4;
      for (const w of warp) { ctx.globalAlpha = w.a * k; ctx.beginPath(); ctx.moveTo(w.x, w.y); ctx.lineTo(w.x, w.y - w.l); ctx.stroke(); }
      ctx.globalAlpha = 1;
    }
    // 暗角：四周压暗，视线聚焦画面中央，也让贴边机体的轮廓更清楚
    if (!VIG) VIG = makeLayer(W, H, (c) => {
      const g = c.createRadialGradient(W / 2, H * 0.46, H * 0.34, W / 2, H * 0.5, H * 0.8);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.4)');
      c.fillStyle = g; c.fillRect(0, 0, W, H);
    }, 1);
    ctx.drawImage(VIG.cv, 0, 0, W, H);
  }

  // ================= AUDIO =================
  // 全部用 WebAudio 合成，无外部音频文件。首次用户手势（开始游戏）后解锁。
  let audioCtx = null;
  let masterGain, musicGain, sfxGain;
  let audioEnabled = true;

  function initAudio() {
    if (audioCtx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return; // 浏览器不支持则静默跳过
    audioCtx = new AC();
    masterGain = audioCtx.createGain(); masterGain.gain.value = 0.6;
    masterGain.connect(audioCtx.destination);
    musicGain = audioCtx.createGain(); musicGain.gain.value = 0.3;
    musicGain.connect(masterGain);
    sfxGain = audioCtx.createGain(); sfxGain.gain.value = 0.6;
    sfxGain.connect(masterGain);
  }

  // 在用户手势中调用，解除浏览器自动播放限制
  function resumeAudio() {
    initAudio();
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
  }

  // 单音（可滑音）
  function tone(freq, dur, { type = 'square', vol = 0.4, slideTo, delay = 0, attack = 0.005, dest } = {}) {
    if (!audioCtx || !audioEnabled) return;
    const t0 = audioCtx.currentTime + delay;
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(1, slideTo), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(dest || sfxGain);
    o.start(t0); o.stop(t0 + dur + 0.02);
  }

  // 噪声（爆炸 / 鼓）
  function noise(dur, { vol = 0.4, freq = 1000, type = 'lowpass', delay = 0, dest } = {}) {
    if (!audioCtx || !audioEnabled) return;
    const t0 = audioCtx.currentTime + delay;
    const len = Math.max(1, Math.floor(audioCtx.sampleRate * dur));
    const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const s = audioCtx.createBufferSource(); s.buffer = buf;
    const f = audioCtx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = audioCtx.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    s.connect(f); f.connect(g); g.connect(dest || sfxGain);
    s.start(t0); s.stop(t0 + dur + 0.02);
  }

  const SFX = {
    explode() { noise(0.22, { vol: 0.35, freq: 900 }); tone(170, 0.18, { type: 'sawtooth', vol: 0.18, slideTo: 55 }); },
    bossExplode() { noise(0.6, { vol: 0.45, freq: 600 }); tone(130, 0.6, { type: 'sawtooth', vol: 0.3, slideTo: 38 }); tone(200, 0.5, { type: 'square', vol: 0.12, slideTo: 45, delay: 0.06 }); },
    powerup() { tone(660, 0.08, { type: 'triangle', vol: 0.3 }); tone(880, 0.08, { type: 'triangle', vol: 0.3, delay: 0.08 }); tone(1320, 0.12, { type: 'triangle', vol: 0.3, delay: 0.16 }); },
    playerHit() { noise(0.3, { vol: 0.45, freq: 420 }); tone(240, 0.3, { type: 'sawtooth', vol: 0.3, slideTo: 80 }); },
    bossWarn() { tone(440, 0.15, { type: 'square', vol: 0.25 }); tone(440, 0.15, { type: 'square', vol: 0.25, delay: 0.3 }); },
    gameOver() { tone(440, 0.2, { type: 'triangle', vol: 0.3 }); tone(330, 0.2, { type: 'triangle', vol: 0.3, delay: 0.2 }); tone(220, 0.4, { type: 'triangle', vol: 0.3, delay: 0.4, slideTo: 110 }); },
    start() { tone(440, 0.08, { type: 'triangle', vol: 0.3 }); tone(660, 0.08, { type: 'triangle', vol: 0.3, delay: 0.08 }); tone(880, 0.12, { type: 'triangle', vol: 0.3, delay: 0.16 }); },
    bomb() { noise(0.7, { vol: 0.5, freq: 400 }); tone(110, 0.7, { type: 'sawtooth', vol: 0.35, slideTo: 30 }); },
    shield() { tone(523, 0.1, { type: 'triangle', vol: 0.25 }); tone(784, 0.12, { type: 'triangle', vol: 0.25, delay: 0.08 }); tone(1046, 0.14, { type: 'triangle', vol: 0.25, delay: 0.16 }); },
    turret() { tone(200, 0.1, { type: 'square', vol: 0.2 }); tone(150, 0.16, { type: 'square', vol: 0.16, delay: 0.06 }); },
    dash() { noise(0.16, { vol: 0.22, freq: 2400, type: 'highpass' }); tone(300, 0.16, { type: 'sawtooth', vol: 0.12, slideTo: 90 }); },
    graze() { tone(1400, 0.03, { type: 'triangle', vol: 0.07 }); }, // 极轻的擦弹提示音（调用处限流）
  };

  // ---- 背景音乐：卡农（D 大调）主旋律 + 地面低音，lookahead 调度循环 ----
  const music = { step: 0, nextNoteTime: 0, timer: null };
  const BGM_BPM = 96;
  const BGM_STEP = 60 / BGM_BPM / 2; // 8 分音符（每步一个旋律音）
  // 卡农主旋律（两乐句循环）：F#5 E5 D5 C#5 B4 A4 B4 C#5 | D5 C#5 B4 A4 G4 F#4 G4 E4
  const BGM_MELODY = [
    739.99, 659.25, 587.33, 554.37, 493.88, 440.00, 493.88, 554.37,
    587.33, 554.37, 493.88, 440.00, 392.00, 369.99, 392.00, 329.63
  ];
  // 地面低音（每两步换一次）：D A B F# G D G A
  const BGM_BASS = [146.83, 110.00, 123.47, 92.50, 98.00, 146.83, 98.00, 110.00];

  function bgmNote(freq, time, dur, type, vol) {
    if (!audioCtx) return;
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(vol, time + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    o.connect(g); g.connect(musicGain);
    o.start(time); o.stop(time + dur + 0.02);
  }
  function bgmKick(time) {
    if (!audioCtx) return;
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.frequency.setValueAtTime(150, time); o.frequency.exponentialRampToValueAtTime(50, time + 0.1);
    g.gain.setValueAtTime(0.5, time); g.gain.exponentialRampToValueAtTime(0.001, time + 0.12);
    o.connect(g); g.connect(musicGain); o.start(time); o.stop(time + 0.13);
  }
  function bgmHat(time) {
    if (!audioCtx) return;
    const len = Math.floor(audioCtx.sampleRate * 0.03);
    const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const s = audioCtx.createBufferSource(); s.buffer = buf;
    const f = audioCtx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7000;
    const g = audioCtx.createGain(); g.gain.setValueAtTime(0.07, time); g.gain.exponentialRampToValueAtTime(0.001, time + 0.03);
    s.connect(f); f.connect(g); g.connect(musicGain); s.start(time); s.stop(time + 0.04);
  }
  function scheduleBgmStep(step, time) {
    bgmNote(BGM_MELODY[step % BGM_MELODY.length], time, BGM_STEP * 1.6, 'triangle', 0.13); // 主旋律（连奏）
    if (step % 2 === 0) bgmNote(BGM_BASS[(step / 2) % BGM_BASS.length], time, BGM_STEP * 1.9, 'sine', 0.20); // 地面低音
  }

  // ---- Boss 战曲：每型一首专属曲（原创，无版权），型号名即曲目键 ----
  // 旗舰：D 小调进行曲——驱动低音 + 紧张旋律 + 底鼓（原 Boss 曲）
  const FLAG_BPM = 140;
  const FLAG_STEP = 60 / FLAG_BPM / 2; // 8 分音符
  // 驱动低音（Dm-Am-Bb-C 进行，每步一个 8 分音符，断奏）
  const FLAG_BASS = [
    146.83, 146.83, 146.83, 146.83, 110.00, 110.00, 110.00, 110.00,
    116.54, 116.54, 116.54, 116.54, 130.81, 130.81, 130.81, 130.81
  ];
  // 紧张主旋律（用 b6 音 Bb 增添紧张感，0 为休止）
  const FLAG_MELODY = [
    587.33, 0, 440.00, 587.33, 0, 523.25, 466.16, 0,
    440.00, 0, 466.16, 0, 523.25, 587.33, 0, 0
  ];
  function scheduleFlagshipStep(step, time) {
    bgmNote(FLAG_BASS[step % FLAG_BASS.length], time, FLAG_STEP * 0.9, 'sawtooth', 0.13);
    const m = FLAG_MELODY[step % FLAG_MELODY.length];
    if (m) bgmNote(m, time, FLAG_STEP * 1.4, 'square', 0.10);
    if (step % 2 === 0) bgmKick(time); // 每拍底鼓，增强驱动感
    if (step % 2 === 1) bgmHat(time);
  }

  // 环堡：D 小调沉重压迫曲——挽歌式下行低音 + 小六度跳跃的钟楼咏叹 + 两拍一记重锤
  const RING_BPM = 104;
  const RING_STEP = 60 / RING_BPM / 2;
  // 低音节奏型：每半小节「长音—高八度顿音」的点附步进（0 为休止），
  // 和弦仍按 Dm → C → Bb → Am 挽歌式级数下行
  const RING_BASS = [
    73.42, 0, 0, 146.83,
    65.41, 0, 0, 130.81,
    58.27, 0, 0, 116.54,
    55.00, 0, 0, 110.00
  ];
  // 咏叹旋律：D5 起跳小六度到 Bb5 的"钟楼呼号"是记忆点（半音下滑似叹息），
  // 两次陈述后以五度空心音 E5 收束；0 为休止
  const RING_MELODY = [
    587.33, 0, 0, 932.33,
    880.00, 0, 783.99, 0,
    587.33, 0, 0, 932.33,
    880.00, 0, 659.25, 0
  ];
  function scheduleRingStep(step, time) {
    // 低音点附节奏：半小节头上的长音 + 换和弦前的高八度顿音（顿音落在重拍后，推动和声）
    const b = RING_BASS[step % RING_BASS.length];
    if (b) bgmNote(b, time, RING_STEP * (step % 4 === 0 ? 3.2 : 0.8), 'sawtooth', step % 4 === 0 ? 0.18 : 0.15);
    const m = RING_MELODY[step % RING_MELODY.length];
    if (m) bgmNote(m, time, RING_STEP * 1.6, 'triangle', 0.13);
    if (step % 8 === 0 || step % 8 === 4) bgmKick(time); // 1、3 拍重锤，沉重的步进感
    if (step % 4 === 2) bgmHat(time);
  }

  // 掠袭者：E 小调追击曲——168 BPM 八分音符爬升低音 + 神经质断奏旋律 + 密集鼓点
  const RAM_BPM = 168;
  const RAM_STEP = 60 / RAM_BPM / 2;
  // 驱动低音：Em → G → A → B(→D) 爬升，每步一个八分音符
  const RAM_BASS = [
    82.41, 82.41, 82.41, 82.41, 98.00, 98.00, 98.00, 98.00,
    110.00, 110.00, 110.00, 110.00, 123.47, 123.47, 146.83, 123.47
  ];
  // 追击旋律：每小节首音踩在该小节低音根音上（E5→G5→A5→B5 随低音逐级爬升，
  // 步步逼近），开头 F#5→G5 半音冲撞制造慌张，一路级进推到 D6 顶点后收束；0 为休止
  const RAM_MELODY = [
    659.26, 0, 783.99, 739.99,
    783.99, 0, 880.00, 783.99,
    880.00, 0, 987.77, 880.00,
    987.77, 0, 1174.66, 0
  ];
  function scheduleRamerStep(step, time) {
    bgmNote(RAM_BASS[step % RAM_BASS.length], time, RAM_STEP * 0.85, 'sawtooth', 0.13);
    const m = RAM_MELODY[step % RAM_MELODY.length];
    if (m) bgmNote(m, time, RAM_STEP * 0.9, 'square', 0.10);
    if (step % 2 === 0) bgmKick(time);
    bgmHat(time); // 每个八分音符都有踩镲，追击的急促感
  }

  // 曲目切换：Boss 登场切该型号专属曲，击败后切回卡农
  const TRACKS = {
    canon:    { fn: scheduleBgmStep,      stepDur: BGM_STEP },
    flagship: { fn: scheduleFlagshipStep, stepDur: FLAG_STEP },
    ring:     { fn: scheduleRingStep,     stepDur: RING_STEP },
    ramer:    { fn: scheduleRamerStep,    stepDur: RAM_STEP }
  };
  let currentTrackKey = 'canon';
  function setTrack(key) {
    currentTrackKey = key;
    music.step = 0; // 切换后从该曲开头播，避免接在半句上
  }

  function bgmScheduler() {
    if (!audioCtx) return;
    const tr = TRACKS[currentTrackKey];
    while (music.nextNoteTime < audioCtx.currentTime + 0.12) {
      tr.fn(music.step, music.nextNoteTime);
      music.nextNoteTime += tr.stepDur;
      music.step++;
    }
  }
  function startBgm() {
    initAudio();
    if (!audioCtx || music.timer) return;
    currentTrackKey = 'canon';
    music.step = 0;
    music.nextNoteTime = audioCtx.currentTime + 0.1;
    music.timer = setInterval(bgmScheduler, 25);
  }
  function duckBgm(duck) {
    if (!audioCtx || !musicGain) return;
    const t = audioCtx.currentTime;
    musicGain.gain.cancelScheduledValues(t);
    musicGain.gain.setTargetAtTime(duck ? 0.1 : 0.3, t, 0.1);
  }
  function toggleMute() {
    audioEnabled = !audioEnabled;
    if (masterGain) masterGain.gain.value = audioEnabled ? 0.6 : 0;
  }

  // ================= INPUT =================
  const input = {
    keys: {},            // 当前按下的键
    pointerX: W / 2,     // 指针位置（画布坐标，移出画布时可能为负或越界）
    pointerY: H * 0.8,
    touching: false,     // 是否有"移动指"在控制飞机
    touchId: null,       // 移动指的 identifier（多点触控：第一指移动，其余指触发动作）
    lastPointer: 0       // 最近一次指针移动时间戳（用于判断指针是否"近期活跃"）
  };

  const MOVE_KEYS = new Set(['arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'a', 'd', 'w', 's']);

  window.addEventListener('keydown', (e) => {
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key.toLowerCase();
    if (k === 'm') { toggleMute(); return; }
    if (k === 'p' || k === 'escape') { togglePause(); e.preventDefault(); return; }
    if ((k === ' ' || k === 'x') && state === 'PLAYING') { useBomb(); e.preventDefault(); return; }
    input.keys[k] = true;
    if (MOVE_KEYS.has(k) || k === ' ') e.preventDefault();
    if (state !== 'PLAYING') tryStart();
  });

  window.addEventListener('keyup', (e) => {
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key.toLowerCase();
    input.keys[k] = false;
  });

  // 在 window 上监听鼠标移动：即便指针移出画布也能继续追踪，从而把飞机推到边界
  window.addEventListener('mousemove', (e) => {
    const p = toCanvasPos(e.clientX, e.clientY);
    input.pointerX = p.x; input.pointerY = p.y;
    input.lastPointer = e.timeStamp;
  });

  canvas.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return; // 仅响应左键
    if (state !== 'PLAYING') {
      const p = toCanvasPos(e.clientX, e.clientY);
      input.pointerX = p.x; input.pointerY = p.y;
      input.lastPointer = e.timeStamp;
      tryStart();
      return;
    }
    useBomb(); // 游戏中：鼠标左键任意位置 = 释放炸弹（走位靠鼠标移动，不靠点击）
  });

  // ---- 触摸（多点触控）：第一指控制飞机；第二指任意位置落下 = 释放炸弹；亦可单指点右下炸弹按钮 ----
  canvas.addEventListener('touchstart', (e) => {
    e.preventDefault();
    if (state !== 'PLAYING') {
      // 菜单 / 结束：任意触摸开始游戏，并把该指认领为移动指
      const t = e.changedTouches[0];
      const p = toCanvasPos(t.clientX, t.clientY);
      input.touchId = t.identifier;
      input.pointerX = p.x; input.pointerY = p.y;
      input.touching = true;
      input.lastPointer = e.timeStamp;
      tryStart();
      return;
    }
    // 游戏中：逐个处理新落下的指头
    for (const t of e.changedTouches) {
      const p = toCanvasPos(t.clientX, t.clientY);
      if (inBombButton(p.x, p.y)) {
        useBomb();                        // 点炸弹按钮
      } else if (input.touchId !== null) {
        useBomb();                        // 已有移动指 → 第二指任意位置落下 = 炸弹
      } else {
        input.touchId = t.identifier;     // 认领为移动指
        input.pointerX = p.x; input.pointerY = p.y;
        input.touching = true;
        input.lastPointer = e.timeStamp;
      }
    }
  }, { passive: false });

  canvas.addEventListener('touchmove', (e) => {
    e.preventDefault();
    // 仅移动指更新飞机位置，其他指不影响
    for (const t of e.touches) {
      if (t.identifier === input.touchId) {
        const p = toCanvasPos(t.clientX, t.clientY);
        input.pointerX = p.x; input.pointerY = p.y;
        input.lastPointer = e.timeStamp;
        break;
      }
    }
  }, { passive: false });

  // 仅移动指抬起才停止控制；动作指（炸弹）抬起不影响飞机
  const endTouch = (e) => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (t.identifier === input.touchId) {
        input.touchId = null;
        input.touching = false;
      }
    }
  };
  canvas.addEventListener('touchend', endTouch, { passive: false });
  canvas.addEventListener('touchcancel', endTouch, { passive: false });

  // ================= STATE =================
  let state = 'MENU';     // MENU | PLAYING | PAUSED | GAMEOVER
  let score = 0;
  let player, bullets, enemyBullets, enemies, powerups, particles, floaters;
  let boss = null;            // 当前 Boss（无则为 null）
  let bossLevel = 1;          // Boss 等级（影响血量/奖励，逐次递增）
  let nextBossScore = CONFIG.boss.firstScore; // 下一个 Boss 登场的分数门槛
  let wave = 1;               // 当前波次（随存活时间推进，驱动难度曲线）
  let waveTimer = 0;          // 当前波次累计时间（毫秒）
  let highScore = 0;          // 历史最高分（localStorage 持久化）
  let newRecord = false;      // 本局是否打破最高分
  let combo = 0;              // 当前连击数（击杀间隔 < 窗口则延续）
  let comboUntil = 0;         // 连击到期时间戳（绝对时间，需进 togglePause 平移）
  let maxCombo = 0;           // 本局最大连击（结算展示）
  let killCount = 0;          // 本局击破数（结算展示）
  let runTime = 0;            // 本局用时（毫秒，仅 PLAYING 态累计 → 暂停安全）
  let grazeCount = 0;         // 本局擦弹总数（结算展示）
  let grazeAcc = 0;           // 擦弹攒槽进度（满 CONFIG.graze.bombEvery 奖励炸弹）
  let grazeSfxAt = 0;         // 擦弹音效限流时间戳（纯节流用，无需暂停平移）
  const DIFF = { spawnInterval: CONFIG.enemy.spawnInterval, enemySpeedMul: 1, fireMul: 1 };
  let spawnAcc = 0;
  let pendingSpawns = [];  // 编队待入场成员（Boss 在场时冻结出队）
  let formationCd = 0;     // 编队冷却（毫秒累计，仅更新中递减 → 暂停安全）
  let lastTime = 0;
  let pausedAt = 0;       // 进入暂停时的时间戳（用于恢复时平移计时器）
  let gameOverAt = 0;     // 进入结束画面的时间戳（重开输入静置用）
  let flashScreen = 0;    // 炸弹引爆时的全屏闪光强度（0~1）
  let shake = 0;          // 受击震屏强度（0~1，映射到 hurtShake 像素）
  let hurtFlash = 0;      // 受击红闪强度（0~1）

  // 由波次重算难度参数：刷怪更密、敌机更快、开火更频
  function recomputeDiff() {
    const w = wave;
    DIFF.spawnInterval = Math.max(280, CONFIG.enemy.spawnInterval - (w - 1) * 70);
    DIFF.enemySpeedMul = 1 + (w - 1) * 0.08;
    DIFF.fireMul = Math.max(0.45, 1 - (w - 1) * 0.06);
  }

  // 最高分持久化（localStorage 不可用时静默降级）
  const HS_KEY = 'airplane_highscore';
  function loadHighScore() {
    try { highScore = parseInt(localStorage.getItem(HS_KEY) || '0', 10) || 0; } catch (e) { highScore = 0; }
  }
  function saveHighScore() {
    try { localStorage.setItem(HS_KEY, String(highScore)); } catch (e) {}
  }

  // 加分并同步刷新最高分 / 新纪录标记
  function addScore(n) {
    score += n;
    if (score > highScore) { highScore = score; newRecord = true; }
  }

  // 击杀结算：连击 +1 并刷新窗口，按当前倍率加分。
  // 炸弹击杀照常计入（资源有界=爆发博弈）；Boss 击破走 addScore 保底、不进连击。
  function killScore(base, time) {
    combo++;
    killCount++;
    if (combo > maxCombo) maxCombo = combo;
    comboUntil = time + CONFIG.combo.window;
    if (combo === CONFIG.combo.maxCount) floatText(player.x, player.y - 50, '连击 MAX！', '#ff8a5c');
    addScore(Math.round(base * (1 + Math.min(combo, CONFIG.combo.maxCount) * CONFIG.combo.step)));
  }

  function reset() {
    score = 0;
    player = new Player();
    bullets = [];
    enemyBullets = [];
    enemies = [];
    powerups = [];
    particles = [];
    floaters = [];
    boss = null;
    setTrack('canon'); // 新一局无 Boss，背景乐切回卡农（修复阵亡于 Boss 后卡在战斗曲）
    bossLevel = 1;
    nextBossScore = CONFIG.boss.firstScore;
    wave = 1;
    waveTimer = 0;
    newRecord = false;
    combo = 0; comboUntil = 0; maxCombo = 0; killCount = 0; runTime = 0;
    grazeCount = 0; grazeAcc = 0;
    resetBackground(); // 每局从第一套背景开始，随 Boss 击破逐套推进
    recomputeDiff();
    spawnAcc = 0;
    pendingSpawns = [];
    formationCd = 0;
  }

  function startGame() {
    reset();
    state = 'PLAYING';
    SFX.start();
    startBgm();
    duckBgm(false);
  }

  // 开始/重开：结束画面需静置 restartDelay 毫秒后才接受输入，避免手滑瞬间跳过结算统计
  function tryStart() {
    resumeAudio();
    if (state === 'MENU') startGame();
    else if (state === 'GAMEOVER' && performance.now() - gameOverAt >= CONFIG.ui.restartDelay) startGame();
  }

  // 暂停 / 继续（仅在"游戏中"与"暂停"之间切换）
  function togglePause() {
    if (state === 'PLAYING') {
      state = 'PAUSED';
      pausedAt = performance.now();
      duckBgm(true);
    } else if (state === 'PAUSED') {
      // 暂停期间真实时间仍在流逝；把所有"绝对时间戳"型计时器整体后移暂停时长，
      // 使暂停时间不计入火力/护盾衰减、无敌、开火节奏等
      const shift = performance.now() - pausedAt;
      if (player) {
        player.powerDecayAt += shift;
        player.shieldUntil += shift;
        player.invincibleUntil += shift;
        player.lastFire += shift;
      }
      for (const e of enemies) if (e.nextFire !== undefined) e.nextFire += shift;
      if (boss) boss.nextFire += shift;
      comboUntil += shift; // 连击窗口同样不受暂停影响
      state = 'PLAYING';
      duckBgm(false);
    }
  }

  // 玩家受击：扣命 + 僚机全损 + 缓冲护盾 + 强反馈（震屏/红闪/爆炸/飘字），命数归零则结束
  function damagePlayer(time) {
    player.lives--;
    if (combo >= 5) floatText(player.x, player.y + 26, '连击中断 ×' + combo, '#8aa0c8');
    combo = 0; // 中弹清零连击
    player.invincibleUntil = time + CONFIG.player.invincibleTime;
    player.shieldUntil = time + CONFIG.player.hurtShieldDuration; // 可见护盾泡 = 喘息期，比无敌闪烁醒目
    if (player.options.length > 0) {
      for (const o of player.options) explode(o.x, o.y, '#7fd0ff', 8); // 僚机殉爆
      player.options = [];
      floatText(player.x, player.y - 40, '僚机损毁', '#7fd0ff');
    }
    explode(player.x, player.y, '#9fd0ff', 12);
    explode(player.x, player.y, '#ff5a4a', 10);
    floatText(player.x, player.y - 20, '中弹！生命 -1', '#ff5a4a');
    shake = 1;
    hurtFlash = 1;
    SFX.playerHit();
    if (player.lives <= 0) {
      state = 'GAMEOVER';
      gameOverAt = time;
      saveHighScore();
      SFX.gameOver();
      duckBgm(true);
    }
  }

  // Boss 被击败：大爆炸 + 奖励分 + 掉落 P/S/B 各一个 + 安排下一个 Boss
  function defeatBoss() {
    if (!boss) return;
    SFX.bossExplode();
    bossBoom(boss.x, boss.y, boss.w, boss.h, BOSS_ART[boss.type].boom); // 机体解体：冲击波 + 碎片 + 烟
    explode(boss.x, boss.y, '#ff8a5c', 42);
    explode(boss.x - 32, boss.y, '#ffd24a', 22);
    explode(boss.x + 32, boss.y, '#ffd24a', 22);
    const reward = CONFIG.boss.score + bossLevel * CONFIG.boss.scorePerLevel;
    killCount++; // Boss 击破计入击破数（但不进连击，保底分走 addScore）
    addScore(reward);
    floatText(boss.x, boss.y - 24, 'BOSS 击破 +' + reward, '#ffe066');
    // 击败掉落：P / S / B 各一个（左右顺序随机），比清一色火力更有价值
    const drops = ['power', 'shield', 'bomb'];
    for (let i = drops.length - 1; i > 0; i--) {
      const j = (Math.random() * (i + 1)) | 0;
      [drops[i], drops[j]] = [drops[j], drops[i]];
    }
    for (let k = 0; k < drops.length; k++) {
      const offset = (k - (drops.length - 1) / 2) * 36;
      powerups.push(new PowerUp(boss.x + offset, boss.y, drops[k]));
    }
    bossLevel++;
    // 间隔按等差递增：越后面的 Boss 需要再涨越多分数，抵消后期分数涨速
    nextBossScore = score + CONFIG.boss.gapScore + (bossLevel - 1) * CONFIG.boss.gapStep;
    switchBackground(); // 推进到下一套背景（交叉淡入）
    setTrack('canon'); // 击败 Boss 后切回卡农
    boss = null;
  }

  // 释放炸弹：清空敌弹 + 重伤全屏敌机/Boss + 短暂无敌 + 全屏闪光
  function useBomb() {
    if (state !== 'PLAYING' || !player || player.bombs <= 0) return;
    player.bombs--;
    player.invincibleUntil = performance.now() + CONFIG.skills.bombInvuln;
    for (const eb of enemyBullets) explode(eb.x, eb.y, '#ff9a5a', 3);
    enemyBullets.length = 0;
    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      e.hp -= CONFIG.skills.bombDamage;
      if (e.hp <= 0) {
        explode(e.x, e.y, e.def.color, 14);
        killScore(e.scoreVal, performance.now()); // 炸弹击杀照常计入连击
        enemies.splice(i, 1);
      } else {
        e.flash = 1;
      }
    }
    if (boss) {
      boss.hp -= CONFIG.skills.bossBombDamage;
      boss.flash = 1;
      if (boss.hp <= 0) defeatBoss();
    }
    // 冲击波：白色波环从玩家处扩散到全屏 + 近身闪光（纯视觉）
    particles.push({ kind: 'ring', x: player.x, y: player.y, life: 1, decay: 0.035, size: 860, r0: 20, color: '#ffffff' });
    particles.push({ kind: 'flash', x: player.x, y: player.y, life: 1, decay: 0.07, size: 70, color: '#ffd9a0' });
    SFX.bomb();
    flashScreen = 1;
  }

  // 敌机击毁掉落（火力 / 护盾 / 炸弹，互斥；重型机概率更高）
  function maybeDrop(x, y, heavy) {
    const boost = heavy ? 2.2 : 1;
    const r = Math.random();
    const pBomb = 0.03 * boost, pShield = 0.04 * boost, pPower = CONFIG.powerup.dropChance * boost;
    if (r < pBomb) powerups.push(new PowerUp(x, y, 'bomb'));
    else if (r < pBomb + pShield) powerups.push(new PowerUp(x, y, 'shield'));
    else if (r < pBomb + pShield + pPower) powerups.push(new PowerUp(x, y, 'power'));
  }

  // ================= ENTITIES =================
  class Player {
    constructor() {
      this.w = CONFIG.player.width;
      this.h = CONFIG.player.height;
      this.hitW = CONFIG.player.hitW; // 判定核（受击判定用）
      this.hitH = CONFIG.player.hitH;
      this.x = W / 2;
      this.y = H - 90;
      this.lives = CONFIG.player.maxLives;
      this.power = 1; // 当前火力等级（1..maxPower）
      this.powerDecayAt = 0; // 火力衰减时间戳（到点降一级）
      this.options = [];     // 僚机列表（满级吃 P 转化；不随火力衰减，受击全部损毁）
      this.bombs = 1;        // 炸弹库存（开局送 1 颗）
      this.shieldUntil = 0;  // 护盾到期时间戳（>当前时间表示护盾中）
      this.lastFire = 0;
      this.invincibleUntil = 0;
      this.lean = 0;        // 横移侧倾量 -1..1（纯视觉，供 draw 做机身侧倾）
    }

    update(dt, time) {
      // 火力随时间衰减：超过一定时长未拾取道具则降一级（最低 Lv1）
      if (this.power > 1 && time >= this.powerDecayAt) {
        this.power--;
        this.powerDecayAt = time + CONFIG.player.powerDecayInterval;
      }

      const k = input.keys;
      const left = k['arrowleft'] || k['a'];
      const right = k['arrowright'] || k['d'];
      const up = k['arrowup'] || k['w'];
      const down = k['arrowdown'] || k['s'];
      const anyKey = left || right || up || down;

      // 指针只在"近期移动过"时接管，避免静止指针把飞机吸过去
      const usePointer = input.touching || (time - input.lastPointer < 1500);

      const px = this.x; // 记录移动前位置（算侧倾量用）
      if (anyKey) {
        let vx = (right ? 1 : 0) - (left ? 1 : 0);
        let vy = (down ? 1 : 0) - (up ? 1 : 0);
        if (vx && vy) { const inv = 1 / Math.SQRT2; vx *= inv; vy *= inv; }
        this.x += vx * CONFIG.player.speed * dt;
        this.y += vy * CONFIG.player.speed * dt;
      } else if (usePointer) {
        // 以不超过键盘最大速度追赶指针：近距精确吸附、远距限速追赶（与键盘公平）
        const dx = input.pointerX - this.x;
        const dy = input.pointerY - this.y;
        const dist = Math.hypot(dx, dy);
        const step = CONFIG.player.speed * dt;
        if (dist > step) {
          this.x += dx / dist * step;
          this.y += dy / dist * step;
        } else {
          this.x += dx; // 距离很小时直接到达指针位置，保证精细走位 1:1
          this.y += dy;
        }
      }

      this.x = clamp(this.x, this.w / 2, W - this.w / 2);
      this.y = clamp(this.y, this.h / 2, H - this.h / 2);

      // 侧倾量（纯视觉）：由本帧横向位移得出并平滑过渡，供 draw 做机身侧倾
      this.lean += (clamp((this.x - px) / (dt || 1) / CONFIG.player.speed, -1, 1) - this.lean) * Math.min(1, 0.14 * dt);

      // 僚机阻尼跟随（纯位置状态、无绝对时间戳计时器，暂停天然安全）
      for (const o of this.options) o.update(dt);

      // 自动开火
      if (time - this.lastFire >= CONFIG.player.fireInterval) {
        this.lastFire = time;
        this.fire();
      }
    }

    // 按当前火力等级发射子弹（水平偏移 + 散射角度）；僚机同步直射小弹
    fire() {
      const pattern = FIRE_PATTERNS[Math.min(this.power, FIRE_PATTERNS.length) - 1];
      for (const shot of pattern) {
        bullets.push(new Bullet(this.x + shot.ox, this.y - this.h / 2, shot.a));
      }
      for (const o of this.options) o.fire();
    }

    draw(time) {
      // 无敌期间闪烁
      if (time < this.invincibleUntil && Math.floor(time / 90) % 2 === 0) return;
      for (const o of this.options) o.draw(time); // 僚机先画，机身覆盖其上，闪烁与机身同步
      ctx.save();
      ctx.translate(this.x, this.y);
      // 横移时机身侧倾：压窄 + 机头略偏向转向侧（纯视觉，判定核不受影响）
      ctx.transform(1, 0, -this.lean * 0.14, 1, 0, 0);
      ctx.scale(1 - Math.abs(this.lean) * 0.14, 1);
      // 双发喷焰（持续抖动，侧移时略收短 = 推力转向）
      const flick = Math.sin(time * 0.11) * 1.6 + Math.sin(time * 0.037) * 1.2;
      const len = 10 + flick - Math.abs(this.lean) * 2.5;
      flame(-2.6, 22, len, 5.2, '#4aa3ff');
      flame(2.6, 22, len + Math.sin(time * 0.09 + 2) * 1.3, 5.2, '#4aa3ff');
      blit(playerSprite(), 0, 0);
      // 航行灯：左红右绿交替闪烁
      const blink = Math.floor(time / 420) % 2 === 0;
      drawGlow(blink ? '#ff4d4d' : '#4dff88', blink ? -20 : 20, 14.5, 6, 0.85);

      // 判定核指示点（让玩家看清真实受击范围）
      dot(ctx, 0, 0, 3.8, 'rgba(8,18,36,0.6)');
      dot(ctx, 0, 0, 2.8, '#ff4d6d');
      ctx.restore();

      // 护盾泡 + 剩余时间条（世界坐标，覆盖在玩家外圈）
      if (time < this.shieldUntil) {
        const remain = Math.max(0, Math.min(1, (this.shieldUntil - time) / CONFIG.skills.shieldDuration));
        ctx.save();
        ctx.globalAlpha = 0.35 + Math.sin(time / 120) * 0.1;
        ctx.strokeStyle = '#5fffe0';
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(this.x, this.y, this.w * 0.85, 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.restore();
        // 护盾剩余时间条（玩家正上方，随时间缩短，临尽变红）
        const bw = this.w, bh = 3, bx = this.x - bw / 2, by = this.y - this.h / 2 - 9;
        ctx.fillStyle = 'rgba(0,0,0,0.5)';
        ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
        ctx.fillStyle = remain > 0.4 ? '#5fffe0' : '#ff5a4a';
        ctx.fillRect(bx, by, bw * remain, bh);
      }
    }
  }

  class Bullet {
    constructor(x, y, angle = 0, small = false) {
      this.small = small; // 僚机小弹：更细更短，青色以示区分
      this.w = small ? CONFIG.option.bulletW : CONFIG.bullet.width;
      this.h = small ? CONFIG.option.bulletH : CONFIG.bullet.height;
      this.x = x; this.y = y;
      this.angle = angle; // 弹体朝向（绘制用，与速度方向一致）
      const s = CONFIG.bullet.speed;
      this.vx = Math.sin(angle) * s;
      this.vy = -Math.cos(angle) * s; // 负值 = 向上
    }
    update(dt) { this.x += this.vx * dt; this.y += this.vy * dt; }
    draw() {
      const hex = this.small ? '#7fd0ff' : '#ffe066';
      drawGlow(hex, this.x, this.y, this.small ? 6 : 8.5, 0.5);
      blit(boltSprite(this.w, this.h, hex), this.x, this.y, this.angle);
    }
  }

  // 僚机（Option）：满级火力后吃 P 转化的小型浮游炮，阻尼跟随并随主炮同步开火。
  // 无敌、无碰撞判定；无绝对时间戳计时器（暂停无需平移处理）。
  class Option {
    constructor(side) { // side: -1 左侧 / +1 右侧
      this.side = side;
      this.w = 14; this.h = 14;
      this.x = player.x + side * CONFIG.option.offsetX;
      this.y = player.y + CONFIG.option.offsetY; // 左右僚机同高（仅水平镜像）
      this.phase = rand(0, Math.PI * 2);
    }

    update(dt) {
      // 向目标点插值：快移时略微拖后，形成"编队感"
      const tx = player.x + this.side * CONFIG.option.offsetX;
      const ty = player.y + CONFIG.option.offsetY;
      this.x += (tx - this.x) * CONFIG.option.followEase * dt;
      this.y += (ty - this.y) * CONFIG.option.followEase * dt;
    }

    fire() {
      bullets.push(new Bullet(this.x, this.y - this.h / 2, 0, true));
    }

    draw(time) {
      const pulse = 1 + Math.sin(time / 160 + this.phase) * 0.12;
      ctx.save();
      ctx.translate(this.x, this.y);
      drawGlow('#4aa3ff', 0, 0, 14, 0.6);
      ctx.scale(pulse, pulse);
      // 旋转陀螺环（三段弧）
      ctx.rotate(time * 0.004 + this.phase);
      ctx.strokeStyle = 'rgba(170,224,255,0.95)'; ctx.lineWidth = 1.6; ctx.lineCap = 'round';
      for (let i = 0; i < 3; i++) {
        ctx.beginPath(); ctx.arc(0, 0, 8.6, i * Math.PI * 2 / 3, i * Math.PI * 2 / 3 + 1.5); ctx.stroke();
      }
      ctx.rotate(-(time * 0.004 + this.phase));
      blit(optionSprite(), 0, 0);
      ctx.restore();
    }
  }

  class Enemy {
    constructor(type, opts = {}) {
      const t = ENEMY_TYPES[type];
      this.type = type;
      this.def = t;
      this.w = t.w; this.h = t.h;
      this.x = opts.x !== undefined ? opts.x : rand(this.w / 2, W - this.w / 2);
      this.y = opts.y !== undefined ? opts.y : -this.h / 2;
      this.hp = t.hp;
      this.maxHp = t.hp;
      this.speed = t.speed * (opts.speedMul !== undefined ? opts.speedMul : 1);
      this.scoreVal = t.score;
      this.phase = rand(0, Math.PI * 2);
      this.sway = t.sway * (opts.swayMul !== undefined ? opts.swayMul : 1); // 编队成员可调小摇摆保持队形
      this.vx = opts.vx || 0;   // 侧向速度（编队侧向突入；自爆机巡航用）
      this.locked = false;      // 自爆机：已锁定
      this.lockT = 0;           // 自爆机：锁定后的蓄力帧数
      this.dashVx = 0;          // 自爆机：冲刺水平速度
      this.diveVy = 0;          // 自爆机：冲刺垂直速度
      this.bursts = 0;          // 悬浮炮：已发射的环形弹幕轮数（用于逐轮旋转）
      this.flash = 0;           // 受击白闪计时
      this.nextFire = undefined; // 首次开火时间（惰性赋值以错开节奏）
    }

    update(dt, time) {
      this.flash = Math.max(0, this.flash - 0.08 * dt);

      // 自爆机已锁定：先闪烁蓄力示警（公平预警），蓄力满后朝锁定位置直线冲刺。
      // 冲刺向量在锁定瞬间捕获、不追踪——蓄力+冲刺期间移动即可躲开
      if (this.locked) {
        this.lockT += dt;
        if (this.lockT >= this.def.dive.windup) {
          this.x += this.dashVx * dt;
          this.y += this.diveVy * dt;
          if (Math.random() < 0.6) explode(this.x, this.y, '#ffb13b', 1); // 冲刺尾焰
        } else {
          // 蓄力期间继续减速侧滑逼近，制造压迫
          this.x += this.vx * 0.5 * dt;
          this.y += this.speed * DIFF.enemySpeedMul * dt;
        }
        return;
      }

      // 悬浮炮：入场 → 悬停环形弹幕 → 加速撤离（this.t 为帧累计，暂停安全）
      if (this.def.hover) {
        if (this.hoverY === undefined) {
          this.hoverY = rand(this.def.hover.yMin, this.def.hover.yMax);
          this.t = 0;
        }
        if (this.leaving) { this.y += 2.6 * DIFF.enemySpeedMul * dt; return; }
        if (this.y < this.hoverY) {
          this.y += this.speed * DIFF.enemySpeedMul * dt;
          if (this.y >= this.hoverY) { // 到位：短暂蓄力后首射，并飘字明示玩家
            this.y = this.hoverY;
            this.nextFire = time + 700;
            floatText(this.x, this.y - 34, '悬浮炮!', '#ff9a8a');
          }
          return;
        }
        this.t += dt;
        this.x = clamp(this.x + Math.sin(this.t * 0.03) * 0.5 * dt, this.w / 2, W - this.w / 2); // 缓慢横移
        if (this.t > this.def.hover.frames) { this.leaving = true; return; }
        if (time >= this.nextFire) {
          this.nextFire = time + this.def.fireInterval * DIFF.fireMul;
          this.fire();
        }
        return;
      }

      // 普通下落（含编队侧向漂移 vx；有侧向速度时不钳制，允许穿出屏幕）
      this.y += this.speed * DIFF.enemySpeedMul * dt;
      this.x += (Math.sin(this.phase + this.y * 0.03) * this.sway + this.vx) * dt;
      if (!this.vx) this.x = clamp(this.x, this.w / 2, W - this.w / 2);

      // 自爆锁定检测：横向逼近到范围内且未低于玩家，即锁定玩家当前位置
      if (this.def.dive && this.y < player.y + 40 &&
          Math.abs(player.x - this.x) < this.def.dive.range) {
        const dx = player.x - this.x, dy = player.y - this.y;
        const d = Math.hypot(dx, dy) || 1;
        this.dashVx = dx / d * this.def.dive.speed;
        this.diveVy = dy / d * this.def.dive.speed;
        this.locked = true;
        this.lockT = 0;
        return;
      }

      // 开火：仅在尚未越过玩家（位于玩家上方）时开火，避免越过后往回射击
      if (this.def.fireInterval && this.y < player.y) {
        const fi = this.def.fireInterval * DIFF.fireMul; // 波次越高开火越快
        if (this.nextFire === undefined) {
          this.nextFire = time + rand(fi * 0.5, fi * 1.3);
        }
        if (time >= this.nextFire) {
          this.nextFire = time + fi;
          this.fire();
        }
      }
    }

    // 悬浮炮环形弹幕 / 扇形弹幕机种（fan: n 发/张角）/ 其余单发瞄准
    fire() {
      const speed = CONFIG.enemyBullet.speed;
      const ox = this.x, oy = this.y + this.h / 2;
      const dx = player.x - ox, dy = player.y - oy;
      if (this.def.hover && this.def.hover.ring) {
        // 以玩家方向为基准的整圈弹幕，逐轮旋转错开，逼玩家走位拆解
        const ring = this.def.hover.ring;
        ringBurst(ox, oy, ring.n, Math.atan2(dy, dx) + this.bursts * ring.spin);
        this.bursts++;
        SFX.turret();
        return;
      }
      if (this.def.fan) {
        const { n, spread } = this.def.fan;
        const base = Math.atan2(dy, dx);
        for (let i = 0; i < n; i++) {
          const a = base - spread / 2 + spread * (i / (n - 1));
          enemyBullets.push(new EnemyBullet(ox, oy, Math.cos(a) * speed, Math.sin(a) * speed));
        }
      } else {
        const d = Math.hypot(dx, dy) || 1;
        enemyBullets.push(new EnemyBullet(ox, oy, dx / d * speed, dy / d * speed));
      }
    }

    draw(time) {
      const { x, y, w, h } = this;
      ctx.save();
      ctx.translate(x, y);
      // 自爆机机头始终朝向行进方向（侧向巡航 / 锁定冲刺），其余敌机保持机头朝下
      if (this.def.dive) {
        const dashing = this.locked && this.lockT >= this.def.dive.windup;
        const dxv = dashing ? this.dashVx : this.vx;
        const dyv = dashing ? this.diveVy : this.speed * DIFF.enemySpeedMul;
        if (dxv || dyv) ctx.rotate(Math.atan2(dxv, dyv)); // 机头默认朝 +y，旋到行进方向
      } else if (this.def.hover) {
        ctx.rotate((this.t || 0) * 0.012); // 悬浮炮：装甲环缓慢自转
      }
      const s = enemySprite(this.type);
      const hot = this.locked && Math.floor(time / 80) % 2 === 0; // 自爆锁定后白热闪烁示警
      // 喷焰（画在机身下层；自爆机锁定后喷焰拉长）
      const flick = Math.sin(time * 0.13 + this.phase) * 1.2;
      const len = (this.def.dive && this.locked ? 13 : 7) + flick;
      for (const [jx, jy, jw] of ENEMY_ART[this.type].jets) flame(jx, jy, len, jw, this.def.color, -1);
      if (hot) {
        blit(s, 0, 0, 0, 0.95, whiteOf(s));
      } else {
        blit(s, 0, 0);
        if (this.flash > 0) blit(s, 0, 0, 0, this.flash * 0.6, whiteOf(s)); // 受击白闪
      }

      // 悬浮炮：红色发光核心（提升辨识度）
      if (this.def.hover) {
        const pulse = 1 + Math.sin(time / 130) * 0.12;
        drawGlow('#ff5a4a', 0, 0, 17 * pulse, 0.75);
        const g = ctx.createRadialGradient(-1, -1.5, 0.5, 0, 0, 6.5 * pulse);
        g.addColorStop(0, '#fff0ec'); g.addColorStop(0.45, '#ff6a55'); g.addColorStop(1, '#a80f1e');
        dot(ctx, 0, 0, 6.5 * pulse, g);
      }

      // 悬浮炮充能警示：开火前 0.35 秒外圈红环向内收缩提示
      if (this.def.hover && !this.leaving && this.nextFire !== undefined && time > this.nextFire - 350) {
        const p = clamp((time - (this.nextFire - 350)) / 350, 0, 1);
        ctx.strokeStyle = '#ff5a4a';
        ctx.globalAlpha = 0.85 - p * 0.45;
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(0, 0, w * 0.55 + (1 - p) * 14, 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = 1;
      }
      ctx.restore();

      // 血条（仅多血敌机受伤时显示）
      if (this.maxHp > 1 && this.hp < this.maxHp) {
        const bw = w, bh = 3;
        const bx = x - bw / 2, by = y - h / 2 - 8;
        ctx.fillStyle = 'rgba(0,0,0,0.5)';
        ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
        ctx.fillStyle = this.hp / this.maxHp > 0.4 ? '#7CFC00' : '#ff5a4a';
        ctx.fillRect(bx, by, bw * (this.hp / this.maxHp), bh);
      }
    }
  }

  class EnemyBullet {
    constructor(x, y, vx, vy) {
      this.w = 8; this.h = 8;
      this.x = x; this.y = y;
      this.vx = vx; this.vy = vy;
      this.grazed = false; // 已被擦过（每颗弹只计一次擦弹）
    }
    update(dt) { this.x += this.vx * dt; this.y += this.vy * dt; }
    draw() {
      const s = ebSprite();
      ctx.drawImage(s.cv, this.x - s.w / 2, this.y - s.h / 2, s.w, s.h);
    }
  }

  class PowerUp {
    constructor(x, y, type = 'power') {
      this.w = 26; this.h = 26;
      this.x = x; this.y = y;
      this.type = type;
      this.def = POWERUP_TYPES[type];
      this.phase = rand(0, Math.PI * 2);
    }
    update(dt) {
      this.y += CONFIG.powerup.fallSpeed * dt;
      this.phase += 0.06 * dt;
    }
    draw(time) {
      const d = this.def, ph = time / 150 + this.phase;
      const pulse = 1 + Math.sin(ph) * 0.1;
      ctx.save();
      ctx.translate(this.x, this.y);
      drawGlow(d.glow, 0, 0, 22 * pulse, 0.65 + Math.sin(ph) * 0.15);
      ctx.scale(pulse, pulse);
      blit(powerupSprite(this.type), 0, 0);
      // 环绕光点（两颗对转）
      const a = time * 0.005 + this.phase;
      for (let i = 0; i < 2; i++) {
        const an = a + i * Math.PI;
        dot(ctx, Math.cos(an) * 15, Math.sin(an) * 8.5, 1.6, '#ffffff');
      }
      ctx.restore();
    }
  }

  // Boss：三种型号共用 入场/阶段划分/血条/掉落/暂停平移 框架，
  // 移动与攻击按 BOSS_TYPES 的 move/phases 分支实现
  class Boss {
    constructor(level, typeKey) {
      const def = BOSS_TYPES[typeKey];
      this.type = typeKey;
      this.def = def;
      this.level = level;
      this.w = def.w; this.h = def.h;
      this.x = W / 2;
      this.y = -this.h;       // 从画面上方入场
      this.targetY = 120;     // 入场后悬停的 y
      this.entered = false;
      this.maxHp = Math.round(CONFIG.boss.baseHp * def.hpMul + (level - 1) * CONFIG.boss.hpPerLevel);
      this.hp = this.maxHp;
      this.hpLag = this.maxHp; // 血条上的损伤拖尾（向 hp 缓慢追赶，纯显示）
      this.enterT = 0;         // 入场完成的帧号（警报横幅淡出用）
      this.phase = 1;
      this.nextFire = 0;
      this.t = 0;             // 帧累计：运动/呼吸/螺旋节奏（暂停安全）
      this.flash = 0;
      this.bursts = 0;        // 环堡：已发圈数（整圈旋转基准）
      this.spiralA = 0;       // 环堡：螺旋流当前发射角
      this.spiralTick = 0;    // 环堡：螺旋流帧计数
      this.state = 'pause';   // 掠袭者：pause 停顿 / charge 蓄力 / dash 冲刺
      this.stateT = 0;        // 掠袭者：当前状态帧数
      this.dir = Math.random() < 0.5 ? 1 : -1; // 掠袭者：冲刺方向
      this.pauseY = 120;      // 掠袭者：本次停顿的目标高度
      this.trail = [];        // 掠袭者：冲刺残影的轨迹点（纯位置，绘制用）
    }

    update(dt, time) {
      this.t += dt;
      this.flash = Math.max(0, this.flash - 0.08 * dt);

      // 掠袭者冲刺残影：记录最近的轨迹点（纯位置状态，暂停安全）
      if (this.type === 'ramer') {
        if (this.state === 'dash') { this.trail.push({ x: this.x, y: this.y }); if (this.trail.length > 7) this.trail.shift(); }
        else if (this.trail.length) this.trail.shift();
      }

      // 入场：下移到悬停位（各型通用）
      if (!this.entered) {
        this.y += 1.5 * dt;
        if (this.y >= this.targetY) {
          this.y = this.targetY;
          this.entered = true;
          this.enterT = this.t;
          this.nextFire = time + 600;
        }
        return; // 入场期间不开火
      }
      // 损伤拖尾向实际血量追赶（帧累计）
      if (this.hpLag > this.hp) this.hpLag = Math.max(this.hp, this.hpLag - this.maxHp * 0.0045 * dt);
      else this.hpLag = this.hp;

      // 按血量划分攻击阶段（各型通用）
      const r = this.hp / this.maxHp;
      this.phase = r > 0.66 ? 1 : r > 0.33 ? 2 : 3;
      const cfg = this.def.phases[this.phase - 1];

      // 战损冒烟：阶段 2 起从受损部位冒烟（纯视觉）
      if (this.phase >= 2 && Math.random() < 0.08 + this.phase * 0.06) {
        const h = BOSS_ART[this.type].hurt, p = h[(Math.random() * h.length) | 0];
        particles.push({ kind: 'smoke', x: this.x + p[0] + rand(-3, 3), y: this.y + p[1], vx: rand(-0.2, 0.2), vy: rand(-0.8, -0.3),
          life: 1, decay: rand(0.012, 0.02), size: rand(5, 9), color: '#6a6572' });
      }

      // 移动模式
      if (this.def.move === 'cruise') {
        // 左右巡航 + 轻微上下浮动
        const margin = W / 2 - this.w / 2 - 12;
        this.x = W / 2 + Math.sin(this.t * 0.02) * margin;
        this.y = this.targetY + Math.sin(this.t * 0.03) * 8;
      } else if (this.def.move === 'drift') {
        // 顶部缓慢漂移，血量越低漂得越快
        const spd = 0.012 + (1 - r) * 0.02;
        this.x = W / 2 + Math.sin(this.t * spd) * (W / 2 - this.w / 2 - 16);
        this.y = this.targetY + Math.sin(this.t * 0.025) * 10;
      } else {
        this.updateDash(dt, cfg);
      }

      // 螺旋流（环堡阶段 3）：独立于 nextFire 的帧节奏，每 every 帧一臂、角度持续递增；
      // arms>1 为多臂螺旋（各臂均分圆周），缝隙成倍收紧
      if (cfg.spiral) {
        this.spiralTick += dt;
        while (this.spiralTick >= cfg.spiral.every) {
          this.spiralTick -= cfg.spiral.every;
          this.spiralA += cfg.spiral.step;
          const arms = cfg.spiral.arms || 1;
          for (let k = 0; k < arms; k++) {
            const a = this.spiralA + Math.PI * 2 * k / arms;
            enemyBullets.push(new EnemyBullet(this.x, this.y + this.h / 2 - 6,
              Math.cos(a) * CONFIG.enemyBullet.speed,
              Math.sin(a) * CONFIG.enemyBullet.speed));
          }
        }
      }

      // 开火
      if (time >= this.nextFire) this.fire(time);
    }

    // 掠袭者冲刺状态机：停顿(开火) → 蓄力预警(闪烁) → 横向冲刺(沿途撒弹) → 对侧停顿
    updateDash(dt, cfg) {
      this.stateT += dt;
      if (this.state === 'pause') {
        this.y += (this.pauseY - this.y) * 0.06 * dt; // 缓慢逼近本次停顿高度
        if (this.stateT >= (this.phase === 3 ? 55 : 70)) { this.state = 'charge'; this.stateT = 0; }
      } else if (this.state === 'charge') {
        this.flash = Math.floor(this.stateT / 8) % 2 === 0 ? 1 : 0; // 蓄力预警闪烁
        if (this.stateT >= 30) { // 0.5s 预警后起冲
          this.state = 'dash';
          this.stateT = 0;
          SFX.dash();
        }
      } else { // dash
        this.x += this.dir * 7 * dt;
        // 沿途撒弹：身后留下慢速垂直下落弹，形成必须找缺口穿的横墙
        if (cfg.trail) {
          this.trailAcc = (this.trailAcc || 0) + dt;
          if (this.trailAcc >= 7) {
            this.trailAcc = 0;
            for (let k = 0; k < cfg.trail; k++) {
              enemyBullets.push(new EnemyBullet(
                this.x - this.dir * this.w * 0.4, this.y + k * 12 + rand(-4, 8),
                0, 1.8)); // 慢速下落
            }
          }
        }
        const edge = this.dir > 0 ? W - this.w / 2 - 8 : this.w / 2 + 8;
        if ((this.dir > 0 && this.x >= edge) || (this.dir < 0 && this.x <= edge)) {
          this.dir = -this.dir;
          this.state = 'pause';
          this.stateT = 0;
          this.nextFire = 0; // 到侧立即获得开火机会
          // 下次停顿高度：阶段越高压得越低（阶段 3 最低到 y≈260）
          this.pauseY = rand(this.phase === 3 ? 130 : 110, this.phase === 3 ? 260 : 200);
        }
      }
    }

    // 各型开火：参数取自 BOSS_TYPES.phases[phase-1]
    fire(time) {
      const cfg = this.def.phases[this.phase - 1];
      const speed = CONFIG.enemyBullet.speed;
      const ox = this.x, oy = this.y + this.h / 2 - 6;
      const base = Math.atan2(player.y - oy, player.x - ox);
      const shoot = (a) => enemyBullets.push(new EnemyBullet(ox, oy, Math.cos(a) * speed, Math.sin(a) * speed));

      if (this.type === 'flagship') {
        this.nextFire = time + cfg.interval;
        for (const off of cfg.shots) shoot(base + off);
        if (cfg.vert) { shoot(Math.PI / 2 - 0.25); shoot(Math.PI / 2 + 0.25); } // 双垂直弹
      } else if (this.type === 'ring') {
        this.nextFire = time + cfg.interval;
        ringBurst(ox, oy, cfg.ring.n, base + this.bursts * cfg.ring.spin);
        if (cfg.rings === 2) ringBurst(ox, oy, cfg.ring.n, base + (this.bursts + 0.5) * cfg.ring.spin); // 双圈相位差
        this.bursts++;
        SFX.turret(); // 环堡与悬浮炮同源，共用音效
      } else { // ramer：仅停顿时开火，冲刺/蓄力中跳过（回到停顿立即补射）
        if (this.state !== 'pause') return;
        this.nextFire = time + cfg.interval;
        for (const off of cfg.shots) shoot(base + off);
        if (cfg.column) { // 阶段 3：停顿时垂直弹幕柱
          for (let k = 0; k < cfg.column; k++) {
            enemyBullets.push(new EnemyBullet(ox + (k - (cfg.column - 1) / 2) * 26, oy, 0, speed));
          }
        }
      }
    }

    draw(time) {
      BOSS_ART[this.type].draw(this, time);
    }
  }

  // ================= EFFECTS =================
  // 飘字（拾取提示 / 得分弹字）
  function floatText(x, y, text, color) {
    floaters.push({ x, y, text, color, life: 1, vy: -0.6 });
  }

  // 爆炸：火点四散；中大型追加冲击波环 + 闪光，大型再追加旋转碎片与烟团
  function explode(x, y, color, count = 14) {
    for (let i = 0; i < count; i++) {
      const a = rand(0, Math.PI * 2);
      const sp = rand(1, 4);
      particles.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 1,
        decay: rand(0.02, 0.045),
        size: rand(1.5, 3.5),
        drag: 0.02, // 火点受阻尼减速：先冲后滞，比匀速飞散更有爆发感
        color
      });
    }
    if (count >= 10) {
      particles.push({ kind: 'ring', x, y, life: 1, decay: 0.05, size: 8 + count * 1.1, r0: 4, color: '#ffffff' });
      particles.push({ kind: 'flash', x, y, life: 1, decay: 0.09, size: 10 + count * 0.7, color });
    }
    if (count >= 20) {
      const n = 4 + ((count / 6) | 0);
      for (let i = 0; i < n; i++) {
        const a = rand(0, Math.PI * 2), sp = rand(1.5, 4.5);
        particles.push({ kind: 'shard', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, decay: rand(0.015, 0.03),
          size: rand(2, 4.5), rot: rand(0, 6.28), spin: rand(-0.3, 0.3), color: i % 3 ? color : '#3a3a44' });
      }
      for (let i = 0; i < n / 2; i++) {
        particles.push({ kind: 'smoke', x: x + rand(-6, 6), y: y + rand(-6, 6), vx: rand(-0.4, 0.4), vy: rand(-0.8, 0.2),
          life: 1, decay: rand(0.014, 0.026), size: rand(4, 7), color: '#6a6572' });
      }
    }
  }

  // 子弹命中的火花：一点闪光 + 向上溅开的短线（方向顺着弹道反弹）
  function impact(x, y) {
    particles.push({ kind: 'flash', x, y, life: 1, decay: 0.16, size: 9, color: '#ffd9a0' });
    for (let i = 0; i < 3; i++) {
      const a = rand(-Math.PI * 0.85, -Math.PI * 0.15), sp = rand(2, 5);
      particles.push({ kind: 'spark', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, decay: rand(0.08, 0.16),
        size: 1.4, drag: 0.06, color: i ? '#ffd9a0' : '#ffffff' });
    }
  }

  // Boss 死亡爆炸：多重冲击波（依次炸开）+ 大闪光 + 火花 / 机体碎片 / 烟团
  function bossBoom(x, y, w, h, base) {
    const R = Math.max(w, h);
    for (let i = 0; i < 3; i++) {
      particles.push({ kind: 'ring', x, y, life: 1, delay: i * 9, decay: 0.022, size: R * (0.75 + i * 0.3), r0: 10 + i * 30, color: i ? base : '#ffffff' });
    }
    particles.push({ kind: 'flash', x, y, life: 1, decay: 0.05, size: R * 0.6, color: '#ffd9a0' });
    for (let i = 0; i < 36; i++) {
      const a = rand(0, Math.PI * 2), sp = rand(2, 8);
      particles.push({ kind: 'spark', x: x + rand(-w / 3, w / 3), y: y + rand(-h / 3, h / 3), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 1, decay: rand(0.02, 0.05), size: rand(1.2, 2.2), drag: 0.03, color: i % 3 ? '#ffd24a' : '#ffffff' });
    }
    for (let i = 0; i < 18; i++) {
      const a = rand(0, Math.PI * 2), sp = rand(1.5, 6);
      particles.push({ kind: 'shard', x: x + rand(-w / 3, w / 3), y: y + rand(-h / 3, h / 3), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 1, decay: rand(0.012, 0.028), size: rand(2.5, 6), rot: rand(0, 6.28), spin: rand(-0.35, 0.35), color: i % 4 ? base : '#3a3a44' });
    }
    for (let i = 0; i < 16; i++) {
      particles.push({ kind: 'smoke', x: x + rand(-w / 2, w / 2), y: y + rand(-h / 2, h / 2), vx: rand(-0.5, 0.5), vy: rand(-0.9, 0.1),
        life: 1, delay: rand(0, 14), decay: rand(0.01, 0.02), size: rand(6, 12), color: '#6a6572' });
    }
  }

  // 粒子按类型绘制：火点 / 火花 / 冲击波 / 闪光 / 碎片 / 烟团
  function drawParticles() {
    for (const p of particles) {
      const a = Math.max(0, p.life);
      switch (p.kind) {
        case 'smoke': { // 烟团：渐大渐淡
          const r = p.size * (2 - p.life), cv = puffSprite(p.color);
          ctx.globalAlpha = a * 0.5;
          ctx.drawImage(cv.cv, p.x - r, p.y - r, r * 2, r * 2);
          break;
        }
        case 'ring': { // 冲击波：由 r0 扩散到 size，越扩越细越淡
          ctx.globalAlpha = a * 0.8;
          ctx.strokeStyle = p.color; ctx.lineWidth = 1.5 + p.life * 3;
          ctx.beginPath(); ctx.arc(p.x, p.y, p.r0 + (p.size - p.r0) * (1 - p.life), 0, Math.PI * 2); ctx.stroke();
          break;
        }
        case 'flash': // 闪光：柔光团快速淡出
          drawGlow(p.color, p.x, p.y, p.size * (1.5 - p.life * 0.5), a);
          break;
        case 'spark': // 火花：沿速度方向拖出的短线
          ctx.globalAlpha = a;
          ctx.strokeStyle = p.color; ctx.lineWidth = p.size; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * 2.5, p.y - p.vy * 2.5); ctx.stroke();
          break;
        case 'shard': // 碎片：自转的小三边形
          ctx.globalAlpha = a;
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
          ctx.beginPath(); ctx.moveTo(p.size, 0); ctx.lineTo(-p.size * 0.7, p.size * 0.55); ctx.lineTo(-p.size * 0.4, -p.size * 0.6); ctx.closePath();
          ctx.fillStyle = p.color; ctx.fill();
          ctx.lineWidth = 0.8; ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.stroke();
          ctx.restore();
          break;
        default: // 火点：随生命收缩
          ctx.globalAlpha = a;
          ctx.fillStyle = p.color;
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.4 + 0.6 * p.life), 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  // ================= UPDATE =================
  function update(dt, dms, time) {
    if (state === 'PAUSED') return; // 暂停时冻结一切更新
    // 背景始终滚动（含背景切换的交叉淡入）
    updateBackground(dt, time);

    // 粒子始终衰减（让最后一次爆炸也能播完）
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      if (p.delay > 0) { p.delay -= dt; continue; } // 延时粒子先等再播
      p.x += (p.vx || 0) * dt;
      p.y += (p.vy || 0) * dt;
      if (p.drag) { const k = Math.max(0, 1 - p.drag * dt); p.vx *= k; p.vy *= k; }
      if (p.spin) p.rot += p.spin * dt;
      p.life -= p.decay * dt;
      if (p.life <= 0) particles.splice(i, 1);
    }

    // 飘字始终上浮淡出
    for (let i = floaters.length - 1; i >= 0; i--) {
      const f = floaters[i];
      f.y += f.vy * dt;
      f.life -= 0.018 * dt;
      if (f.life <= 0) floaters.splice(i, 1);
    }

    // 全屏闪光衰减（炸弹引爆用）
    flashScreen = Math.max(0, flashScreen - 0.06 * dt);

    // 受击震屏 / 红闪衰减
    shake = Math.max(0, shake - 0.045 * dt);
    hurtFlash = Math.max(0, hurtFlash - 0.045 * dt);

    if (state !== 'PLAYING') return;

    player.update(dt, time);

    // 用时累计（仅 PLAYING 态执行 → 暂停不计时）；连击窗口到期即断
    runTime += dms;
    if (combo > 0 && time >= comboUntil) combo = 0;

    // 波次推进：存活足够时间进入下一波并提升难度
    waveTimer += dms;
    if (waveTimer >= CONFIG.wave.duration) {
      waveTimer -= CONFIG.wave.duration;
      wave++;
      recomputeDiff();
      floatText(W / 2, H / 2 - 60, '第 ' + wave + ' 波', '#7fb4ff');
    }

    // Boss 触发：达到分数门槛且当前无 Boss 时登场（型号按等级轮换）
    if (!boss && score >= nextBossScore) {
      boss = new Boss(bossLevel, BOSS_ORDER[(bossLevel - 1) % BOSS_ORDER.length]);
      floatText(W / 2, 120, 'BOSS 来袭 · ' + boss.def.name, '#ff6b6b');
      SFX.bossWarn();
      setTrack(boss.type); // 切入该型号专属战斗曲
      bgTheme(nextBgIndex()); // 趁 Boss 登场预生成下一套背景的图层，击败后切换零卡顿
    }
    // Boss 更新
    if (boss) boss.update(dt, time);

    // 普通敌机生成（Boss 在场时暂停，专注 1v1；编队队列同样冻结）
    if (!boss) {
      formationCd = Math.max(0, formationCd - dms);
      spawnAcc += dms;
      if (spawnAcc >= DIFF.spawnInterval) {
        spawnAcc -= DIFF.spawnInterval;
        if (wave >= CONFIG.formation.minWave && pendingSpawns.length === 0 &&
            formationCd <= 0 && Math.random() < CONFIG.formation.chance) {
          queueFormation(); // 本点改出编队，成员将按各自延迟陆续入场
          formationCd = CONFIG.formation.cooldown;
        } else {
          const type = pickEnemyType();
          if (type === 'diver') spawnDiver(); // 自爆机走侧翼突入路线
          else enemies.push(new Enemy(type));
        }
      }
      // 编队成员到点入场
      for (let i = pendingSpawns.length - 1; i >= 0; i--) {
        const s = pendingSpawns[i];
        s.delay -= dms;
        if (s.delay <= 0) {
          enemies.push(new Enemy(s.type, s));
          pendingSpawns.splice(i, 1);
        }
      }
    }

    // 玩家子弹
    for (let i = bullets.length - 1; i >= 0; i--) {
      const b = bullets[i];
      b.update(dt);
      if (b.y < -b.h || b.x < -b.w || b.x > W + b.w) bullets.splice(i, 1);
    }

    // 敌弹
    for (let i = enemyBullets.length - 1; i >= 0; i--) {
      const eb = enemyBullets[i];
      eb.update(dt);
      if (eb.y > H + 10 || eb.y < -10 || eb.x < -10 || eb.x > W + 10) enemyBullets.splice(i, 1);
    }

    // 敌机（侧向突入/俯冲漏过的会从左右穿出屏幕）
    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      e.update(dt, time);
      if (e.y - e.h / 2 > H || (e.vx && (e.x < -70 || e.x > W + 70))) enemies.splice(i, 1);
    }

    // 碰撞：玩家子弹 vs Boss（每发命中都扣血）
    if (boss) {
      for (let j = bullets.length - 1; j >= 0; j--) {
        const b = bullets[j];
        if (hit(b, boss)) {
          bullets.splice(j, 1);
          boss.hp--;
          if (boss.flash < 0.6) boss.flash = 1; // 受击白闪：上一闪衰减过半才再触发，持续火力下呈脉冲闪烁而非常白
          impact(b.x, b.y);
          if (boss.hp <= 0) { defeatBoss(); break; }
        }
      }
    }

    // 碰撞：玩家子弹 vs 敌机（伤害模型）
    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      for (let j = bullets.length - 1; j >= 0; j--) {
        const b = bullets[j];
        if (hit(b, e)) {
          bullets.splice(j, 1);
          e.hp--;
          if (e.flash < 0.6) e.flash = 1; // 同 Boss：脉冲式白闪
          if (e.hp <= 0) {
            enemies.splice(i, 1);
            explode(e.x, e.y, e.def.color, e.maxHp > 3 ? 24 : 14);
            killScore(e.scoreVal, time); // 连击结算（受倍率加成）
            SFX.explode();
            maybeDrop(e.x, e.y, e.maxHp > 3); // 击毁掉落（重型机概率更高）
          } else {
            impact(b.x, b.y); // 命中火花
          }
          break;
        }
      }
    }

    // 擦弹：敌弹进入擦弹圈（判定核之外、视觉机身一带）即记一次，每颗弹只记一次。
    // 护盾/无敌期照常计——故意贴弹飞是高风险高回报玩法；正中判定核的弹不重复计数
    for (const eb of enemyBullets) {
      if (eb.grazed || hit(eb, player)) continue;
      if (Math.hypot(eb.x - player.x, eb.y - player.y) < CONFIG.graze.radius) {
        eb.grazed = true;
        grazeCount++;
        addScore(CONFIG.graze.score);
        particles.push({ kind: 'flash', x: eb.x, y: eb.y, life: 1, decay: 0.2, size: 11, color: '#7fd0ff' }); // 擦弹火花
        if (time - grazeSfxAt > 90) { grazeSfxAt = time; SFX.graze(); }
        // 擦弹攒槽：攒满奖励炸弹（满库存转奖励分），贴弹风险与炸弹收益闭环
        grazeAcc++;
        if (grazeAcc >= CONFIG.graze.bombEvery) {
          grazeAcc = 0;
          if (player.bombs < CONFIG.skills.maxBombs) {
            player.bombs++;
            floatText(player.x, player.y - 34, '擦弹满槽 炸弹 +1', '#7fd0ff');
          } else {
            addScore(CONFIG.powerup.bonusScore);
            floatText(player.x, player.y - 34, '擦弹满槽 +' + CONFIG.powerup.bonusScore, '#ffe066');
          }
          SFX.powerup();
        }
      }
    }

    // 碰撞：敌弹 / 敌机 vs 玩家（无敌帧或护盾期间不受击）
    if (time > player.invincibleUntil && time > player.shieldUntil) {
      for (let i = enemyBullets.length - 1; i >= 0; i--) {
        if (hit(enemyBullets[i], player)) {
          enemyBullets.splice(i, 1);
          damagePlayer(time);
          break;
        }
      }
      if (state === 'PLAYING') {
        for (let i = enemies.length - 1; i >= 0; i--) {
          if (hit(enemies[i], player)) {
            const e = enemies[i];
            enemies.splice(i, 1);
            explode(e.x, e.y, e.def.color, 20);
            damagePlayer(time);
            break;
          }
        }
        // Boss 机体撞击同样伤害玩家
        if (boss && hit(boss, player)) damagePlayer(time);
      }
    }

    // 火力道具：下落 + 拾取
    for (let i = powerups.length - 1; i >= 0; i--) {
      const p = powerups[i];
      p.update(dt);
      if (p.y - p.h / 2 > H) { powerups.splice(i, 1); continue; }
      // 拾取用宽松圆形判定（不受玩家小判定核影响）
      if (Math.hypot(p.x - player.x, p.y - player.y) < 30) {
        powerups.splice(i, 1);
        const d = p.def;
        if (p.type === 'shield') {
          player.shieldUntil = time + CONFIG.skills.shieldDuration;
          floatText(p.x, p.y - 10, '护盾!', d.glow);
          SFX.shield();
        } else if (p.type === 'bomb') {
          if (player.bombs < CONFIG.skills.maxBombs) {
            player.bombs++;
            floatText(p.x, p.y - 10, '炸弹 +1', d.glow);
          } else {
            addScore(CONFIG.powerup.bonusScore); // 满库存时转为奖励分（与满级吃 P 一致）
            floatText(p.x, p.y - 10, '+' + CONFIG.powerup.bonusScore, '#ffe066');
          }
          SFX.powerup();
        } else { // power
          if (player.power < CONFIG.player.maxPower) {
            player.power++;
            floatText(p.x, p.y - 10, '火力 +1', '#ffd24a');
          } else if (player.options.length < CONFIG.option.maxCount) {
            // 满级吃 P 优先转化僚机（先左后右），僚机满员才给奖励分
            player.options.push(new Option(player.options.length === 0 ? -1 : 1));
            floatText(p.x, p.y - 10, '僚机 +1', '#7fd0ff');
          } else {
            addScore(CONFIG.powerup.bonusScore); // 满级满员时给予奖励分
            floatText(p.x, p.y - 10, '+' + CONFIG.powerup.bonusScore, '#ffe066');
          }
          SFX.powerup();
          player.powerDecayAt = time + CONFIG.player.powerDecayInterval; // 拾取刷新衰减计时
        }
        explode(p.x, p.y, d.glow, 14);
      }
    }
  }

  // ================= RENDER =================
  function render(time) {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0); // 逻辑坐标 480×720 → 设备像素
    // 背景（当前主题；切换期间与上一套交叉淡入）
    drawBackground(time);

    // 受击震屏：世界层整体随机偏移（背景与 HUD 不动，避免露出画布边缘）
    ctx.save();
    if (shake > 0) {
      const amp = shake * CONFIG.player.hurtShake;
      ctx.translate(rand(-1, 1) * amp, rand(-1, 1) * amp);
    }

    // 实体（菜单态不显示）
    if (state !== 'MENU') {
      for (const b of bullets) b.draw();
      for (const eb of enemyBullets) eb.draw();
      for (const pu of powerups) pu.draw(time);
      for (const e of enemies) e.draw(time);
      if (boss) boss.draw();
      player.draw(time);
    }

    // 粒子
    drawParticles();

    // 飘字
    for (const f of floaters) {
      ctx.globalAlpha = Math.max(0, f.life);
      ctx.font = 'bold 16px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      outlinedText(f.text, f.x, f.y, f.color);
    }
    ctx.globalAlpha = 1;

    // 炸弹全屏闪光（画大一点，震屏偏移时也能盖满全屏）
    if (flashScreen > 0) {
      const m = CONFIG.player.hurtShake + 2;
      ctx.fillStyle = 'rgba(255,255,255,' + (flashScreen * 0.5) + ')';
      ctx.fillRect(-m, -m, W + m * 2, H + m * 2);
    }
    ctx.restore(); // 结束震屏偏移

    // 受击红闪（整屏覆盖，不随震屏平移）
    if (hurtFlash > 0) {
      ctx.fillStyle = 'rgba(255,60,60,' + (hurtFlash * 0.3) + ')';
      ctx.fillRect(0, 0, W, H);
    }

    if (state !== 'MENU') drawHUD(time);
    if (state === 'PLAYING') drawBombButton();
    if (boss) { drawBossBar(); drawBossWarn(boss, time); }
    if (state === 'MENU') drawMenu(time);
    if (state === 'GAMEOVER') drawGameOver();
    if (state === 'PAUSED') drawPause();
  }

  // 带暗描边的文字（HUD / 飘字用：任何背景上都清晰）
  function outlinedText(text, x, y, color, lw = 3.5) {
    ctx.lineJoin = 'round'; ctx.lineWidth = lw; ctx.strokeStyle = 'rgba(4,8,20,0.85)';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color; ctx.fillText(text, x, y);
  }

  let HUD_BAND = null; // 顶部信息带的暗底
  function drawHUD(time) {
    // 顶部信息带：自上而下渐隐的暗底，保证文字在明亮背景（如都市）上也清晰
    if (!HUD_BAND) HUD_BAND = makeLayer(W, 96, (c) => {
      const g = c.createLinearGradient(0, 0, 0, 96);
      g.addColorStop(0, 'rgba(2,3,12,0.66)'); g.addColorStop(1, 'rgba(2,3,12,0)');
      c.fillStyle = g; c.fillRect(0, 0, W, 96);
    }, 1);
    ctx.drawImage(HUD_BAND.cv, 0, 0, W, 96);

    ctx.textBaseline = 'top';
    ctx.font = 'bold 20px sans-serif';
    ctx.textAlign = 'left';
    outlinedText('得分 ' + score, 14, 12, '#ffffff');

    // 波次（顶部居中）
    ctx.textAlign = 'center';
    ctx.font = 'bold 16px sans-serif';
    outlinedText('第 ' + wave + ' 波', W / 2, 15, '#9fd0ff');
    ctx.textAlign = 'left';

    // 火力等级
    ctx.font = 'bold 15px sans-serif';
    outlinedText('火力 ' + player.power + '/' + CONFIG.player.maxPower, 14, 38, '#ffd24a');

    // 火力衰减条：剩余时间越少越红，提示玩家赶紧拾取道具
    if (player.power > 1) {
      const remain = Math.max(0, (player.powerDecayAt - time) / CONFIG.player.powerDecayInterval);
      const bx = 14, by = 58, bw = 72, bh = 4;
      ctx.fillStyle = 'rgba(255,255,255,0.15)';
      ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = remain > 0.4 ? '#ffd24a' : '#ff5a4a';
      ctx.fillRect(bx, by, bw * remain, bh);
    }

    // 连击（右侧命数下方）：计数 + 剩余时间条，封顶变橙提示 MAX
    if (combo > 0) {
      const capped = combo >= CONFIG.combo.maxCount;
      ctx.textAlign = 'right';
      ctx.font = 'bold 15px sans-serif';
      outlinedText('连击 ×' + (capped ? CONFIG.combo.maxCount + ' MAX' : combo), W - 14, 40, capped ? '#ff8a5c' : '#cfe2ff');
      const remain = Math.max(0, (comboUntil - time) / CONFIG.combo.window);
      const bx = W - 14 - 72, by = 58, bw = 72, bh = 4;
      ctx.fillStyle = 'rgba(255,255,255,0.15)';
      ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = remain > 0.4 ? (capped ? '#ff8a5c' : '#cfe2ff') : '#ff5a4a';
      ctx.fillRect(bx + bw * (1 - remain), by, bw * remain, bh);
      ctx.textAlign = 'left';
    }

    // 命数：缩小版玩家机图标
    for (let i = 0; i < player.lives; i++) putSprite(playerSprite(), W - 16 - i * 22, 21, 0.42);

    // 静音指示
    if (!audioEnabled) {
      ctx.font = '12px sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      outlinedText('静音 (M)', 14, H - 12, '#8aa0c8', 3);
    }
  }

  // Boss 血条（仅 Boss 在场时绘制）：血量条 + 黄色损伤拖尾 + 阶段分界刻度
  function drawBossBar() {
    const bw = W - 60, bh = 12, bx = 30, by = 80;
    const r = Math.max(0, boss.hp / boss.maxHp), lag = Math.max(r, Math.min(1, boss.hpLag / boss.maxHp));
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(bx - 3, by - 3, bw + 6, bh + 6);
    ctx.fillStyle = '#ffcf5a';
    ctx.fillRect(bx, by, bw * lag, bh); // 损伤拖尾：黄色条慢慢追上实际血量，直观显示这一轮打掉了多少
    ctx.fillStyle = r > 0.5 ? '#e0524a' : r > 0.25 ? '#ff9a3b' : '#ff3b3b';
    ctx.fillRect(bx, by, bw * r, bh);
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(bx, by, bw * r, 3); // 顶部高光
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    for (let i = 1; i < 10; i++) ctx.fillRect(bx + bw * i / 10, by, 1, bh); // 十等分刻度
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    for (const k of [1 / 3, 2 / 3]) ctx.fillRect(bx + bw * k - 0.5, by, 2, bh); // 阶段分界（血量 66% / 33%）
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    outlinedText(boss.def.name + ' Lv.' + boss.level, bx, by - 3, '#ffffff', 3);
  }

  // Boss 登场警报横幅：入场期间显示，红色警戒斜纹滚动 + WARNING 闪烁；入场后很快淡出。
  // 进度取自 Boss 自身的帧计数（b.t），无需额外计时器 → 暂停安全
  function drawBossWarn(b, time) {
    const a = Math.min(1, b.t / 12) * (b.entered ? Math.max(0, 1 - (b.t - b.enterT) / 18) : 1);
    if (a <= 0) return;
    const y = H * 0.44, h = 78;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.fillStyle = 'rgba(24,0,8,0.6)';
    ctx.fillRect(0, y - h / 2, W, h);
    for (const yy of [y - h / 2 - 8, y + h / 2]) { // 上下两条滚动的警戒斜纹
      ctx.save();
      ctx.beginPath(); ctx.rect(0, yy, W, 8); ctx.clip();
      ctx.fillStyle = '#7a0e1e'; ctx.fillRect(0, yy, W, 8);
      ctx.fillStyle = '#ff4d4d';
      for (let x = -24 + (time * 0.08) % 24; x < W + 24; x += 24) {
        ctx.beginPath(); ctx.moveTo(x, yy + 8); ctx.lineTo(x + 10, yy); ctx.lineTo(x + 19, yy); ctx.lineTo(x + 9, yy + 8); ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    }
    const blink = 0.82 + 0.18 * Math.sin(time * 0.014);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = 'bold 38px sans-serif'; ctx.lineJoin = 'round'; ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.strokeText('WARNING', W / 2, y - 10);
    ctx.fillStyle = `rgba(255,80,80,${blink})`;
    ctx.fillText('WARNING', W / 2, y - 10);
    // 两侧的警示三角
    ctx.fillStyle = `rgba(255,80,80,${blink})`;
    for (const sgn of [1, -1]) {
      const tx = W / 2 + sgn * 150, ty = y - 10;
      ctx.beginPath(); ctx.moveTo(tx, ty - 17); ctx.lineTo(tx + 16, ty + 13); ctx.lineTo(tx - 16, ty + 13); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#2a0008'; ctx.fillRect(tx - 2.2, ty - 8, 4.4, 12); ctx.fillRect(tx - 2.2, ty + 6.5, 4.4, 4.4); // 感叹号
      ctx.fillStyle = `rgba(255,80,80,${blink})`;
    }
    ctx.font = 'bold 18px sans-serif';
    outlinedText(b.def.name + ' 来袭 · Lv.' + b.level, W / 2, y + 22, '#ffd9d9', 3.5);
    ctx.restore();
  }

  // 右下角炸弹按钮（显示库存，可点击释放）
  function drawBombButton() {
    const has = player && player.bombs > 0;
    if (has) drawGlow('#ff7a3b', BOMB_BTN.x, BOMB_BTN.y, BOMB_BTN.r + 16, 0.28); // 有库存：暖色辉光提示可用
    ctx.save();
    ctx.globalAlpha = has ? 0.92 : 0.3;
    const g = ctx.createRadialGradient(BOMB_BTN.x, BOMB_BTN.y - 10, 4, BOMB_BTN.x, BOMB_BTN.y, BOMB_BTN.r);
    g.addColorStop(0, 'rgba(90,50,34,0.75)'); g.addColorStop(1, 'rgba(40,18,12,0.75)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(BOMB_BTN.x, BOMB_BTN.y, BOMB_BTN.r, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = has ? '#ffb066' : '#553a30';
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.beginPath(); ctx.arc(BOMB_BTN.x, BOMB_BTN.y, BOMB_BTN.r - 4, Math.PI * 1.1, Math.PI * 1.7); ctx.stroke(); // 顶部弧形高光
    ctx.fillStyle = has ? '#ffe2cc' : '#7a5a4a';
    ctx.font = 'bold 18px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('B', BOMB_BTN.x, BOMB_BTN.y - 5);
    ctx.font = 'bold 12px sans-serif';
    ctx.fillText('×' + (player ? player.bombs : 0), BOMB_BTN.x, BOMB_BTN.y + 12);
    ctx.restore();

    // 擦弹攒槽进度：环绕炸弹按钮的青色圆弧（攒满的奖励就是炸弹，进度与奖励同处）
    if (grazeAcc > 0) {
      ctx.strokeStyle = '#7fd0ff';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(BOMB_BTN.x, BOMB_BTN.y, BOMB_BTN.r + 4,
        -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (grazeAcc / CONFIG.graze.bombEvery));
      ctx.stroke();
    }
  }

  function drawMenu(time) {
    ctx.fillStyle = 'rgba(2, 3, 10, 0.55)';
    ctx.fillRect(0, 0, W, H);
    // 主角机放大展示在标题上方，喷焰持续抖动
    const s = playerSprite();
    ctx.save();
    ctx.translate(W / 2, H / 2 - 182);
    ctx.scale(2.1, 2.1);
    flame(-2.6, 22, 12 + Math.sin(time * 0.11) * 1.6, 5.2, '#4aa3ff');
    flame(2.6, 22, 12 + Math.sin(time * 0.09 + 2) * 1.6, 5.2, '#4aa3ff');
    ctx.drawImage(s.cv, -s.w / 2, -s.h / 2, s.w, s.h);
    ctx.restore();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // 标题：渐变填充 + 深色描边
    const g = ctx.createLinearGradient(0, H / 2 - 96, 0, H / 2 - 44);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.5, '#9fd0ff'); g.addColorStop(1, '#4aa3ff');
    ctx.font = 'bold 52px sans-serif'; ctx.lineJoin = 'round'; ctx.lineWidth = 7; ctx.strokeStyle = 'rgba(4,10,30,0.9)';
    ctx.strokeText('飞机大战', W / 2, H / 2 - 70);
    ctx.fillStyle = g; ctx.fillText('飞机大战', W / 2, H / 2 - 70);
    ctx.font = '18px sans-serif';
    outlinedText('点击屏幕 / 按任意键开始', W / 2, H / 2 + 4, '#cfe2ff', 3);
    ctx.font = 'bold 17px sans-serif';
    if (highScore > 0) outlinedText('最高分 ' + highScore, W / 2, H / 2 + 32, '#ffe066', 3);
    ctx.font = '14px sans-serif';
    outlinedText('方向键 / WASD 移动，或用鼠标 / 触摸跟随', W / 2, H / 2 + 62, '#8aa0c8', 3);
    outlinedText('「P」火力 · 「S」护盾 · 「B」炸弹(左键/Space/X，触屏双指点按)', W / 2, H / 2 + 84, '#8aa0c8', 3);
    outlinedText('M 静音 · P/Esc 暂停', W / 2, H / 2 + 106, '#8aa0c8', 3);
  }

  function drawGameOver() {
    ctx.fillStyle = 'rgba(2, 3, 10, 0.62)';
    ctx.fillRect(0, 0, W, H);
    // 结算面板：暗底衬在文字后，任何背景上都清晰
    const px = 44, py = H / 2 - 118, pw = W - 88, ph = 262;
    ctx.fillStyle = 'rgba(6,9,24,0.8)'; ctx.fillRect(px, py, pw, ph);
    ctx.strokeStyle = 'rgba(120,160,230,0.4)'; ctx.lineWidth = 1.5; ctx.strokeRect(px, py, pw, ph);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ff6b6b';
    ctx.font = 'bold 46px sans-serif';
    ctx.fillText('游戏结束', W / 2, H / 2 - 64);
    ctx.fillStyle = '#ffe066';
    ctx.font = 'bold 26px sans-serif';
    ctx.fillText('得分 ' + score, W / 2, H / 2 - 10);
    // 本局统计：击破 / 最大连击 / 用时
    const t = Math.floor(runTime / 1000);
    const clock = Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0');
    ctx.fillStyle = '#8aa0c8';
    ctx.font = '14px sans-serif';
    ctx.fillText('击破 ' + killCount + ' · 最大连击 ×' + maxCombo + ' · 擦弹 ' + grazeCount + ' · 用时 ' + clock, W / 2, H / 2 + 22);
    ctx.fillStyle = '#cfe2ff';
    ctx.font = '17px sans-serif';
    ctx.fillText('最高分 ' + highScore, W / 2, H / 2 + 52);
    if (newRecord) {
      ctx.fillStyle = '#7CFC00';
      ctx.font = 'bold 18px sans-serif';
      ctx.fillText('★ 新纪录！★', W / 2, H / 2 + 80);
    }
    ctx.fillStyle = '#cfe2ff';
    ctx.font = '17px sans-serif';
    ctx.fillText('点击 / 按任意键重新开始', W / 2, H / 2 + 108);
  }

  function drawPause() {
    ctx.fillStyle = 'rgba(2, 3, 10, 0.55)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#7fb4ff';
    ctx.font = 'bold 48px sans-serif';
    ctx.fillText('暂停', W / 2, H / 2 - 18);
    ctx.fillStyle = '#cfe2ff';
    ctx.font = '17px sans-serif';
    ctx.fillText('按 P / Esc 继续', W / 2, H / 2 + 24);
  }

  // ================= LOOP =================
  function loop(t) {
    if (!lastTime) lastTime = t;
    let dms = t - lastTime;
    lastTime = t;
    if (dms > 50) dms = 50;          // 切后台回来时夹紧，避免大跳变
    const dt = dms / (1000 / 60);     // 归一化到 60fps 帧数

    update(dt, dms, t);
    render(t);

    requestAnimationFrame(loop);
  }

  // ================= INIT =================
  loadHighScore();
  reset(); // 让菜单态也有干净的实体引用（reset 内会 recomputeDiff）
  requestAnimationFrame(loop);
})();
