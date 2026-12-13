const assert = require('node:assert/strict');

async function checkManagementFees(page, url) {
  const rows = page.locator('#managementFeeRows tr');
  const twoMonths = rows.filter({ hasText: '測試雙月' });
  const annual = rows.filter({ hasText: '測試年度' });
  const add = page.locator('#addManagementFee');
  const edit = twoMonths.locator('[data-edit-fee]');
  let id;

  for (const supervisor of [true, false]) {
    await page.goto(url + (supervisor ? '?view=supervisor' : ''));
    id = await page.evaluate(async () => {
      const fee = (property_label, period_months, amount) => ({
        id: 'mf-' + crypto.randomUUID(), kind: 'management_fee', property_label,
        period_months, amount, paid_through: '2026-12'
      });
      const seed = [fee('測試雙月', 2, 1234), fee('測試年度', 12, 6789), fee('測試月繳', 1, 987)];
      const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt','decrypt']);
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const raw = new TextEncoder().encode(JSON.stringify({ type: 'management-fees-v1', rows: seed }));
      const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, raw);
      const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
      window.HOUSE_MANAGEMENT_FEES_SECURE = { v: 1, iv: b64(iv), ct: b64(ct) };
      const session = {
        key, vault: { properties: [] }, finance: { accounts: [] },
        ops: { updated_at: '2026-12-01T00:00:00Z', weekly_accounts: [], checkouts: [], management_fees: [] }
      };
      // The supervisor URL must remain read-only even on a signed-in editor's device.
      HouseOpsLive.getStatus = () => ({ mode: 'online', role: 'editor' });
      window.feeSaves = [];
      HouseOpsLive.saveManagementFee = async data => {
        const row = HouseOpsLive.normalizeManagementFee({ id: 'mf-' + crypto.randomUUID(), ...data });
        window.feeSaves.push(row);
        session.ops.management_fees.push(row);
        await render(session);
        return { key: row.id, changes: { row } };
      };
      await render(session);
      return seed[0].id;
    });
    assert.equal(await rows.count(), 3);
    assert.match(await rows.filter({ hasText: '測試月繳' }).innerText(), /2027 年 1 月/);
    assert.match(await twoMonths.innerText(), /1,234/);
    assert.match(await twoMonths.innerText(), /2026 年 11–12 月/);
    assert.match(await twoMonths.innerText(), /2027 年 1–2 月/);
    assert.match(await annual.innerText(), /2026 年度/);
    assert.match(await annual.innerText(), /2027 年度/);
    assert.equal(await add.isVisible(), !supervisor);
    assert.equal(await edit.isVisible(), !supervisor);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2));
  }

  await edit.click();
  const form = page.locator('#managementFeeForm');
  const month = form.locator('[name="paid_through"]');
  assert.equal(await month.inputValue(), '2026-12');
  await page.locator('#nextFeePeriod').click();
  assert.equal(await month.inputValue(), '2027-02');
  assert.equal(await page.evaluate(() => window.feeSaves.length), 0);
  await form.locator('[name="amount"]').fill('2345');
  await form.locator('button[type="submit"]').click();
  assert.deepEqual(await page.evaluate(() => window.feeSaves), [{
    id, kind: 'management_fee', property_label: '測試雙月', amount: 2345,
    period_months: 2, paid_through: '2027-02'
  }]);
  assert.equal(await rows.count(), 3, 'A synced change should replace its seed row');
  assert.match(await twoMonths.innerText(), /2,345/);
  assert.match(await twoMonths.innerText(), /2027 年 3–4 月/);
  await add.click();
  await form.locator('[name="property_label"]').fill('測試季繳');
  await form.locator('[name="amount"]').fill('1555');
  await form.locator('[name="period_months"]').selectOption('3');
  await month.fill('2027-01');
  await form.locator('button[type="submit"]').click();
  assert.equal(await rows.count(), 4);
  const quarterly = rows.filter({ hasText: '測試季繳' });
  assert.match(await quarterly.innerText(), /2026 年 11 月至 2027 年 1 月/);
  assert.match(await quarterly.innerText(), /2027 年 2–4 月/);
  assert.match(await twoMonths.innerText(), /2,345/);
  assert.equal(await page.locator('#sPending').textContent(), '0');
  assert.equal(await page.locator('#sVendor').textContent(), '$0');
  assert.equal(await page.locator('#tb tr').count(), 0);
}

module.exports = { checkManagementFees };
