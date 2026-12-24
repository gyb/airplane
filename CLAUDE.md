# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 项目概述

竖屏卷轴射击游戏（飞机大战），HTML5 Canvas + 原生 JavaScript 实现。无框架、无构建步骤、无 npm 依赖、无外部资源（图形全部用 Canvas 路径绘制，音效全部用 WebAudio 合成）。单人版源文件：`index.html`（页面骨架 + canvas，按序加载脚本）、`style.css`（居中/响应式缩放/触摸）、`gfx.js`（绘图工具 + 预渲染精灵 + 机体/弹幕/道具造型）、`backgrounds.js`（六套背景主题 + 切换管理）、`styles/`（画风包：`classic.js` 简约等，每种画风一个文件）、`game.js`（游戏逻辑、实体及其 `draw()`、HUD）。`two-player/`（双人版：`index.html` + `game.js`——逻辑是单人版的独立副本，绘图直接引用上级目录的 `gfx.js` / `backgrounds.js` / `styles/`、与单人版共用同一份文件；样式引用 `../style.css`）。

**双人版的逻辑代码是单人版的平行 fork，不共享**：单人版逻辑的改动（新内容/调平衡）需手动同步到 `two-player/game.js`。**绘图则两版共用 `gfx.js` / `backgrounds.js`**：改造型、背景、绘图工具对两版同时生效，不需要同步（所以这两个文件不得依赖任何一版的游戏状态）。双人版要点：P1 键盘（蓝机）+ P2 鼠标（银白机）；`players[]` 数组 + `nearestPlayer()` 瞄准；分数/连击/擦弹攒槽共享（`killScore` 带 owner 计个人贡献）；生命各 3 条全灭才结束；道具谁碰到归谁；独立高分榜（`airplane_highscore_2p`）；刷怪密度乘 `CONFIG.duo.spawnMul` 补偿；不支持触屏。画面已于 2026-12-19 与单人版同步。**同步逻辑代码时**：以 fork 点为基线做三方合并（`git merge-file`）并逐块核对冲突，再比对新旧双人版在脚本化场景下的逻辑状态——手抄同步出过笔误，自动合并则会带进单数的 `player` 之类引用，两种方式都要靠实际运行来把关。

注释、UI 文案、README、commit message 均使用简体中文，请保持一致。`README.en.md` 是 `README.md` 的英文版，修改 README 内容时同步更新。

## 常用命令

```bash
# 本地运行（也可直接双击 index.html）
python3 -m http.server 8000   # 浏览器访问 http://localhost:8000

# 语法检查（仓库唯一的验证手段，无测试/linter）。注意它只查语法，查不出加载顺序错 / 引用未定义的名字——
# 改动三个文件之间的接线后要在浏览器里实际跑一遍
node --check gfx.js && node --check backgrounds.js && node --check game.js && node --check two-player/game.js
```

改动手感、数值等请改 `game.js` 顶部的 `CONFIG` 对象，不要把魔法数字散落进逻辑代码。

## 架构（单人版 = 三个按序加载的经典 script，各是一个 IIFE、按注释分区）

`index.html` 按 `gfx.js` → `backgrounds.js` → `styles/*.js`（画风包）→ `game.js` 加载。**必须保持经典 `<script>`，不能改成 ES modules**（要保住 file:// 双击直接打开）。各模块只暴露一个全局对象（画风包不暴露全局，只在加载时登记），依赖由 `game.js` 在 SETUP 分区末尾的"绘图模块接入"处注入。两个绘图模块不持有、也不读 `game.js` 的变量（Boss 造型只读传入的 Boss 实体字段），改动时保持这一点，双人版日后才能直接复用。

