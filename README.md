# BiliSponsorSkip · 弹幕空降识别

一个 Chrome (Manifest V3) 扩展：在 B 站视频页加载弹幕，识别以**隐晦方式**出现的时间戳，用「双聚类」找出 **空降配对**，在播放器**进度条上展示配对范围**，并在跳转前给出**提示**（含 **不跳过本次** 与 **撤销**）。

> 仅用于学习/研究。所有识别在本机完成，不上传任何数据。

## 功能

- 加载视频页并**抓取完整弹幕列表**（分段 protobuf `seg.so`，含每条弹幕的文本与出现时间）。
- 从弹幕文本中提取**隐晦时间戳**：`0123` / `01:23` / `1:23` / `1分23` / `123`，以及 `4月3`→04:03、`403工程`→04:03、`400高速`→04:00、`G402列车`→04:02、`346航班`→03:46 等。**整个内容只有数字的弹幕**（如 `0123`、`111`）视为刷屏噪音忽略——真实时间戳通常带上下文（如 `跳转0123`、`空降04:03`）；可用 `excludeBareNumber: false` 关闭。**单独两位数字不再识别**（如 `30度`、`17分钟` 不算）——需两组数字间有字符（如 `1分7`）或至少 3 位（如 `123`、`346`）。另外：`1/1`、`2/1` 这类**斜杠分隔**（曲目计数/日期）**不算**时间；被**字母夹住**的产品型号数字（如 `CR200J`、`CR220J`）也不识别（仍保留 `G402列车`、`403工程`、`空客A340-600` 等中文 / 连字符变体）。
- **双聚类**筛选（容差 10 秒）：
  - **聚类1（锚点）**：弹幕出现位置 ≈ 其提到的时间戳；或内容（trim 后）**恰好等于** `欢迎回来` —— 此时**以其出现位置作为时间戳**。
  - **聚类2（预告）**：弹幕提到的时间戳 ≈ 某个聚类1锚点，且**出现在该锚点之前**。
  - 每个「聚类1 + 聚类2」形成一个 `pair = { from: 聚类2位置, to: 聚类1位置 }`；**一个视频可匹配多组**。
  - 坐标取法：**聚类2 取其成员中「最晚」出现时间**作为 `from`，**聚类1（锚点）取其成员中「最早」出现时间**作为 `to` —— 即「最后一条预告 → 最早一条确认」，跳转区间更紧凑精准。
  - **同一锚点有多个聚类2位置命中时，只保留 duration（`to - from`）最短的那一组**，避免 `00:00→03:46` 与 `03:00→03:46` 这种重叠冗余。
- **进度条范围**：把每个 pair 的 `[from, to]` 画在播放器进度条上（悬停显示 `空降 mm:ss → mm:ss`）。
- **跳过前提示 + 倒计时自动跳转（带置信度门槛）**：仅当某 pair 的**弹幕数量（聚类1 + 聚类2）> 8 条**时，才在 `from` 前 `skipLeadSeconds` 秒弹出**倒计时**并在 `from` 自动跳到 `to`；弹幕较少的 pair 只弹「**仅提示**」（含「立即跳过」按钮）**不自动跳**，由用户手动决定。自动跳转后提供「**回到原处**」撤销。

## 工作原理

```
video 页面
  └─ 解析 id (player.getManifest → __INITIAL_STATE__ → URL)
       └─ 抓取弹幕: x/v2/dm/web/seg.so (分段, 360s/段)  ← 先取段数 (web/view.dmSge.total)
            └─ 手写 protobuf 解码: progress(ms) + content
                 └─ 时间戳提取 → 双聚类(容差10s) → pairs[]
                      ├─ 进度条 overlay 绘制 [from,to]
                      └─ 跳过控制器: 提示 + 倒计时自动跳 + 不跳过本次 + 撤销
```

详见 `src/`：

