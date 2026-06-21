<script>
  import { onMount, onDestroy } from 'svelte';
  import ChannelBanner from './components/ChannelBanner.svelte';
  import RingProgress from './components/RingProgress.svelte';
  import ReleasedList from './components/ReleasedList.svelte';
  import AdminPanel from './components/AdminPanel.svelte';
  import { ChannelManager } from './lib/channelManager.js';
  import { QueueStateMachine, TokenState } from './lib/queueStateMachine.js';

  let ch = null;
  let fsm = new QueueStateMachine();

  let channelState = $state({ channel: 'offline', status: 'closed', retryCount: 0 });
  let queueSnap = $state(fsm.snapshot());
  let adminRef;
  let cleanupFn = null;

  const admitted = $derived(queueSnap.state === TokenState.ADMITTED);

  function sendAdmin(cmd) {
    return ch ? ch.sendAdminCommand(cmd) : Promise.reject(new Error('未连接'));
  }

  onMount(() => {
    ch = new ChannelManager();
    const offCh = ch.subscribe((evt) => {
      if (!evt) return;
      if (evt.type === 'state') {
        channelState = { ...evt };
        const el = document.querySelector('[data-bind-channel]');
        if (el) el.textContent = `${evt.channel}/${evt.status}`;
        return;
      }
      if (evt.type === 'token') {
        fsm.handleToken(evt);
        const t = document.querySelector('[data-bind-token]');
        if (t) t.textContent = evt.queueToken || '-';
        return;
      }
      if (evt.type === 'tick') {
        fsm.handleTick(evt);
        return;
      }
      if (evt.type === 'release') {
        fsm.handleReleaseEvent(evt);
        return;
      }
      if (evt.type === 'rate') {
        fsm.handleRateEvent(evt);
        return;
      }
      if (evt.type === 'admitted') {
        fsm.handleTick({ state: 'admitted', ...evt });
        return;
      }
    });

    const offFsm = fsm.subscribe((snap) => { queueSnap = snap; });

    ch.start().catch(e => console.error('start fail', e));

    cleanupFn = () => {
      offFsm();
      offCh();
      fsm.destroy();
      ch.destroy();
    };
  });

  onDestroy(() => { if (cleanupFn) cleanupFn(); });
</script>

<div class="app">
  <ChannelBanner state={channelState} />

  <main class="main">
    {#if admitted}
      <div class="admit">
        <div class="admit-icon">✓</div>
        <h1>轮到您啦，请进入查询页</h1>
        <p>排队令牌 <code>{queueSnap.queueToken}</code>，3 秒后跳转…</p>
        <a class="go-btn" href="#">立即进入查询 →</a>
      </div>
    {:else}
      <div class="grid">
        <section class="hall">
          <div class="hall-title">
            <h1>虚拟等候厅</h1>
            <p>请耐心等待，系统按队列顺序自动放行。</p>
          </div>
          <RingProgress
            pct={queueSnap.progressPct}
            ahead={queueSnap.displayAhead}
            seconds={queueSnap.displaySeconds}
            rate={queueSnap.releaseRate}
            total={queueSnap.totalCapacity}
          />
          <AdminPanel bind:this={adminRef} onSend={sendAdmin} />
        </section>

        <section class="side">
          <ReleasedList tickets={queueSnap.releasedTickets} />

          {#if queueSnap.flash}
            <div class="flash flash-{queueSnap.flash.type}">
              <span class="flash-dot"></span>
              {queueSnap.flash.msg}
            </div>
          {/if}

          <div class="tips">
            <h4>温馨提示</h4>
            <ul>
              <li>请勿刷新或关闭页面，否则排队序号重新计算。</li>
              <li>所有考生准考证尾号均已脱敏，保护隐私。</li>
              <li>预计时间仅供参考，以实际放行为准。</li>
            </ul>
          </div>
        </section>
      </div>
    {/if}
  </main>
</div>

<style>
  .app { min-height: 100vh; display: flex; flex-direction: column; background: #f5f7fa; }
  .main {
    flex: 1;
    max-width: 1280px; width: 100%; margin: 0 auto;
    padding: 28px 20px 64px;
  }
  .grid {
    display: grid;
    grid-template-columns: minmax(0,1fr) 380px;
    gap: 24px;
    align-items: start;
  }
  @media (max-width: 1024px) { .grid { grid-template-columns: 1fr; } }
  .hall { display: flex; flex-direction: column; gap: 20px; }
  .hall-title h1 {
    font-size: 28px; font-weight: 700; color: #111827; letter-spacing: -.01em;
  }
  .hall-title p { margin-top: 6px; color: #6b7280; font-size: 14px; }
  .side { display: flex; flex-direction: column; gap: 16px; position: sticky; top: 70px; }
  @media (max-width: 1024px) { .side { position: static; } }

  .flash {
    padding: 12px 16px; border-radius: 12px;
    display: flex; align-items: center; gap: 10px;
    font-size: 13px; font-weight: 500;
    animation: flashIn .3s ease;
  }
  .flash-warn { background: #fef3c7; color: #92400e; border: 1px solid #fde68a; }
  .flash-info { background: #dbeafe; color: #1e40af; border: 1px solid #bfdbfe; }
  .flash-success { background: #dcfce7; color: #166534; border: 1px solid #bbf7d0; }
  .flash-error { background: #fee2e2; color: #991b1b; border: 1px solid #fecaca; }
  .flash-dot {
    width: 8px; height: 8px; border-radius: 999px;
    background: currentColor; animation: blip .5s ease 2;
  }
  @keyframes flashIn { from { transform: translateY(-4px); opacity: 0; } }
  @keyframes blip { 0%,100% { opacity: .3 } 50% { opacity: 1 } }

  .tips {
    background: #ffffff;
    border: 1px solid #e5e7eb;
    border-radius: 16px;
    padding: 18px 20px;
    box-shadow: 0 4px 14px rgba(17,24,39,.04);
  }
  .tips h4 { font-size: 14px; font-weight: 600; color: #111827; margin-bottom: 10px; }
  .tips ul { padding-left: 18px; color: #4b5563; font-size: 13px; line-height: 1.9; }

  .admit {
    max-width: 560px; margin: 60px auto;
    text-align: center; padding: 48px 32px;
    background: #ffffff; border-radius: 24px;
    border: 1px solid #bbf7d0;
    box-shadow: 0 20px 48px rgba(22,163,74,.12);
  }
  .admit-icon {
    width: 72px; height: 72px; line-height: 72px; margin: 0 auto 20px;
    background: #16a34a; color: #fff; font-size: 40px; border-radius: 999px;
    font-weight: 700;
  }
  .admit h1 { font-size: 28px; font-weight: 700; color: #14532d; }
  .admit p { margin: 12px 0 24px; color: #166534; font-size: 15px; }
  .admit code {
    font-family: ui-monospace, monospace;
    background: #f0fdf4; padding: 2px 8px; border-radius: 6px;
    color: #15803d; font-size: 13px;
  }
  .go-btn {
    display: inline-block; padding: 12px 28px;
    background: linear-gradient(135deg,#16a34a,#15803d);
    color: #fff; text-decoration: none; border-radius: 12px;
    font-weight: 600; font-size: 15px;
  }
  .go-btn:hover { transform: translateY(-1px); }
</style>
