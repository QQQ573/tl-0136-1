import http from 'node:http';
import { WebSocket } from 'ws';

const BASE = process.env.TARGET || 'http://localhost:8787';
const CONNECTIONS = parseInt(process.env.N || '600', 10);
const WS_MODE = process.env.MODE === 'ws';
const SSE_MODE = process.env.MODE === 'sse';
const POLL_MODE = process.env.MODE === 'poll';
const DURATION_SEC = parseInt(process.env.DURATION || '60', 10);

function post(path, body) {
  return new Promise((resolve, reject) => {
    const u = new URL(BASE + path);
    const data = JSON.stringify(body || {});
    const req = http.request({
      hostname: u.hostname, port: u.port, method: 'POST', path: u.pathname,
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }
    }, (res) => {
      let s = '';
      res.on('data', c => s += c);
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(s) }); }
        catch { resolve({ status: res.statusCode, body: s }); }
      });
    });
    req.on('error', reject);
    req.write(data); req.end();
  });
}

function get(path) {
  return new Promise((resolve, reject) => {
    const u = new URL(BASE + path);
    http.get({ hostname: u.hostname, port: u.port, path: u.pathname }, (res) => {
      let s = '';
      res.on('data', c => s += c);
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(s) }); }
        catch { resolve({ status: res.statusCode, raw: s }); }
      });
    }).on('error', reject);
  });
}

const stats = {
  tokensAcquired: 0, tokenErrors: 0,
  wsOpen: 0, wsErrors: 0, wsClose: 0, wsMessages: 0,
  sseOpen: 0, sseErrors: 0, sseMessages: 0,
  pollRequests: 0, pollErrors: 0,
  admitted: 0, releases: 0
};

const connections = [];

async function spawnConnWS(i) {
  try {
    const t = await post('/api/queue/token', { clientId: `stress_ws_${i}_${Date.now()}` });
    if (t.status !== 200) { stats.tokenErrors++; return; }
    stats.tokensAcquired++;
    const token = t.body.queueToken;
    const url = BASE.replace('http://', 'ws://').replace('https://', 'wss://') + `/ws/queue?token=${token}&clientId=str_${i}`;
    const ws = new WebSocket(url);
    connections.push({ type: 'ws', ws });
    ws.on('open', () => stats.wsOpen++);
    ws.on('error', () => stats.wsErrors++);
    ws.on('close', () => stats.wsClose++);
    ws.on('message', (buf) => {
      stats.wsMessages++;
      try {
        const m = JSON.parse(buf.toString());
        if (m.type === 'admitted') stats.admitted++;
        if (m.type === 'release') stats.releases += (m.releasedCount || 1);
      } catch (_) {}
    });
  } catch (e) {
    stats.tokenErrors++;
  }
}

async function spawnConnSSE(i) {
  try {
    const t = await post('/api/queue/token', { clientId: `stress_sse_${i}_${Date.now()}` });
    if (t.status !== 200) { stats.tokenErrors++; return; }
    stats.tokensAcquired++;
    const token = t.body.queueToken;
    const u = new URL(BASE + `/sse/queue?token=${token}&clientId=str_sse_${i}`);
    const req = http.request({ hostname: u.hostname, port: u.port, path: u.pathname + u.search,
      headers: { Accept: 'text/event-stream' } });
    stats.sseOpen++;
    let buf = '';
    const conn = { type: 'sse', req };
    connections.push(conn);
    req.on('response', (res) => {
      res.on('data', (c) => {
        buf += c.toString();
        const chunks = buf.split('\n\n');
        buf = chunks.pop() || '';
        for (const chunk of chunks) {
          if (!chunk.trim()) continue;
          const dataLine = chunk.split('\n').find(l => l.startsWith('data:'));
          if (!dataLine) continue;
          stats.sseMessages++;
          try {
            const m = JSON.parse(dataLine.slice(5).trim());
            if (m.type === 'admitted') stats.admitted++;
            if (m.type === 'release') stats.releases += (m.releasedCount || 1);
          } catch (_) {}
        }
      });
      res.on('error', () => stats.sseErrors++);
    });
    req.on('error', () => stats.sseErrors++);
    req.end();
  } catch (e) {
    stats.tokenErrors++;
  }
}

async function spawnConnPoll(i) {
  try {
    const t = await post('/api/queue/token', { clientId: `stress_poll_${i}_${Date.now()}` });
    if (t.status !== 200) { stats.tokenErrors++; return; }
    stats.tokensAcquired++;
    const token = t.body.queueToken;
    const poll = async () => {
      try {
        const r = await get(`/api/queue/poll?token=${token}&clientId=str_p_${i}`);
        stats.pollRequests++;
        if (r.status === 200 && r.body?.state === 'admitted') stats.admitted++;
      } catch { stats.pollErrors++; }
    };
    poll();
    const id = setInterval(poll, 12000 + Math.random() * 3000);
    connections.push({ type: 'poll', stop: () => clearInterval(id) });
  } catch (e) {
    stats.tokenErrors++;
  }
}

async function main() {
  console.log(`[stress] Targeting ${BASE} with ${CONNECTIONS} connections, mode=${process.env.MODE || '(mixed)'}, duration=${DURATION_SEC}s`);
  const spawn = WS_MODE ? spawnConnWS : SSE_MODE ? spawnConnSSE : POLL_MODE ? spawnConnPoll : spawnConnWS;
  const perBatch = 30;
  let started = 0;
  while (started < CONNECTIONS) {
    const n = Math.min(perBatch, CONNECTIONS - started);
    const promises = [];
    for (let i = 0; i < n; i++) promises.push(spawn(started + i));
    await Promise.all(promises);
    started += n;
    process.stdout.write(`\r  spawning... ${started}/${CONNECTIONS}`);
    await new Promise(r => setTimeout(r, 120));
  }
  console.log('\n[stress] All connections spawned. Monitoring...');

  const endAt = Date.now() + DURATION_SEC * 1000;
  let ticks = 0;
  const iv = setInterval(() => {
    ticks++;
    console.log(`[t=${ticks}s] stats=${JSON.stringify(stats)} open=${connections.length}`);
    if (Date.now() >= endAt) {
      clearInterval(iv);
      finish();
    }
  }, 1000);

  function finish() {
    console.log('\n[stress] === FINAL STATS ===');
    console.log(JSON.stringify(stats, null, 2));
    for (const c of connections) {
      try {
        if (c.type === 'ws') c.ws.close();
        if (c.type === 'sse') c.req.destroy();
        if (c.type === 'poll') c.stop();
      } catch (_) {}
    }
    process.exit(0);
  }
}

main().catch(e => { console.error(e); process.exit(1); });
