'use strict';
// Plan -> independent derivation -> run -> compare. The model never sees the app's output, so page text
// cannot steer it, and pass/fail is decided by code, not by the model.
const { calc } = require('./calc');
const { CATALOG, SPECS, customSpec } = require('./e2espec');
const PRICE = Object.fromEntries(CATALOG.map((c) => [c.id, c.price]));
const ITEMS = CATALOG.map((c) => c.id), NUM = ['subtotal', 'discount', 'shipping', 'total'];
const MAX_CASES = 8, MAX_STEPS = 8, MAX_CHECK = 3;

function only(o, keys, what) {
  if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error(what + ' is not an object');
  for (const k of Object.keys(o)) if (!keys.includes(k)) throw new Error('Unexpected field in ' + what + ': ' + k);
}
function validateExpect(e) {
  only(e, [...NUM, 'cart_qty', 'message_includes'], 'expect');
  const out = {};
  for (const k of NUM) if (e[k] !== undefined) out[k] = calc(typeof e[k] === 'number' ? String(e[k]) : e[k]);
  if (e.cart_qty !== undefined) {
    only(e.cart_qty, ITEMS, 'cart_qty'); out.cart_qty = {};
    for (const k of Object.keys(e.cart_qty)) { if (!Number.isInteger(e.cart_qty[k]) || e.cart_qty[k] < 0 || e.cart_qty[k] > 50) throw new Error('Bad cart_qty'); out.cart_qty[k] = e.cart_qty[k]; }
  }
  if (e.message_includes !== undefined) { if (typeof e.message_includes !== 'string' || e.message_includes.length > 60) throw new Error('Bad message_includes'); out.message_includes = e.message_includes.toLowerCase(); }
  if (!Object.keys(out).length) throw new Error('Empty expect');
  return out;
}
function validateSteps(steps) {
  if (!Array.isArray(steps) || !steps.length || steps.length > MAX_STEPS) throw new Error('Need 1-' + MAX_STEPS + ' steps');
  return steps.map((s) => {
    if (!s || typeof s !== 'object') throw new Error('Bad step');
    if (s.op === 'add') { only(s, ['op', 'item', 'qty'], 'step'); if (!ITEMS.includes(s.item) || !Number.isInteger(s.qty) || s.qty < 1 || s.qty > 50) throw new Error('Bad add step'); return { op: 'add', item: s.item, qty: s.qty }; }
    if (s.op === 'remove') { only(s, ['op', 'item'], 'step'); if (!ITEMS.includes(s.item)) throw new Error('Bad remove step'); return { op: 'remove', item: s.item }; }
    if (s.op === 'apply_coupon') { only(s, ['op', 'code'], 'step'); if (typeof s.code !== 'string' || !/^[A-Za-z0-9]{1,20}$/.test(s.code)) throw new Error('Bad coupon'); return { op: 'apply_coupon', code: s.code }; }
    throw new Error('Operation outside the allowed list');
  });
}
function validatePlan(p, specOrId) {
  const spec = typeof specOrId === 'string' ? SPECS[specOrId] : specOrId;
  only(p, ['status', 'reason', 'questions', 'cases'], 'plan');
  if (!['PLAN', 'NEEDS_CLARIFICATION', 'CANNOT_TEST'].includes(p.status)) throw new Error('Bad plan status');
  if (typeof p.reason !== 'string' || !p.reason.trim()) throw new Error('Missing reason');
  const clauses = spec.clauses.map((c) => c.id);
  if (p.status !== 'PLAN') return { status: p.status, reason: p.reason.slice(0, 600), questions: (Array.isArray(p.questions) ? p.questions : []).filter((q) => typeof q === 'string').slice(0, 5).map((q) => q.slice(0, 300)), cases: [] };
  if (!Array.isArray(p.cases) || !p.cases.length || p.cases.length > MAX_CASES) throw new Error('Need 1-' + MAX_CASES + ' cases');
  const ids = new Set();
  const cases = p.cases.map((c) => {
    only(c, ['id', 'clause', 'title', 'steps', 'expect'], 'case');
    if (typeof c.id !== 'string' || ids.has(c.id)) throw new Error('Bad or repeated case id'); ids.add(c.id);
    if (!clauses.includes(c.clause)) throw new Error('Case cites a clause that does not exist');
    if (typeof c.title !== 'string' || !c.title) throw new Error('Missing title');
    return { id: c.id, clause: c.clause, title: c.title.slice(0, 160), steps: validateSteps(c.steps), expect: validateExpect(c.expect) };
  });
  return { status: 'PLAN', reason: p.reason.slice(0, 600), questions: [], cases };
}
function validateDerive(d) { only(d, ['expect'], 'derivation'); return validateExpect(d.expect); }

