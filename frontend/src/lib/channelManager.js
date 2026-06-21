const WS_URL = (import.meta.env.VITE_WS_URL || '') + '/ws/queue';
const SSE_URL = (import.meta.env.VITE_SSE_URL || '') + '/sse/queue';
const POLL_URL = (import.meta.env.VITE_API_BASE || '') + '/api/queue/poll';
const TOKEN_URL = (import.meta.env.VITE_API_BASE || '') + '/api/queue/token';
const EVENTS_URL = (import.meta.env.VITE_API_BASE || '') + '/api/queue/events';

export const ChannelType = Object.freeze({
  WEBSOCKET: 'websocket',
  SSE: 'sse',
  POLLING: 'polling',
  OFFLINE: 'offline'
});

export const ChannelStatus = Object.freeze({
  CONNECTING: 'connecting',
  OPEN: 'open',
  CLOSED: 'closed',
  ERROR: 'error',
  DEGRADED: 'degraded'
});

function uid() {
  return 'cli_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

export class ChannelManager {
  constructor() {
    this.listeners = new Set();
    this.channel = ChannelType.OFFLINE;
    this.status = ChannelStatus.CLOSED;
    this.lastEventSeq = 0;
    this.queueToken = null;
    this.clientId = uid();
    this._ws = null;
    this._es = null;
    this._pollTimer = null;
    this._retryCount = 0;
    this._pollRetryCount = 0;
    this._destroyed = false;
    this._wsFailCount = 0;
    this._sseFailCount = 0;
  }

  subscribe(fn) {
    this.listeners.add(fn);
    fn({ type: 'state', channel: this.channel, status: this.status, retryCount: this._pollRetryCount });
    return () => this.listeners.delete(fn);
  }

  _emit(evt) {
    if (evt.seq && evt.seq > this.lastEventSeq) {
      this.lastEventSeq = evt.seq;
    }
    for (const fn of this.listeners) {
      try { fn(evt); } catch (e) { console.error(e); }
    }
  }

  _setState(channel, status) {
    this.channel = channel;
    this.status = status;
    this._emit({
      type: 'state',
      channel,
      status,
      retryCount: this._pollRetryCount,
      wsFails: this._wsFailCount,
      sseFails: this._sseFailCount
    });
  }

  async acquireToken() {
    const res = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId: this.clientId })
    });
    if (!res.ok) throw new Error('Token acquire failed ' + res.status);
    const data = await res.json();
    this.queueToken = data.queueToken;
    return data;
  }

  async start() {
    if (!this.queueToken) {
      try { await this.acquireToken(); }
      catch (e) {
        this._fallbackToPolling();
        return;
      }
    }
    this._retryCount = 0;
    this._startWebSocket();
  }

  _startWebSocket() {
    if (this._destroyed) return;
    this._cleanupWs();
    this._setState(ChannelType.WEBSOCKET, ChannelStatus.CONNECTING);

    const url = `${WS_URL}?token=${encodeURIComponent(this.queueToken)}&clientId=${this.clientId}&lastSeq=${this.lastEventSeq}`;
    let opened = false;

    try {
      this._ws = new WebSocket(url);
    } catch (e) {
      this._wsFailCount++;
      this._startSSE();
      return;
    }

    const timeout = setTimeout(() => {
      if (!opened) {
        this._wsFailCount++;
        this._cleanupWs();
        this._startSSE();
      }
    }, 4000);

    this._ws.onopen = () => {
      opened = true;
      clearTimeout(timeout);
      this._wsFailCount = 0;
      this._setState(ChannelType.WEBSOCKET, ChannelStatus.OPEN);
    };

    this._ws.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data);
        this._emit(data);
      } catch (e) { console.error(e); }
    };

    this._ws.onerror = () => {
      if (!opened) this._wsFailCount++;
    };

    this._ws.onclose = () => {
      clearTimeout(timeout);
      if (this._destroyed) return;
      if (this._wsFailCount >= 2) {
        this._startSSE();
      } else {
        setTimeout(() => this._startWebSocket(), Math.min(3000, 500 * Math.pow(2, this._wsFailCount)));
      }
    };
  }

  _startSSE() {
    if (this._destroyed) return;
    this._cleanupEs();
    this._setState(ChannelType.SSE, ChannelStatus.CONNECTING);

    const url = `${SSE_URL}?token=${encodeURIComponent(this.queueToken)}&clientId=${this.clientId}&lastSeq=${this.lastEventSeq}`;
    let opened = false;

    try {
      this._es = new EventSource(url, { withCredentials: false });
    } catch (e) {
      this._sseFailCount++;
      this._fallbackToPolling();
      return;
    }

    const timeout = setTimeout(() => {
      if (!opened) {
        this._sseFailCount++;
        this._cleanupEs();
        this._fallbackToPolling();
      }
    }, 5000);

    this._es.onopen = () => {
      opened = true;
      clearTimeout(timeout);
      this._sseFailCount = 0;
      this._setState(ChannelType.SSE, ChannelStatus.OPEN);
    };

    this._es.addEventListener('message', (ev) => {
      try {
        const data = JSON.parse(ev.data);
        this._emit(data);
      } catch (e) { console.error(e); }
    });

    this._es.onerror = () => {
      if (!opened) this._sseFailCount++;
      if (this._sseFailCount >= 2) {
        this._cleanupEs();
        this._fallbackToPolling();
      }
    };
  }

  _fallbackToPolling() {
    if (this._destroyed) return;
    this._cleanupAll();
    this._pollRetryCount = 0;
    this._setState(ChannelType.POLLING, ChannelStatus.DEGRADED);
    this._runPoll();
  }

  async _runPoll() {
    if (this._destroyed) return;

    try {
      const [pollRes, eventsRes] = await Promise.all([
        fetch(`${POLL_URL}?token=${encodeURIComponent(this.queueToken)}&clientId=${this.clientId}`),
        this.lastEventSeq > 0
          ? fetch(`${EVENTS_URL}?token=${encodeURIComponent(this.queueToken)}&since=${this.lastEventSeq}`)
          : Promise.resolve(null)
      ]);

      if (pollRes.ok) {
        const p = await pollRes.json();
        this._emit({ type: 'tick', ...p });
        this._pollRetryCount = 0;
        this._emit({
          type: 'state',
          channel: this.channel,
          status: this.status,
          retryCount: 0
        });
      }

      if (eventsRes && eventsRes.ok) {
        const list = await eventsRes.json();
        for (const ev of Array.isArray(list) ? list : []) {
          this._emit(ev);
        }
      }
    } catch (e) {
      this._pollRetryCount++;
      this._emit({
        type: 'state',
        channel: this.channel,
        status: ChannelStatus.ERROR,
        retryCount: this._pollRetryCount
      });
    } finally {
      this._pollTimer = setTimeout(() => this._runPoll(), 12000);
    }
  }

  sendAdminCommand(cmd) {
    const msg = JSON.stringify({ type: 'admin', ...cmd, token: this.queueToken, clientId: this.clientId });
    if (this._ws && this._ws.readyState === WebSocket.OPEN) {
      this._ws.send(msg);
      return Promise.resolve();
    }
    return fetch((import.meta.env.VITE_API_BASE || '') + '/api/admin/cmd', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: msg
    });
  }

  _cleanupWs() {
    if (this._ws) {
      try { this._ws.onopen = this._ws.onmessage = this._ws.onerror = this._ws.onclose = null; this._ws.close(); } catch (_) {}
      this._ws = null;
    }
  }

  _cleanupEs() {
    if (this._es) {
      try { this._es.onopen = this._es.onerror = null; this._es.close(); } catch (_) {}
      this._es = null;
    }
  }

  _cleanupAll() {
    this._cleanupWs();
    this._cleanupEs();
    if (this._pollTimer) { clearTimeout(this._pollTimer); this._pollTimer = null; }
  }

  destroy() {
    this._destroyed = true;
    this._cleanupAll();
    this.listeners.clear();
  }
}