| 文件 | 职责 |
| --- | --- |
| `src/content/main.ts` | 编排：找 video、SPA 监听、缓存、流水线 |
| `src/content/api.ts` | `web/view` 取段数、并发抓取所有 `seg.so` 分段、重试/退避 |
| `src/content/proto.ts` | 零依赖 protobuf 解码（`DmSegMobileReply` / `DanmakuElem` / `DmView`） |
| `src/content/player.ts` | 定位 `<video>`、解析 id、`seekTo` |
| `src/algorithm/timestamp.ts` | 隐晦时间戳提取（纯函数，含全角归一化） |
| `src/algorithm/cluster.ts` | 双聚类配对（纯函数，可单测） |
| `src/content/ui/progressBar.ts` | 进度条范围 overlay |
| `src/content/ui/skipPrompt.ts` | 跳过提示 / 倒计时 / 不跳过本次 / 撤销 |
| `src/config.ts` | 可调参数（容差、欢迎文本、倒计时时长等） |

## 构建与加载（Load unpacked）

```bash
npm install
npm run build        # 产出 dist/content.js + dist/content.css
```

然后在 Chrome 打开 `chrome://extensions`，开启「开发者模式」，点击「加载已解压的扩展程序」，选择**本仓库根目录**（含 `manifest.json` 的目录）。

> 注意：`manifest.json` 指向 `dist/content.js`，所以**首次使用前必须先 `npm run build`**。

## 开发 / 测试

```bash
npm run typecheck    # tsc --noEmit
npm test             # vitest run（28 个用例：时间戳提取 / 聚类 / protobuf 解码）
npm run watch        # esbuild 监听重建
```

端到端联调探针（开发用，抓取真实视频验证数据层）：

```bash
npx esbuild scripts/e2e-probe.ts --bundle --platform=node --format=esm --outfile=dist/e2e-probe.mjs
node dist/e2e-probe.mjs
```

## 调试日志（排障）

每次算出配对后，内容脚本会在 DevTools 控制台（F12 → Console）为**每个配对**输出一段可展开的分组，
列出「决策弹幕」——即真正促成该配对的两类弹幕原文、各自的出现位置，以及它被解读成的时间点：

```
[BiliSponsorSkip] 1 空降配对 @ BV1xxxx+12345
[BiliSponsorSkip] #1 空降 00:23 → 03:24 (from 23.9s → to 204.2s，成员 12，自动跳过)
  锚点 cluster1（确认该时间点）:
    [204.2s] "已严肃完成今日325大学习"  → 命中 205s
  预告 cluster2（更早提到该时间点）:
    [23.9s] "跳转03:25"  → 命中 205s
```

- 日志中的 **成员 N** 为该 pair 的聚类1 + 聚类2 弹幕总数；**自动跳过 / 仅手动** 由 `N > autoSkipMemberThreshold` 决定。
- **锚点 cluster1**：位置≈其提到的时间戳的弹幕；若是「欢迎回来」会标注为锚点并以自身位置为准。
- **预告 cluster2**：更早出现、提到与锚点相近时间的弹幕。
- 若怀疑误报，看这两组弹幕即可判断是哪条触发了配对。

## 可调参数（`src/config.ts`）

| 参数 | 默认 | 含义 |
| --- | --- | --- |
| `tolerance` | `10` | 双聚类容差（秒） |
| `welcomeText` | `欢迎回来` | 作为聚类1锚点的「精确匹配」文本 |
| `excludeBareNumber` | `true` | 忽略「整个内容只是数字」的弹幕（刷屏噪音） |
| `skipLeadSeconds` | `5` | 跳转前倒计时秒数 |
| `autoSkipMemberThreshold` | `8` | 自动跳过置信度门槛：仅当 pair 弹幕总数（聚类1+聚类2）**大于**此值才自动跳，否则仅提示手动 |
| `unskipGraceMs` | `6000` | 撤销条停留时间 |
| `segmentConcurrency` | `4` | 分段抓取并发（避免风控） |

## 已知限制

- **抓取完整性**：从页面上下文带 `credentials:'include'` 抓取可携带登录 Cookie；未登录时弹幕为“半匿名”，可能不完整。
- **仅前向配对**：只处理「提前预告（聚类2 在锚点之前）」→ 跳到锚点；不处理向后引用。
- **DOM 依赖**：进度条/提示依赖 B 站播放器 DOM（`.bpx-player-*`），B 站改版可能需同步更新选择器。
- **风控**：高频抓取可能触发 `-352/-412`，已用并发上限 + 退避 + 按 `bvid+cid` 缓存缓解。
- 直播页（`live.bilibili.com`）不处理。
