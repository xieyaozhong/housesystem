const assert = require('node:assert/strict');

async function checkManagementFees(page, url) {
  const rows = page.locator('#managementFeeRows tr');
  const twoMonths = rows.filter({ hasText: '測試雙月' });
  const annual = rows.filter({ hasText: '測試年度' });
  const add = page.locator('#addManagementFee');
  const edit = twoMonths.locator('[data-edit-fee]');
  const receipts = twoMonths.locator('[data-fee-receipts]');
  const dialog = page.locator('#receiptDialog');
  const preview = dialog.locator('[data-pick] img[data-receipt-image]');
  const viewer = dialog.locator('#receiptViewer');
  const upload = dialog.locator('#uploadFeeReceipt');
  const history = dialog.locator('[data-view-receipt]');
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
        ops: { updated_at: '2026-12-01T00:00:00Z', weekly_accounts: [], checkouts: [],
          management_fees: [], management_fee_receipts: [] }
      };
      // The supervisor URL must remain read-only even on a signed-in editor's device.
      HouseOpsLive.getStatus = () => ({ mode: 'online', role: 'editor' });
      window.feeSaves = [];
      const files = new Map();
      function store(fee, { name, mime, bytes }) {
        const receipt = { ...fee, id: 'mfr-' + crypto.randomUUID(), kind: 'management_fee_receipt',
          fee_id: fee.id, name, mime, size: bytes.byteLength, created_at: new Date().toISOString() };
        files.set(receipt.id, bytes);
        session.ops.management_fee_receipts.push(receipt);
        return receipt;
      }
      HouseOpsLive.readManagementFeeReceipt = async id => files.get(id);
      HouseOpsLive.saveManagementFeeReceipt = async (fee, attachment) => {
        const receipt = store(fee, attachment);
        await render(session);
        return receipt;
      };
      HouseOpsLive.saveManagementFee = async (data, attachment) => {
        const row = HouseOpsLive.normalizeManagementFee({ id: 'mf-' + crypto.randomUUID(), ...data });
        window.feeSaves.push(row);
        session.ops.management_fees.push(row);
        if (attachment) store(row, attachment);
        await render(session);
        return { key: row.id, changes: { row } };
      };
      await render(session);
      return seed[0].id;
    });
    await page.locator('[href="#managementFees"]').click();
    await page.locator('#managementFees').waitFor();
    assert.equal(await page.locator('#weeklyPending').isVisible(), false);
    assert.equal(await rows.count(), 3);
    assert.match(await rows.filter({ hasText: '測試月繳' }).innerText(), /2027 年 1 月/);
    assert.match(await twoMonths.innerText(), /1,234/);
    assert.match(await twoMonths.innerText(), /2026 年 11–12 月/);
    assert.match(await twoMonths.innerText(), /2027 年 1–2 月/);
    assert.match(await annual.innerText(), /2026 年度/);
    assert.match(await annual.innerText(), /2027 年度/);
    assert.equal(await add.isVisible(), !supervisor);
    assert.equal(await edit.isVisible(), !supervisor);
    assert.equal(await receipts.isVisible(), !supervisor);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2));
  }

  // Use real browser file decoding, conversion and previews. Only persistence is mocked.
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.getContext('2d').fillText('Test receipt', 20, 30);
    return canvas.toDataURL().split(',')[1];
  });
  assert.deepEqual(await page.evaluate(async () => {
    const files = [new File(['not an image'], 'bad.png', { type: 'image/png' }),
      new File(['%PDF-1.4', new Uint8Array(2 * 1024 * 1024)], 'oversize.pdf')];
    return (await Promise.allSettled(files.map(FeeAttachment.prepare))).map(r => r.status);
  }), ['rejected', 'rejected']);
  await receipts.click();
  assert.equal(await dialog.locator('input[data-camera][capture="environment"]').count(), 1);
  await dialog.locator('input[data-file]').setInputFiles({
    name: 'bad.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('not a jpeg')
  });
  await dialog.locator('[data-clear-error]').waitFor();
  assert.equal(await upload.isDisabled(), true);
  assert.equal(await history.count(), 0);
  await dialog.locator('input[data-file]').setInputFiles({
    name: 'receipt.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64')
  });
  await preview.waitFor();
  await preview.evaluate(img => img.decode());
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth + 2));
  await page.evaluate(() => {
    const save = HouseOpsLive.saveManagementFeeReceipt;
    HouseOpsLive.saveManagementFeeReceipt = async () => {
      HouseOpsLive.saveManagementFeeReceipt = save;
      throw Error('模擬傳輸中斷');
    };
  });
  await upload.click();
  assert.match(await dialog.locator('#receiptFeedback').innerText(), /模擬傳輸中斷/);
  assert.equal(await history.count(), 0);
  assert.equal(await preview.isVisible(), true, 'A failed upload keeps the prepared file for retry');
  await upload.click();
  await history.waitFor();
  await dialog.locator('#closeReceipts').click();
  await page.locator('#missingFees').click();
  assert.equal(await rows.count(), 2);
  assert.equal(await twoMonths.count(), 0);
  await page.locator('#missingFees').click();
  await page.locator('#feeSearch').fill('雙月');
  assert.equal(await rows.count(), 1);
  await page.locator('#feeSearch').fill('');

  await edit.click();
  const form = page.locator('#managementFeeForm');
  const month = form.locator('[name="paid_through"]');
  assert.equal(await month.inputValue(), '2026-12');
  await page.locator('#nextFeePeriod').click();
  assert.equal(await month.inputValue(), '2027-02');
  assert.equal(await page.evaluate(() => window.feeSaves.length), 0);
  await form.locator('[name="amount"]').fill('2345');
  const blank = await page.context().browser().newPage();
  const pdf = await blank.pdf();
  await blank.close();
  await form.locator('input[data-file]').setInputFiles({
    name: 'next-period.pdf', mimeType: 'application/pdf', buffer: pdf
  });
  await form.locator('button[type="submit"]').click();
  assert.deepEqual(await page.evaluate(() => window.feeSaves), [{
    id, kind: 'management_fee', property_label: '測試雙月', amount: 2345,
    period_months: 2, paid_through: '2027-02'
  }]);
  assert.equal(await rows.count(), 3, 'A synced change should replace its seed row');
  assert.match(await twoMonths.innerText(), /2,345/);
  assert.match(await twoMonths.innerText(), /2027 年 3–4 月/);
  const saved = await page.evaluate(() => S.ops.management_fee_receipts);
  assert.deepEqual(saved.map(r => [r.fee_id, r.paid_through, r.amount, r.mime]), [
    [id, '2026-12', 1234, 'image/jpeg'], [id, '2027-02', 2345, 'application/pdf']
  ]);
  assert.equal(saved[1].size, pdf.length);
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

  await page.evaluate(async () => {
    HouseOpsLive.getStatus = () => ({ mode: 'online', role: 'viewer' });
    await render(S);
  });
  await receipts.click();
  assert.equal(await dialog.locator('#uploadFeeReceipt:visible:enabled').count(), 0);
  assert.equal(await history.count(), 2);
  await dialog.locator('[data-view-receipt="' + saved[0].id + '"]').click();
  const image = viewer.locator('img[data-receipt-image]');
  await image.waitFor();
  await image.evaluate(img => img.decode());
  await dialog.locator('[data-view-receipt="' + saved[1].id + '"]').click();
  await viewer.locator('a[download$=".pdf"]').waitFor();
  await dialog.locator('#closeReceipts').click();
  await page.locator('[href="#pettySection"]').click();
  assert.ok(await page.locator('#pettySection').isVisible());
  assert.equal(await page.locator('#managementFees').isVisible(), false);
  await page.goBack();
  await page.locator('#managementFees').waitFor();
  assert.equal(await history.count(), 0);
}

module.exports = { checkManagementFees };
