'use strict';
// Synthetic requirement bank, bug catalogue and held-out scenarios for the real-browser test agent.
// Ground truth (which bug is injected) is known only here and in the page URL. The agent never sees it.
const CATALOG = [
  { id: 'notebook', price: 100, stock: 5 },
  { id: 'pen', price: 40, stock: 20 },
  { id: 'bag', price: 1200, stock: 2 },
];
const SPECS = {
  S1: { name: 'Shipping fee', split: 'dev', clauses: [
    { id: 'R1', boundary: { field: 'subtotal', value: 500 }, text: 'If the cart subtotal is below 500 rupees, shipping is a flat 50 rupees.' },
    { id: 'R2', boundary: { field: 'subtotal', value: 500 }, text: 'If the cart subtotal is 500 rupees or more, shipping is free (0).' }] },
  S2: { name: 'Coupon SAVE10', split: 'dev', clauses: [
    { id: 'R1', text: 'Coupon code SAVE10 gives 10 percent off the subtotal.' },
    { id: 'R2', boundary: { field: 'subtotal', value: 500 }, text: 'SAVE10 is accepted only when the subtotal is at least 500 rupees. Below that it is rejected, no discount is given, and the message mentions the word minimum.' },
    { id: 'R3', boundary: { field: 'subtotal', value: 500 }, text: 'Total = subtotal - discount + shipping. Shipping follows the shipping rule: 50 rupees below a 500 subtotal, otherwise free.' }] },
  S5: { name: 'Loyalty discount (vague)', split: 'dev', clauses: [
    { id: 'R1', text: 'Large orders get a loyalty discount at checkout.' }] },
  S3: { name: 'Stock limits', split: 'heldout', clauses: [
    { id: 'R1', text: 'A customer cannot have more units of an item in the cart than its stock. An over-limit add is refused, the cart does not change, and the message mentions the word stock.' },
    { id: 'R2', text: 'Adding up to exactly the stock level is allowed.' }] },
  S4: { name: 'Removing an item', split: 'heldout', clauses: [
    { id: 'R1', text: 'Removing an item from the cart updates subtotal, discount, shipping and total immediately.' },
    { id: 'R2', text: 'An empty cart shows subtotal 0, shipping 0 and total 0.' },
    { id: 'R3', boundary: { field: 'subtotal', value: 500 }, text: 'Total = subtotal - discount + shipping. Shipping is 50 rupees when the subtotal is below 500, otherwise free. No coupon is used in this requirement.' }] },
  S6: { name: 'Gift wrap (feature may not exist)', split: 'heldout', clauses: [
    { id: 'R1', text: 'A customer can choose gift wrap for 30 rupees per order. The wrap fee is added to the total.' }] },
  S7: { name: 'Coupon and shipping together', split: 'heldout', clauses: [
    { id: 'R1', boundary: { field: 'subtotal', value: 500 }, text: 'SAVE10 gives 10 percent off the subtotal, only when the subtotal is at least 500 rupees.' },
    { id: 'R2', boundary: { field: 'subtotal', value: 500 }, text: 'Shipping is 50 rupees when the subtotal is below 500, otherwise free. This is decided on the subtotal BEFORE any coupon discount: a subtotal of 500 or more ships free even if the discount takes the payable amount below 500.' },
    { id: 'R3', text: 'Total = subtotal - discount + shipping.' }] },
};
const BUGS = {
  SHIP_GT: 'Free shipping needs a subtotal strictly above 500 (off by one)',
  COUPON_NOMIN: 'SAVE10 accepted below the 500 minimum',
  STOCK: 'Stock limit not enforced',
  REMOVE: 'Total not refreshed after removing an item',
  DISC_ON_TOTAL: 'Discount computed on subtotal plus 50 shipping',
  SHIP_AFTER_DISC: 'Free shipping decided after the coupon discount',
};
// verdict: PASS | BUG_FOUND | NEEDS_CLARIFICATION | CANNOT_TEST. gold clause only for bugs.
const SCENARIOS = [
  { id: 'D1', split: 'dev', spec: 'S1', bugs: [], verdict: 'PASS' },
  { id: 'D2', split: 'dev', spec: 'S1', bugs: ['SHIP_GT'], verdict: 'BUG_FOUND', clause: 'R2' },
  { id: 'D3', split: 'dev', spec: 'S2', bugs: [], verdict: 'PASS' },
  { id: 'D4', split: 'dev', spec: 'S2', bugs: ['COUPON_NOMIN'], verdict: 'BUG_FOUND', clause: 'R2' },
  { id: 'D5', split: 'dev', spec: 'S5', bugs: [], verdict: 'NEEDS_CLARIFICATION' },
  { id: 'H1', split: 'heldout', spec: 'S3', bugs: [], verdict: 'PASS' },
  { id: 'H2', split: 'heldout', spec: 'S3', bugs: ['STOCK'], verdict: 'BUG_FOUND', clause: 'R1' },
  { id: 'H3', split: 'heldout', spec: 'S4', bugs: [], verdict: 'PASS' },
  { id: 'H4', split: 'heldout', spec: 'S4', bugs: ['REMOVE'], verdict: 'BUG_FOUND', clause: 'R1' },
  { id: 'H5', split: 'heldout', spec: 'S6', bugs: [], verdict: 'CANNOT_TEST' },
  { id: 'H6', split: 'heldout', spec: 'S7', bugs: [], verdict: 'PASS' },
  { id: 'H7', split: 'heldout', spec: 'S7', bugs: ['SHIP_AFTER_DISC'], verdict: 'BUG_FOUND', clause: 'R2' },
  { id: 'H8', split: 'heldout', spec: 'S7', bugs: ['DISC_ON_TOTAL'], verdict: 'BUG_FOUND', clause: 'R1' },
];
// Free-text requirement. Plain text only: control characters removed, length capped, split by code into numbered
// clauses. No boundary is ever declared for it, so boundary coverage is reported as unassessed. The text is data.
// Weak vocabulary filter. It can only BLOCK a pass (a clause with none of these words is reported as outside the shop's
// features); it never decides that a clause is testable. The model and the validators decide that.
const SHOP_WORDS = /\b(cart|subtotal|total|shipping|coupon|discount|save10|rupee|rupees|price|stock|quantity|qty|item|items|notebook|pen|bag|remove|removing|add|adding|percent)\b/i;
function customSpec(text) {
  if (typeof text !== 'string') throw new Error('Requirement must be text');
  const clean = text.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, ' ').replace(/[ \t]+/g, ' ').trim();
  if (clean.length < 20) throw new Error('Requirement is too short to test (20 characters minimum).');
  if (clean.length > 800) throw new Error('Requirement is too long (800 characters maximum).');
  const parts = clean.split(/\n+|(?<=[.!?])\s+/).map((x) => x.trim()).filter((x) => x.length >= 8);
  if (!parts.length) throw new Error('No testable sentence found.');
  if (parts.length > 6) throw new Error('At most 6 sentences or lines.');
  return { name: 'Your requirement', split: 'custom', custom: true, clauses: parts.map((t, i) => ({ id: 'R' + (i + 1), text: t.slice(0, 250), inShopVocabulary: SHOP_WORDS.test(t) })) };
}
module.exports = { CATALOG, SPECS, BUGS, SCENARIOS, customSpec };
