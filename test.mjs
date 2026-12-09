// Tests for the static planner: engine figures + HTML id coverage.
// Run: node test.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const dir = dirname(fileURLToPath(import.meta.url));
const js = readFileSync(join(dir, 'app.js'), 'utf8');
const html = readFileSync(join(dir, 'index.html'), 'utf8');

const ctx = vm.createContext({ console });
vm.runInContext(js, ctx);

let pass = 0, fail = 0;
function check(name, cond, got) {
  if (cond) { pass++; console.log('PASS  ' + name); }
  else { fail++; console.log('FAIL  ' + name + '  -> ' + JSON.stringify(got)); }
}
function run(code) { return vm.runInContext(code, ctx); }

// --- engine: default plan (Dublin couple, €110k, €450k, €25k tax) ---
const plan = run(`depositPlan({ price: 450000, monthlySaving: 1600, combinedGrossIncome: 110000, taxPaidFourYears: 25000, firstTimeBuyer: true, isNewBuild: true, county: 'Dublin' })`);
check('plan: deposit €45,000', plan.deposit === 45000, plan.deposit);
check('plan: HTB €25,000 (limited by tax)', plan.helpToBuy.amount === 25000, plan.helpToBuy);
check('plan: cash deposit €20,000', plan.cashDepositNeeded === 20000, plan.cashDepositNeeded);
check('plan: max mortgage €440,000', plan.maxMortgage === 440000, plan.maxMortgage);
check('plan: FHS €0 (no gap at €110k)', plan.firstHomeScheme.funding === 0, plan.firstHomeScheme);
check('plan: route B mortgage €405,000', plan.routes[1].mortgage === 405000, plan.routes[1]);
check('plan: route B repayment €1,729', plan.routes[1].monthlyRepayment === 1729, plan.routes[1]);

// --- HTB caps ---
check('HTB caps at €35,000', run(`helpToBuy({ price: 450000, taxPaidFourYears: 40000, firstTimeBuyer: true, isNewBuild: true, contractDate: '2027-06-01' }).amount`) === 35000);
check('HTB €30,000 cap before 7 Oct 2026', run(`helpToBuy({ price: 450000, taxPaidFourYears: 40000, firstTimeBuyer: true, isNewBuild: true, contractDate: '2026-09-01' }).amount`) === 30000);
check('HTB €0 for second-hand', run(`helpToBuy({ price: 450000, taxPaidFourYears: 40000, firstTimeBuyer: true, isNewBuild: false }).amount`) === 0);

// --- FHS ---
check('FHS €90,000 when mortgage €315k', run(`firstHomeScheme({ price: 450000, county: 'Dublin', maxMortgage: 315000, deposit: 45000, helpToBuyAmount: 35000 }).funding`) === 90000);
check('FHS service charge year 6 on €90k = €1,575', run(`firstHomeScheme({ price: 450000, county: 'Dublin', maxMortgage: 315000, deposit: 45000, helpToBuyAmount: 35000 }).serviceChargeFromYear6`) === 1575);

// --- savings forecast (hybrid, 24 months) ---
const fc = run(`savingsForecast({ monthlyTotal: 1600, months: 24, mortgageSaverMonthly: 210, superSaverEachMonthly: 695 })`);
check('forecast 24m total incl grant €40,346', fc.totalIncludingGrant === 40346, fc);
check('forecast 24m after DIRT €39,006', fc.totalAfterDirt === 39006, fc.totalAfterDirt);

// --- months to reach ---
check('months to €20,000 (boi-mix) = 13', run(`monthsToReach({ monthlyTotal: 1600, target: 20000, mortgageSaverMonthly: 210, superSaverEachMonthly: 695 }).months`) === 13);
check('months to €10,000 (boi-mix) = 7', run(`monthsToReach({ monthlyTotal: 1600, target: 10000, mortgageSaverMonthly: 210, superSaverEachMonthly: 695 }).months`) === 7);
check('months to €45,000 (boi-mix) = 28', run(`monthsToReach({ monthlyTotal: 1600, target: 45000, mortgageSaverMonthly: 210, superSaverEachMonthly: 695 }).months`) === 28);

// --- worked examples ---
const sinead = run(`depositPlan({ price: 320000, monthlySaving: 600, combinedGrossIncome: 55000, taxPaidFourYears: 22000, firstTimeBuyer: true, isNewBuild: true, county: 'Cork City' })`);
check('Sinéad: max mortgage €220,000', sinead.maxMortgage === 220000, sinead.maxMortgage);
check('Sinéad: HTB €22,000', sinead.helpToBuy.amount === 22000, sinead.helpToBuy);
check('Sinéad: FHS €64,000', sinead.firstHomeScheme.funding === 64000, sinead.firstHomeScheme);
check('Sinéad: cash deposit €10,000', sinead.cashDepositNeeded === 10000, sinead.cashDepositNeeded);
check('Sinéad: €4,000 gap left', sinead.firstHomeScheme.gap - sinead.firstHomeScheme.funding === 4000, sinead.firstHomeScheme);
const tomas = run(`depositPlan({ price: 340000, monthlySaving: 1200, combinedGrossIncome: 78000, taxPaidFourYears: 21000, firstTimeBuyer: true, isNewBuild: false, county: 'Limerick' })`);
check('Tomás: HTB €0 second-hand', tomas.helpToBuy.amount === 0, tomas.helpToBuy);
check('Tomás: cash deposit €34,000', tomas.cashDepositNeeded === 34000, tomas.cashDepositNeeded);
check('Tomás: months to €34,000 at €1,200/mo = 28', run(`methodMonthsToReach('own', 1200, 34000, 0.025)`) === 28, run(`methodMonthsToReach('own', 1200, 34000, 0.025)`));

