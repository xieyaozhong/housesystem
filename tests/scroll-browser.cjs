const assert = require('node:assert/strict');

// Exercise the real unlock and render handlers with a synthetic long pending list.
// Programmatic scrollTo() alone would also move a page with overflow:hidden.
async function checkMobileScroll(page, {mobileWebKit = false} = {}) {
  await page.evaluate(() => {
    const weekly_accounts = Array.from({length:3}, (_, i) => ({
      id:'test-scroll-'+i, kind:'refund', property_label:'測試房間 '+i,
      party:'測試收款人 '+i, status:'pending', amount:1200, settlement_date:'2026-12-09'
    }));
    HouseOpsLive.getStatus = () => ({mode:'online', role:'editor'});
    HouseSecureApp.unlock = async () => ({
      ops:{updated_at:'2026-12-14T01:23:45Z', checkouts:[], weekly_accounts},
      finance:{accounts:[]}
    });
  });
  const locked = page.locator('#lock');
  assert.ok(await locked.isVisible());
  await page.locator('#pw').fill('synthetic');
  await page.locator('#pw').press('Enter');
  await locked.waitFor({state:'hidden', timeout:3000});
  await page.locator('#tb tr').last().waitFor({timeout:3000});
  const assertScrollable = async () => {
    const state = await page.evaluate(() => ({
      height:document.scrollingElement.scrollHeight, viewport:innerHeight,
      blocked:[document.body,document.documentElement].some(el =>
        ['hidden','clip'].includes(getComputedStyle(el).overflowY))
    }));
    assert.ok(state.height > state.viewport * 2);
    assert.equal(state.blocked,false,'Unlocked page must allow vertical scrolling');
  };
  await assertScrollable();
  const browserName = page.context().browser().browserType().name();
  if (browserName === 'chromium') {
    const client = await page.context().newCDPSession(page);
    try {
      const touch = (type,y) => client.send('Input.dispatchTouchEvent', {
        type, touchPoints:y ? [{x:160,y}] : []
      });
      await touch('touchStart',470);
      for (let y=450; y>=150; y-=30) await touch('touchMove',y);
      await touch('touchEnd');
    } finally {
      await client.detach();
    }
  } else if (!mobileWebKit) {
    await page.mouse.move(160,470);
    await page.mouse.wheel(0,360);
  }
  if (!mobileWebKit) await page.waitForFunction(() => scrollY > 60, null, {timeout:3000});
  await page.locator('[href="#managementFees"]').click();
  await page.locator('#addManagementFee').click();
  assert.ok(await page.locator('#feeDialog').isVisible());
  await page.goBack();
  await page.locator('#weeklyPending').waitFor({timeout:3000});
  assert.equal(await page.locator('dialog[open]').count(),0);
  await assertScrollable();
}

module.exports = {checkMobileScroll};