- `gfx.js` → `window.GFX`：绘制缩放（`DPR`）、颜色/路径工具、柔光 `drawGlow()`、喷焰 `flame()`、预渲染精灵（`spr()` / `blit()` / `SPRITES` 缓存及分组释放）、离屏图层（`makeLayer()` / `scrollLayer()`），以及造型（`playerSprite(skin)` 玩家精灵、`playerSkin` 缺省涂装、僚机 / 弹幕 / 道具精灵，敌机造型表 `ENEMY_ART`、Boss 造型表 `BOSS_ART`）。`GFX.init()` 注入画布 / 尺寸 / `CONFIG` / `ENEMY_TYPES` / `POWERUP_TYPES`（机体尺寸与配色取自类型表）。
- `backgrounds.js` → `window.BG`：六套背景主题 `BACKGROUNDS` 与切换管理。`BG.init()` 注入 `ctx` / `W` / `H` / `CONFIG` / `floatText`，绘图工具取自全局 `GFX`。
- `styles/*.js` → 画风包（不暴露全局）：`classic.js`（简约）、`pixel.js`（像素复古）、`neon.js`（霓虹矢量）等，每个文件一种画风——`GFX.addStyle()` 登记造型与钩子、`BG.addStyle()` 登记背景主题表，详见下方"画风"一条。
- `game.js`：其余全部——`CONFIG` → `FIRE_PATTERNS`/`ENEMY_TYPES`/`POWERUP_TYPES`/`FORMATIONS`（数据表）→ `SETUP`（含绘图模块接入）→ `AUDIO` → `INPUT` → `STATE` → `ENTITY` → `UPDATE` → `RENDER` → `LOOP`。实体上的 `draw()`、粒子、HUD、菜单留在这里，因为它们读的是游戏状态。
- `two-player/game.js`：逻辑同 `game.js` 的双人变体，SETUP 末尾有同一套"绘图模块接入"；`two-player/index.html` 先加载 `../gfx.js`、`../backgrounds.js`、`../styles/*.js`。玩家涂装在 `PLAYER_SKINS`：P1 直接用 `GFX.playerSkin`，P2 用 `Object.assign` 在其上覆盖成银白机，喷焰与主弹颜色也随涂装走；新增涂装时 `key` 不能重复（精灵按 `key` 缓存）。

改绘图工具 / 机体造型 → `gfx.js`（两版同时生效）；加背景主题 → `backgrounds.js`（同）；加画风 → 新建 `styles/<id>.js`，并在两个 `index.html` 里各加一行 `<script>`（同）；其余新增代码放进 `game.js` 对应分区，双人版的逻辑改动要同步到 `two-player/game.js`。新增敌机/道具/弹幕优先在数据表加条目再接分支处理。

需要跨分区理解的关键机制：