// --- repayment ---
check('repayment €405,000 @3.10% 30y = €1,729', Math.round(run(`monthlyRepayment(405000, 0.031, 30)`)) === 1729);
check('repayment €315,000 @3.10% 30y = €1,345', Math.round(run(`monthlyRepayment(315000, 0.031, 30)`)) === 1345);
check('repayment €405,000 @3.10% 35y = €1,581', Math.round(run(`monthlyRepayment(405000, 0.031, 35)`)) === 1581);

// --- Daft link parsing ---
const d1 = run(`parseDaftUrl('https://www.daft.ie/for-sale/detached-house-rathmines-dublin-6/12345678')`);
check('daft: Dublin house parsed', d1.ok && d1.id === '12345678' && d1.type === 'house' && d1.county === 'Dublin', d1);
const d2 = run(`parseDaftUrl('https://www.daft.ie/for-sale/apartment-blackrock-cork-city/87654321?searchSource=buy')`);
check('daft: Cork City apartment parsed', d2.ok && d2.id === '87654321' && d2.type === 'apartment' && d2.county === 'Cork City', d2);
const d3 = run(`parseDaftUrl('https://www.daft.ie/for-sale/house-ballincollig-cork/55544433')`);
check('daft: Cork County house parsed', d3.ok && d3.type === 'house' && d3.county === 'Cork County', d3);
const d4 = run(`parseDaftUrl('www.daft.ie/for-sale/semi-detached-house-salthill-galway-city/99988877')`);
check('daft: no scheme still parses, Galway City', d4.ok && d4.county === 'Galway City', d4);
check('daft: MyHome link rejected', run(`parseDaftUrl('https://www.myhome.ie/residential/dublin/house-for-sale?maxprice=500000')`).ok === false);
check('daft: link without ad id rejected', run(`parseDaftUrl('https://www.daft.ie/for-sale/dublin')`).ok === false);
check('daft: empty rejected', run(`parseDaftUrl('')`).ok === false);
const dHome = run(`depositPlan({ price: 450000, monthlySaving: 1600, combinedGrossIncome: 110000, taxPaidFourYears: 25000, firstTimeBuyer: true, isNewBuild: true, county: 'Dublin' })`);
check('daft home: new build cash deposit €20,000', dHome.cashDepositNeeded === 20000, dHome);
const dHome2 = run(`depositPlan({ price: 450000, monthlySaving: 1600, combinedGrossIncome: 110000, taxPaidFourYears: 25000, firstTimeBuyer: true, isNewBuild: false, county: 'Dublin' })`);
check('daft home: second-hand cash deposit €45,000', dHome2.cashDepositNeeded === 45000, dHome2);

// --- budget ---
const b = run(`monthlyBudget({ takeHomePay: 3800, rentAndBills: 500, foodAndOther: 150, familySupport: 1000, investment: 350, depositSaving: 800 })`);
check('budget: leftover €1,000', b.leftover === 1000, b);

// --- saving methods: 12-month balances at €1,600/mo (from the Space audit) ---
// Deposits at the start of each month (the tested engine's convention):
// €1,600/mo for 12 months at 2.50% = €19,460 gross, €174 interest after DIRT.
check('own saver 12m @2.5% ≈ €19,376', Math.abs(run(`methodForecast('own', 1600, 12, 0.025).balance`) - 19376) <= 2, run(`methodForecast('own', 1600, 12, 0.025)`));
check('supersavers 12m ≈ €19,411', Math.abs(run(`methodForecast('supersavers', 1600, 12, 0.025).balance`) - 19411) <= 2, run(`methodForecast('supersavers', 1600, 12, 0.025)`));
check('boi-mix 12m ≈ €19,402', Math.abs(run(`methodForecast('boi-mix', 1600, 12, 0.025).balance`) - 19402) <= 2, run(`methodForecast('boi-mix', 1600, 12, 0.025)`));
check('no-interest 12m = €19,200', run(`methodForecast('none', 1600, 12, 0.025).balance`) === 19200);

// --- HTML id coverage: every el('...') / getElementById in app.js must exist ---
const ids = new Set();
for (const m of js.matchAll(/el\('([^']+)'\)/g)) ids.add(m[1]);
for (const m of js.matchAll(/getElementById\('([^']+)'\)/g)) ids.add(m[1]);
for (const m of js.matchAll(/data-maths="([^"]+)"/g)) ids.add(m[1]);
let missing = [];
for (const id of ids) {
  if (!html.includes('id="' + id + '"')) missing.push(id);
}
check('all JS-referenced ids exist in index.html (' + ids.size + ' ids)', missing.length === 0, missing);
// every data-term used must have a definition
const termsUsed = new Set([...html.matchAll(/data-term="([^"]+)"/g)].map(m => m[1]));
const termsMissing = [...termsUsed].filter(t => !run(`TERMS['${t}']`));
check('all tap-a-word terms have definitions (' + termsUsed.size + ' terms)', termsMissing.length === 0, termsMissing);
// data-step values valid
const steps = [...html.matchAll(/data-step="(\d)"/g)].map(m => Number(m[1]));
check('all step links point at steps 1–7', steps.every(s => s >= 1 && s <= 7), steps);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