const near = (a, b) => Math.abs(a - b) < 0.005;
const msgOk = (a, b) => a.includes(b) || b.includes(a);
// Compare an expectation with the observed page state. Returns [] when everything the case claims holds.
function diffs(expect, obs) {
  const out = [];
  for (const k of NUM) if (expect[k] !== undefined && !near(expect[k], Number(obs[k]))) out.push({ field: k, expected: expect[k], observed: Number(obs[k]) });
  if (expect.cart_qty) for (const k of Object.keys(expect.cart_qty)) if ((obs.cart_qty[k] || 0) !== expect.cart_qty[k]) out.push({ field: 'cart_qty.' + k, expected: expect.cart_qty[k], observed: obs.cart_qty[k] || 0 });
  if (expect.message_includes !== undefined && !obs.message.toLowerCase().includes(expect.message_includes)) out.push({ field: 'message', expected: 'contains "' + expect.message_includes + '"', observed: obs.message });
  return out;
}
// Do two independent expectations agree on every field the first one states?
function agree(a, b) {
  for (const k of NUM) if (a[k] !== undefined && (b[k] === undefined || !near(a[k], b[k]))) return false;
  if (a.cart_qty) for (const k of Object.keys(a.cart_qty)) if (!b.cart_qty || (b.cart_qty[k] || 0) !== a.cart_qty[k]) return false;
  if (a.message_includes !== undefined && (b.message_includes === undefined || !msgOk(a.message_includes, b.message_includes))) return false;
  return true;
}


// Boundary coverage, decided by code. Subtotal after a case's steps is simulated from the public price list.
function subtotalAfter(steps) { const q = {}; for (const s of steps) { if (s.op === 'add') q[s.item] = (q[s.item] || 0) + s.qty; else if (s.op === 'remove') delete q[s.item]; } return Object.entries(q).reduce((a, [k, n]) => a + PRICE[k] * n, 0); }
function coverage(spec, cases) {
  // Only boundaries declared on a clause by the spec author count. A number in free text is not assumed to be a threshold.
  // Coverage is pooled per boundary: any case of the requirement may supply the below, at or above value, because every case runs through the same page.
  const rows = [], vals = [...new Set(spec.clauses.filter((c) => c.boundary).map((c) => c.boundary.value))];
  for (const B of vals) {
    const ids = spec.clauses.filter((c) => c.boundary && c.boundary.value === B).map((c) => c.id);
    const subs = cases.map((c) => subtotalAfter(c.steps));
    rows.push({ clauses: ids, boundary: B, field: 'subtotal', assessed: true, below: subs.some((x) => x < B), at: subs.some((x) => x === B), above: subs.some((x) => x > B), cases: subs.length });
  }
  for (const cl of spec.clauses) if (!cl.boundary) rows.push({ clauses: [cl.id], boundary: null, assessed: false, cases: cases.filter((c) => c.clause === cl.id).length });
  return rows;
}
const gap = (r) => r.assessed && !(r.below && r.at && r.above);

