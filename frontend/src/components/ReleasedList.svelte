<script>
  let { tickets = [] } = $props();

  function mask(t) {
    if (!t) return '';
    const s = String(t);
    if (s.length <= 4) return '*'.repeat(s.length);
    return s.slice(0, 2) + '*'.repeat(Math.max(0, s.length - 4)) + s.slice(-2);
  }

  function formatTime(ts) {
    const d = new Date(ts);
    return `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}:${String(d.getSeconds()).padStart(2,'0')}`;
  }
</script>

<aside class="panel">
  <div class="panel-head">
    <h3>实时放行公告</h3>
    <span class="count">最近 50 条 · 尾号脱敏</span>
  </div>
  <div class="list" role="list">
    {#each tickets as t (t.seq ?? t.at + t.ticket)}
      <div class="row" role="listitem">
        <span class="tag">已放行</span>
        <span class="ticket">{mask(t.ticket)}</span>
        <span class="time">{formatTime(t.at)}</span>
      </div>
    {:else}
      <div class="empty">暂无放行记录</div>
    {/each}
  </div>
</aside>

<style>
  .panel {
    background: #ffffff;
    border: 1px solid #e5e7eb;
    border-radius: 16px;
    box-shadow: 0 4px 14px rgba(17,24,39,.04);
    display: flex; flex-direction: column;
    min-height: 520px;
    overflow: hidden;
  }
  .panel-head {
    padding: 16px 20px;
    border-bottom: 1px solid #f3f4f6;
    display: flex; align-items: baseline; justify-content: space-between;
  }
  .panel-head h3 {
    font-size: 16px; font-weight: 600; color: #111827;
  }
  .count { font-size: 12px; color: #6b7280; }
  .list {
    padding: 8px 4px;
    overflow-y: auto;
    flex: 1;
    max-height: 640px;
    scrollbar-width: thin;
  }
  .row {
    display: grid;
    grid-template-columns: auto 1fr auto;
    align-items: center;
    gap: 12px;
    padding: 10px 16px;
    animation: slidein .35s ease;
  }
  .row + .row { border-top: 1px dashed #f3f4f6; }
  .tag {
    display: inline-block;
    padding: 2px 8px;
    font-size: 11px;
    font-weight: 600;
    color: #166534;
    background: #dcfce7;
    border-radius: 999px;
  }
  .ticket {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 15px; color: #111827;
    font-variant-numeric: tabular-nums;
    letter-spacing: .04em;
  }
  .time { font-size: 12px; color: #9ca3af; font-variant-numeric: tabular-nums; }
  .empty { padding: 32px 20px; text-align: center; color: #9ca3af; font-size: 14px; }
  @keyframes slidein {
    from { transform: translateY(-6px); opacity: 0; }
    to   { transform: translateY(0); opacity: 1; }
  }
</style>
