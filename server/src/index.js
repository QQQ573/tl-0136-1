import http from 'node:http';
import { URL } from 'node:url';
import { WebSocketServer } from 'ws';
import {
  initQueue, createToken, getToken, saveToken, estimate,
  popAdjacent, bumpAdmitted, persistAdmitted, pushEvent, eventsSince,
  maskTicketTail, queueSize
} from './queue.js';

const PORT = parseInt(process.env.PORT || '8787', 10);
const BASE_RATE = parseInt(process.env.BASE_RELEASE_RATE || '100', 10);
const TOTAL_CAPACITY = parseInt(process.env.TOTAL_CAPACITY || '1000000', 10);

let currentRate = BASE_RATE;
const broadcastSubscribers = new Set();
const sseSubscribers = new Set();

function jsonRes(res, status, body, headers = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store, no-cache, must-revalidate',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    ...headers
  });
  res.end(JSON.stringify(body));
}

function textSse(res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    'Connection': 'keep-alive',
    'Access-Control-Allow-Origin': '*',
    'X-Accel-Buffering': 'no'
  });
  res.write('\n');
}

function sseSend(res, data, event) {
  const ev = event ? `event: ${event}\n` : '';
  res.write(`${ev}data: ${JSON.stringify(data)}\n\n`);
}

function broadcast(data) {
  const payload = JSON.stringify(data);
  for (const ws of broadcastSubscribers) {
    try { if (ws.readyState === 1) ws.send(payload); } catch (_) {}
  }
  for (const { res } of sseSubscribers) {
    try { sseSend(res, data); } catch (_) {}
  }
}

async function snapshotForToken(tok, seqVal) {
  if (!tok) return null;
  if (tok.state === 'admitted') {
    return { type: 'admitted', state: 'admitted', queueToken: tok.queueToken, seq: seqVal, serverTime: Date.now() };
  }
  const est = await estimate(tok, currentRate, TOTAL_CAPACITY);
  return {
    type: 'tick',
    state: tok.state,
    queueToken: tok.queueToken,
    aheadCount: est.aheadCount,
    estimatedSeconds: est.estimatedSeconds,
    releaseRate: currentRate,
    totalCapacity: TOTAL_CAPACITY,
    serverTime: Date.now(),
    seq: seqVal
  };
}

async function handleToken(req, res, body) {
  const payload = body || {};
  const clientId = payload.clientId || ('cli_' + Math.random().toString(36).slice(2, 10));
  const { token, pos } = await createToken(clientId);
  const tok = await getToken(token);
  const est = await estimate(tok, currentRate, TOTAL_CAPACITY);
  const evt = await pushEvent({ type: 'token', queueToken: token });
  jsonRes(res, 200, {
    type: 'token',
    queueToken: token,
    clientId,
    aheadCount: est.aheadCount,
    estimatedSeconds: est.estimatedSeconds,
    releaseRate: currentRate,
    totalCapacity: TOTAL_CAPACITY,
    seq: evt.seq,
    serverTime: Date.now(),
    position: pos
  });
}

async function handlePoll(req, url, res) {
  const token = url.searchParams.get('token');
  if (!token) return jsonRes(res, 400, { error: 'missing token' });
  const tok = await getToken(token);
  if (!tok) return jsonRes(res, 404, { error: 'token not found' });
  const snap = await snapshotForToken(tok, 0);
  jsonRes(res, 200, snap);
}

async function handleEvents(req, url, res) {
  const token = url.searchParams.get('token');
  const since = parseInt(url.searchParams.get('since') || '0', 10);
  if (!token) return jsonRes(res, 400, { error: 'missing token' });
  const list = await eventsSince(since);
  jsonRes(res, 200, list);
}

async function handleSse(req, url, res) {
  const token = url.searchParams.get('token');
  if (!token) return jsonRes(res, 400, { error: 'missing token' });
  const tok = await getToken(token);
  if (!tok) return jsonRes(res, 404, { error: 'token not found' });
  textSse(res);
  const sub = { res, token };
  sseSubscribers.add(sub);
  const lastSeq = parseInt(url.searchParams.get('lastSeq') || '0', 10);
  if (lastSeq > 0) {
    const missed = await eventsSince(lastSeq);
    for (const ev of missed) sseSend(res, ev);
  }
  const snap = await snapshotForToken(tok, 0);
  sseSend(res, snap);
  req.on('close', () => sseSubscribers.delete(sub));
}

