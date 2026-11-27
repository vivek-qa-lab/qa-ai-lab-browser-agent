import test from 'node:test';
import assert from 'node:assert/strict';
import { Budget } from './src/worker.js';
const mk = () => { const m = new Map(); return new Budget({ storage: { get: async (k) => m.get(k), put: async (k, v) => { m.set(k, structuredClone(v)); } } }); };
const call = async (b, o) => (await b.fetch(new Request('https://budget/', { method: 'POST', body: JSON.stringify(o) }))).json();
test('reserve blocks concurrent run', async () => { const b = mk(); assert.equal((await call(b, { op: 'reserve' })).ok, true); const r = await call(b, { op: 'reserve' }); assert.equal(r.ok, false); assert.match(r.reason, /already in progress/); });
test('settle refunds unused reservation', async () => { const b = mk(); await call(b, { op: 'reserve' }); const s = await call(b, { op: 'settle', ms: 8000 }); assert.equal(s.usedMs, 8000); });
test('settle never charges above reservation', async () => { const b = mk(); await call(b, { op: 'reserve' }); assert.equal((await call(b, { op: 'settle', ms: 999999 })).usedMs, 45000); });
test('budget exhaustion refuses at 300 s, no browser slot granted', async () => {
  const b = mk(); let granted = 0;
  for (let i = 0; i < 20; i++) { const r = await call(b, { op: 'reserve' }); if (!r.ok) { assert.match(r.reason, /budget used up/); break; } granted++; await call(b, { op: 'settle', ms: 45000 }); }
  assert.equal(granted, 6);
  const r = await call(b, { op: 'reserve' }); assert.equal(r.ok, false); assert.ok(r.usedMs <= 300000);
});
test('crash without settle keeps full 45 s charged', async () => { const b = mk(); await call(b, { op: 'reserve' }); const st = await call(b, { op: 'bogus' }); assert.equal(st.usedMs, 45000); });
