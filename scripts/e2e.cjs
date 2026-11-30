/**
 * Browser end-to-end check (optional developer tool, not part of `npm test`).
 * Needs Playwright with Chromium installed (not a project dependency) and the app being served:
 *   npm run build && npx vite preview --port 4173 &
 *   node scripts/e2e.cjs <screenshotDir> [baseUrl]
 * It loads the sample company, visits every tab, pastes a block into the grid, reloads to prove
 * persistence, downloads the Excel workbook, re-imports it, flips to dark mode and checks a phone width.
 * Phase 2 adds the Credit tab: summary figures, editing inputs and parameters, persistence, Excel round trip.
 * Phase 3 adds the Scenarios and Macro tabs: results table, exposures, shocks, macro entry with source and date,
 * the cost of funds link, the live fetch failing politely on a static host, and persistence.
 * Phase 4 adds the Fixed income tab: examples, price and yield both ways, a bill, the curve spread, the Excel
 * download, persistence and the tab working with no company.
 * Phase 5 adds the Valuation tab (DCF figures, blank inputs staying n.m., history fill, risk-free rate from a curve,
 * sensitivity grid, parameters, governance) and the Screener tab (ranking with reasons, gates, fictional examples,
 * edited parameters, Excel and CSV downloads, importing several Excel files at once, persistence).
 * Phase 6 and 7 add the Business or T-bills tab (equity and project views, typing with spaces, results with no
 * required return) and the Memos tab (cover page, change log, charts, lender view, Word download with pictures,
 * the investment memo section). Run just those with: E2E_ONLY=phase67 node scripts/e2e.cjs <dir> [baseUrl]
 */
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const OUT = process.argv[2] || '/tmp/bankerlens-e2e';
const BASE = process.argv[3] || 'http://localhost:4173/';
fs.mkdirSync(OUT, { recursive: true });

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, acceptDownloads: true, colorScheme: 'light' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  // The live fetch is expected to fail on a static preview server (no Netlify Function), so that one 404 is not an error.
  page.on('console', (m) => { if (m.type() === 'error' && !m.location().url.includes('/.netlify/functions/macro')) errors.push('console: ' + m.text() + ' ' + m.location().url); });
  const check = (name, ok, detail = '') => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? ' ' + detail : '')); if (!ok) process.exitCode = 1; };


  // ---- Phase 6 and 7: Business or T-bills tab and the Memos tab. Self contained: every number is typed here and checked by hand.
  const phase67 = async () => {
    const setN = async (label, value) => { const b = page.getByLabel(label, { exact: true }); await b.fill(value); await b.press('Enter'); await page.waitForTimeout(80); };
    const kp = (label) => page.locator('.summary .kpi', { hasText: label }).first().innerText();
    await page.locator('.company-btn', { hasText: 'Demo Foods' }).first().click();
    await page.click('role=tab[name=/^Business or T-bills/]');
    await page.waitForSelector('section[aria-label="Appraisal summary"]');
    const subs = await page.locator('nav[aria-label="Appraisal sections"] button').allInnerTexts();
    check('appraisal has the business, equity, project and Treasury bill views', subs.join('|') === 'Business cash flows|Equity view|Project view|Treasury bills', subs.join('|'));

    // Typing a source with spaces must keep the spaces (a controlled box used to eat them).
    await page.click('role=tab[name=/^Treasury bills/]');
    const src = page.getByLabel('Source of the typed Treasury bill rate');
    await src.click();
    await page.keyboard.type('CBN auction 25 Nov', { delay: 10 });
    check('a source typed with spaces keeps them', (await src.inputValue()) === 'CBN auction 25 Nov', await src.inputValue());

    // Equity view: price 100, dividend 10, sold in year 2 for 120. 130 x^2 + 10 x - 100 = 0 gives an IRR of 19.13%.
    await page.click('role=tab[name=/^Equity view/]');
    await setN('Price paid for the shares', '100');
    await setN('Dividend received in year 1', '10');
    await setN('Year the shares are sold', '2');
    await page.getByLabel('Sale value is taken from').selectOption({ label: 'A value typed in' });
    await setN('Sale value, typed in', '120');
    const prev = (await page.locator('table[aria-label="Equity cash flows"] tbody tr').allInnerTexts()).map((t) => t.replace(/\s+/g, ' '));
    check('the equity preview shows (100), 10 and 130', prev.length === 3 && prev[0].includes('(100)') && prev[1].endsWith(' 10') && prev[2].endsWith(' 130'), prev.join(' | '));
    await page.getByRole('button', { name: 'Use these in the cash flow table' }).click();
    check('the equity view IRR is 19.13%', (await kp('IRR')).includes('19.13%'), await kp('IRR'));
    // With a typed required return of 10%: -100 + 10/1.1 + 130/1.21 = 16.53
    await page.getByLabel('Required return comes from').selectOption({ index: 0 });
    await setN('Required return, typed in', '10');
    check('NPV at a typed required return of 10% is 17', (await kp('NPV at required return')).replace(/,/g, '').includes('17'), await kp('NPV at required return'));
    check('results show without needing a Treasury bill rate', (await page.locator('table[aria-label="Appraisal results"]').count()) === 1);

    // Project view: the required return can be the Valuation tab discount rate.
    await page.click('role=tab[name=/^Project view/]');
    await page.getByRole('button', { name: 'Use the Valuation tab discount rate as the required return' }).click();
    check('the project view takes the discount rate from the Valuation tab', (await page.getByText('(the discount rate on the Valuation tab)').count()) >= 1);
    await page.getByLabel('Required return comes from').selectOption({ index: 0 });

    // Memos: cover page, charts, lender view, change log.
    await page.click('role=tab[name=/^Memos/]');
    const sheet = page.locator('article.memo-sheet');
    await sheet.waitFor();
    check('the credit memo has a cover page with sign-off and a page break', (await sheet.getByText('Sign-off').count()) === 1 && (await sheet.locator('.memo-pagebreak').count()) === 1);
    check('the credit memo has three charts', (await sheet.locator('figure.memo-chart svg').count()) === 3, String(await sheet.locator('figure.memo-chart svg').count()));
    check('the credit memo compares the pricing with Treasury bills', (await sheet.getByText('Against Treasury bills').count()) === 1);
    const ver = page.locator('label.memo-field', { hasText: 'Version' }).locator('input').first();
    await ver.click();
    await ver.fill('');
    await page.keyboard.type('1.0 first draft', { delay: 10 });
    check('the version keeps its spaces and shows on the cover', (await ver.inputValue()) === '1.0 first draft' && (await sheet.getByText('1.0 first draft').count()) >= 1);
    await page.getByLabel('Note for the change log').fill('Start');
    await page.getByRole('button', { name: 'Record this version' }).click();
    check('recording a version shows the starting point', (await sheet.getByText('Starting point').count()) >= 1);
    check('nothing changed since it was recorded', (await sheet.getByText('No input has changed since version 1.0 first draft').count()) === 1);

    const [wd] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download Word (.docx)' }).click()]);
    const wfile = path.join(OUT, 'credit_memo.docx');
    await wd.saveAs(wfile);
    const wbytes = fs.readFileSync(wfile);
    check('the Word memo holds three chart pictures and a page break', wbytes.includes(Buffer.from('word/media/chart3.png')) && !wbytes.includes(Buffer.from('word/media/chart4.png')) && wbytes.includes(Buffer.from('w:type="page"')) && wbytes.includes(Buffer.from([0x89, 0x50, 0x4e, 0x47])), String(wbytes.length));
    check('the Word memo is named and not empty', /^Credit memo .*\.docx$/.test(wd.suggestedFilename()) && wbytes.length > 20000, wd.suggestedFilename());

    // Investment memo: its own cover, the charts and the Treasury bill section now that cash flows exist.
    await page.getByRole('tab', { name: 'Investment memo' }).click();
    check('the investment memo has its own cover', (await sheet.getByText('Investment memorandum', { exact: true }).count()) >= 1 && (await sheet.getByText('Valuation date', { exact: true }).count()) === 1);
    check('the investment memo has the financial charts', (await sheet.locator('figure.memo-chart svg').count()) >= 3);
    check('the investment memo has the Treasury bill section', (await sheet.getByText('Return against Treasury bills').count()) === 1);
    await page.screenshot({ path: path.join(OUT, 'memo_investment.png'), fullPage: true });

    // The change log and the appraisal inputs survive a reload.
    await page.reload();
    await page.waitForSelector('.company-list');
    await page.locator('.company-btn', { hasText: 'Demo Foods' }).first().click();
    await page.click('role=tab[name=/^Memos/]');
    check('the recorded version survives a reload', (await page.locator('article.memo-sheet').getByText('Starting point').count()) >= 1);
    await page.click('role=tab[name=/^Business or T-bills/]');
    check('the appraisal cash flows survive a reload', (await page.locator('table[aria-label="Appraisal results"]').count()) === 1);
    // Period length: turn the latest year into nine months, see it labelled everywhere, refuse a bad value, then put it back.
    await page.click('role=tab[name=/Financials/]');
    const months = page.getByLabel('Months covered by 2025');
    check('the Financials tab has a months row for each year', (await months.count()) === 1 && (await months.inputValue()) === '12');
    await months.click();
    await months.fill('13');
    await months.blur();
    check('a months value above 12 is refused', ((await months.getAttribute('class')) || '').includes('invalid'));
    await months.click();
    await months.fill('9');
    await months.blur();
    check('the year header shows (9M) after setting 9 months', (await page.locator('table.fin thead th').last().innerText()).includes('2025 (9M)'));
    await page.click('role=tab[name=/^Analysis/]');
    check('the Analysis tab labels the interim year', (await page.locator('table thead th', { hasText: '2025 (9M)' }).count()) >= 1);
    await page.click('role=tab[name=/^Memos/]');
    await page.getByRole('tab', { name: 'Credit memo' }).click();
    check('the credit memo says the year is annualised', (await page.locator('article.memo-sheet').getByText(/covers 9 months/).count()) >= 1);
    await page.reload();
    await page.waitForSelector('.company-list');
    await page.locator('.company-btn', { hasText: 'Demo Foods' }).first().click();
    await page.click('role=tab[name=/Financials/]');
    check('the months survive a reload', (await page.getByLabel('Months covered by 2025').inputValue()) === '9');
    const again = page.getByLabel('Months covered by 2025');
    await again.click();
    await again.fill('12');
    await again.blur();
    check('setting 12 months goes back to a full year', (await page.locator('table.fin thead th').last().innerText()).trim() === '2025');
  };

  await page.goto(BASE);
  await page.waitForSelector('.kpis');
  if (process.env.E2E_ONLY === 'phase67') {
    await phase67();
    check('no console or page errors', errors.length === 0, errors.join(' | '));
    await browser.close();
    return;
  }
  await page.screenshot({ path: path.join(OUT, 'analysis_light.png'), fullPage: true });
  const kpiText = await page.$$eval('.kpi', (els) => els.map((e) => e.innerText).join(' '));
  check('sample KPIs show 2025 values', kpiText.includes('17.3%') && kpiText.includes('2.39x') && kpiText.includes('1.32x'));

  await page.click('role=tab[name=/Red flags/]');
  await page.waitForSelector('.flag-list');
  check('flags tab lists 7 rule groups for the sample', (await page.$$eval('.flag', (e) => e.length)) === 7);
  await page.click('role=tab[name=/Financials/]');
  await page.waitForSelector('table.fin input.cell');
  await page.screenshot({ path: path.join(OUT, 'financials.png') });
  await page.click('role=tab[name=/Roadmap/]');

  // ---- Phase 2: Credit tab on the sample company
  const kpi = (label) => page.locator('.summary .kpi', { hasText: label }).first().innerText();
  await page.click('role=tab[name=/^Credit/]');
  await page.waitForSelector('.summary .kpis');
  check('credit summary: grade 6 and Stage 1 for the sample', (await kpi('Internal grade')).includes('6') && (await kpi('IFRS 9 stage')).includes('1'));
  check('credit summary: ECL 126.2 and minimum rate 24.61%', (await kpi('IFRS 9 ECL')).includes('126.2') && (await kpi('Minimum rate')).includes('24.61%'));
  check('credit summary: two policy checks fail for the sample', (await kpi('Checks failed')).startsWith('CHECKS FAILED\n2') || /2/.test(await kpi('Checks failed')));
  await page.screenshot({ path: path.join(OUT, 'credit_proposal.png'), fullPage: true });

  const dpd = page.getByLabel('Days past due today', { exact: true });
  await dpd.fill('120');
  await dpd.blur();
  check('120 days past due gives grade 10 and Stage 3', (await kpi('Internal grade')).includes('10') && (await kpi('IFRS 9 stage')).includes('3'));
  await dpd.fill('0');
  await dpd.blur();
  check('back to 0 days restores grade 6', (await kpi('Internal grade')).includes('6'));

  await page.getByRole('radio', { name: 'Not scored' }).first().click();
  check('an unscored qualitative factor marks the rating provisional', (await kpi('Internal grade')).includes('provisional'));
  await page.getByRole('radiogroup', { name: 'Management quality and succession' }).getByRole('radio', { name: '3', exact: true }).click();
  check('scoring it again removes the provisional flag', !(await kpi('Internal grade')).includes('provisional'));

  await page.click('role=tab[name=/^Assessment/]');
  await page.waitForSelector('text=5. CBN checks');
  check('assessment shows the ECL schedule and CBN checks', (await page.locator('text=Expected credit loss schedule').count()) === 1 && (await page.locator('text=Single obligor limit').count()) > 0);
  await page.locator('details.calc-group summary').first().click();
  check('every calculation section expands', (await page.locator('details.calc-group[open] .formula').count()) > 0);
  await page.screenshot({ path: path.join(OUT, 'credit_assessment.png'), fullPage: true });

  await page.click('role=tab[name=/^Parameters/]');
  const wq = page.getByLabel('Weight of the quantitative score in the combined score', { exact: true });
  await wq.fill('50');
  await wq.blur();
  check('editing a parameter shows the edited marker', (await page.locator('.link-btn.edited').count()) === 1);
  await page.reload();
  await page.waitForSelector('.company-list');
  await page.click('role=tab[name=/^Credit/]');
  await page.click('role=tab[name=/^Parameters/]');
  check('edited parameter persists after reload', (await page.getByLabel('Weight of the quantitative score in the combined score', { exact: true }).inputValue()) === '50');
  check('parameter source is visible on request', await (async () => { await page.getByRole('button', { name: 'Source' }).first().click(); return (await page.locator('.source-text').count()) === 1; })());
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Reset all' }).click();
  check('reset all clears the edits', (await page.locator('.link-btn.edited').count()) === 0 && (await page.getByLabel('Weight of the quantitative score in the combined score', { exact: true }).inputValue()) === '70');


  // ---- Phase 3: Scenarios and Macro tabs on the sample company
  const scenRow = async (label) => (await page.locator('table.scen-table tr', { hasText: label }).first().innerText()).replace(/\s+/g, ' ');
  await page.click('role=tab[name=/^Scenarios/]');
  await page.waitForSelector('table.scen-table');
  check('scenarios: base grade 6 matches the Credit tab, downside is worse and upside better', /Internal grade 6 8 \+2 4 -2/.test(await scenRow('Internal grade')), await scenRow('Internal grade'));
  check('scenarios: base column shows no change against itself', !(await scenRow('Revenue')).includes('no change'));
  const upBefore = await scenRow('EBITDA');
  const fxcost = page.getByLabel('Share of cost of sales and operating expenses that moves with the dollar', { exact: true });
  await fxcost.fill('50');
  await fxcost.blur();
  check('entering a dollar linked cost share worsens the downside EBITDA', (await scenRow('EBITDA')) !== upBefore);
  const fxdebt = page.getByLabel('Share of borrowings in foreign currency', { exact: true });
  await fxdebt.fill('40');
  await fxdebt.blur();
  await page.screenshot({ path: path.join(OUT, 'scenarios.png'), fullPage: true });
  const dsh = page.getByLabel('Change in sales volume, Downside', { exact: true });
  await dsh.fill('-30');
  await dsh.blur();
  check('editing a downside shock marks it edited and changes the revenue', (await page.locator('td.edited').count()) === 1 && /Revenue 98,500 /.test(await scenRow('Revenue')));
  await page.getByRole('button', { name: 'Show which input lines changed' }).click();
  check('changed input lines are listed', (await page.locator('text=Trade and other receivables').count()) >= 1);
  await page.reload();
  await page.waitForSelector('.company-list');
  await page.click('role=tab[name=/^Scenarios/]');
  check('exposures and edited shocks persist after reload', (await fxcost.inputValue()) === '50' && (await dsh.inputValue()) === '-30');
  await page.getByRole('button', { name: 'Reset shocks' }).click();
  check('reset shocks clears the edits', (await page.locator('td.edited').count()) === 0 && (await dsh.inputValue()) === '-10');

  await page.click('role=tab[name=/^Macro/]');
  await page.waitForSelector('table.macro-table');
  check('macro: nothing is pre-filled', (await page.locator('table.macro-table td:has-text("No value")').count()) === 13);
  const tb = page.getByLabel('364-day Treasury bill yield, your value', { exact: true });
  await tb.fill('18.5');
  await tb.blur();
  check('a value without source and date is flagged', (await page.locator('text=needs source and date').count()) >= 1);
  await page.getByLabel('364-day Treasury bill yield, source', { exact: true }).fill('DMO auction result for the test');
  await page.getByLabel('364-day Treasury bill yield, as of date', { exact: true }).fill('2026-11-03');
  check('with source and date the flag goes and the value is in use', (await page.locator('text=needs source and date').count()) === 0 && (await page.locator('table.macro-table tr', { hasText: '364-day Treasury bill yield' }).innerText()).includes('18.5%'));
  await page.screenshot({ path: path.join(OUT, 'macro.png'), fullPage: true });
  await page.getByRole('button', { name: 'Fetch live data' }).click();
  await page.waitForSelector('.banner.error, .banner.info');
  check('live fetch on a static host fails politely and keeps manual values', /Netlify/.test(await page.locator('.banner').first().innerText()) && (await tb.inputValue()) === '18.5');
  await page.reload();
  await page.waitForSelector('.company-list');
  await page.click('role=tab[name=/^Macro/]');
  check('macro values persist after reload', (await page.getByLabel('364-day Treasury bill yield, your value', { exact: true }).inputValue()) === '18.5' && (await page.getByLabel('364-day Treasury bill yield, source', { exact: true }).inputValue()).startsWith('DMO'));

  // cost of funds follows the T-bill yield once the link is on
  await page.click('role=tab[name=/^Credit/]');
  await page.waitForSelector('.summary .kpis');
  const rateBefore = await kpi('Minimum rate');
  await page.click('role=tab[name=/^Parameters/]');
  const link = page.getByLabel('Take the cost of funds from a macro indicator (1 yes, 0 no)', { exact: true });
  await link.fill('1');
  await link.blur();
  const src = page.getByLabel('Indicator used for the cost of funds (1 Monetary Policy Rate, 2 364-day Treasury bill yield)', { exact: true });
  await src.fill('2');
  await src.blur();
  await page.click('role=tab[name=/^Proposal/]');
  check('turning the cost of funds link on moves the minimum rate', (await kpi('Minimum rate')) !== rateBefore, `${rateBefore} -> ${await kpi('Minimum rate')}`);
  await page.click('role=tab[name=/^Parameters/]');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Reset all' }).click();
  await page.click('role=tab[name=/^Macro/]');
  await page.getByRole('button', { name: 'Clear mine' }).first().click();
  check('clearing a macro value removes it', (await page.locator('table.macro-table td:has-text("No value")').count()) === 13);

  await page.click('text=+ New company');
  await page.waitForSelector('table.fin input.cell');
  await page.locator('input.cell[data-r="0"][data-c="0"]').focus();
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData('text/plain', '1,000\t1,200\n(600)\t700\n150\t180\n');
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await page.locator('input.cell[data-r="0"][data-c="0"]').blur();
  // The grid shows the formatted value once the cell has left edit mode. Give it a moment instead of racing it.
  await page.waitForFunction(() => document.querySelector('input.cell[data-r="0"][data-c="0"]').value === '1,000', null, { timeout: 3000 }).catch(() => {});
  const v = (r, c) => page.locator(`input.cell[data-r="${r}"][data-c="${c}"]`).inputValue();
  check('multi-cell paste fills the grid, including the focused cell', (await v(0, 0)) === '1,000' && (await v(1, 0)) === '-600' && (await v(2, 1)) === '180', JSON.stringify([await v(0, 0), await v(1, 0), await v(2, 1)]));

  await page.reload();
  await page.waitForSelector('.company-list');
  check('data persists after reload', (await page.$$eval('.company-name', (e) => e.length)) === 2);

  await page.click('.company-list li:first-child .company-btn');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download Excel', exact: true }).click()]);
  const file = path.join(OUT, 'downloaded.xlsx');
  await dl.saveAs(file);
  check('Excel download has the company name in the file name', /Demo_Foods/.test(dl.suggestedFilename()));

  const before = await page.$$eval('.company-name', (e) => e.length);
  await page.setInputFiles('input[type=file][accept=".xlsx"]', file);
  await page.waitForFunction((n) => document.querySelectorAll('.company-name').length === n + 1, before);
  check('downloaded workbook re-imports as a new company', true);
  await page.click('role=tab[name=/^Credit/]');
  await page.waitForSelector('.summary .kpis');
  check('imported company keeps its credit inputs (grade 6, ECL 126.2)', (await kpi('Internal grade')).includes('6') && (await kpi('IFRS 9 ECL')).includes('126.2'));


  // ---- Phase 4: Fixed income tab
  await page.click('role=tab[name=/^Fixed income/]');
  await page.waitForSelector('text=No instruments yet');
  check('fixed income starts empty: nothing is pre-filled', (await page.locator('nav[aria-label="Instruments"]').count()) === 0);
  await page.screenshot({ path: path.join(OUT, 'fixed_income_empty.png'), fullPage: true });
  await page.getByRole('button', { name: 'Load examples' }).click();
  await page.waitForSelector('.summary .kpis');
  const fk = (label) => page.locator('.summary .kpi', { hasText: label }).first().innerText();
  check('example bond: clean 80.4094, dirty 87.2572, yield 19.000%', (await fk('Clean price')).includes('80.4094') && (await fk('Dirty price')).includes('87.2572') && (await fk('Yield')).includes('19.000%'));
  check('example bond: modified duration 3.837, DV01 0.03348, position DV01 33,481', (await fk('Modified duration')).includes('3.837') && (await fk('DV01')).includes('0.03348') && (await fk('DV01')).includes('33,481'));
  check('example bond: spread to the fictional curve is -25.1 bp', (await fk('Spread to curve')).includes('-25.1 bp'));
  await page.screenshot({ path: path.join(OUT, 'fixed_income_bond.png'), fullPage: true });
  check('sensitivity table has 8 shifts', (await page.locator('section[aria-label="Price sensitivity"] tbody tr').count()) === 8);

  // Switching the quote to a clean price keeps the same instrument, then a new yield reprices it.
  await page.getByLabel('Quote given as').selectOption('clean');
  check('switching to a clean price quote keeps the yield', (await fk('Yield')).includes('19.000%') && (await page.getByLabel('Quote', { exact: true }).inputValue()).startsWith('80.4094'));
  await page.getByLabel('Quote given as').selectOption('yield');
  const q = page.getByLabel('Quote', { exact: true });
  await q.fill('20');
  await q.blur();
  const cleanAt20 = parseFloat((await fk('Clean price')).replace(/[^0-9.]/g, '').slice(0, 7));
  check('a 20% yield gives a lower clean price', cleanAt20 > 0 && cleanAt20 < 80.4094, String(cleanAt20));
  await q.fill('19');
  await q.blur();

  // A bad date shows a plain message instead of numbers.
  const mat = page.getByLabel('Maturity date');
  await mat.fill('2026-01-01');
  check('maturity before settlement shows a message and no results', (await page.locator('.banner.info', { hasText: 'Maturity must be after settlement' }).count()) === 1 && (await page.locator('.summary .kpis').count()) === 0);
  await mat.fill('2034-05-15');
  await page.waitForSelector('.summary .kpis');

  // The bill and the Eurobond.
  await page.click('role=tab[name=/Example 182 day bill/]');
  await page.waitForSelector('.summary .kpis');
  check('example bill: price 90.7753, discount 18.500%, true yield 20.380%', (await fk('Price')).includes('90.7753') && (await fk('Discount rate')).includes('18.500%') && (await fk('True yield')).includes('20.380%'));
  check('example bill: modified duration 0.4526 and spread 304.8 bp', (await fk('Modified duration')).includes('0.4526') && (await fk('Spread to curve')).includes('304.8 bp'));
  await page.click('role=tab[name=/Example Eurobond 2031/]');
  await page.waitForSelector('.summary .kpis');
  check('example Eurobond: yield 9.842%, dirty 96.1271, no curve so no spread card', (await fk('Yield')).includes('9.842%') && (await fk('Dirty price')).includes('96.1271') && (await page.locator('.summary .kpi', { hasText: 'Spread to curve' }).count()) === 0);

  // Curves: edit a point and watch the bond spread move.
  await page.click('role=tab[name=/Example naira bond 2034/]');
  await page.waitForSelector('.summary .kpis');
  const p2 = page.getByLabel('Example naira curve (fictional) point 3 yield');
  await p2.fill('20');
  await p2.blur();
  check('editing a curve point moves the spread', !(await fk('Spread to curve')).includes('-25.1 bp'));
  await p2.fill('19');
  await p2.blur();
  check('restoring the point restores the spread', (await fk('Spread to curve')).includes('-25.1 bp'));
  // The example curves carry a fixed as-of date that goes stale (the app warns after 14 days), so give each one today's date first.
  {
    const now = new Date();
    const todayLocal = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const dateBoxes = page.getByLabel('Curve as of date');
    for (let i = 0; i < (await dateBoxes.count()); i++) {
      await dateBoxes.nth(i).fill(todayLocal);
      await dateBoxes.nth(i).blur();
    }
  }
  check('the curve shows no warnings while source and date are set', (await page.locator('section[aria-label="Benchmark curves"] .tag.warn').count()) === 0);

  // Excel download.
  const [fiDl] = await Promise.all([page.waitForEvent('download'), page.getByRole('region', { name: 'Instrument inputs' }).getByRole('button', { name: 'Download Excel', exact: true }).click()]);
  const fiFile = path.join(OUT, 'fixed_income.xlsx');
  await fiDl.saveAs(fiFile);
  check('fixed income Excel download is named after the instrument', /Example_naira_bond_2034_fixed_income\.xlsx/.test(fiDl.suggestedFilename()), fiDl.suggestedFilename());
  check('fixed income Excel file is not empty', fs.statSync(fiFile).size > 5000);


  // ---- Phase 5: Valuation tab
  await page.click('role=tab[name=/^Valuation/]');
  await page.waitForSelector('.summary .kpis');
  const vk = (label) => page.locator('.summary .kpi', { hasText: label }).first().innerText();
  const setBox = async (label, value) => { const b = page.getByLabel(label, { exact: true }); await b.fill(value); await b.press('Enter'); await page.waitForTimeout(80); };
  check('valuation: fictional sample gives equity value 7,312 and a 22.74% discount rate', (await vk('Equity value (DCF)')).includes('7,312') && (await vk('Discount rate')).includes('22.74%'), (await vk('Equity value (DCF)')).replace(/\n/g, ' '));
  check('valuation: DCF is 78.2% below the fictional market value and the screen score is 40', (await vk('DCF against market')).includes('-78.2%') && (await vk('Screen score')).includes('40'), (await vk('DCF against market')).replace(/\n/g, ' '));
  await page.screenshot({ path: path.join(OUT, 'valuation_inputs_light.png'), fullPage: true });

  await setBox('Share price', '');
  check('clearing the share price removes the market comparison but keeps the DCF', (await vk('DCF against market')).includes('n.m.') && (await vk('Equity value (DCF)')).includes('7,312'));
  await setBox('Share price', '14');
  check('restoring the price restores the comparison', (await vk('DCF against market')).includes('-78.2%'));

  await setBox('Revenue growth, year 3', '');
  check('a blank forecast input gives n.m. and says what is missing', (await vk('Equity value (DCF)')).includes('n.m.') && (await page.locator('text=1 input is missing').count()) === 1);
  await setBox('Revenue growth, year 3', '12');
  check('restoring it restores the value', (await vk('Equity value (DCF)')).includes('7,312'));

  await setBox('Terminal growth rate', '25');
  const failedChecks = (await vk('DCF checks failed')).replace(/\n/g, ' ');
  check('terminal growth above the discount rate gives n.m. and failed checks', (await vk('Equity value (DCF)')).includes('n.m.') && /[1-9]/.test(failedChecks.split('of')[0]), failedChecks);
  await setBox('Terminal growth rate', '7');
  check('terminal growth back to 7% restores the value and the checks', (await vk('Equity value (DCF)')).includes('7,312') && (await vk('DCF checks failed')).includes('0'));

  await page.getByLabel('Board independence and governance record', { exact: true }).selectOption('');
  check('an unscored governance factor marks the screen score provisional', (await vk('Screen score')).includes('provisional'));
  await page.getByLabel('Board independence and governance record', { exact: true }).selectOption('3');
  check('scoring it clears the provisional mark', !(await vk('Screen score')).includes('provisional'));

  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Clear forecast' }).click();
  check('clearing the forecast removes the DCF', (await vk('Equity value (DCF)')).includes('n.m.'));
  await page.getByRole('button', { name: 'Fill blanks from history' }).click();
  const filled = [await page.getByLabel('Revenue growth, year 1', { exact: true }).inputValue(), await page.getByLabel('EBIT margin, year 1', { exact: true }).inputValue(), await page.getByLabel('Tax rate on operating profit', { exact: true }).inputValue()];
  check('filling from history fills the growth, margin and tax inputs', filled.every((x) => x !== '') && Math.abs(Number(filled[1]) - 9.54) < 0.01 && Number(filled[2]) === 30, filled.join(' | '));
  check('filling from history never sets terminal growth, so the DCF still waits for it', (await page.getByLabel('Terminal growth rate', { exact: true }).inputValue()) === '' && (await vk('Equity value (DCF)')).includes('n.m.'));
  await setBox('Terminal growth rate', '7');
  check('with terminal growth typed in the history based DCF works', !(await vk('Equity value (DCF)')).includes('n.m.'));

  // risk-free rate from a curve typed on the Fixed income tab (the examples loaded earlier)
  await page.getByLabel('Curve for the risk-free rate').selectOption({ index: 1 });
  await page.getByLabel('Tenor in years').fill('5');
  check('the helper shows the rate it reads off the curve', (await page.locator('.curve-helper', { hasText: 'Reads' }).count()) === 1);
  await page.getByRole('button', { name: 'Use this rate' }).click();
  await page.waitForTimeout(100);
  check('using it stores the rate, its source and the curve date', (await page.getByLabel('Risk-free rate: source').inputValue()).includes('read at 5 years') && (await page.getByLabel('Risk-free rate: as-of date (YYYY-MM-DD)').inputValue()) !== '' && (await page.getByLabel('Risk-free rate', { exact: true }).inputValue()) !== '');

  await page.click('role=tab[name=/^DCF/]');
  await page.waitForSelector('table.sens');
  check('the DCF tab shows two sensitivity grids with a base case cell each', (await page.locator('table.sens').count()) === 2 && (await page.locator('table.sens td.base-cell').count()) === 2);
  check('the forecast table runs to year 5', (await page.locator('.assessment table').first().locator('th', { hasText: 'Year 5' }).count()) === 1);
  check('the checks list shows the five DCF checks', (await page.locator('ul[aria-label="DCF checks"] li').count()) === 5);
  await page.screenshot({ path: path.join(OUT, 'valuation_dcf_light.png'), fullPage: true });

  await page.click('role=tab[name=/^Parameters/]');
  await setBox('Step between discount rates in the DCF sensitivity grid', '2');
  check('editing a valuation parameter shows on the tab', (await page.locator('.tab .count.info').count()) >= 1 && (await page.locator('text=edited, reset').count()) === 1);
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Reset all', exact: true }).click();
  check('reset all clears the valuation parameter edits', (await page.locator('text=edited, reset').count()) === 0);

  // ---- Phase 5: Screener tab
  await page.click('role=tab[name=/^Screener/]');
  await page.waitForSelector('section[aria-label="Cash flow screen"]');
  check('the screener lists every company entered', (await page.locator('tr.screen-row').count()) === 3, String(await page.locator('tr.screen-row').count()));
  await page.getByRole('button', { name: 'Load fictional examples' }).click();
  await page.waitForSelector('tr.screen-row >> nth=4');
  const firstRow = await page.locator('tr.screen-row').first().innerText();
  check('with the fictional examples the strong cash generator ranks first', firstRow.includes('Northern Cement') && firstRow.trim().startsWith('1'), firstRow.replace(/\s+/g, ' '));
  const sections = await page.locator('tr.screen-section').allInnerTexts();
  check('the ranking has a Ranked section followed by a Fail a gate section', sections.length >= 2 && /Ranked/.test(sections[0]) && /Fail a gate/.test(sections[1]), sections.join(' | ').replace(/\s+/g, ' '));
  check('the load examples button goes once they are there', (await page.getByRole('button', { name: 'Load fictional examples' }).count()) === 0);
  await page.locator('tr.screen-row .link-btn', { hasText: 'Northern Cement' }).click();
  const detail = await page.locator('tr.screen-detail').innerText();
  check('selecting a company shows why it scores as it does', detail.includes('What helps the score') && detail.includes('Free cash flow') && detail.includes('Screen score'));
  await page.screenshot({ path: path.join(OUT, 'screener_light.png'), fullPage: true });

  await page.click('role=tab[name=/^Parameters/]');
  const hard = 'List a company that fails a gate below the ones that pass them all (1 yes, 0 no)';
  await setBox(hard, '0');
  await page.click('role=tab[name=/^Ranking/]');
  const afterSections = await page.locator('tr.screen-section').allInnerTexts();
  check('with hard gates off nobody is listed as failing a gate', afterSections.length === sections.length - 1 && !afterSections.join(' ').includes('Fail a gate'), afterSections.join(' | ').replace(/\s+/g, ' '));
  await page.click('role=tab[name=/^Parameters/]');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Reset all', exact: true }).click();
  await page.click('role=tab[name=/^Ranking/]');
  check('reset restores the gates', (await page.locator('tr.screen-section').count()) === sections.length);

  const [scrDl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download screen as Excel', exact: true }).click()]);
  const scrFile = path.join(OUT, 'screener.xlsx');
  await scrDl.saveAs(scrFile);
  check('screener Excel download is named and not empty', /BankerLens_cash_flow_screen\.xlsx/.test(scrDl.suggestedFilename()) && fs.statSync(scrFile).size > 5000, scrDl.suggestedFilename());
  const [csvDl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download screen as CSV', exact: true }).click()]);
  const csvFile = path.join(OUT, 'screener.csv');
  await csvDl.saveAs(csvFile);
  const csvText = fs.readFileSync(csvFile, 'utf8');
  check('screener CSV has a header and one line per company', /BankerLens_cash_flow_screen\.csv/.test(csvDl.suggestedFilename()) && csvText.split('\r\n').filter(Boolean).length === 6 && csvText.includes('Northern Cement'));

  // Open the valuation from the ranking, then import several Excel files at once.
  await page.getByRole('button', { name: 'Open valuation' }).first().click();
  await page.waitForSelector('.summary .kpis');
  check('Open valuation switches to that company on the Valuation tab', (await page.locator('.summary h2', { hasText: 'Valuation' }).count()) === 1 && (await page.locator('.company-list li.active, .company-list .active').count()) >= 1);
  const beforeMany = await page.$$eval('.company-name', (e) => e.length);
  await page.setInputFiles('input[type=file][accept=".xlsx"]', [file, file]);
  await page.waitForFunction((n) => document.querySelectorAll('.company-name').length === n + 2, beforeMany);
  check('importing two Excel files at once adds two companies and opens the Screener', (await page.locator('section[aria-label="Cash flow screen"]').count()) === 1);
  check('the import message names both', (await page.locator('.toast').innerText()).includes('Imported 2 companies'));
  await page.reload();
  await page.waitForSelector('.company-list');
  await page.click('role=tab[name=/^Screener/]');
  check('the screener works again after a reload', (await page.locator('tr.screen-row').count()) === 7, String(await page.locator('tr.screen-row').count()));

  await phase67();

  // Persistence and the tab without a company.
  await page.reload();
  await page.waitForSelector('.company-list');
  await page.click('role=tab[name=/^Fixed income/]');
  check('instruments persist after reload', (await page.locator('nav[aria-label="Instruments"] button').count()) === 3);
  const keep = await page.evaluate(() => localStorage.getItem('bankerlens:v1'));
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('bankerlens:v1'));
    s.companies = [];
    s.activeId = null;
    localStorage.setItem('bankerlens:v1', JSON.stringify(s));
  });
  await page.reload();
  await page.waitForSelector('role=tab[name=/^Fixed income/]');
  await page.click('role=tab[name=/^Fixed income/]');
  await page.waitForSelector('.summary .kpis');
  check('Fixed income works with no company', (await fk('Yield')).includes('%'));
  await page.click('role=tab[name=/^Credit/]');
  check('company tabs explain that no company is selected', (await page.locator('.empty-state', { hasText: 'No company selected' }).count()) === 1);
  await page.evaluate((k) => localStorage.setItem('bankerlens:v1', k), keep);
  await page.reload();
  await page.waitForSelector('.company-list');

  // Delete one instrument.
  await page.click('role=tab[name=/^Fixed income/]');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Delete', exact: true }).first().click();
  check('deleting an instrument removes it', (await page.locator('nav[aria-label="Instruments"] button').count()) === 2);

  await page.click('role=tab[name=/Analysis/]');
  await page.getByRole('button', { name: 'Switch light / dark' }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT, 'analysis_dark.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(300);
  check('no horizontal overflow at phone width', (await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 0);
  await page.screenshot({ path: path.join(OUT, 'mobile.png') });
  for (const sub of ['Proposal', 'Assessment', 'Parameters']) {
    await page.click('role=tab[name=/^Credit/]');
    await page.click(`role=tab[name=/^${sub}/]`);
    await page.waitForTimeout(200);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(`no horizontal overflow on Credit ${sub} at phone width`, over <= 0, `(over by ${over}px)`);
    await page.screenshot({ path: path.join(OUT, `mobile_credit_${sub.toLowerCase()}.png`), fullPage: true });
  }

  for (const sub of ['Inputs', 'DCF', 'Parameters']) {
    await page.click('role=tab[name=/^Valuation/]');
    await page.click(`role=tab[name=/^${sub}/]`);
    await page.waitForTimeout(200);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(`no horizontal overflow on Valuation ${sub} at phone width`, over <= 0, `(over by ${over}px)`);
    await page.screenshot({ path: path.join(OUT, `mobile_valuation_${sub.toLowerCase()}.png`), fullPage: true });
  }

  for (const tabName of ['Scenarios', 'Screener', 'Macro', 'Fixed income']) {
    await page.click(`role=tab[name=/^${tabName}/]`);
    await page.waitForTimeout(200);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check(`no horizontal overflow on ${tabName} at phone width`, over <= 0, `(over by ${over}px)`);
    await page.screenshot({ path: path.join(OUT, `mobile_${tabName.toLowerCase().replace(' ', '_')}.png`), fullPage: true });
  }

  check('no console or page errors', errors.length === 0, errors.join(' | '));
  await browser.close();
})().catch((e) => { console.error('E2E FAILED', e); process.exit(1); });
