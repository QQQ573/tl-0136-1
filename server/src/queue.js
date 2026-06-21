import crypto from 'node:crypto';
import { getStore } from './store.js';

const TOKEN_TTL = 30 * 60;
const QUEUE_ZSET = 'queue:wait';
const TOKEN_PREFIX = 'queue:token:';
const POS_COUNTER = 'queue:pos_counter';
const ADMIT_SET = 'queue:admitted';
const EVENT_LIST = 'queue:events';
const MAX_EVENTS = 500;

let store, useRedis;
let seqCounter = Date.now() * 1000;

function nextSeq() { return ++seqCounter; }

function randTicket() {
  const province = ['31', '32', '33', '34', '35', '36', '37', '41', '42', '43', '44', '50', '51', '52', '53'][Math.floor(Math.random()*15)];
  const year = String(26);
  const city = String(Math.floor(10 + Math.random()*89));
  const subject = ['1', '2', '3', '4', '5'][Math.floor(Math.random()*5)];
  const seq = String(Math.floor(10000 + Math.random()*89999));
  return `${province}${year}${city}${subject}${seq}`;
}

export async function initQueue() {
  ({ store, useRedis } = await getStore());
}

export async function createToken(clientId) {
  const seq = nextSeq();
  const token = 'QT' + crypto.randomBytes(9).toString('hex').toUpperCase();
  const pos = await store.incrby(POS_COUNTER, 1);
  const data = {
    queueToken: token,
    clientId: clientId || 'cli_' + Math.random().toString(36).slice(2),
    ticket: randTicket(),
    position: pos,
    createdAt: Date.now(),
    state: 'queuing',
    admittedAt: null
  };
  await store.setex(TOKEN_PREFIX + token, TOKEN_TTL, JSON.stringify(data));
  await store.zadd(QUEUE_ZSET, pos, token);
  return { token, pos };
}

export async function getToken(token) {
  const raw = await store.get(TOKEN_PREFIX + token);
  return raw ? JSON.parse(raw) : null;
}

export async function saveToken(tok) {
  return store.setex(TOKEN_PREFIX + tok.queueToken, TOKEN_TTL, JSON.stringify(tok));
}

export async function queueSize() {
  return store.zcard(QUEUE_ZSET);
}

export async function popAdjacent(count) {
  const tokens = await store.zrangebyscore(QUEUE_ZSET, '-inf', '+inf', count);
  if (!tokens || !tokens.length) return [];
  const admitted = [];
  const now = Date.now();
  for (const t of tokens) {
    const tok = await getToken(t);
    if (!tok) continue;
    tok.state = 'admitted';
    tok.admittedAt = now;
    await saveToken(tok);
    await store.zrem(QUEUE_ZSET, t);
    admitted.push(tok);
  }
  return admitted;
}

export async function estimate(tokenData, baseRate, totalCapacity) {
  const size = await queueSize();
  const ahead = Math.max(0, tokenData.position - (await admittedCount()));
  const estimated = Math.max(0, Math.ceil(ahead / Math.max(1, baseRate)));
  return { aheadCount: ahead, estimatedSeconds: estimated, releaseRate: baseRate, totalCapacity, size };
}

let admittedCounter = 0;
export function bumpAdmitted(n = 1) { admittedCounter += n; }
export async function admittedCount() {
  const fromStore = parseInt(await store.get(ADMIT_SET) || '0', 10);
  return Math.max(fromStore, admittedCounter);
}
export async function persistAdmitted() {
  return store.setex(ADMIT_SET, 3600 * 24, String(admittedCounter));
}

export async function pushEvent(ev) {
  const seq = nextSeq();
  const wrapped = { ...ev, seq, at: Date.now() };
  await store.lpush(EVENT_LIST, JSON.stringify(wrapped));
  await store.ltrim(EVENT_LIST, 0, MAX_EVENTS - 1);
  return wrapped;
}

export async function eventsSince(sinceSeq) {
  const raw = await store.lrange(EVENT_LIST, 0, MAX_EVENTS - 1);
  if (!raw || !raw.length) return [];
  const parsed = raw.map(s => { try { return JSON.parse(s); } catch(_) { return null; } }).filter(Boolean);
  return parsed.filter(e => e.seq > sinceSeq).reverse();
}

export function formatTicketFull(tok) { return tok.ticket; }
export function maskTicketTail(t) {
  const s = String(t);
  if (s.length <= 4) return '*'.repeat(s.length);
  return s.slice(0, 2) + '*'.repeat(Math.max(0, s.length - 4)) + s.slice(-2);
}
