const queue = typeof Symbol === 'function' ? Symbol('queue') : '__raf_batch_' + Math.random().toString(36).slice(2);

let _queue = [];
let _rafId = null;
let _flushing = false;

function _flush() {
  _rafId = null;
  _flushing = true;
  const items = _queue;
  _queue = [];
  for (let i = 0; i < items.length; i++) {
    try { items[i](); } catch (e) { console.error(e); }
  }
  _flushing = false;
}

export function batch(cb) {
  if (_flushing) {
    cb();
    return;
  }
  _queue.push(cb);
  if (_rafId == null) {
    _rafId = requestAnimationFrame(_flush);
  }
}

export function cancelBatch() {
  if (_rafId != null) {
    cancelAnimationFrame(_rafId);
    _rafId = null;
  }
  _queue.length = 0;
}

export function tween(from, to, duration, onUpdate, onDone, easing = easeOutCubic) {
  const start = performance.now();
  let cancelled = false;
  function step(now) {
    if (cancelled) return;
    const t = Math.min(1, (now - start) / duration);
    const v = from + (to - from) * easing(t);
    batch(() => onUpdate(v));
    if (t < 1) requestAnimationFrame(step);
    else if (onDone) onDone();
  }
  requestAnimationFrame(step);
  return () => { cancelled = true; };
}

function easeOutCubic(x) {
  return 1 - Math.pow(1 - x, 3);
}
