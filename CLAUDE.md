# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 项目概述

竖屏卷轴射击游戏（飞机大战），HTML5 Canvas + 原生 JavaScript 实现。无框架、无构建步骤、无 npm 依赖、无外部资源（图形全部用 Canvas 路径绘制，音效全部用 WebAudio 合成）。源文件：`index.html`（页面骨架 + canvas）、`style.css`（居中/响应式缩放/触摸）、`game.js`（单人版全部逻辑）、`two-player/`（双人版：fork 自 game.js 的独立副本，`index.html` + `game.js`，引用 `../style.css`）。

**双人版与单人版是平行 fork，不共享代码**：单人版的改动（新内容/调平衡）需手动同步到 `two-player/game.js`。双人版要点：P1 键盘 + P2 鼠标；`players[]` 数组 + `nearestPlayer()` 瞄准；分数/连击/擦弹攒槽共享（`killScore` 带 owner 计个人贡献）；生命各 3 条全灭才结束；道具谁碰到归谁；独立高分榜（`airplane_highscore_2p`）；刷怪密度乘 `CONFIG.duo.spawnMul` 补偿；不支持触屏。**2026-12 的画面升级（预渲染精灵、六套背景）只改了单人版，`two-player/game.js` 尚未同步、仍是旧版画面。**

注释、UI 文案、README、commit message 均使用简体中文，请保持一致。`README.en.md` 是 `README.md` 的英文版，修改 README 内容时同步更新。

## 常用命令

```bash
# 本地运行（也可直接双击 index.html）
python3 -m http.server 8000   # 浏览器访问 http://localhost:8000

# 语法检查（仓库唯一的验证手段，无测试/linter）
node --check game.js
```

改动手感、数值等请改 `game.js` 顶部的 `CONFIG` 对象，不要把魔法数字散落进逻辑代码。

## 架构（game.js，单一 IIFE，按注释分区）

`CONFIG` → `FIRE_PATTERNS`/`ENEMY_TYPES`/`POWERUP_TYPES`/`FORMATIONS`（数据表）→ `SETUP` → `GFX`（绘图工具与预渲染素材）→ `BACKGROUND`（背景主题）→ `AUDIO` → `INPUT` → `STATE` → `ENTITY` → `UPDATE` → `RENDER` → `LOOP`。新增代码放进对应分区；新增敌机/道具/弹幕优先在数据表加条目再接分支处理。

需要跨分区理解的关键机制：

- **逻辑分辨率固定 480×720**，CSS 负责缩放适配。所有指针坐标必须经 `toCanvasPos()` 从屏幕坐标换算成画布坐标。
- **绘制**：画布按实际显示精度放大绘制（`DPR` = 设备像素比 × 画布的 CSS 放大倍率，clamp 到 1..`CONFIG.gfx.maxPixelRatio`；窗口 resize 时重算并作废全部精灵 / 图层缓存），`render()` 开头 `setTransform`；逻辑坐标不变，指针换算走 CSS 尺寸不受影响。机体 / 道具 / 弹幕经 `spr()` 预渲染成离屏精灵（`SPRITES` 缓存，敌机造型表 `ENEMY_ART`、Boss 造型表 `BOSS_ART`），每帧只 `drawImage`；动态部件（喷焰 `flame()`、柔光 `drawGlow()`、核心、炮塔光、舷灯）逐帧叠加。**帧内不要用 `shadowBlur`**（开销大，用按颜色缓存的柔光代替）。受击白闪画精灵的白剪影（`whiteOf()`），且"上一闪衰减过半才再触发"——持续火力下是脉冲闪烁而非常白。
- **背景**：`BACKGROUNDS` 共 6 套主题，每套实现 `build`（预渲染图层与精灵）/ `update` / `draw` 三个函数。图层惰性构建（`bgTheme(i)`），切走后 `dropTheme()` 释放显存（同时清掉该主题的精灵）；`bgScroll` 帧累计驱动循环卷动。**每击败一个 Boss 调 `switchBackground()` 交叉淡入到下一套**（`bgFade` 帧累计 → 暂停安全），Boss 登场时趁警报横幅期间预生成下一套；`reset()` 回到第一套。新增主题 = 在表里加一项并实现三个函数；所有背景须保持低亮度低饱和，弹幕可读性优先。
- **三套时间参数贯穿 update(dt, dms, time)**：`dt` 为归一化到 60fps 的帧数（速度乘它），`dms` 为真实毫秒（计时器累加用），`time` 为 rAF 绝对时间戳。实体普遍用"绝对时间戳到期"型计时器（`invincibleUntil`、`shieldUntil`、`powerDecayAt`、`nextFire`、`comboUntil`）——**新增此类计时器必须同时加进 `togglePause()` 恢复时的整体平移逻辑**，否则暂停期间计时照走（此前已因此修过 bug）。
- **碰撞**：`hit()` 为中心点 + 宽高的 AABB，实体若有更小的 `hitW`/`hitH`（玩家判定核）则优先使用；道具拾取不走 `hit()`，用 30px 宽松圆形判定。
- **难度曲线**：`wave` 每 18 秒 +1，`recomputeDiff()` 重算刷怪间隔/敌机速度/开火倍率，`pickEnemyType()` 按波次加权选敌机类型。
- **Boss**：分数达门槛登场（`nextBossScore`，间隔等差递增 `gapScore+(n-1)*gapStep`），在场时暂停普通刷怪与编队队列；三种型号按 bossLevel 轮换（`BOSS_ORDER`/`BOSS_TYPES`：旗舰=定向扇 / 环堡=整圈+螺旋 / 掠袭者=冲刺+沿途撒弹），阶段参数在 `def.phases`，攻击阶段由血量百分比驱动；BGM 经 `setTrack()` 在卡农/Boss 战曲间切换（击败、重开都要切回）。
- **输入设计原则：走位与放炸弹解耦**——键盘移动 + Space/X 炸弹；鼠标移动即走位、左键任意位置 = 炸弹；触屏第一指 = 移动指（`input.touchId` 认领）、第二指落下 = 炸弹，另有右下角炸弹按钮。指针仅在"近期活跃"（1500ms 内移动过）时才接管走位，避免静止指针吸走飞机。改动输入时不得破坏这一对等与解耦。
- **音频**：全部 WebAudio 合成（`SFX` 音效 + lookahead 调度的 BGM 循环：卡农 + 每个 Boss 型号一首专属曲，登场时 `setTrack(boss.type)`，型号名即曲目键）。受浏览器自动播放策略限制，需在用户手势中 `resumeAudio()` 解锁。
- **持久化**：最高分存 localStorage（key `airplane_highscore`），不可用时静默降级。