async function handleAdminCmd(req, res, body) {
  const cmd = body || {};
  if (cmd.action === 'scaleRelease') {
    const factor = parseFloat(cmd.factor || '1');
    const newRate = Math.max(1, Math.round(currentRate * factor));
    if (newRate === currentRate) return jsonRes(res, 200, { ok: true, rate: newRate });
    currentRate = newRate;
    const ev = await pushEvent({ type: 'rate', releaseRate: currentRate, factor });
    broadcast({ type: 'rate', releaseRate: currentRate, seq: ev.seq, at: ev.at });
    return jsonRes(res, 200, { ok: true, rate: currentRate, seq: ev.seq });
  }
  if (cmd.action === 'getStatus') {
    return jsonRes(res, 200, { ok: true, rate: currentRate, queue: await queueSize() });
  }
  return jsonRes(res, 400, { error: 'unknown action' });
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > 1e5) reject(new Error('payload too large')); });
    req.on('end', () => {
      if (!data) return resolve({});
      try { resolve(JSON.parse(data)); } catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return jsonRes(res, 204, null, { 'Access-Control-Allow-Origin': '*' });
  try {
    const url = new URL(req.url, 'http://localhost');
    const path = url.pathname;
    if (path === '/api/queue/token' && req.method === 'POST') {
      const body = await parseBody(req);
      return handleToken(req, res, body);
    }
    if (path === '/api/queue/poll' && req.method === 'GET') {
      return handlePoll(req, url, res);
    }
    if (path === '/api/queue/events' && req.method === 'GET') {
      return handleEvents(req, url, res);
    }
    if (path === '/api/admin/cmd' && req.method === 'POST') {
      const body = await parseBody(req);
      return handleAdminCmd(req, res, body);
    }
    if (path === '/sse/queue' && req.method === 'GET') {
      return handleSse(req, url, res);
    }
    if (path === '/health') {
      return jsonRes(res, 200, { ok: true, ts: Date.now(), rate: currentRate });
    }
    jsonRes(res, 404, { error: 'not found', path });
  } catch (e) {
    console.error('[http error]', e);
    jsonRes(res, 500, { error: e.message });
  }
});

const wss = new WebSocketServer({ server, path: '/ws/queue' });

wss.on('connection', async (ws, req) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const token = url.searchParams.get('token');
    if (!token) { ws.close(4401, 'missing token'); return; }
    const tok = await getToken(token);
    if (!tok) { ws.close(4404, 'token not found'); return; }

    broadcastSubscribers.add(ws);

    const lastSeq = parseInt(url.searchParams.get('lastSeq') || '0', 10);
    if (lastSeq > 0) {
      const missed = await eventsSince(lastSeq);
      for (const ev of missed) {
        try { ws.send(JSON.stringify(ev)); } catch (_) {}
      }
    }

    const snap = await snapshotForToken(tok, 0);
    try { ws.send(JSON.stringify(snap)); } catch (_) {}

    ws.on('message', async (buf) => {
      try {
        const msg = JSON.parse(buf.toString());
        if (msg.type === 'admin') {
          const fakeRes = {
            status: 0, body: null,
            writeHead() {}, end() {},
            _jsonStatus: 200, _jsonBody: null
          };
          await handleAdminCmd(req, fakeRes, msg);
        } else if (msg.type === 'ping') {
          try { ws.send(JSON.stringify({ type: 'pong', at: Date.now() })); } catch (_) {}
        }
      } catch (e) { console.warn('[ws msg]', e.message); }
    });

    ws.on('close', () => broadcastSubscribers.delete(ws));
    ws.on('error', () => broadcastSubscribers.delete(ws));
  } catch (e) {
    console.error('[ws conn error]', e);
    try { ws.close(500, e.message); } catch (_) {}
  }
});

async function releaseLoop() {
  const tick = 1000;
  const maxBatch = Math.max(10, Math.round(currentRate * 1.2));
  setInterval(async () => {
    const toRelease = Math.max(0, Math.round(currentRate * (tick / 1000)));
    if (toRelease <= 0) return;
    try {
      const admitted = await popAdjacent(toRelease);
      if (!admitted.length) return;
      bumpAdmitted(admitted.length);
      await persistAdmitted();
      const ticketList = admitted.map(a => ({ ticket: maskTicketTail(a.ticket), ticketFull: a.ticket }));
      const ev = await pushEvent({ type: 'release', tickets: ticketList, releasedCount: admitted.length, releaseRate: currentRate });
      broadcast({
        type: 'release',
        seq: ev.seq,
        at: ev.at,
        tickets: ticketList,
        releasedCount: admitted.length,
        releaseRate: currentRate,
        aheadCount: Math.max(0, await queueSize())
      });
      for (const a of admitted) {
        const target = `${a.queueToken}|${a.clientId || ''}`;
        const payload = JSON.stringify({
          type: 'admitted',
          seq: ev.seq,
          queueToken: a.queueToken,
          ticket: maskTicketTail(a.ticket),
          state: 'admitted',
          at: ev.at
        });
        for (const ws of broadcastSubscribers) {
          try {
            const qt = ws._lastToken || '';
            if (!ws._queryToken && qt !== a.queueToken) continue;
            if (ws.readyState === 1) ws.send(payload);
          } catch (_) {}
        }
      }
    } catch (e) { console.error('[release loop]', e); }
  }, tick);
}

async function heartbeat() {
  setInterval(async () => {
    try {
      const ev = await pushEvent({ type: 'tick', releaseRate: currentRate });
      broadcast({ type: 'tick', seq: ev.seq, at: ev.at, releaseRate: currentRate });
    } catch (e) { console.error('[heartbeat]', e); }
  }, 5000);
}

async function start() {
  await initQueue();
  server.listen(PORT, () => {
    console.log(`[server] listening on :${PORT} rate=${currentRate}/s capacity=${TOTAL_CAPACITY}`);
  });
  releaseLoop();
  heartbeat();
}

start().catch(e => { console.error(e); process.exit(1); });
