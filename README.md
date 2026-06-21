# 高考成绩查询 · 虚拟等候厅 原型

面向 6/25 零点百万级瞬时并发场景的前端验证原型。通过 **Svelte 5** 构建等候厅 UI，配合 **Node.js Mock 后端**模拟 WebSocket → SSE → 12 秒轮询的三级通道降级，并使用 **Redis**（可降级内存）做令牌与事件缓冲。

---

## 目录结构

```
tl-0136-1/
├── docker-compose.yml        # 三容器编排：redis / mock-server / frontend
├── frontend/                 # Svelte 5 + Vite
│   ├── src/
│   │   ├── App.svelte
│   │   ├── main.js
│   │   ├── components/
│   │   │   ├── ChannelBanner.svelte    # 顶栏黄条：通道状态
│   │   │   ├── RingProgress.svelte     # 环形进度 + 统计卡
│   │   │   ├── ReleasedList.svelte     # 右侧 50 条脱敏放行尾号
│   │   │   └── AdminPanel.svelte       # 管理员调试面板
│   │   └── lib/
│   │       ├── channelManager.js       # WS/SSE/轮询 通道管理 + 重连补拉
│   │       ├── queueStateMachine.js    # 令牌状态机 + 15s 偏差校正
│   │       └── animationBatch.js       # requestAnimationFrame 批处理动画
│   └── Dockerfile
├── server/                   # Node.js Mock 服务
│   ├── src/
│   │   ├── index.js          # HTTP/WS/SSE 入口 + 放行循环
│   │   ├── queue.js          # 令牌/事件/排队核心逻辑
│   │   └── store.js          # Redis 抽象（自动降级内存）
│   ├── scripts/
│   │   └── stress-600.js     # 600 连接压测脚本
│   └── Dockerfile
└── README.md
```

---

## 快速启动

### 方式一：Docker Compose（推荐）

```bash
docker compose up -d --build
```

启动后：
- 前端：<http://localhost:5173>
- Mock 服务健康检查：<http://localhost:8787/health>
- Redis：`localhost:6379`

### 方式二：本地开发

需要 Node.js 20+ 和（可选）Redis 7。

```bash
# 终端 1：启动 Mock 服务（无 Redis 时自动降级内存模式）
cd server
npm install
npm run dev          # 监听 :8787

# 终端 2：启动前端 Vite 开发服务器
cd ../frontend
npm install
npm run dev          # 监听 :5173，已配置代理到 :8787
```

---

## 功能特性对照

