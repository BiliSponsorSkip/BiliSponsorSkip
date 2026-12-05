# BiliSponsorSkip · 弹幕空降识别

一个 Chrome (Manifest V3) 扩展：在 B 站视频页加载弹幕，识别以**隐晦方式**出现的时间戳，用「双聚类」找出 **空降配对**，在播放器**进度条上展示配对范围**，并在跳转前给出**提示**（含 **不跳过本次** 与 **撤销**）。

> 仅用于学习/研究。所有识别在本机完成，不上传任何数据。

## 功能

- 加载视频页并**抓取完整弹幕列表**（分段 protobuf `seg.so`，含每条弹幕的文本与出现时间）。
- 从弹幕文本中提取**隐晦时间戳**：`0123` / `01:23` / `1:23` / `1分23` / `123`，以及 `4月3`→04:03、`403工程`→04:03、`400高速`→04:00、`G402列车`→04:02、`346航班`→03:46 等。**整个内容只有数字的弹幕**（如 `0123`、`111`）视为刷屏噪音忽略——真实时间戳通常带上下文（如 `跳转0123`、`空降04:03`）；可用 `excludeBareNumber: false` 关闭。
- **双聚类**筛选（容差 10 秒）：
  - **聚类1（锚点）**：弹幕出现位置 ≈ 其提到的时间戳；或内容（trim 后）**恰好等于** `欢迎回来` —— 此时**以其出现位置作为时间戳**。
  - **聚类2（预告）**：弹幕提到的时间戳 ≈ 某个聚类1锚点，且**出现在该锚点之前**。
  - 每个「聚类1 + 聚类2」形成一个 `pair = { from: 聚类2位置, to: 聚类1位置 }`；**一个视频可匹配多组**。
- **进度条范围**：把每个 pair 的 `[from, to]` 画在播放器进度条上（悬停显示 `空降 mm:ss → mm:ss`）。
- **跳过前提示 + 倒计时自动跳转**：播放到 `from` 前 3 秒弹出提示并倒计时，到达 `from` 自动跳到 `to`；可点「**立即跳过**」或「**不跳过本次**」；自动跳转后提供「**撤销，回到原处**」。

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
npm test             # vitest run（15 个用例：时间戳提取 / 聚类 / protobuf 解码）
npm run watch        # esbuild 监听重建
```

端到端联调探针（开发用，抓取真实视频验证数据层）：

```bash
npx esbuild scripts/e2e-probe.ts --bundle --platform=node --format=esm --outfile=dist/e2e-probe.mjs
node dist/e2e-probe.mjs
```

## 可调参数（`src/config.ts`）

| 参数 | 默认 | 含义 |
| --- | --- | --- |
| `tolerance` | `10` | 双聚类容差（秒） |
| `welcomeText` | `欢迎回来` | 作为聚类1锚点的「精确匹配」文本 |
| `excludeBareNumber` | `true` | 忽略「整个内容只是数字」的弹幕（刷屏噪音） |
| `skipLeadSeconds` | `3` | 跳转前倒计时秒数 |
| `unskipGraceMs` | `6000` | 撤销条停留时间 |
| `segmentConcurrency` | `4` | 分段抓取并发（避免风控） |

## 已知限制

- **抓取完整性**：从页面上下文带 `credentials:'include'` 抓取可携带登录 Cookie；未登录时弹幕为“半匿名”，可能不完整。
- **仅前向配对**：只处理「提前预告（聚类2 在锚点之前）」→ 跳到锚点；不处理向后引用。
- **DOM 依赖**：进度条/提示依赖 B 站播放器 DOM（`.bpx-player-*`），B 站改版可能需同步更新选择器。
- **风控**：高频抓取可能触发 `-352/-412`，已用并发上限 + 退避 + 按 `bvid+cid` 缓存缓解。
- 直播页（`live.bilibili.com`）不处理。
