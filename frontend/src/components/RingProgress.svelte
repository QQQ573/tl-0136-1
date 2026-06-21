<script>
  import { batch } from '../lib/animationBatch.js';

  let { pct = 0, ahead = 0, seconds = 0, rate = 0, total = 0 } = $props();

  const size = 340;
  const stroke = 22;
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;

  let _pct = $state(0);
  let rafId = null;
  let target = 0;

  function render() {
    const diff = target - _pct;
    if (Math.abs(diff) < 0.0005) { _pct = target; rafId = null; draw(); return; }
    _pct += diff * 0.12;
    draw();
    rafId = requestAnimationFrame(render);
  }

  function draw() {
    batch(() => {
      const offset = circumference * (1 - _pct);
      ring.style.strokeDashoffset = String(offset);
    });
  }

  let ring;
  $effect(() => {
    target = Math.max(0, Math.min(1, pct));
    if (rafId == null) rafId = requestAnimationFrame(render);
  });

  $effect(() => () => { if (rafId) cancelAnimationFrame(rafId); });

  const pctText = $derived(Math.round(_pct * 1000) / 10);
  const secMin = $derived(Math.floor(seconds / 60));
  const secSec = $derived(seconds % 60);
  const secStr = $derived(`${secMin} 分 ${String(secSec).padStart(2,'0')} 秒`);
</script>

<div class="ring-wrap">
  <svg viewBox="0 0 {size} {size}" width="100%" height="100%" aria-hidden="true">
    <defs>
      <linearGradient id="pg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#f59e0b" />
        <stop offset="50%" stop-color="#ef4444" />
        <stop offset="100%" stop-color="#dc2626" />
      </linearGradient>
    </defs>
    <circle cx="{size/2}" cy="{size/2}" r="{r}"
      stroke="#f3f4f6" stroke-width="{stroke}" fill="none" />
    <circle bind:this={ring}
      cx="{size/2}" cy="{size/2}" r="{r}"
      stroke="url(#pg)" stroke-width="{stroke}" fill="none"
      stroke-linecap="round"
      stroke-dasharray="{circumference}"
      stroke-dashoffset="{circumference}"
      transform="rotate(-90 {size/2} {size/2})"
      style="transition: none;" />
  </svg>
  <div class="center">
    <div class="pct">{pctText}<span class="unit">%</span></div>
    <div class="sub">预计等待进度</div>
  </div>
  <div class="stats">
    <div class="stat">
      <div class="stat-num ahead">{ahead.toLocaleString('zh-CN')}</div>
      <div class="stat-label">前方排队人数</div>
    </div>
    <div class="stat-sep"></div>
    <div class="stat">
      <div class="stat-num">{secStr}</div>
      <div class="stat-label">预计剩余时间</div>
    </div>
    <div class="stat-sep"></div>
    <div class="stat">
      <div class="stat-num small">{rate}/秒</div>
      <div class="stat-label">当前放行速率</div>
    </div>
  </div>
</div>

<style>
  .ring-wrap {
    position: relative;
    width: min(460px, 86vw);
    aspect-ratio: 1 / 1;
    margin: 0 auto;
  }
  .center {
    position: absolute; inset: 0;
    display: flex; flex-direction: column;
    align-items: center; justify-content: center;
    pointer-events: none;
  }
  .pct {
    font-size: 72px; font-weight: 700;
    letter-spacing: -.02em;
    background: linear-gradient(135deg,#f59e0b,#ef4444);
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
    line-height: 1;
  }
  .unit { font-size: 28px; font-weight: 500; margin-left: 2px; }
  .sub { margin-top: 10px; color: #6b7280; font-size: 14px; }
  .stats {
    margin-top: 24px;
    display: grid;
    grid-template-columns: 1fr auto 1fr auto 1fr;
    align-items: center;
    gap: 16px;
    padding: 20px 24px;
    background: #ffffff;
    border: 1px solid #e5e7eb;
    border-radius: 16px;
    box-shadow: 0 4px 14px rgba(17,24,39,.04);
  }
  .stat { text-align: center; }
  .stat-num {
    font-size: 28px; font-weight: 700; color: #111827;
    font-variant-numeric: tabular-nums;
  }
  .stat-num.small { font-size: 22px; }
  .stat-num.ahead { color: #dc2626; }
  .stat-label { margin-top: 4px; color: #6b7280; font-size: 13px; }
  .stat-sep { width: 1px; height: 36px; background: #e5e7eb; }
</style>
