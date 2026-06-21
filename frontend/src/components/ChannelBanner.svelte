<script>
  import { ChannelType, ChannelStatus } from '../lib/channelManager.js';

  let { state } = $props();

  const channel = $derived(state?.channel);
  const status = $derived(state?.status);
  const retryCount = $derived(state?.retryCount || 0);

  const label = $derived.by(() => {
    switch (channel) {
      case ChannelType.WEBSOCKET: return status === ChannelStatus.OPEN ? '实时通道 · WebSocket' : '正在连接 WebSocket…';
      case ChannelType.SSE: return status === ChannelStatus.OPEN ? '实时通道 · SSE' : '正在连接 SSE…';
      case ChannelType.POLLING: return retryCount > 0 ? `轮询模式 · 重连中 (${retryCount})` : '轮询模式 · 12s 更新';
      default: return '通道离线';
    }
  });

  const toneClass = $derived(
    channel === ChannelType.WEBSOCKET ? 'tone-ws'
      : channel === ChannelType.SSE ? 'tone-sse'
      : channel === ChannelType.POLLING ? (retryCount > 0 ? 'tone-poll-error' : 'tone-poll')
      : 'tone-offline'
  );
</script>

<header class="banner {toneClass}">
  <div class="banner-inner">
    <span class="dot" aria-hidden="true"></span>
    <span class="label">{label}</span>
    <span class="spacer"></span>
    <span class="province">省教育考试院 · 2026 年高考成绩查询</span>
  </div>
</header>

<style>
  .banner {
    position: sticky;
    top: 0;
    z-index: 50;
    color: #3a2d00;
    border-bottom: 1px solid rgba(0,0,0,.06);
    backdrop-filter: blur(6px);
  }
  .banner-inner {
    max-width: 1280px;
    margin: 0 auto;
    padding: 10px 20px;
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 14px;
    font-weight: 500;
  }
  .tone-ws { background: #fff4bf; }
  .tone-sse { background: #ffe69b; }
  .tone-poll { background: #ffd273; }
  .tone-poll-error { background: #ff9f6a; color: #4a1c00; }
  .tone-offline { background: #e5e7eb; color: #374151; }
  .dot {
    width: 8px; height: 8px; border-radius: 999px;
    background: currentColor; opacity: .9;
    animation: pulse 1.6s ease-in-out infinite;
  }
  .tone-poll-error .dot, .tone-offline .dot { animation: none; }
  .label { letter-spacing: .02em; }
  .spacer { flex: 1; }
  .province { opacity: .75; font-weight: 400; }
  @keyframes pulse { 0%,100% { opacity: .35 } 50% { opacity: 1 } }
</style>