| 需求 | 实现位置 | 说明 |
|---|---|---|
| Mock 排队令牌（`queueToken` / `aheadCount` / `estimatedSeconds`） | [queue.js](server/src/queue.js) `createToken` + `estimate` | 令牌含 20 位脱敏准考证，TTL 30 分钟 |
| 环形进度 + 前方人数 + 剩余时间 | [RingProgress.svelte](frontend/src/components/RingProgress.svelte) | SVG 环形进度条 + 三色渐变，统计卡区三列显示 |
| 右侧滚动展示最近 50 条脱敏放行尾号 | [ReleasedList.svelte](frontend/src/components/ReleasedList.svelte) | 首 2 + 尾 2 位可见，其余脱敏为 `*` |
| 推送优先 WebSocket | [channelManager.js](frontend/src/lib/channelManager.js) `_startWebSocket` | 4s 超时判定，失败降级 |
| 失败自动切 SSE | [channelManager.js](frontend/src/lib/channelManager.js) `_startSSE` | 5s 超时，2 次失败后继续降级 |
| 顶栏黄条标注当前通道 | [ChannelBanner.svelte](frontend/src/components/ChannelBanner.svelte) | 4 种色调：WS / SSE / 轮询正常 / 轮询重连 |
| 双通道均失败 12 秒轮询 + 重连计数 | [channelManager.js](frontend/src/lib/channelManager.js) `_fallbackToPolling` | `retryCount` 在黄条展示，如 `轮询模式 · 重连中 (3)` |
| 断线重连携带 `lastEventSeq` 补拉缺口 | [channelManager.js](frontend/src/lib/channelManager.js) WS/SSE URL 参数 `lastSeq` + REST `/api/queue/events?since=` | 服务端 `eventsSince(sinceSeq)` 从事件环形缓冲返回 |
| 本地估算偏差 >15s 强制以服务端为准 + 闪烁提示 | [queueStateMachine.js](frontend/src/lib/queueStateMachine.js) `_applyServerSnapshot` | 误差阈值 `SYNC_THRESHOLD=15`，闪一次 `2.4s` 黄条提示 |
| 管理员模拟扩容 20% 放行速率 | [AdminPanel.svelte](frontend/src/components/AdminPanel.svelte) `onSend` → `/api/admin/cmd` | 指令 `{action:'scaleRelease', factor:1.2}` |
| 扩容指令二次确认 | [AdminPanel.svelte](frontend/src/components/AdminPanel.svelte) 状态机 `idle→confirm→sent` | 按钮文案从「模拟扩容」→「确认扩容 ×1.2（再次点击）」 |
| 6 秒内不可重复提交 | [AdminPanel.svelte](frontend/src/components/AdminPanel.svelte) `cooldown` 计数器 | 提交后按钮锁死显示 `冷却中 · 6s / 5s / …` |
| 数字变化合并为 requestAnimationFrame 批次 | [animationBatch.js](frontend/src/lib/animationBatch.js) `batch()` + `tween()` | 环形描边、前方人数、剩余时间均走 rAF 插值，避免每 tick 重绘 DOM |
| Docker Compose（前端 / Mock WS+SSE / Redis） | [docker-compose.yml](docker-compose.yml) | 三服务带健康检查、自动重启 |
| 600 连接压测脚本 | [stress-600.js](server/scripts/stress-600.js) | 支持 WS / SSE / POLL 三种模式切换 |
| 令牌状态机说明 | ↓ 本章下节 | 五态流转：`INIT → QUEUING → ADMITTED`，错误与过期支路 |
| 通道降级时序图 | ↓ 本章末节 | Mermaid 时序：浏览器三通道降级顺序 |

---

## 令牌状态机（Token State Machine）

**状态集合**：

```
 ┌────────┐   acquireToken()    ┌──────────┐   on admitted    ┌──────────┐
 │  INIT  │ ─────────────────▶ │ QUEUING  │ ──────────────▶ │ ADMITTED │
 └────────┘                    └──────────┘                 └──────────┘
                                   │
                       TTL expired │   network error recoverable?
                                   ▼                │ yes (retry/补拉)
                              ┌─────────┐           │
                              │ EXPIRED │           ▼
                              └─────────┘      ┌───────┐
                                               │ ERROR │
                                               └───────┘
```

**状态 → 字段映射**（[QueueStateMachine](frontend/src/lib/queueStateMachine.js)）：

| 状态 | 触发条件 | `aheadCount` | `estimatedSeconds` | UI 行为 |
|---|---|---|---|---|
| `INIT` | 组件挂载，尚未拿到令牌 | 0 | 0 | 等待中占位 |
| `QUEUING` | 收到 `type=token` / `type=tick` / `type=release` | 前方真实人数（服务端校准） | 基于 `aheadCount / releaseRate` | 环形进度跑动画、每 1s 本地递减估算 |
| `ADMITTED` | 收到 `type=admitted` 或 `tick.state==='admitted'` | 0 | 0 | 显示「轮到您啦」放行页，3s 跳转 |
| `EXPIRED` | 收到 `tick.state==='expired'` 或令牌 TTL 失效 | 不变 | 不变 | 提示令牌过期，请重新进入 |
| `ERROR` | 获取令牌/通道异常（可恢复时不进入该态，仅重试） | 不变 | 不变 | 顶栏黄条变橙，显示重连次数 |

**关键不变量**：
1. **服务端是唯一真源**：任何 `tick` / `release` / `rate` 事件都会触发服务端快照应用，即使 `aheadCount` 「跳变」也以服务端为准。
2. **偏差阈值 SYNC_THRESHOLD = 15s**：
   - 当 `|服务端剩余秒 - 本地估算剩余秒| > 15` 时，`_flashMsg` 触发一次黄条闪烁（2.4s）。
   - 闪烁内容分「延长 / 缩短」两种文案，避免用户对时间跳变产生困惑。
