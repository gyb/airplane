/*
 * 画风包 —— 简约（styles/classic.js）
 * 2026-09 之前最初版（提交 9213469）的画法：纯色多边形 + 圆点。顶点、比例、配色照旧，只加一圈细描边（C_INK）和少量明暗；
 * 敌机没有喷焰（最初版就没有），故 jets 为空。
 *
 * 画风包只用 GFX / BG 的对外接口，不读游戏状态；须在 gfx.js、backgrounds.js 之后、game.js 之前加载。
 * 包里的各项都是可选的（清单见 gfx.js 的"画风"一节），这里给出的有：
 *   player / option / bolt / eb / powerup / enemy  各精灵 · ENEMY_ART / BOSS_ART 造型表 · flame / bossCore 画法
 *   particle      粒子画法：烟团 / 火花 / 碎片 / 光尘一律画成最初版那种圆点（冲击波与闪光本来就是简单图形，仍走 game.js 的画法）
 *   grazeSparks   false：擦弹只出火点，不出火花；grazeRing 不给：不闪擦弹圈
 *   背景（经 BG.addStyle）：一道夜空渐变 + 130 颗三层视差的星星，全程不换景
 *
 * 星星用固定种子的伪随机数摆放，不消耗 Math.random。
 */
(() => {
  'use strict';
  const { spr, poly, line, dot, tint, blit, whiteOf, drawGlow, clamp } = GFX;
  // 由 game.js 启动时经 GFX.init(deps) 注入（画风包比它先加载，所以不能在加载时取）
  let ctx, W, H, CONFIG, ENEMY_TYPES, POWERUP_TYPES;
  function init(deps) { ({ ctx, W, H, CONFIG, ENEMY_TYPES, POWERUP_TYPES } = deps); }

  // ---- 各精灵：最初版的画法 ----
  function player(skin) {
    return spr('c.player:' + skin.key, CONFIG.player.width, CONFIG.player.height, 10, (c) => classicPlayer(c, skin));
  }
  const option = () => spr('c.option', 14, 14, 4, classicOption);
  function bolt(w, h, hex) { // 纯色圆角条 + 一道白芯
    return spr('c.bolt' + w + 'x' + h + hex, w, h, 10, (c) => {
      if (c.roundRect) c.roundRect(-w / 2, -h / 2, w, h, w / 2); else c.rect(-w / 2, -h / 2, w, h);
      c.fillStyle = hex; c.fill();
      c.fillStyle = 'rgba(255,255,255,0.75)'; c.fillRect(-w * 0.16, -h / 2 + 1, w * 0.32, h * 0.6);
    });
  }
  // 敌弹：最初版那颗粉弹——半透明底盘 + 实心弹心（外加一点白）
  const eb = () => spr('c.ebullet', 16, 16, 6, (c) => {
    const halo = c.createRadialGradient(0, 0, 3, 0, 0, 11);
    halo.addColorStop(0, 'rgba(255,91,110,0.5)'); halo.addColorStop(1, 'rgba(255,91,110,0)');
    dot(c, 0, 0, 11, halo);
    dot(c, 0, 0, 6, 'rgba(255,91,110,0.4)');
    dot(c, 0, 0, 3.6, '#ff5b6e');
    dot(c, -1, -1, 1.1, 'rgba(255,255,255,0.85)');
  });
  function powerup(type) { // 最初版的实心圆盘 + 字母
    const d = POWERUP_TYPES[type];
    return spr('c.powerup:' + type, 26, 26, 4, (c) => {
      dot(c, 0, 0, 13, d.color);
      c.beginPath(); c.arc(0, 0, 13, 0, Math.PI * 2); c.lineWidth = 1; c.strokeStyle = C_INK; c.stroke();
      dot(c, 0, 0, 13 * 0.62, d.inner);
      c.font = 'bold 16px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillStyle = d.ink; c.fillText(d.label, 0, 1);
    });
  }
  const enemy = (type) => { const d = ENEMY_TYPES[type]; return spr('c.enemy:' + type, d.w, d.h, 14, (c) => ENEMY_ART[type].paint(c, d)); };

  // ---- 喷焰：外橙内米白的两色小水滴（最初版的尾焰就是两个暖色小点），不带柔光 ----
  function flame(x, y, len, wid, hex, dir = 1, alpha = 1) {
    ctx.save();
    ctx.translate(x, y); ctx.scale(1, dir); ctx.globalAlpha *= alpha;
    const tear = (w, l, col) => {
      ctx.beginPath(); ctx.moveTo(-w / 2, 0);
      ctx.quadraticCurveTo(-w * 0.45, l * 0.6, 0, l);
      ctx.quadraticCurveTo(w * 0.45, l * 0.6, w / 2, 0);
      ctx.closePath(); ctx.fillStyle = col; ctx.fill();
    };
    tear(wid * 0.85, len, '#ffb347');
    tear(wid * 0.4, len * 0.55, '#fff3c4');
    ctx.restore();
  }
  // Boss 核心弱点：最初版的实心圆 + 白心，柔光收小
  function bossCore(x, y, r, phase, t) {
    const pulse = 1 + Math.sin(t * 0.12) * 0.15;
    const core = phase === 3 ? '#ff3b3b' : phase === 2 ? '#ff7a3b' : '#ffb13b';
    drawGlow(core, x, y, r * 2.2 * pulse, 0.6);
    dot(ctx, x, y, r * pulse, core);
    dot(ctx, x, y, r * pulse * 0.38, '#fff7e6');
  }
  // 粒子：一律画成最初版那种实心圆点（随生命收缩）。冲击波与闪光本来就是简单图形，返回 false → 仍按 game.js 的画法
  function particle(p, a) {
    if (p.kind === 'ring' || p.kind === 'flash') return false;
    ctx.globalAlpha = a;
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (0.4 + 0.6 * p.life), 0, Math.PI * 2); ctx.fill();
    return true;
  }

  const C_INK = 'rgba(8,14,40,0.6)';
  function cShape(c, p, fill) { // 纯色多边形 + 细描边
    poly(c, p); c.fillStyle = fill; c.fill();
    c.lineJoin = 'round'; c.lineWidth = 1; c.strokeStyle = C_INK; c.stroke();
  }
  // 玩家机：机翼 + 机身三角 + 尾翼 + 圆点座舱；机翼 / 机身 / 座舱取涂装的对应颜色（双人版 P2 即银白机）
  function classicPlayer(c, skin) {
    const w = CONFIG.player.width, h = CONFIG.player.height;
    cShape(c, [-w * 0.5, h * 0.18, 0, -h * 0.05, w * 0.5, h * 0.18, w * 0.22, h * 0.3, -w * 0.22, h * 0.3], skin.wing);           // 机翼
    line(c, -w * 0.47, h * 0.17, 0, -h * 0.04, 'rgba(255,255,255,0.32)', 1.2);                                                    // 前缘亮线
    line(c, 0, -h * 0.04, w * 0.47, h * 0.17, 'rgba(255,255,255,0.32)', 1.2);
    cShape(c, [-w * 0.18, h * 0.42, 0, h * 0.26, w * 0.18, h * 0.42, w * 0.08, h * 0.5, -w * 0.08, h * 0.5], skin.wing);           // 尾翼
    poly(c, [0, -h * 0.5, w * 0.14, h * 0.3, -w * 0.14, h * 0.3]);                                                                // 机身：上浅下深
    const g = c.createLinearGradient(0, -h * 0.5, 0, h * 0.3);
    g.addColorStop(0, tint(skin.body, 0.28)); g.addColorStop(1, tint(skin.body, -0.08));
    c.fillStyle = g; c.fill(); c.lineJoin = 'round'; c.lineWidth = 1; c.strokeStyle = C_INK; c.stroke();
    dot(c, 0, -h * 0.08, w * 0.09, skin.glass[0]);                                                                                // 座舱
    dot(c, -w * 0.07, h * 0.33, 2.2, '#ffcf6b'); dot(c, w * 0.07, h * 0.33, 2.2, '#ffcf6b');                                      // 引擎喷口
  }
  function classicOption(c) { // 僚机：蓝圆 + 浅色圆心
    dot(c, 0, 0, 7, '#4aa3ff');
    c.beginPath(); c.arc(0, 0, 7, 0, Math.PI * 2); c.lineWidth = 1; c.strokeStyle = C_INK; c.stroke();
    dot(c, 0, 0, 3.15, '#d6ecff');
  }
  // 敌机：后掠翼（color2）+ 机身三角（color）+ 圆点座舱，尺寸与配色取自 ENEMY_TYPES（悬浮炮的座舱即红色核心）
  function classicEnemy(c, d) {
    const w = d.w, h = d.h;
    cShape(c, [-w * 0.5, -h * 0.18, 0, h * 0.05, w * 0.5, -h * 0.18, w * 0.22, -h * 0.3, -w * 0.22, -h * 0.3], d.color2);
    cShape(c, [0, h * 0.5, w * 0.14, -h * 0.3, -w * 0.14, -h * 0.3], d.color);
    poly(c, [0, h * 0.5, w * 0.14, -h * 0.3, 0, -h * 0.3]); c.fillStyle = 'rgba(0,0,0,0.14)'; c.fill(); // 右半边压暗一点
    dot(c, 0, h * 0.1, w * 0.09, d.cockpit);
    dot(c, -w * 0.07, -h * 0.3, 1.6, '#ffcf6b'); dot(c, w * 0.07, -h * 0.3, 1.6, '#ffcf6b');
  }
  const classicEnemyEntry = { jets: [], paint: classicEnemy };
  const ENEMY_ART = { scout: classicEnemyEntry, fighter: classicEnemyEntry, heavy: classicEnemyEntry, diver: classicEnemyEntry, turret: classicEnemyEntry };

  // Boss：与精致画风的造型表同一套接口（boom 爆炸色 / hurt 战损冒烟点 / draw(b, time)），画法照最初版——
  // 旗舰 = 两侧翼 + 六边形主体 + 两根前部炮管；环堡 = 外环装甲带 + 8 个公转炮舱 + 内环；掠袭者 = 宽三角掠翼 + 机身脊线
  const BOSS_ART = {
    flagship: { boom: '#6b2a3a', hurt: [[-44, -10], [42, -30], [-14, 22], [58, -36]], draw(b, time) {
      const w = b.w, h = b.h;
      const s = spr('c.flagship', w, h, 14, (c) => {
        for (const sgn of [1, -1]) cShape(c, [sgn * w * 0.5, -h * 0.05, sgn * w * 0.32, h * 0.28, sgn * w * 0.2, h * 0.18], '#4a1d28');   // 侧翼
        poly(c, [0, -h * 0.5, w * 0.42, -h * 0.18, w * 0.36, h * 0.34, 0, h * 0.5, -w * 0.36, h * 0.34, -w * 0.42, -h * 0.18]);         // 主体（六边形）
        const g = c.createLinearGradient(0, -h * 0.5, 0, h * 0.5);
        g.addColorStop(0, '#7a3042'); g.addColorStop(1, '#5a222f');
        c.fillStyle = g; c.fill(); c.lineJoin = 'round'; c.lineWidth = 1; c.strokeStyle = C_INK; c.stroke();
        c.strokeStyle = 'rgba(0,0,0,0.22)'; c.lineWidth = 1;                                                                          // 舱面分割线
        c.beginPath(); c.moveTo(-w * 0.39, h * 0.08); c.lineTo(w * 0.39, h * 0.08);
        c.moveTo(-w * 0.2, -h * 0.36); c.lineTo(-w * 0.2, h * 0.42); c.moveTo(w * 0.2, -h * 0.36); c.lineTo(w * 0.2, h * 0.42); c.stroke();
        for (const sgn of [1, -1]) {                                                                                                  // 前部炮管
          const gx = sgn * w * 0.24 - (sgn > 0 ? 9 : 0);
          c.fillStyle = '#3a3a44'; c.fillRect(gx, h * 0.18, 9, 20);
          c.strokeStyle = C_INK; c.lineWidth = 1; c.strokeRect(gx, h * 0.18, 9, 20);
        }
      });
      ctx.save(); ctx.translate(b.x, b.y);
      blit(s, 0, 0);
      bossCore(0, 0, 13, b.phase, b.t);
      // 炮口闪光：nextFire 在开火瞬间被置为 time+interval，可反推上次开火时刻，其后 140ms 内衰减
      const since = time - (b.nextFire - b.def.phases[b.phase - 1].interval);
      if (b.entered && since >= 0 && since < 140) {
        const a = 1 - since / 140;
        for (const sgn of [1, -1]) dot(ctx, sgn * (w * 0.24 - 4.5), h * 0.18 + 21, 3 + 4 * a, a > 0.5 ? '#ffffff' : '#ffe9a0');
      }
      dot(ctx, Math.floor(time / 300) % 2 === 0 ? -w * 0.47 : w * 0.47, -h * 0.05, 2.4, '#ff5b6e'); // 翼尖交替闪的警示灯
      if (b.phase >= 2) { // 战损起火
        for (const [fx, fy] of this.hurt) drawGlow('#ff6a2a', fx, fy, 8 + Math.sin(time * 0.2 + fx) * 3 + (b.phase === 3 ? 5 : 0), 0.5);
      }
      if (b.flash > 0) blit(s, 0, 0, 0, b.flash * 0.32, whiteOf(s)); // 受击白闪
      ctx.restore();
    } },
    ring: { boom: '#4a5570', hurt: [[30, -22], [-34, 16], [-8, -40]], draw(b, time) {
      ctx.save(); ctx.translate(b.x, b.y);
      const R = b.w * 0.42, spin = b.t * 0.02;
      const band = (col, lw) => { ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.stroke(); };
      const pods = (col) => { // 8 个随 t 公转的炮舱
        ctx.fillStyle = col;
        for (let i = 0; i < 8; i++) {
          const a = spin + Math.PI * 2 * i / 8;
          ctx.save(); ctx.translate(Math.cos(a) * R, Math.sin(a) * R); ctx.rotate(a);
          ctx.fillRect(-7, -5, 14, 10);
          if (col !== '#ffffff') { ctx.lineWidth = 1; ctx.strokeStyle = C_INK; ctx.strokeRect(-7, -5, 14, 10); }
          ctx.restore();
        }
      };
      band(C_INK, 13); band('#4a5570', 10); // 外环装甲带（描边垫在内外各 1.5）
      // 炮位红光：临近开火 0.4s 内充能变亮（可视预警；位置随外环旋转）
      const charge = b.entered ? clamp(1 - (b.nextFire - time) / 400, 0, 1) : 0;
      for (let i = 0; i < 8; i++) {
        const a = spin + Math.PI * 2 * i / 8;
        drawGlow('#ff5a4a', Math.cos(a) * R, Math.sin(a) * R, 6 + charge * 10, 0.3 + charge * 0.6);
      }
      pods('#8a97b8');
      dot(ctx, 0, 0, b.w * 0.26 + 1.5, C_INK); dot(ctx, 0, 0, b.w * 0.26, '#3a4258'); // 内环
      bossCore(0, 0, 16, b.phase, b.t);
      if (b.flash > 0) { // 受击白闪：整圈刷白
        ctx.globalAlpha = b.flash * 0.32;
        band('#ffffff', 10); pods('#ffffff'); dot(ctx, 0, 0, b.w * 0.26, '#ffffff');
        ctx.globalAlpha = 1;
      }
      ctx.restore();
    } },
    ramer: { boom: '#4a1d5a', hurt: [[-40, -22], [38, -24]], draw(b, time) {
      const w = b.w, h = b.h;
      const s = spr('c.ramer', w, h, 18, (c) => {
        cShape(c, [0, h * 0.5, w * 0.5, -h * 0.2, w * 0.18, -h * 0.38, -w * 0.18, -h * 0.38, -w * 0.5, -h * 0.2], '#4a1d5a'); // 宽三角掠翼
        cShape(c, [0, h * 0.5, w * 0.13, -h * 0.32, -w * 0.13, -h * 0.32], '#a355d8');                                              // 机身脊线
        dot(c, 0, h * 0.1, w * 0.05, '#ffd0ff');                                                                                   // 座舱感光点
      });
      // 冲刺残影：沿最近的轨迹位置画半透明白影（纯位置记录，表现速度感）
      for (let i = 0; i < b.trail.length; i++) blit(s, b.trail[i].x, b.trail[i].y, 0, 0.2 * (i + 1) / b.trail.length, whiteOf(s));
      ctx.save(); ctx.translate(b.x, b.y);
      const dashing = b.state === 'dash', charging = b.state === 'charge';
      const len = (dashing ? 16 : 9) * (1 + Math.sin(time * 0.14) * 0.12); // 双引擎喷焰（冲刺时拉长）
      for (const x of [-w * 0.12, w * 0.12 - 6]) {
        ctx.fillStyle = '#ff8a5c'; ctx.fillRect(x, -h * 0.38 - len, 6, len);
        ctx.fillStyle = '#ffd9a0'; ctx.fillRect(x + 1.6, -h * 0.38 - len * 0.6, 2.8, len * 0.6);
      }
      blit(s, 0, 0);
      drawGlow('#ff5cf0', 0, 16, 11, 0.8); // 感应器眼
      dot(ctx, 0, 16, 2.2, '#ffffff');
      bossCore(0, 0, 13, b.phase, b.t);
      drawGlow('#e06bff', Math.floor(time / 260) % 2 === 0 ? -73 : 73, -21, 8, 0.9); // 翼尖灯交替闪
      if (b.phase >= 2) { // 战损起火
        for (const [fx, fy] of this.hurt) drawGlow('#ff6a2a', fx, fy, 7 + Math.sin(time * 0.2 + fx) * 3 + (b.phase === 3 ? 4 : 0), 0.5);
      }
      if (b.flash > 0) blit(s, 0, 0, 0, b.flash * (charging ? 0.85 : 0.32), whiteOf(s)); // 蓄力预警强闪 / 受击白闪
      ctx.restore();
    } }
  };

  // ---- 背景：一道夜空渐变 + 130 颗三层视差的星星（速度、大小、亮度同最初版），全程不换景 ----
  let STARS = null; // 星星的位置跨局延续；少数星星会闪（纯表现，按时间戳算，暂停安全）
  function stars() {
    if (STARS) return STARS;
    let seed = 20260926; // 最初版最后一个提交（9213469）的日期当种子
    const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    STARS = Array.from({ length: 130 }, () => {
      const layer = (rnd() * 3) | 0;
      return { x: rnd() * W, y: rnd() * H, v: 0.3 + layer * 0.7, r: (1 + layer * 0.7) / 2, a: 0.25 + layer * 0.25, tw: rnd() < 0.18 ? 2 + rnd() * 4 : 0, ph: rnd() * Math.PI * 2 };
    });
    return STARS;
  }
  BG.addStyle('classic', {
    cycle: false, vignette: false,
    themes: [{ name: '星空',
      build(t) { t.sky = ctx.createLinearGradient(0, 0, 0, H); t.sky.addColorStop(0, '#0a0e27'); t.sky.addColorStop(1, '#02030a'); },
      update(t, dt) { for (const s of stars()) { s.y += s.v * dt; if (s.y > H) s.y -= H; } },
      draw(t, time) {
        ctx.fillStyle = t.sky; ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = '#ffffff';
        for (const s of stars()) {
          ctx.globalAlpha = s.tw ? s.a * (0.55 + 0.45 * Math.sin(time * 0.001 * s.tw + s.ph)) : s.a;
          ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill();
        }
        ctx.globalAlpha = 1;
      } }]
  });

  GFX.addStyle({
    id: 'classic', name: '简约', tag: '简约',
    init, player, option, bolt, eb, powerup, enemy, ENEMY_ART, BOSS_ART,
    flame, bossCore, particle, grazeSparks: false
  });
})();
