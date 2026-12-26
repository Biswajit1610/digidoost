import { expect, test } from '@playwright/test';

test.describe('Digidoost English-First, Trilingual & Alarm PWA End-to-End Flow', () => {
  test('English-First App Entry, Dynamic BN/HI Switching, Light/Dark Contrast, Note+Alarm, Monthly Limit, Medicines, Calendar Day-Click, Debts & Phonebook', async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);
    const tag = testInfo.project.name.replace(/\s+/g, '').toLowerCase();
    const email = `e2e-${tag}-${Date.now()}@digidoost.in`;
    const password = 'Password@2026';

    // 1. Opening '/' renders App Sign In cleanly in English by default
    await page.goto('/');
    await expect(page.getByText('Sign In to App')).toBeVisible();

    // Switch language dynamically: BN -> Bengali, HI -> Hindi, then back to EN -> English
    await page.getByRole('button', { name: 'BN', exact: true }).click();
    await expect(page.getByText('অ্যাপে লগইন করুন')).toBeVisible();
    await page.getByRole('button', { name: 'HI', exact: true }).click();
    await expect(page.getByText('ऐप में लॉग इन करें')).toBeVisible();
    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await expect(page.getByText('Sign In to App')).toBeVisible();

    // Zero horizontal overflow across Desktop & Mobile viewports
    const entryOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(entryOverflow).toBeLessThanOrEqual(2);

    // Toggle Dark/Light Theme on Auth screen
    await page.getByLabel('Toggle theme').click();
    await expect(page.locator('html')).toHaveClass(/\bdark\b/);
    await page.getByLabel('Toggle theme').click();
    await expect(page.locator('html')).not.toHaveClass(/\bdark\b/);

    // 2. Register new account & complete onboarding in English
    await page.goto('/register');
    await page.getByPlaceholder('Biswajit Ruidas').fill('Biswajit Ruidas');
    await page.getByPlaceholder('you@example.com').fill(email);
    await page.getByPlaceholder('Min. 8 characters').fill(password);
    await page.getByRole('button', { name: /Create Account/i }).click();

    await page.waitForURL('**/onboarding');
    await expect(page.getByText('Personalize Your Companion')).toBeVisible();
    await page.getByRole('button', { name: /Launch My Workspace/i }).click();

    // 3. Dashboard loads in English with Notes First, Monthly Limit Wallet, Medicines & Calendar
    await page.waitForURL('**/dashboard');
    await expect(page.getByText('Total Balance')).toBeVisible();
    await expect(page.getByText('Your All-Day Companion')).toBeVisible();

    // Verify full Trilingual switching inside authenticated app shell: BN -> HI -> EN
    await page.getByRole('button', { name: 'BN', exact: true }).click();
    await expect(page.getByText('মোট ব্যালেন্স')).toBeVisible();
    await page.getByRole('button', { name: 'HI', exact: true }).click();
    await expect(page.getByText('कुल बैलेंस')).toBeVisible();
    await page.getByRole('button', { name: 'EN', exact: true }).click();
    await expect(page.getByText('Total Balance')).toBeVisible();

    const dashOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(dashOverflow).toBeLessThanOrEqual(2);

    // Check Dark Mode text contrast on authenticated Dashboard
    await page.getByLabel('Toggle theme').click();
    await expect(page.locator('html')).toHaveClass(/\bdark\b/);
    const darkContrastOk = await page.evaluate(() => {
      const h1 = document.querySelector('h1');
      if (!h1) return false;
      const color = getComputedStyle(h1).color;
      return color !== 'rgb(15, 23, 42)' && color !== 'rgb(0, 0, 0)';
    });
    expect(darkContrastOk).toBe(true);
    await page.getByLabel('Toggle theme').click();
    await expect(page.locator('html')).not.toHaveClass(/\bdark\b/);

    // 4. Create Handwritten Note + Alarm in /notes
    await page.goto('/notes');
    await page.getByRole('button', { name: /New Note & Alarm/i }).first().click();
    await page.getByPlaceholder(/Note Title/i).fill('Take Night Medicine at 9 PM');
    await page.getByPlaceholder(/Write your full note by hand/i).fill('Drink warm water with tablet');
    await page.getByRole('button', { name: /Save Note/i }).click();
    await expect(page.getByText('Take Night Medicine at 9 PM').first()).toBeVisible();

    // Verify Note automatically created an Alarm in /reminders
    await page.goto('/reminders');
    await expect(page.getByText('Take Night Medicine at 9 PM').first()).toBeVisible();

    // 5. Tasks creation + Quick Alarm
    await page.goto('/tasks');
    await page.getByRole('button', { name: /Add Task/i }).first().click();
    await page.getByPlaceholder(/Prepare monthly budget summary/i).fill('Send monthly office report');
    await page.getByRole('button', { name: /Create Task/i }).click();
    await expect(page.getByText('Send monthly office report').first()).toBeVisible();

    // 6. Monthly Limit Wallet + Expense Minus (-) + Income Plus (+) & Daily Ledger
    await page.goto('/finance');
    await page.getByPlaceholder(/Set Monthly Limit Amount/i).fill('10000');
    await page.getByRole('button', { name: /Set Monthly Limit/i }).click();
    await expect(page.getByText(/10,000\.00/).first()).toBeVisible();

    await page.getByRole('button', { name: /Expense Khata/i }).first().click();
    await page.getByPlaceholder('0.00', { exact: true }).fill('250.75');
    await page.getByPlaceholder(/Fresh groceries/i).fill('Rice and lentils groceries');
    await page.getByRole('button', { name: /Record Transaction/i }).click();
    await expect(page.getByText(/9,749\.25/).first()).toBeVisible();

    await page.getByRole('button', { name: /Addition Khata/i }).first().click();
    await page.getByPlaceholder('0.00', { exact: true }).fill('500');
    await page.getByPlaceholder(/Fresh groceries/i).fill('Bonus credit addition');
    await page.getByRole('button', { name: /Record Transaction/i }).click();
    await expect(page.getByText(/10,249\.25/).first()).toBeVisible();

    await page.getByRole('button', { name: /^Transactions$/i }).click();
    await expect(page.getByText('Rice and lentils groceries').first()).toBeVisible();

    // 6b. Dedicated Medicine Schedule + Alarm + Taken Log
    await page.goto('/medicines');
    await page.getByRole('button', { name: /Add Medicine/i }).first().click();
    await page.getByPlaceholder(/Blood Pressure Tablet/i).fill('Morning Vitamin D Capsule');
    await page.getByPlaceholder(/1 tablet/i).fill('1 capsule after breakfast');
    await page.getByRole('button', { name: /Save Medicine & Alarm/i }).click();
    await expect(page.getByText('Morning Vitamin D Capsule').first()).toBeVisible();
    await page.getByRole('button', { name: /Taken/i }).first().click();
    await expect(page.getByText('Taken').first()).toBeVisible();

    // 6c. Full Month Calendar Day Click (Tomorrow -> Morning-to-Night Chronological Plan)
    await page.goto('/calendar');
    await expect(page.locator('button[data-date]').first()).toBeVisible();
    const tomorrow = new Date(Date.now() + 86400_000);
    const pad2 = (n: number) => String(n).padStart(2, '0');
    const tomorrowStr = `${tomorrow.getFullYear()}-${pad2(tomorrow.getMonth() + 1)}-${pad2(tomorrow.getDate())}`;
    const tomorrowCell = page.locator(`button[data-date="${tomorrowStr}"]`);
    if ((await tomorrowCell.count()) === 0) {
      await page.getByLabel('Next month').click();
    }
    await page.locator(`button[data-date="${tomorrowStr}"]`).click();
    await page.getByPlaceholder(/Task or appointment title/i).fill('Doctor Clinic Checkup');
    await page.getByRole('button', { name: /Add to Day/i }).last().click();
    await expect(page.getByText('Doctor Clinic Checkup').first()).toBeVisible();

    // 7. Debt & Immutable Auditable Repayment
    await page.goto('/debts');
    await page.getByRole('button', { name: /Record Debt/i }).first().click();
    await page.getByPlaceholder('Contact Name').fill('Soumya');
    await page.getByPlaceholder(/Reason \/ Title/i).fill('Train ticket fare');
    await page.getByPlaceholder(/^Amount/i).fill('1000');
    await page.getByRole('button', { name: /Save Debt Record/i }).click();
    await expect(page.getByText('Train ticket fare').first()).toBeVisible();

    await page.getByRole('button', { name: /Record Repayment/i }).first().click();
    await page.getByPlaceholder('Repayment Amount').fill('400');
    await page.getByRole('button', { name: /Record Auditable Repayment/i }).click();
    await expect(page.getByText(/600\.00/).first()).toBeVisible();

    // 8. Mobile Hub: Upload .vcf Phonebook Contact ("Rahul") for WhatsApp/Call
    await page.goto('/mobile-hub');
    await expect(page.getByText('Phonebook Sync, WhatsApp, Camera, GPS & Alarms')).toBeVisible();
    await page.locator('input[type="file"][accept*=".vcf"]').setInputFiles({
      name: 'phonebook.vcf',
      mimeType: 'text/vcard',
      buffer: Buffer.from('BEGIN:VCARD\nVERSION:3.0\nFN:Rahul\nTEL:+919830099881\nEND:VCARD'),
    });
    await expect(page.getByText('Rahul').first()).toBeVisible();

    // 9. Optional Assistant Chat Route still works cleanly
    await page.goto('/chat');
    const chatInput = page.getByLabel('Chat input');
    const sendBtn = page.getByLabel('Send message');
    await chatInput.fill('Message Rahul on WhatsApp saying see you tomorrow');
    await sendBtn.click();
    await expect(page.locator('a[href*="wa.me/919830099881"]')).toBeVisible({ timeout: 15_000 });

    const chatOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth
    );
    expect(chatOverflow).toBeLessThanOrEqual(2);

    // 10. Return to Home Dashboard and verify Notes First, Remaining Wallet (10,249.25) & Today's Medicine are shown
    await page.goto('/dashboard');
    await expect(page.getByText(/Notes First & Quick Alarms/i).first()).toBeVisible();
    await expect(page.getByText(/10,249\.25/).first()).toBeVisible();
    await expect(page.getByText('Morning Vitamin D Capsule').first()).toBeVisible();

    // 11. Multi-Date Alarm Modal & Multi-Dose 3x Medicine Check
    await page.goto('/reminders');
    await page.getByRole('button', { name: /Multi-Date Event Alarm/i }).click();
    await page.getByPlaceholder(/Maa Birthday/i).fill('Family Anniversary');
    await page.getByRole('button', { name: /Save Alarm.*\(2\)/i }).click();
    await expect(page.getByText(/Family Anniversary/i).first()).toBeVisible();

    await page.goto('/medicines');
    await page.getByRole('button', { name: /Add Medicine/i }).first().click();
    await page.getByPlaceholder(/Blood Pressure Tablet/i).fill('Triple Dose Course');
    await page.getByRole('button', { name: '3x', exact: true }).click();
    await page.getByRole('button', { name: /Save Medicine & Alarm/i }).click();
    await expect(page.getByText('Triple Dose Course').first()).toBeVisible();

    // 12. Finance: Analytics (Cash vs Online) + Khata Budget + Over-Expense Non-Blocking + DUE -> Settle Due
    await page.goto('/finance');
    await page.getByRole('button', { name: /^Analytics$/i }).click();
    await expect(page.getByText(/Cash vs Online Transfer Analytics/i).first()).toBeVisible();
    await page.getByRole('button', { name: /Expense Khata/i }).first().click();
    await page.getByPlaceholder('0.00', { exact: true }).fill('1200');
    await page.getByPlaceholder(/Fresh groceries/i).fill('Pending Tuition Bill');
    await page.getByRole('button', { name: 'DUE', exact: true }).click();
    await page.getByRole('button', { name: /Record Transaction/i }).click();
    await page.getByRole('button', { name: /^Transactions$/i }).click();
    await expect(page.getByText('Pending Tuition Bill').first()).toBeVisible();
    await page.getByRole('button', { name: /Settle Due/i }).first().click();
    await expect(page.getByText('PAID', { exact: true }).first()).toBeVisible();

    await page.getByRole('button', { name: /^Budgets$/i }).click();
    await page.getByRole('button', { name: /Add Khata Budget/i }).click();
    await page.getByPlaceholder('Budget Name').fill('Grocery Ledger');
    await page.getByPlaceholder(/Limit \(/i).fill('100');
    await page.getByRole('button', { name: /Save Budget/i }).click();
    await expect(page.getByText(/Over-Expense/i).first()).toBeVisible();

    // 13. Mobile Hub: Receipt Photo Upload & WhatsApp Templates
    await page.goto('/mobile-hub');
    await page.locator('input[type="file"][accept="image/*"]').setInputFiles({
      name: 'receipt-proof.png',
      mimeType: 'image/png',
      buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]),
    });
    await page.getByPlaceholder('Amount (₹)').last().fill('330');
    await page.getByRole('button', { name: /Upload Receipt Photo & Save Expense/i }).click();
    await expect(page.getByText(/Uploaded Receipts & Document Proof/i)).toBeVisible();
    await expect(page.getByText(/Happy Birthday Wishes/i).first()).toBeVisible();

    // 14. Settings: Plan & Referrals Tab + Coupon Validation + Real Payment Request -> Admin Approval
    await page.goto('/settings');
    await page.getByRole('button', { name: /Plan & Referrals/i }).click();
    await expect(page.getByText(/30-Day Free Trial Active/i)).toBeVisible();
    const utrVal = `UTR${Date.now()}`;
    await page.getByRole('button', { name: /Upgrade Plan/i }).first().click();
    await page.getByPlaceholder(/WELCOME20/i).fill('WELCOME20');
    await page.getByRole('button', { name: /^Apply$/i }).click();
    await expect(page.getByText(/Coupon WELCOME20 applied/i)).toBeVisible();
    await page.getByPlaceholder(/Enter UTR/i).fill(utrVal);
    await page.getByRole('button', { name: /Submit for Approval/i }).click();
    await expect(page.getByText(/PENDING APPROVAL/i).first()).toBeVisible();

    // Admin approves the submitted payment via isolated Admin API (proxied through baseURL) so paid features unlock for Step 15
    const admLoginRes = await page.request.post('/api/v1/admin/auth/login', {
      data: { email: 'admin@digidoost.app', password: 'AdminPass123!' },
    });
    expect(admLoginRes.status()).toBe(200);
    const admTok = (await admLoginRes.json()).data.token as string;
    const payListRes = await page.request.get('/api/v1/admin/payments?status=PENDING_APPROVAL', {
      headers: { Authorization: `Bearer ${admTok}` },
    });
    const pendingItems = (await payListRes.json()).data.items as Array<{ id: string; utrReference: string }>;
    const myPay = pendingItems.find((p) => p.utrReference === utrVal);
    expect(myPay).toBeTruthy();
    const appRes = await page.request.post(`/api/v1/admin/payments/${myPay!.id}/approve`, {
      headers: { Authorization: `Bearer ${admTok}` },
      data: { reviewNote: 'E2E verified' },
    });
    expect(appRes.status()).toBe(200);
    await page.reload();
    await page.getByRole('button', { name: /Plan & Referrals/i }).click();
    await expect(page.getByText(/Active Paid Plan: BASIC_3Y/i)).toBeVisible();

    // 15. Hub-and-Spoke PDF Modules: Family Care + Encrypted Health Vault + Circle CRM + Wellness + Smart Voice Quick-Add
    await page.goto('/family-care');
    await page.getByRole('button', { name: /Add Family Profile/i }).click();
    await page.getByPlaceholder(/Name \(e\.g\., Father/i).fill('Dad Care');
    await page.getByRole('button', { name: /^Save$/i }).click();
    await page.getByRole('button', { name: /Profiles & Zero-UI/i }).click();
    await expect(page.getByText('Dad Care').first()).toBeVisible();
    await page.getByRole('button', { name: /Encrypted Health Vault/i }).click();
    await page.getByRole('button', { name: /Add Encrypted Record/i }).click();
    await page.getByPlaceholder(/Record Title/i).fill('E2E Vault Rx');
    await page.getByPlaceholder(/Private medical instructions/i).fill('Morning BP Dose 1 Tab');
    await page.getByRole('button', { name: /Save to Encrypted Vault/i }).click();
    await expect(page.getByText('Morning BP Dose 1 Tab').first()).toBeVisible();

    await page.goto('/circle');
    await page.getByRole('button', { name: /Add Person/i }).click();
    await page.getByPlaceholder('Full Name').fill('Uncle Raj');
    await page.getByRole('button', { name: /^Save$/i }).click();
    await expect(page.getByText('Uncle Raj').first()).toBeVisible();

    await page.goto('/wellness');
    await expect(page.getByText(/Work Hours & Stress vs Sleep Correlation/i)).toBeVisible();
    await page.getByRole('button', { name: /Save Wellness Log/i }).click();
    await expect(page.getByText(/Wellness log saved cleanly/i)).toBeVisible();

    // Smart Floating Voice/AI Multi-Module Quick-Add
    await page.getByRole('button', { name: /Voice \/ Quick-Add/i }).click();
    await page
      .getByPlaceholder(/Give Dad his BP pill/i)
      .fill('Give Dad his BP pill at 8 PM, spent 50 on groceries, and wish Uncle Raj happy birthday tomorrow');
    await page.getByRole('button', { name: /Smart Parse & Save/i }).click();
    await expect(page.getByText(/Auto-routed 3 action/i)).toBeVisible();
  });
});
