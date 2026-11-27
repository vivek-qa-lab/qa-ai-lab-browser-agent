'use strict';
// Safe arithmetic: numbers, + - * / and parentheses only. No identifiers, no eval.
function calc(src) {
  const s = String(src).replace(/₹/g, '').replace(/\s+/g, '');
  if (!s || s.length > 120 || !/^[0-9+\-*/().]+$/.test(s)) throw new Error('Not plain arithmetic: ' + String(src).slice(0, 40));
  let i = 0;
  const peek = () => s[i];
  function num() {
    if (peek() === '(') { i++; const v = expr(); if (peek() !== ')') throw new Error('Missing )'); i++; return v; }
    if (peek() === '-') { i++; return -num(); }
    const m = /^\d+(\.\d+)?/.exec(s.slice(i));
    if (!m) throw new Error('Bad number');
    i += m[0].length; return Number(m[0]);
  }
  function term() { let v = num(); while (peek() === '*' || peek() === '/') { const o = s[i++]; const r = num(); v = o === '*' ? v * r : v / r; } return v; }
  function expr() { let v = term(); while (peek() === '+' || peek() === '-') { const o = s[i++]; const r = term(); v = o === '+' ? v + r : v - r; } return v; }
  const v = expr();
  if (i !== s.length || !Number.isFinite(v)) throw new Error('Bad expression');
  return Math.round(v * 100) / 100;
}
module.exports = { calc };
