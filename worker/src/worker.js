import puppeteer from '@cloudflare/puppeteer';
import agentMod from './lib/e2eagent.js';
import driverMod from './lib/e2edriver.js';
import specMod from './lib/e2espec.js';
const { runAgent } = agentMod, { makeDriver } = driverMod, { SPECS, BUGS, customSpec } = specMod;
const SITE = 'https://qa-ai-lab.pages.dev';
const MAX_STEPS = 4, WALL_MS = 40000;
const RESERVE_MS = 45000, DAILY_BUDGET_MS = 300000;
export class Budget {
  constructor(state) { this.s = state.storage; }
  async fetch(req) {
    const { op, ms } = await req.json();
    const today = new Date().toISOString().slice(0, 10), now = Date.now();
    let st = (await this.s.get('st')) || { day: today, used: 0, lockUntil: 0 };
    if (st.day !== today) st = { day: today, used: 0, lockUntil: 0 };
    let out;
    if (op === 'reserve') {
      if (st.lockUntil > now) out = { ok: false, reason: 'A browser run is already in progress.' };
      else if (st.used + RESERVE_MS > DAILY_BUDGET_MS) out = { ok: false, reason: 'Daily real-browser budget used up (' + Math.round(DAILY_BUDGET_MS / 1000) + ' s per UTC day, a safe share of the free 600 s). Resets at 00:00 UTC.' };
      else { st.used += RESERVE_MS; st.lockUntil = now + RESERVE_MS; out = { ok: true }; }
    } else if (op === 'settle') {
      st.used = Math.max(0, st.used - RESERVE_MS + Math.min(RESERVE_MS, Math.max(0, ms | 0))); st.lockUntil = 0; out = { ok: true };
    } else out = { ok: false };
    out.usedMs = st.used;
    await this.s.put('st', st);
    return new Response(JSON.stringify(out));
  }
}
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
function validateAction(a, st) {
  if (!a || typeof a !== 'object') throw new Error('Reply is not an object');
  for (const k of Object.keys(a)) if (!['action', 'product', 'reason'].includes(k)) throw new Error('Unexpected field: ' + k);
  if (typeof a.reason !== 'string' || !a.reason) throw new Error('Missing reason');
  if (a.action === 'finish') { if (a.product !== 'none') throw new Error('Finish product must be none'); return; }
  if (a.action !== 'add' || !['blue', 'green'].includes(a.product)) throw new Error('Action outside allowlist');
  if (st.quantity !== '0') throw new Error('Cart is not empty');
  if (!st.products.some((p) => p.id === a.product && p.inStock)) throw new Error('Product unavailable');
}
function contract(st) {
  if (!['blue', 'green'].includes(st.cartItem)) return 'Cart item missing/invalid';
  if (st.quantity !== '1') return 'Expected quantity 1';
  if (!st.products.some((p) => p.id === st.cartItem && p.inStock)) return 'Cart contains unavailable item';
  if (st.total !== '100') return 'Expected total 100; observed ' + st.total;
  return null;
}
const observe = (page) => page.evaluate(() => ({
  products: ['blue', 'green'].map((k) => ({ id: k, price: 100, inStock: document.querySelector("[data-product='" + k + "']").getAttribute('data-stock') === 'true' })),
  cartItem: document.getElementById('cart-item').textContent, quantity: document.getElementById('cart-quantity').textContent, total: document.getElementById('cart-total').textContent,
}));
async function runSpecAgent(b, env, ask) {
  const bugs = Array.isArray(b.bugs) ? b.bugs : [];
  const isCustom = typeof b.requirementText === 'string';
  if (isCustom) { try { customSpec(b.requirementText); } catch (e) { return json({ error: String(e.message) }, 400); } }
  if ((!isCustom && !SPECS[b.specId]) || bugs.length > 2 || bugs.some((x) => !BUGS[x])) return json({ error: 'Bad request' }, 400);
  const llm = async (kind, p) => {
    let r;
    try {
      r = await fetch(SITE + '/api/agentllm', { method: 'POST', signal: AbortSignal.timeout(30000), headers: { 'content-type': 'application/json', 'x-internal-token': env.INTERNAL_TOKEN }, body: JSON.stringify({ kind, ...p }) });
    } catch { throw new Error('Model request stopped (timeout or network)'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error('Model stopped: ' + String(j.error || r.status).slice(0, 120));
    return j.out;
  };
  let browser, page, driverImpl, reserved = false, t0 = 0, refused = null, wallTimer;
  const lazy = {
    async runCase(steps) {
      if (!reserved) {
        const rv = await ask({ op: 'reserve' });
        if (!rv.ok) { refused = rv.reason; throw new Error('Budget refused'); }
        reserved = true; t0 = Date.now();
      }
      if (!browser) {
        browser = await puppeteer.launch(env.BROWSER); page = await browser.newPage(); await page.setViewport({ width: 390, height: 700 });
        driverImpl = makeDriver(page, SITE, bugs);
      }
      if (Date.now() - t0 > WALL_MS) throw new Error('Hard wall clock reached');
      return Promise.race([driverImpl.runCase(steps), new Promise((_, rej) => { wallTimer = setTimeout(() => rej(new Error('Hard 40 s wall clock reached')), Math.max(1000, WALL_MS - (Date.now() - t0))); })]).finally(() => clearTimeout(wallTimer));
    },
    async shots(steps) { return driverImpl.shots(steps); },
    async screenshot() { return driverImpl.screenshot(); },
  };
  let out;
  try { out = await runAgent({ ...(isCustom ? { requirementText: b.requirementText } : { specId: b.specId }), llm, driver: lazy, deadlineMs: 30000 }); }
  catch (e) { out = { verdict: 'ERROR', reason: String(e && e.message || e).slice(0, 200) }; }
  finally { if (browser) { try { await browser.close(); } catch {} } }
  if (reserved) { try { await ask({ op: 'settle', ms: Date.now() - t0 + 5000 }); } catch {} }
  if (refused) return json({ error: refused }, 429);
  out.engine = 'Puppeteer in Cloudflare Browser Run (headless Chrome). Not Selenium.';
  out.browserMs = reserved ? Date.now() - t0 : 0;
  return json(out);
}
export default {
  async fetch(request, env) {
    if (request.method !== 'POST' || !env.INTERNAL_TOKEN || request.headers.get('x-internal-token') !== env.INTERNAL_TOKEN) return json({ error: 'Forbidden' }, 403);
    const bud = env.BUDGET.get(env.BUDGET.idFromName('global'));
    const ask = async (o) => (await bud.fetch('https://budget/', { method: 'POST', body: JSON.stringify(o) })).json();
    let b; try { b = await request.json(); } catch { return json({ error: 'Bad JSON' }, 400); }
    if (b.specId || typeof b.requirementText === 'string') return runSpecAgent(b, env, ask);
    const bug = b.bug === true, blue = b.blueInStock !== false;
    const rv = await ask({ op: 'reserve' });
    if (!rv.ok) return json({ error: rv.reason }, 429);
    const t0 = Date.now(), out = { engine: 'Puppeteer in Cloudflare Browser Run (headless Chrome). Not Selenium.', syntheticBug: bug, blueInStock: blue, trace: [] };
    let browser;
    const wall = new Promise((_, rej) => setTimeout(() => rej(new Error('Hard 40 s wall clock reached')), WALL_MS));
    const work = (async () => {
      browser = await puppeteer.launch(env.BROWSER);
      const page = await browser.newPage();
      await page.setViewport({ width: 390, height: 700 });
      const url = SITE + '/shop.html?bug=' + (bug ? 1 : 0) + '&blue=' + (blue ? 1 : 0);
      await page.goto(url, { waitUntil: 'load', timeout: 15000 });
      let finished = false; const prior = new Set();
      for (let step = 1; step <= MAX_STEPS; step++) {
        if (Date.now() - t0 > WALL_MS) throw new Error('Wall-clock budget exceeded');
        if (new URL(page.url()).origin !== SITE) throw new Error('Origin outside allowlist');
        const st = await observe(page);
        const key = JSON.stringify(st); if (prior.has(key)) throw new Error('Repeated state: stopping loop'); prior.add(key);
        const r = await fetch(SITE + '/api/e2estep', { method: 'POST', headers: { 'content-type': 'application/json', 'x-internal-token': env.INTERNAL_TOKEN }, body: JSON.stringify(st) });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || 'Model step failed');
        const entry = { step, observation: st, action: j.action }; out.trace.push(entry);
        validateAction(j.action, st);
        if (j.action.action === 'finish') { finished = true; break; }
        await page.click('#add-' + j.action.product);
      }
      if (!finished) throw new Error('Action budget exhausted');
      out.finalState = await observe(page);
      const bad = contract(out.finalState);
      out.status = bad ? 'FAIL' : 'PASS'; if (bad) out.assertion = bad;
      const shot = await page.screenshot({ type: 'jpeg', quality: 55, encoding: 'base64' });
      out.screenshot = 'data:image/jpeg;base64,' + shot;
    })();
    work.catch(() => {});
    try { await Promise.race([work, wall]); } catch (e) { out.status = 'BLOCKED'; out.error = String(e && e.message || e).slice(0, 300); }
    finally { if (browser) { try { await browser.close(); } catch {} } }
    out.durationMs = Date.now() - t0;
    try { await ask({ op: 'settle', ms: out.durationMs + 5000 }); } catch {}
    return json(out);
  },
};
