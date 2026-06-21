<script>
  let { onSend } = $props();

  let step = $state('idle');
  let cooldown = $state(0);
  let cdTimer = null;
  let currentRate = $state(0);

  function exposeRate(r) { currentRate = r; }
  function startCooldown() {
    cooldown = 6;
    cdTimer = setInterval(() => {
      cooldown--;
      if (cooldown <= 0) { clearInterval(cdTimer); cdTimer = null; step = 'idle'; }
    }, 1000);
  }

  function confirmClick() {
    if (cooldown > 0 || step === 'sent') return;
    if (step === 'idle') { step = 'confirm'; return; }
    if (step === 'confirm') {
      step = 'sent';
      onSend?.({ action: 'scaleRelease', factor: 1.2 })
        .then(() => { startCooldown(); })
        .catch((e) => { step = 'idle'; alert('指令发送失败: ' + (e?.message || e)); });
    }
  }

  function cancel() { if (cooldown <= 0) step = 'idle'; }

  $effect(() => () => { if (cdTimer) clearInterval(cdTimer); });
</script>

<section class="admin" aria-label="管理员调试面板">
  <div class="admin-head">
    <div>
      <h3>管理员调试面板</h3>
      <p class="hint">仅用于原型验证 · 不影响真实系统</p>
    </div>
    <span class="badge">Debug</span>
  </div>

  <div class="cards">
    <div class="card">
      <div class="card-title">模拟扩容：放行速率 × 1.2</div>
      <div class="card-sub">
        将当前放行速率提升 20%，前方等待时间相应缩短。
        指令提交后 <b>6 秒冷却</b> 内不可重复提交。
      </div>
      <div class="card-row">
        {#if cooldown > 0}
          <button class="btn btn-ghost" disabled>
            冷却中 · {cooldown}s
          </button>
        {:else if step === 'sent'}
          <button class="btn btn-ghost" disabled>已提交</button>
        {:else if step === 'confirm'}
          <button class="btn btn-danger" onclick={confirmClick}>
            确认扩容 ×1.2（再次点击）
          </button>
          <button class="btn btn-outline" onclick={cancel}>取消</button>
        {:else}
          <button class="btn btn-primary" onclick={confirmClick}>
            模拟扩容 20%
          </button>
        {/if}
      </div>
      <ul class="warn-list">
        <li>为避免误操作，扩容指令须 <b>二次点击确认</b>。</li>
        <li>冷却期内按钮锁定，防止重复触发限流抖动。</li>
      </ul>
    </div>

    <div class="card">
      <div class="card-title">连接诊断</div>
      <div class="card-row grid">
        <div>
          <div class="muted">当前通道</div>
          <div class="mono" data-bind-channel>-</div>
        </div>
        <div>
          <div class="muted">令牌</div>
          <div class="mono" data-bind-token>-</div>
        </div>
      </div>
    </div>
  </div>
</section>

<style>
  .admin {
    margin-top: 24px;
    background: #ffffff;
    border: 1px solid #e5e7eb;
    border-radius: 16px;
    box-shadow: 0 4px 14px rgba(17,24,39,.04);
    overflow: hidden;
  }
  .admin-head {
    display: flex; align-items: center; justify-content: space-between;
    padding: 16px 20px;
    background: linear-gradient(90deg,#fef3c7 0%,#fff7ed 100%);
    border-bottom: 1px solid #fde68a;
  }
  .admin-head h3 { font-size: 16px; font-weight: 600; color: #78350f; }
  .hint { margin-top: 4px; color: #92400e; font-size: 12px; }
  .badge {
    padding: 4px 10px; font-size: 12px; font-weight: 600;
    background: #b91c1c; color: #fff; border-radius: 999px;
    letter-spacing: .05em;
  }
  .cards { padding: 20px; display: grid; grid-template-columns: 1.3fr 1fr; gap: 16px; }
  @media (max-width: 860px) { .cards { grid-template-columns: 1fr; } }
  .card {
    border: 1px solid #e5e7eb; border-radius: 12px; padding: 16px;
    background: #fafafa;
  }
  .card-title { font-size: 14px; font-weight: 600; color: #111827; }
  .card-sub { margin-top: 6px; font-size: 13px; color: #4b5563; line-height: 1.6; }
  .card-row { margin-top: 14px; display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
  .card-row.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
  .btn {
    padding: 10px 18px; border-radius: 10px; font-weight: 600; font-size: 14px;
    border: 1px solid transparent; cursor: pointer; transition: all .15s ease;
  }
  .btn:disabled { cursor: not-allowed; opacity: .6; }
  .btn-primary { background: #2563eb; color: #fff; }
  .btn-primary:hover:not(:disabled) { background: #1d4ed8; }
  .btn-danger { background: #dc2626; color: #fff; }
  .btn-danger:hover:not(:disabled) { background: #b91c1c; }
  .btn-outline { background: #fff; color: #374151; border-color: #d1d5db; }
  .btn-outline:hover { background: #f3f4f6; }
  .btn-ghost { background: #e5e7eb; color: #374151; }
  .warn-list { margin: 12px 0 0 0; padding-left: 18px; font-size: 12px; color: #6b7280; line-height: 1.8; }
  .muted { font-size: 12px; color: #6b7280; }
  .mono {
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 13px; color: #111827; margin-top: 4px;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
</style>