- **逻辑分辨率固定 480×720**，CSS 负责缩放适配。所有指针坐标必须经 `toCanvasPos()` 从屏幕坐标换算成画布坐标。
- **绘制**：画布按实际显示精度放大绘制（`DPR` = 设备像素比 × 画布的 CSS 放大倍率，clamp 到 1..`CONFIG.gfx.maxPixelRatio`；窗口 resize 时由 `game.js` 调 `GFX.rescale()` 重算，变了再 `GFX.invalidate()` + `releaseBackground()` 作废全部精灵 / 图层缓存），`render()` 开头用 `GFX.dpr` 做 `setTransform`；逻辑坐标不变，指针换算走 CSS 尺寸不受影响。机体 / 道具 / 弹幕经 `spr()` 预渲染成离屏精灵（`SPRITES` 缓存，敌机造型表 `ENEMY_ART`、Boss 造型表 `BOSS_ART`），每帧只 `drawImage`；动态部件（喷焰 `flame()`、柔光 `drawGlow()`、核心、炮塔光、舷灯）逐帧叠加。**帧内不要用 `shadowBlur`**（开销大，用按颜色缓存的柔光代替）。受击白闪画精灵的白剪影（`whiteOf()`），且"上一闪衰减过半才再触发"——持续火力下是脉冲闪烁而非常白。
- **背景**：`BACKGROUNDS` 共 6 套主题，每套实现 `build`（预渲染图层与精灵）/ `update` / `draw` 三个函数。图层惰性构建（`bgTheme(i)`），切走后 `dropTheme()` 释放显存（同时清掉该主题的精灵）；`bgScroll` 帧累计驱动循环卷动（整层地面一律经 `GFX.scrollLayer(layer, bgScroll)` 贴：offset 越大图层越往下走，与云、船这些漂移物同向——飞机朝画面上方飞，地面从脚下向后退。2026-12-24 之前它的符号是反的：精致与 Q 版卡通的整层地面在往上卷、漂移物在往下走，静态截图看不出来，`scroll-dir.mjs` 逐帧量位移才查出来；新画背景别自己算贴图位置）。**每击败一个 Boss 调 `switchBackground()` 交叉淡入到下一套**（`bgFade` 帧累计 → 暂停安全；「进入新空域」飘字也在这里发，`floatText` 经 `BG.init()` 注入），Boss 登场时趁警报横幅期间 `prebuildBackground()` 预生成下一套；`reset()` 里调 `resetBackground()` 回到第一套。空域进度 `bgStep` 每击败一个 Boss +1、**不按画风的套数取模**（各画风套数不同：取过模再经只有一片景的简约切回来，进度就丢了、换了景；直接拿进度当下标又会越界抛错——两种都出过事），一律经 `themeAt()` 按当前画风的套数绕回；切换画风不动进度。新增主题 = 在表里加一项并实现三个函数（画风包的主题表是同一套接口，经 `BG.addStyle()` 登记；只有内建主题在每次到访时换随机种子——同一趟里因切换画风 / 显示精度变化而重建则沿用，切走再切回来还是原来那片景；画风包的背景须自带固定种子的随机数）；所有背景须保持低亮度低饱和，弹幕可读性优先。
- **三套时间参数贯穿 update(dt, dms, time)**：`dt` 为归一化到 60fps 的帧数（速度乘它），`dms` 为真实毫秒（计时器累加用），`time` 为 rAF 绝对时间戳。实体普遍用"绝对时间戳到期"型计时器（`invincibleUntil`、`shieldUntil`、`powerDecayAt`、`nextFire`、`comboUntil`）——**新增此类计时器必须同时加进 `togglePause()` 恢复时的整体平移逻辑**，否则暂停期间计时照走（此前已因此修过 bug）。
- **碰撞**：`hit()` 为中心点 + 宽高的 AABB，实体若有更小的 `hitW`/`hitH`（玩家判定核）则优先使用；道具拾取不走 `hit()`，用 30px 宽松圆形判定。
- **难度曲线**：`wave` 每 18 秒 +1，`recomputeDiff()` 重算刷怪间隔/敌机速度/开火倍率，`pickEnemyType()` 按波次加权选敌机类型。
- **Boss**：分数达门槛登场（`nextBossScore`，间隔等差递增 `gapScore+(n-1)*gapStep`），在场时暂停普通刷怪与编队队列；三种型号按 bossLevel 轮换（`BOSS_ORDER`/`BOSS_TYPES`：旗舰=定向扇 / 环堡=整圈+螺旋 / 掠袭者=冲刺+沿途撒弹），阶段参数在 `def.phases`，攻击阶段由血量百分比驱动；BGM 经 `setTrack()` 在卡农/Boss 战曲间切换（击败、重开都要切回）。
- **输入设计原则：走位与放炸弹解耦**——键盘移动 + Space/X 炸弹；鼠标移动即走位、左键任意位置 = 炸弹；触屏第一指 = 移动指（`input.touchId` 认领）、第二指落下 = 炸弹，另有右下角炸弹按钮。指针仅在"近期活跃"（1500ms 内移动过）时才接管走位，避免静止指针吸走飞机。改动输入时不得破坏这一对等与解耦。
- **音频**：全部 WebAudio 合成（`SFX` 音效 + lookahead 调度的 BGM 循环：卡农 + 每个 Boss 型号一首专属曲，登场时 `setTrack(boss.type)`，型号名即曲目键）。受浏览器自动播放策略限制，需在用户手势中 `resumeAudio()` 解锁。
- **持久化**：最高分存 localStorage（key `airplane_highscore`），不可用时静默降级。
- **画风（画风包机制）**：两版共用，默认「精致」（`'modern'`，内建在 `gfx.js` / `backgrounds.js` 里）。其余画风各是一个**画风包**（`styles/<id>.js`）：加载时 `GFX.addStyle({ id, name, tag, … })` 登记造型与钩子、`BG.addStyle(id, { themes, cycle, vignette })` 登记背景主题表。包里的项都可选，没给的落到精致画风的实现；完整清单写在 `gfx.js` 顶部的"画风"注释里（各精灵 / `ENEMY_ART` `BOSS_ART` 造型表 / `flame` `glow` `bossCore` `particle` `grazeRing` 画法 / `playerJets` `playerLights` 位置 / `grid` 等开关 / `init(deps)` `invalidate()`）。现有的包：`classic.js` 简约（最初版——2026-09 之前、提交 `9213469` 的画法：纯色多边形 + 圆点、一片星空不换景；受众里有孩子，他们喜欢这一版）、`pixel.js` 像素复古（240×360 低分辨率整数作画 + 自动勾黑边；`grid: 2` 让精灵吸附到像素格并关掉会糊掉像素的缩放 / 斜切 / 自转，Boss 的转动量化成 16 步；背景是抖动星云 + 星星，六套配色对应六片空域；造型取自 `feature/style-exploration` 分支上的示意稿）、`neon.js` 霓虹矢量（发光线条勾机体：同一条线由粗到细描三遍、加色混合叠出辉光，柔光 / 弹幕 / 粒子一律加色发光；六片空域 = 配色 + 光体（落日 / 行星环 / 晶核））、`cartoon.js` Q 版卡通（粗描边 + 平涂上色：先用描边色把所有部件加粗画一遍、再逐个上色，得到没有内描边的外轮廓；敌机带凶眼，Boss 是鲨鱼嘴轰炸机 / 独眼刺鲀 / 蝠鲼；六片明亮的空域（碧海晴空 / 翡翠田园 / 珊瑚泻湖 / 糖霜雪原 / 薰衣草暮色 / 翠绿雨林）各是一张不透明循环图层 + 飘过的云 / 云影 / 雪。**浅色底的画风**：弹幕全靠墨边拉出对比（僚机小弹改白色——浅蓝的在碧海上认不出），柔光用普通混合（明亮的底色上加色只会发白），不压暗角；Boss 的受击白闪只闪填充、墨线保留（持续火力下 Boss 大半时间都在闪，整只变白会一直发虚）；悬浮炮的自转由 game.js 控制，它的机身精灵只能是旋转对称的圆 + 鳍，眼珠在 fx 里把旋转转回去保持端正；HUD 与菜单的压暗不随画风变，靠文字的深色描边保证在任何底色上清晰）、`ink.js` 水墨淡彩（宣纸底 + 三层淡墨远山按各自速度下卷 + 题款印章；玩家机是墨线勾边的留白淡彩，敌机是墨块，道具是印章，Boss 是团龙墨龙 / 太极罗盘 / 写意墨鹰；六片空域 = 溪山清远 / 千山暮雪 / 落霞秋水 / 山色空蒙 / 长河落日 / 海上明月，各是纸色 + 远山墨色 + 日 / 月 + 点缀（雪 / 秋树 / 水纹 / 雨丝 / 雁阵）。同样是浅色底，取舍同卡通：敌弹全是朱砂、玩家弹是石青（双人版 P2 是石绿），柔光用普通混合、不压暗角；**Boss 的受击 / 蓄力闪换成调色剪影**（`tintOf`：painter 重画一遍再 source-in——受击冲淡成纸色、蓄力闪朱砂；整只闪白在纸底上等于闪没），自爆机锁定后另加一圈朱砂环；game.js 给的颜色一律经 `pigment()` 收成颜料色。旗舰的命中框（160×110）比示意稿的圆龙矮得多：龙身竖向压扁、龙头放宽压短、两只前爪伸向下方的两角把命中框的下半占上——新画 Boss 先用 `pack-focus.mjs` 叠着命中框看一眼（血条盖住命中框顶部 y 77–95，Boss 悬停在 y≈120）。**开销上的取舍**：能预渲染的都预渲染成精灵（喷焰 / 环堡的两层 / 背景里漂浮的多边形），背景的静态部分（夜空 + 光体 + 暗角）合成进一张不透明图层、不另压暗角——软件渲染下加色混合的描边约是普通描边的两三倍开销、整屏的半透明贴图也很贵，全靠逐帧描边的初版比精致画风还慢，改完后轻于精致画风；**整层的贴图要吸附到设备像素**（落在小数位置上要走重采样，软件渲染下慢一个量级：水墨画风的后山吸附后整帧 9.4 → 3.5ms；`scrollLayer()` 本来就吸附，自己贴图层时照做）；新增逐帧画法前先量一下）。`military.js` 军事写实（俯视视角的现代战场：迷彩 + 金属蒙皮渐变的真飞机，主角是镀金座舱的单发喷气战机；敌机是侦察机 / 战斗机 / 武装直升机 / 自爆机 / 四旋翼无人机，靠红色机头与迷彩识别；Boss 是飞翼轰炸机 / 涵道风扇炮艇 / 可变后掠翼歼击轰炸机；玩家弹是曳光弹、敌弹是白边的橙色高炮弹、道具是空投补给箱；六片战场——阴云公海 / 荒漠戈壁 / 丛林三角洲 / 港口工业区 / 极地冰原 / 夜袭灯火——各是一张俯瞰的不透明循环图层，上面开着货轮 / 车队 / 列车 / 破冰船，夜里是路灯网格 + 探照灯 + 高炮弹幕）。**示意稿只画了玩家机、敌机和旗舰**，环堡、掠袭者与六片背景是照着题材新设计的。灰蓝阴天底色上的取舍：敌弹靠白边拉出对比（黄沙、雪原、白云上都认得出），曳光弹的弹头是白热的、弹身上半圈带一道很淡的暗边；柔光用普通混合、不压暗角；Boss 的受击 / 蓄力闪是"蒙皮闪白、蒙皮线与涂装标记不动"的白闪版（`flashOf`：painter 在 `FLASH` 标志下重画一遍——整只变白会一直发虚），掠袭者的冲刺残影是调色剪影（`tintOf`）；四旋翼的机身四面对称（game.js 让整只悬浮炮自转），四副旋翼与正中的红色感应镜头在 fx 里；自爆机锁定后另加一圈红环。旗舰（命中框 160×110）：示意稿的飞翼占满整个命中框，但血条压着悬停中的 Boss 的上沿——翼身收进命中框的下 86 像素，锯齿后缘才露得出血条。**喷焰画在机身之下**（game.js 先画喷焰再贴机身）：`playerJets` 要放在喷口的出风口上（放在喷口圆盘的中心，焰根就被圆盘盖住了，等于没有喷焰）；Boss 的尾焰由本包画在机身之上。**`BG.addStyle` 的 `cycle: true` 不能漏**：漏了就是"不换景的画风"，击败 Boss 不换背景、不飘字，页面上不报任何错——是切换画风检查（"静态图层变了"）查出来的。**开销**：云影 / 低云 / 薄雾烘进地面图层，逐帧只剩漂移物（船 / 车 / 云）与特效，位置由"卷动距离 + 时间"算出（同水墨）；不压暗角（整屏半透明贴图在软件渲染下约 4ms；同一繁忙盘面下 render 约 3.8ms，与卡通 3.9 / 水墨 3.6 相当，精致 11.5）。**还要做的画风**：蒸汽朋克——示意稿都在那个分支的 `docs/style-exploration/styles/` 下，照 `pixel.js` 的样子各写一个包、在两个 `index.html` 里各加一行即可（用户 2026-12-21 的要求是"每种都实现"）。
  - **随画风走的东西都是 getter，必须每次经 `GFX.` 现取，不要解构后长期持有**：`GFX.ENEMY_ART` / `GFX.BOSS_ART`、`GFX.crisp`（像素类画风）、`GFX.playerJets` / `playerLights` 等。两版 game.js 里只留"与玩法有关的表现"（无敌闪烁、判定核、护盾、擦弹、悬浮炮充能警示环）和各处钩子，**不写任何一种画风的专用代码**。
  - 设置存 localStorage（key `airplane_style`，两版共用），入口是标题页 / 暂停页的**画风选择条**（每种画风一个小方块，点哪个换哪个）和 `V` 键（换下一种）：`gfxStyle` / `applyStyle()` / `toggleStyle()` / `drawStyleButton()`，两版的 game.js 各一份、需同步。
  - **新增画风包**：照一份现有的包改。画风包（含它的背景）**不得占用游戏逻辑的随机流**——要随机数就用自带种子的伪随机数。注意精致画风的背景在 `update` 里会持续取 `Math.random`、与游戏逻辑共用同一条随机流，所以**跨画风逐帧比对逻辑状态没有意义**（回归比对要在同一画风内做：`STYLE=<画风 id> node verify.mjs`）。擦弹特效 `grazeFx()`（UPDATE 分区，两版的 game.js 各一份、需同步）各画风都会从弹处迸出最初版的那两粒浅蓝火点，精致画风再加短线火花与玩家机的擦弹圈闪光环（`Player.grazeFlash`，按帧衰减；`render` 里须以 `boss.draw(time)` 把时间戳传给 Boss——漏传时逐帧动画算出 NaN，Canvas 静默忽略、不报错，2026-12-22 才修掉）；它的随机数走专用的 `fxRand`，**不占游戏的随机流**——新增纯特效照这个做，否则回归比对会出现假差异。
