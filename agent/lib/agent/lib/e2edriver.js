'use strict';
// Puppeteer driver for QuickCart. Works with puppeteer-core locally and @cloudflare/puppeteer on Browser Run.
function makeDriver(page, baseUrl, bugs) {
  const url = baseUrl + '/cart.html' + (bugs.length ? '?bugs=' + bugs.join(',') : '');
  const observe = () => page.evaluate(() => {
    const t = (id) => document.getElementById(id).textContent.trim();
    const cart_qty = {}; document.querySelectorAll('[data-line]').forEach((d) => { cart_qty[d.getAttribute('data-line')] = Number(d.querySelector('.q').textContent); });
    return { subtotal: t('subtotal'), discount: t('discount'), shipping: t('shipping'), total: t('total'), message: t('msg'), cart_qty };
  });
  return {
    async runCase(steps) {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 15000 });
      for (const s of steps) {
        if (s.op === 'add') { await page.$eval('#qty-' + s.item, (el, q) => { el.value = String(q); }, s.qty); await page.click('#add-' + s.item); }
        else if (s.op === 'remove') { if (!(await page.$('#remove-' + s.item))) continue; await page.click('#remove-' + s.item); }
        else if (s.op === 'apply_coupon') { await page.$eval('#coupon', (el, c) => { el.value = c; }, s.code); await page.click('#apply-coupon'); }
      }
      return observe();
    },
    // Evidence for one confirmed bug: the page before the last step and after it. Re-runs the case once.
    async shots(steps) {
      const snap = async () => 'data:image/jpeg;base64,' + (await page.screenshot({ type: 'jpeg', quality: 50, encoding: 'base64', fullPage: true }));
      const head = steps.slice(0, -1);
      await this.runCase(head); const before = await snap();
      await this.runCase(steps); const after = await snap();
      return { before, after };
    },
    async screenshot() { return 'data:image/jpeg;base64,' + (await page.screenshot({ type: 'jpeg', quality: 55, encoding: 'base64', fullPage: true })); },
  };
}
module.exports = { makeDriver };