3. **数字插值不跳变**：即使 `aheadCount` 发生校正，也通过 `tween()` 走 700~900ms 三次方缓动插值，保证视觉平滑。

---

## 通道降级时序图

```mermaid
sequenceDiagram
    participant B as 浏览器<br/>(Svelte 5)
    participant CM as ChannelManager
    participant WS as /ws/queue<br/>(WebSocket)
    participant SSE as /sse/queue<br/>(SSE)
    participant PL as /api/queue/poll<br/>(REST 12s)
    participant E as /api/queue/events<br/>(补拉)
    participant S as Mock Server

    Note over B,S: 1) 取令牌 + 建链 WS
    B->>+CM: start()
    CM->>S: POST /api/queue/token
    S-->>CM: { queueToken, aheadCount, estimatedSeconds, ... }
    CM->>WS: new WebSocket(?token=...&lastSeq=0)
    alt WS 4s 内打开
        WS-->>CM: onopen
        WS-->>B: 实时 push (tick/release/rate/admitted)
    else WS 超时 / 失败 ×2
        WS--xCM: onerror/onclose
        Note over CM: _wsFailCount ≥ 2 → 降级 SSE
        CM->>SSE: EventSource(?token=...&lastSeq=N)
        alt SSE 5s 内打开
            SSE-->>CM: onopen
            SSE-->>B: 实时 push
        else SSE 失败 ×2
            SSE--xCM: onerror
            Note over CM: _sseFailCount ≥ 2 → 降级轮询
        end
    end

    Note over B,S: 2) 双通道均失败 → 12s 轮询 + 重连计数
    CM->>PL: GET /poll?token=...  (1)
    PL-->>CM: 200 { type:'tick', ... }
    Note over CM: pollRetryCount 归零
    loop 每 12s
        CM->>PL: GET /poll
        PL-->>CM: 200 / network error
    end
    Note over CM: 网络异常时 pollRetryCount +=1<br/>顶栏黄条变红橙并显示计数

    Note over B,S: 3) 断线重连补拉缺口（lastEventSeq）
    CM->>E: GET /events?since=<lastEventSeq>
    E-->>CM: [ {seq:N+1,...}, {seq:N+2,...}, ... ]
    Note over B: events 按 seq 顺序依次应用<br/>保证 release / rate / admitted 不丢
```

**降级决策表**：

| 层级 | 通道 | 建链超时 | 重试次数 | 失败后动作 |
|---|---|---|---|---|
| L1 | WebSocket | 4s | 2 次（指数退避 500ms → 1s） | 降级 SSE |
| L2 | SSE (EventSource) | 5s | 2 次 | 降级轮询 |
| L3 | HTTP 轮询 | 浏览器默认 | 无限（计数展示） | 持续 12s 轮询 + 黄条提示 |

**补拉机制**：
- 每次 WS/SSE 握手 URL 携带 `?lastSeq=<lastEventSeq>`，服务端若 Redis/内存事件缓冲含 `seq > lastSeq` 的事件，建链后优先按序补发。
- 轮询模式每次并行请求 `/api/queue/events?since=...`，将漏网事件逐条 replay 到状态机。

---

## 600 连接压测脚本

位于 [server/scripts/stress-600.js](server/scripts/stress-600.js)。

### 使用方法

```bash
# 默认模式：600 个 WebSocket 连接，压测 60 秒
cd server
npm run stress

# 只压 SSE
MODE=sse npm run stress

# 只压 12s 轮询（会真实触发 12s × N 的轮询风暴，谨慎调高 N）
MODE=poll npm run stress

# 自定义连接数与时长
N=800 DURATION=120 TARGET=http://my-host:8787 npm run stress
```

### 输出指标

脚本每秒打印一次如下 JSON：