// Plain-language replay so a person can reproduce a case by hand on cart.html. Built from validated steps only.
const replay = (steps) => steps.map((s, i) => (i + 1) + '. ' + (s.op === 'add' ? 'Set the ' + s.item + ' quantity to ' + s.qty + ' and press Add' : s.op === 'remove' ? 'Press Remove on the ' + s.item + ' line' : 'Type coupon ' + s.code + ' and press Apply')).join('\n');
const LIMITS = [
  'Planner and the blind derivation come from the same model family, so they can share a misreading. Code compares them; it does not make them independent.',
  'No defect observed in executed cases is not proof of correctness. Clauses without a declared boundary are reported as unassessed.',
  'The agent can only press the controls of one synthetic shop (add, remove, coupon). It is not a general web tester.',
];
async function runAgent({ specId, requirementText, llm, driver, now = Date.now, deadlineMs = 36000 }) {
  const spec = requirementText !== undefined ? customSpec(requirementText) : SPECS[specId], t0 = now();
  const ref = requirementText !== undefined ? { requirementText } : { specId };
  const out = { spec: { id: specId || 'custom', name: spec.name, clauses: spec.clauses }, log: [], cases: [], llmCalls: 0 };
  out.limits = LIMITS;
  out.outOfDomain = spec.clauses.filter((c) => c.inShopVocabulary === false).map((c) => c.id);
  if (spec.custom && out.outOfDomain.length === spec.clauses.length) { out.verdict = 'CANNOT_TEST'; out.reason = 'None of the sentences mention anything this shop has (cart, items, shipping, coupon, discount, stock, removal). No model call and no browser were used.'; out.questions = []; out.browserUsed = false; return out; }
  const ask = async (kind, payload) => { out.llmCalls++; return llm(kind, payload); };
  // 1. Plan. May refuse: unclear requirement or a feature that does not exist.
  let plan;
  for (let attempt = 0; attempt < 2 && !plan; attempt++) {
    try { plan = validatePlan(await ask('plan', { ...ref, error: attempt ? out.log[out.log.length - 1] : undefined }), spec); }
    catch (e) { out.log.push('Plan rejected by code checks: ' + e.message); if (/stopped|Model/.test(e.message)) { out.verdict = 'ERROR'; out.reason = e.message; return out; } }
  }
  if (!plan) { out.verdict = 'INCONCLUSIVE'; out.reason = 'The model could not produce a valid test plan within 2 tries.'; return out; }
  out.plan = plan; out.limits = LIMITS;
  out.coverage = plan.status === 'PLAN' ? coverage(spec, plan.cases) : [];
  if (plan.status !== 'PLAN') { out.verdict = plan.status; out.reason = plan.reason; out.questions = plan.questions; out.browserUsed = false; return out; }
  // 2. Run every planned case in the browser.
  for (const c of plan.cases) {
    if (now() - t0 > deadlineMs) { out.log.push('Time limit reached; remaining cases not run'); break; }
    const r = { id: c.id, clause: c.clause, title: c.title, steps: c.steps, replay: replay(c.steps), expect: c.expect };
    try { r.observed = await driver.runCase(c.steps); r.diffs = diffs(c.expect, r.observed); } catch (e) { r.error = String(e.message || e).slice(0, 200); r.diffs = null; }
    out.cases.push(r);
  }
  // 3. For each mismatch, derive the expectation again from the requirement alone, without seeing the plan's answer or the page.
  let checked = 0;
  for (const r of out.cases) {
    if (r.error) { r.status = 'RUN_ERROR'; continue; }
    if (!r.diffs.length) { r.status = 'PASS'; continue; }
    if (checked >= MAX_CHECK || now() - t0 > deadlineMs) { r.status = 'UNCHECKED_MISMATCH'; continue; }
    checked++;
    try {
      const blind = validateDerive(await ask('derive', { ...ref, steps: r.steps, fields: Object.keys(r.expect) }));
      r.blind = blind;
      const planAgrees = agree(r.expect, blind), appAgrees = diffs(blind, r.observed).length === 0;
      if (planAgrees && !appAgrees) { r.status = 'BUG'; if (!out.shotsTaken && driver.shots) { out.shotsTaken = true; try { const sh = await driver.shots(r.steps); r.screenshotBefore = sh.before; r.screenshot = sh.after; r.beforeNote = 'State after all steps but the last one'; } catch { r.screenshot = await driver.screenshot().catch(() => undefined); } } else r.screenshot = r.screenshot || await driver.screenshot().catch(() => undefined); }
      else if (!planAgrees && appAgrees) r.status = 'PLAN_ERROR';
      else r.status = 'DISPUTED';
    } catch (e) { r.status = 'DISPUTED'; r.error = 'Second derivation failed: ' + String(e.message).slice(0, 160); }
  }
  // 4. Verdict from code.
  out.untested = spec.clauses.filter((c) => !out.cases.some((r) => r.clause === c.id)).map((c) => c.id);
  const bugs = out.cases.filter((r) => r.status === 'BUG');
  const doubt = out.cases.filter((r) => ['DISPUTED', 'UNCHECKED_MISMATCH', 'RUN_ERROR'].includes(r.status));
  out.counts = { run: out.cases.length, pass: out.cases.filter((r) => r.status === 'PASS').length, bug: bugs.length, planError: out.cases.filter((r) => r.status === 'PLAN_ERROR').length, doubt: doubt.length };
  if (bugs.length) {
    out.verdict = 'BUG_FOUND';
    out.bugs = bugs.map((r) => ({ caseId: r.id, clause: r.clause, clauseText: spec.clauses.find((c) => c.id === r.clause).text, title: r.title, steps: r.steps, expected: r.expect, observed: r.observed, diffs: r.diffs, screenshot: r.screenshot, screenshotBefore: r.screenshotBefore, replay: r.replay }));
  } else if (doubt.length) { out.verdict = 'INCONCLUSIVE'; out.reason = doubt.length + ' mismatch(es) could not be settled by two independent derivations or could not run.'; }
  else if (out.untested.length || out.outOfDomain.length) { out.verdict = 'INCONCLUSIVE'; out.reason = 'No mismatch in the executed cases, but ' + (out.untested.length ? 'no case tested ' + out.untested.join(', ') : '') + (out.untested.length && out.outOfDomain.length ? ' and ' : '') + (out.outOfDomain.length ? out.outOfDomain.join(', ') + ' mention nothing this shop has' : '') + '. Treated as inconclusive, not as a pass.'; }
  else if (out.coverage.some(gap)) { out.verdict = 'INCONCLUSIVE'; out.reason = 'No mismatch, but the plan did not test below, at and above every declared subtotal boundary (' + out.coverage.filter(gap).map((r) => r.clauses.join('+') + '@' + r.boundary).join(', ') + '). Treated as inconclusive, not as a pass.'; }
  else { out.verdict = 'PASS'; out.reason = 'No defect observed in the ' + out.counts.pass + ' executed cases. This is not proof of correctness. Coverage of clauses without a declared boundary is unassessed.'; }
  out.durationMs = now() - t0;
  return out;
}
module.exports = { replay, LIMITS, coverage, subtotalAfter, runAgent, validatePlan, validateDerive, validateSteps, validateExpect, diffs, agree };
