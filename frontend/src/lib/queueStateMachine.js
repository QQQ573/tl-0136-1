import { batch, tween } from './animationBatch.js';

export const TokenState = Object.freeze({
  INIT: 'init',
  QUEUING: 'queuing',
  ADMITTED: 'admitted',
  EXPIRED: 'expired',
  ERROR: 'error'
});

const SYNC_THRESHOLD = 15;

export class QueueStateMachine {
  constructor() {
    this.state = TokenState.INIT;
    this.queueToken = null;
    this.aheadCount = 0;
    this.displayAhead = 0;
    this.estimatedSeconds = 0;
    this.displaySeconds = 0;
    this.serverEpochAt = 0;
    this.localEpochAt = 0;
    this.releaseRate = 100;
    this.totalCapacity = 1000000;
    this.seq = 0;
    this.releasedTickets = [];
    this.listeners = new Set();
    this._tickTimer = null;
    this._tweens = [];
    this._flash = null;
  }

  subscribe(fn) {
    this.listeners.add(fn);
    fn(this.snapshot());
    return () => this.listeners.delete(fn);
  }

  snapshot() {
    return {
      state: this.state,
      queueToken: this.queueToken,
      aheadCount: this.aheadCount,
      displayAhead: this.displayAhead,
      estimatedSeconds: this.estimatedSeconds,
      displaySeconds: this.displaySeconds,
      releaseRate: this.releaseRate,
      totalCapacity: this.totalCapacity,
      progressPct: this.totalCapacity > 0 ? Math.max(0, Math.min(1, 1 - this.aheadCount / Math.max(this.totalCapacity, this.aheadCount + 1))) : 0,
      releasedTickets: this.releasedTickets.slice(),
      flash: this._flash
    };
  }

  _emit() {
    const snap = this.snapshot();
    batch(() => {
      for (const fn of this.listeners) {
        try { fn(snap); } catch (e) { console.error(e); }
      }
    });
  }

  _flashMsg(msg, type = 'info') {
    this._flash = { msg, type, at: Date.now(), id: Math.random() };
    this._emit();
    const id = this._flash.id;
    setTimeout(() => {
      if (this._flash && this._flash.id === id) {
        this._flash = null;
        this._emit();
      }
    }, 2400);
  }

  handleToken(data) {
    this.queueToken = data.queueToken;
    this.state = TokenState.QUEUING;
    this._applyServerSnapshot({
      aheadCount: data.aheadCount,
      estimatedSeconds: data.estimatedSeconds,
      releaseRate: data.releaseRate || this.releaseRate,
      totalCapacity: data.totalCapacity || this.totalCapacity,
      serverTime: data.serverTime || Date.now(),
      seq: data.seq || 0
    }, true);
  }

  handleTick(data) {
    if (data.state === 'admitted') {
      this.state = TokenState.ADMITTED;
      this.aheadCount = 0;
      this.displayAhead = 0;
      this.estimatedSeconds = 0;
      this.displaySeconds = 0;
      this._emit();
      return;
    }
    if (data.state === 'expired') {
      this.state = TokenState.EXPIRED;
      this._emit();
      return;
    }
    this._applyServerSnapshot({
      aheadCount: data.aheadCount,
      estimatedSeconds: data.estimatedSeconds,
      releaseRate: data.releaseRate || this.releaseRate,
      totalCapacity: data.totalCapacity || this.totalCapacity,
      serverTime: data.serverTime || Date.now(),
      seq: data.seq || this.seq
    }, false);
  }

  handleReleaseEvent(data) {
    if (data.aheadCount !== undefined) {
      this._applyServerSnapshot({
        aheadCount: data.aheadCount,
        estimatedSeconds: data.estimatedSeconds,
        releaseRate: data.releaseRate || this.releaseRate,
        serverTime: data.serverTime || Date.now(),
        seq: data.seq || this.seq
      }, false);
    }
    if (data.ticket) {
      this.releasedTickets.unshift({ ticket: data.ticket, at: data.at || Date.now(), seq: data.seq });
      if (this.releasedTickets.length > 50) this.releasedTickets.length = 50;
    }
    if (data.tickets && Array.isArray(data.tickets)) {
      for (const t of data.tickets) {
        this.releasedTickets.unshift(t);
      }
      if (this.releasedTickets.length > 50) this.releasedTickets.length = 50;
    }
    this._emit();
  }

  handleRateEvent(data) {
    if (data.releaseRate) {
      this.releaseRate = data.releaseRate;
      this._flashMsg(`放行速率已调整为 ${data.releaseRate}/秒`, 'success');
      this._emit();
    }
  }

  _applyServerSnapshot(snap, initial) {
    if (snap.seq > this.seq) this.seq = snap.seq;
    if (snap.releaseRate) this.releaseRate = snap.releaseRate;
    if (snap.totalCapacity) this.totalCapacity = snap.totalCapacity;

    const elapsed = (Date.now() - (this.localEpochAt || Date.now())) / 1000;
    const localEst = Math.max(0, this.estimatedSeconds - elapsed);
    const localAhead = Math.max(0, Math.floor(this.aheadCount - this.releaseRate * elapsed));

    const newEst = Math.max(0, snap.estimatedSeconds | 0);
    const newAhead = Math.max(0, snap.aheadCount | 0);

    if (!initial && Math.abs(newEst - localEst) > SYNC_THRESHOLD) {
      this._flashMsg(
        newEst > localEst
          ? `排队人数增加，等待时间延长 ${Math.round(newEst - localEst)} 秒`
          : `服务端校正：剩余等待缩短 ${Math.round(localEst - newEst)} 秒`,
        'warn'
      );
    }

    this.aheadCount = newAhead;
    this.estimatedSeconds = newEst;
    this.serverEpochAt = snap.serverTime || Date.now();
    this.localEpochAt = Date.now();

    this._tweens.forEach(fn => fn());
    this._tweens.length = 0;

    this._tweens.push(tween(this.displayAhead, newAhead, 700, v => {
      this.displayAhead = Math.round(v);
      this._emit();
    }));

    this._tweens.push(tween(this.displaySeconds, newEst, 900, v => {
      this.displaySeconds = Math.max(0, Math.round(v));
      this._emit();
    }));

    this._startLocalTicker();
  }

  _startLocalTicker() {
    if (this._tickTimer) return;
    this._tickTimer = setInterval(() => {
      if (this.state !== TokenState.QUEUING) {
        clearInterval(this._tickTimer); this._tickTimer = null;
        return;
      }
      const elapsed = (Date.now() - this.localEpochAt) / 1000;
      const predSec = Math.max(0, Math.round(this.estimatedSeconds - elapsed));
      const predAhead = Math.max(0, Math.floor(this.aheadCount - this.releaseRate * elapsed));
      if (predSec !== this.displaySeconds || predAhead !== this.displayAhead) {
        this.displaySeconds = predSec;
        this.displayAhead = predAhead;
        this._emit();
      }
    }, 1000);
  }

  destroy() {
    this._tweens.forEach(fn => fn());
    this._tweens.length = 0;
    if (this._tickTimer) { clearInterval(this._tickTimer); this._tickTimer = null; }
    this.listeners.clear();
  }
}