```json
{
  "tokensAcquired": 600,      // 成功拿到的令牌数
  "tokenErrors": 0,          // 获取令牌失败
  "wsOpen": 598,             // WS 建链成功数
  "wsErrors": 2,             // WS 异常数
  "wsClose": 0,              // WS 已关闭
  "wsMessages": 4782,        // 累计收到消息数
  "sseOpen": 0,
  "sseErrors": 0,
  "sseMessages": 0,
  "pollRequests": 0,         // 轮询请求数
  "pollErrors": 0,
  "admitted": 27,            // 本批连接中被放行人数
  "releases": 5980           // 累计观察到的放行批次人数总和
}
```

**验收建议**（原型验证）：
- 600 WS 连接持续 60s，`wsErrors + wsClose < 10` 视为通过；
- 同一时间前端 UI 中「前方人数」与「放行尾号」列表滚动应不卡顿（归功于 rAF 批处理）；
- 模拟管理员扩容 20% 后，压测脚本中的 `releases / s` 应观察到约 1.2× 增幅。

---

## 管理员调试面板操作步骤

1. 进入等候厅页面，滚动到底部「管理员调试面板」（红色 Debug 徽章）。
2. 点击「模拟扩容 20%」按钮 → 按钮切换为红色「确认扩容 ×1.2（再次点击）」。
3. **10s 内**再次点击红色按钮确认 → 指令发出，按钮锁定显示「已提交」。
4. 进入 6 秒冷却，倒计时归零后可再次提交。
5. 顶栏通道黄条旁的放行速率与环形进度下方「当前放行速率」卡片应同步从 *N/秒* 变为 *N×1.2/秒*，并弹一次绿色提示气泡「放行速率已调整为 ...」。

---

## requestAnimationFrame 动画批处理说明

核心在 [animationBatch.js](frontend/src/lib/animationBatch.js)：
- 所有数值变化（环形描边 `strokeDashoffset`、`aheadCount`、`estimatedSeconds`、`releaseRate`）不直接写入 DOM，而是推入 `_queue`。
- 单帧内同一属性的多次写入会被合并为最后一次（在 `queueStateMachine._emit` 中用 `batch()` 包裹）。
- `rAF` 触发时统一 flush，避免每个 tick 产生 3~5 次独立的 DOM 重绘，使页面在 600 连接广播密集事件时仍能稳定 60fps。
- `tween()` 函数使用 `easeOutCubic` 三次方缓动，使「前方人数」与「剩余时间」的突变通过 700~900ms 平滑过渡呈现。

---

## 脱敏规则

准考证号结构（Mock 生成，14 位）：

```
  省码   年   市  类  序号
  ┌─┐  ┌┐  ┌┐  │  ┌─────┐
  31   26  01  1  43829
```

**展示脱敏**（[ReleasedList.svelte](frontend/src/components/ReleasedList.svelte)）：

```
原始: 31 26 01 1 43829  →  31*********29  (前2 + 脱敏 + 后2)
```

隐私安全：不具备反推真实身份的能力，仅用于可视化节奏反馈。

---

## 环境变量

### Mock 服务

| 变量 | 默认值 | 作用 |
|---|---|---|
| `PORT` | 8787 | HTTP/WS/SSE 监听端口 |
| `REDIS_URL` | `redis://localhost:6379` | Redis 地址，失败自动降级内存 |
| `BASE_RELEASE_RATE` | 100 | 初始放行速率（人/秒） |
| `TOTAL_CAPACITY` | 1000000 | 队列总容量（用于进度百分比） |

### 前端构建

| 变量 | 默认 | 作用 |
|---|---|---|
| `VITE_API_BASE` | (空，走同域代理) | 轮询/令牌/补拉接口基础 URL |
| `VITE_WS_URL` | (空) | WS 基础 URL（不含 `/ws/queue`） |
| `VITE_SSE_URL` | (空) | SSE 基础 URL（不含 `/sse/queue`） |

Docker Compose 已将上述变量注入到容器环境。本地 `npm run dev` 时 Vite 开发代理自动转发 `/api`、`/sse`、`/ws` 到 `localhost:8787`，无需配置。
