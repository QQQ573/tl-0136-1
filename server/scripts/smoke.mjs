import http from 'node:http';

function req(method, path, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const opts = { hostname: 'localhost', port: 8787, path, method,
      headers: data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {} };
    const r = http.request(opts, (res) => {
      let s = '';
      res.on('data', c => s += c);
      res.on('end', () => { try { resolve({ status: res.statusCode, body: JSON.parse(s) }); } catch { resolve({ status: res.statusCode, raw: s }); } });
    });
    r.on('error', reject);
    if (data) r.write(data);
    r.end();
  });
}

(async () => {
  const h = await req('GET', '/health');
  console.log('[1] health', h.status, h.body);
  if (h.status !== 200) process.exit(1);

  const t = await req('POST', '/api/queue/token', { clientId: 'smoke_01_' + Date.now() });
  console.log('[2] token', t.status, 'queueToken=', (t.body?.queueToken || '').slice(0, 12) + '…', 'aheadCount=', t.body?.aheadCount, 'estimatedSeconds=', t.body?.estimatedSeconds);
  if (t.status !== 200 || !t.body?.queueToken) process.exit(2);

  const tk = t.body.queueToken;
  const p = await req('GET', `/api/queue/poll?token=${tk}`);
  console.log('[3] poll', p.status, 'type=', p.body?.type, 'state=', p.body?.state, 'aheadCount=', p.body?.aheadCount);
  if (p.status !== 200) process.exit(3);

  const ev = await req('GET', `/api/queue/events?token=${tk}&since=0`);
  console.log('[4] events/since=0', ev.status, 'count=', Array.isArray(ev.body) ? ev.body.length : typeof ev.body);

  const cmd = await req('POST', '/api/admin/cmd', { action: 'scaleRelease', factor: 1.2 });
  console.log('[5] admin scale', cmd.status, 'newRate=', cmd.body?.rate);
  if (cmd.status !== 200 || !cmd.body?.rate) process.exit(5);

  console.log('\nALL SMOKE TESTS PASSED ✓');
})().catch(e => { console.error('SMOKE FAIL', e); process.exit(99); });
