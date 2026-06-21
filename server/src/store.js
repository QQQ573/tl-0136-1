import Redis from 'ioredis';

const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';

class MemoryStore {
  constructor() { this.data = new Map(); this.counter = 0; }
  async get(k) { return this.data.get(k) || null; }
  async setex(k, ttl, v) { this.data.set(k, v); setTimeout(() => this.data.delete(k), ttl * 1000); return 'OK'; }
  async incrby(k, n) { const v = (parseInt(this.data.get(k) || '0', 10) + n); this.data.set(k, String(v)); return v; }
  async decrby(k, n) { return this.incrby(k, -n); }
  async lpush(k, ...vals) { const arr = this.data.get(k) || []; arr.unshift(...vals); this.data.set(k, arr); return arr.length; }
  async lrange(k, s, e) { const arr = this.data.get(k) || []; const end = e < 0 ? arr.length + e + 1 : e + 1; return arr.slice(s, end); }
  async ltrim(k, s, e) { const arr = this.data.get(k) || []; const end = e < 0 ? arr.length + e + 1 : e + 1; this.data.set(k, arr.slice(s, end)); return 'OK'; }
  async zadd(k, score, mem) { let z = this.data.get(k); if (!z) { z = new Map(); this.data.set(k, z); } z.set(mem, score); return 1; }
  async zrem(k, mem) { const z = this.data.get(k); if (!z) return 0; const had = z.has(mem); z.delete(mem); return had ? 1 : 0; }
  async zcard(k) { const z = this.data.get(k); return z ? z.size : 0; }
  async zrangebyscore(k, min, max, limit) { const z = this.data.get(k) || new Map(); const items = [...z.entries()].filter(([,s]) => s >= min && s <= max).sort((a,b) => a[1]-b[1]); if (limit) return items.slice(0, limit).map(([m]) => m); return items.map(([m]) => m); }
  async publish() { return 0; }
  async disconnect() { this.data.clear(); }
}

let storeInstance = null;
let useRedis = false;

export async function getStore() {
  if (storeInstance) return { store: storeInstance, useRedis };
  try {
    const r = new Redis(REDIS_URL, { connectTimeout: 2000, maxRetriesPerRequest: 1, lazyConnect: true });
    await r.connect();
    await r.ping();
    storeInstance = r;
    useRedis = true;
    console.log('[store] Redis connected');
  } catch (e) {
    console.warn('[store] Redis unavailable, falling back to in-memory:', e.message);
    storeInstance = new MemoryStore();
    useRedis = false;
  }
  return { store: storeInstance, useRedis };
}

export function isRedis() { return useRedis; }
