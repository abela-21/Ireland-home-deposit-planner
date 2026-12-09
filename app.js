/* Ireland Home Deposit Planner — all client-side, no dependencies.
   Maths ported from the tested engine (figures checked 9 December 2026).
   General information only — not financial, tax or legal advice. */
'use strict';

/* ================= engine (ported from logic.mjs) ================= */
var DIRT_RATE = 0.33;
var BOI = {
  superSaver: { firstYear: 0.03, firstYearCap: 30000, afterFirstYear: 0.02, afterFirstYearHigh: 0.005, afterFirstYearThreshold: 29999, maxMonthly: 2500 },
  mortgageSaver: { low: 0.02, lowCap: 14999, high: 0.005, grantGross: 2000, grantNet: 1340, minMonthly: 200, maxMonthly: 2500, minMonths: 6, minTotal: 5000, drawdownWindowMonths: 30 },
  instantAccess: 0.001
};
var HTB = { cap: 35000, capFrom: '2026-10-07', capTo: '2029-12-31', previousCap: 30000, maxPrice: 500000, maxShareOfPrice: 0.10, minMortgageLtv: 0.70, liveInYears: 5 };
var FHS = {
  maxShare: 0.30, maxShareWithHtb: 0.20, minShare: 0.025, minFunding: 10000,
  serviceCharge: [ { from: 6, to: 15, rate: 0.0175 }, { from: 16, to: 29, rate: 0.0215 }, { from: 30, to: 99, rate: 0.0285 } ],
  priceCeilings: { 'Dublin': 500000, 'Cork City': 500000, 'Wicklow': 500000, 'Cork County': 450000, 'Galway County': 450000, 'Limerick': 450000 },
  defaultCeiling: 450000
};
var CENTRAL_BANK = { maxLti: 4, maxLtv: 0.90, minDepositShare: 0.10 };
var STAMP_DUTY_RATE = 0.01;

function eur(n) { return Math.round(n); }
function monthlyRepayment(principal, annualRate, years) {
  var r = annualRate / 12, n = years * 12;
  if (r === 0) return principal / n;
  return principal * r / (1 - Math.pow(1 + r, -n));
}
function helpToBuy(o) {
  var reasons = [];
  if (!o.firstTimeBuyer) reasons.push('All buyers on the mortgage must be first-time buyers.');
  if (!o.isNewBuild) reasons.push('Help to Buy is only for new builds and self-builds, not second-hand homes.');
  if (o.price > HTB.maxPrice) reasons.push('Price ' + fmtEur(o.price) + ' is over the ' + fmtEur(HTB.maxPrice) + ' Help to Buy cap.');
  var eligible = reasons.length === 0;
  var cap = o.contractDate && o.contractDate < HTB.capFrom ? HTB.previousCap : HTB.cap;
  var amount = eligible ? Math.max(0, Math.min(cap, o.price * HTB.maxShareOfPrice, o.taxPaidFourYears)) : 0;
  return {
    eligible: eligible, reasons: reasons, cap: cap,
    tenPercentOfPrice: eur(o.price * HTB.maxShareOfPrice),
    taxPaidFourYears: o.taxPaidFourYears, amount: eur(amount),
    limitedBy: !eligible ? 'not eligible' : amount === cap ? 'the €35,000 cap' : amount === o.price * HTB.maxShareOfPrice ? '10% of the price' : 'the tax paid over 4 years'
  };
}
function firstHomeScheme(o) {
  var ceiling = FHS.priceCeilings[o.county] != null ? FHS.priceCeilings[o.county] : FHS.defaultCeiling;
  var reasons = [];
  if (o.price > ceiling) reasons.push('Price ' + fmtEur(o.price) + ' is over the ' + fmtEur(ceiling) + ' First Home Scheme ceiling for ' + o.county + '.');
  var share = o.helpToBuyAmount > 0 ? FHS.maxShareWithHtb : FHS.maxShare;
  var maxFunding = eur(o.price * share);
  var gap = Math.max(0, o.price - o.deposit - o.maxMortgage);
  var funding = Math.max(0, Math.min(maxFunding, gap));
  var minFunding = Math.max(FHS.minFunding, eur(o.price * FHS.minShare));
  var eligible = reasons.length === 0 && funding >= minFunding;
  if (funding > 0 && funding < minFunding) reasons.push('The gap (' + fmtEur(gap) + ') is below the minimum funding of ' + fmtEur(minFunding) + '.');
  if (funding === 0 && gap === 0) reasons.push('No gap: deposit plus maximum mortgage already covers the price, so no equity funding is needed.');
  return {
    eligible: eligible, reasons: reasons, county: o.county, priceCeiling: ceiling,
    sharePercent: share * 100, maxFunding: maxFunding, gap: eur(gap), funding: eligible ? eur(funding) : 0,
    serviceChargeFromYear6: eur(funding * 0.0175)
  };
}
function msRate(balance) {
  if (balance <= 0) return BOI.mortgageSaver.low;
  if (balance <= BOI.mortgageSaver.lowCap) return BOI.mortgageSaver.low;
  return (BOI.mortgageSaver.lowCap * BOI.mortgageSaver.low + (balance - BOI.mortgageSaver.lowCap) * BOI.mortgageSaver.high) / balance;
}
function ssRate(balance, month) {
  if (balance <= 0) return BOI.superSaver.firstYear;
  if (month <= 12) {
    return balance <= BOI.superSaver.firstYearCap ? BOI.superSaver.firstYear
      : (BOI.superSaver.firstYearCap * BOI.superSaver.firstYear + (balance - BOI.superSaver.firstYearCap) * BOI.superSaver.afterFirstYearHigh) / balance;
  }
  return balance <= BOI.superSaver.afterFirstYearThreshold ? BOI.superSaver.afterFirstYear
    : (BOI.superSaver.afterFirstYearThreshold * BOI.superSaver.afterFirstYear + (balance - BOI.superSaver.afterFirstYearThreshold) * BOI.superSaver.afterFirstYearHigh) / balance;
}
/* One account, monthly deposits at the start of each month, DIRT on interest at the end.
   Returns raw numbers — callers round, so totals match the tested engine exactly. */
function simulateAccount(monthly, months, rateFn) {
  var bal = 0;
  for (var m = 1; m <= months; m++) {
    bal += monthly;
    bal *= 1 + rateFn(bal, m) / 12;
  }
  var paidIn = monthly * months;
  var interest = bal - paidIn;
  return { balance: bal - interest * DIRT_RATE, interest: interest * (1 - DIRT_RATE), paidIn: paidIn };
}
function savingsForecast(o) {
  var msMonthly = o.mortgageSaverMonthly || 0, ssMonthly = o.superSaverEachMonthly || 0;
  if (msMonthly + 2 * ssMonthly !== o.monthlyTotal) {
    return savingsForecast({ monthlyTotal: o.monthlyTotal, months: o.months, mortgageSaverMonthly: 0, superSaverEachMonthly: o.monthlyTotal / 2 });
  }
  var ms = simulateAccount(msMonthly, o.months, function (b) { return msRate(b); });
  var ss = simulateAccount(ssMonthly, o.months, ssRate);
  var totalNet = ms.balance + 2 * ss.balance;
  var grant = msMonthly >= BOI.mortgageSaver.minMonthly && o.months >= BOI.mortgageSaver.minMonths && msMonthly * o.months >= BOI.mortgageSaver.minTotal ? BOI.mortgageSaver.grantNet : 0;
  return { months: o.months, paidIn: eur(o.monthlyTotal * o.months), mortgageSaverBalance: ms.balance, superSaverEachBalance: ss.balance, totalAfterDirt: eur(totalNet), mortgageSaverGrantNet: grant, totalIncludingGrant: eur(totalNet + grant) };
}
function monthsToReach(o) {
  for (var m = 1; m <= 120; m++) {
    var f = savingsForecast({ monthlyTotal: o.monthlyTotal, months: m, mortgageSaverMonthly: o.mortgageSaverMonthly, superSaverEachMonthly: o.superSaverEachMonthly });
    if (f.totalAfterDirt >= o.target) return { months: m, total: f.totalAfterDirt };
  }
  return { months: null, total: null };
}

/* ---- saving methods for the comparison table ---- */
var SAVE_METHODS = [
  { id: 'own', name: 'Your own regular saver', desc: 'Any bank or credit union account, at the rate you set. No bonus, no strings.' },
  { id: 'boi-mix', name: 'Bank of Ireland mix', desc: '€210 a month into a joint MortgageSaver, the rest split into two SuperSavers. Can earn the €1,340 grant.' },
  { id: 'supersavers', name: 'Two SuperSavers', desc: 'The monthly amount split between two Bank of Ireland SuperSavers. No grant.' },
  { id: 'ms-only', name: 'MortgageSaver only', desc: 'The whole monthly amount into one Bank of Ireland MortgageSaver. Can earn the €1,340 grant.' },
  { id: 'none', name: 'No interest', desc: 'Cash set aside with no interest at all — the slowest option, shown for comparison.' }
];
function methodForecast(methodId, monthly, months, ownRate) {
  if (methodId === 'own') {
    var own = simulateAccount(monthly, months, function () { return ownRate; });
    return { balance: eur(own.balance), interest: eur(own.interest), bonus: 0 };
  }
  if (methodId === 'boi-mix') {
    var msMonthly = Math.min(210, monthly);
    var f = savingsForecast({ monthlyTotal: monthly, months: months, mortgageSaverMonthly: msMonthly, superSaverEachMonthly: (monthly - msMonthly) / 2 });
    return { balance: f.totalAfterDirt, interest: f.totalAfterDirt - f.paidIn, bonus: f.mortgageSaverGrantNet };
  }
  if (methodId === 'supersavers') {
    var ss = simulateAccount(monthly / 2, months, ssRate);
    return { balance: eur(2 * ss.balance), interest: eur(2 * ss.interest), bonus: 0 };
  }
  if (methodId === 'ms-only') {
    var ms = simulateAccount(monthly, months, function (b) { return msRate(b); });
    var bonus = monthly >= BOI.mortgageSaver.minMonthly && months >= BOI.mortgageSaver.minMonths && monthly * months >= BOI.mortgageSaver.minTotal ? BOI.mortgageSaver.grantNet : 0;
    return { balance: eur(ms.balance), interest: eur(ms.interest), bonus: bonus };
  }
  return { balance: eur(monthly * months), interest: 0, bonus: 0 }; /* none */
}
function methodMonthsToReach(methodId, monthly, target, ownRate) {
  for (var m = 1; m <= 120; m++) {
    if (methodForecast(methodId, monthly, m, ownRate).balance >= target) return m;
  }
  return null;
}
function methodSeries(methodId, monthly, months, ownRate) {
  var out = [];
  for (var m = 1; m <= months; m++) out.push(methodForecast(methodId, monthly, m, ownRate).balance);
  return out;
}
function depositPlan(input) {
  var price = input.price, monthlySaving = input.monthlySaving || 1600, combinedGrossIncome = input.combinedGrossIncome;
  var taxPaidFourYears = input.taxPaidFourYears || 0, firstTimeBuyer = input.firstTimeBuyer !== false;
  var isNewBuild = input.isNewBuild !== false, county = input.county || 'Dublin';
  var mortgageRate = input.mortgageRate || 0.031, mortgageTermYears = input.mortgageTermYears || 30;
  var deposit = eur(price * CENTRAL_BANK.minDepositShare);
  var maxMortgage = eur(combinedGrossIncome * CENTRAL_BANK.maxLti);
  var htb = helpToBuy({ price: price, taxPaidFourYears: taxPaidFourYears, firstTimeBuyer: firstTimeBuyer, isNewBuild: isNewBuild, contractDate: input.contractDate || null });
  var cashDeposit = Math.max(0, deposit - htb.amount);
  var mortgageNeeded = price - deposit;
  var fhs = firstHomeScheme({ price: price, county: county, maxMortgage: maxMortgage, deposit: deposit, helpToBuyAmount: htb.amount });
  var mortgageWithFhs = Math.max(0, price - deposit - fhs.funding);
  var stampDuty = eur(price * STAMP_DUTY_RATE);
  function route(name, cash, mortgage, note) {
    return { name: name, cashDepositNeeded: eur(cash), mortgage: eur(mortgage), combinedGrossIncomeNeeded: eur(mortgage / CENTRAL_BANK.maxLti), monthlyRepayment: eur(monthlyRepayment(mortgage, mortgageRate, mortgageTermYears)), incomeCoversIt: combinedGrossIncome >= mortgage / CENTRAL_BANK.maxLti, note: note };
  }
  return {
    price: price, deposit: deposit, maxMortgage: maxMortgage, stampDuty: stampDuty,
    helpToBuy: htb, firstHomeScheme: fhs, cashDepositNeeded: cashDeposit,
    routes: [
      route('A: New build + Help to Buy + First Home Scheme', cashDeposit, mortgageWithFhs, fhs.funding > 0 ? 'First Home Scheme funds ' + fmtEur(fhs.funding) + ' of equity.' : 'First Home Scheme not needed — no gap to fill.'),
      route('B: New build + Help to Buy only', cashDeposit, mortgageNeeded, 'The usual route when your income covers the mortgage without equity help.'),
      route('C: Second-hand, no schemes', deposit, mortgageNeeded, 'No Help to Buy or First Home Scheme — the full deposit comes from savings.')
    ],
    mortgageSaverGrantNet: BOI.mortgageSaver.grantNet
  };
}
function monthlyBudget(o) {
  var income = (o.takeHomePay || 0) + (o.partnerTakeHomePay || 0);
  var outgoings = (o.rentAndBills || 0) + (o.foodAndOther || 0) + (o.familySupport || 0) + (o.otherOutgoings || 0) + (o.investment || 0) + (o.depositSaving || 0);
  return { totalTakeHome: eur(income), totalOutgoings: eur(outgoings), leftover: eur(income - outgoings) };
}

/* ================= helpers ================= */
function fmtEur(n) {
  if (n == null || isNaN(n)) return '—';
  return '€' + Math.round(n).toLocaleString('en-IE');
}
function fmtMonths(m) {
  if (m == null) return 'over 10 years';
  if (m === 1) return '1 month';
  if (m < 24) return 'about ' + m + ' months';
  var y = Math.floor(m / 12), r = m % 12;
  return 'about ' + y + ' year' + (y > 1 ? 's' : '') + (r ? ' and ' + r + ' months' : '');
}
function fmtPct(x) { return (x * 100).toFixed(2).replace(/\.00$/, '') + '%'; }
function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function el(id) { return document.getElementById(id); }
function num(id, def) { var v = parseFloat(el(id).value); return isNaN(v) ? def : v; }
function addMonths(date, n) { var d = new Date(date); d.setMonth(d.getMonth() + n); return d; }
function fmtDate(d) { return d.toLocaleDateString('en-IE', { month: 'short', year: 'numeric' }); }

/* ================= plain-English terms ================= */
var TERMS = {
  'ltv': 'Loan-to-value — the mortgage as a percentage of the home’s price. A €405,000 mortgage on a €450,000 home is 90% LTV.',
  'lti': 'Loan-to-income — the mortgage as a multiple of your gross yearly income. Lenders in Ireland can lend up to 4 times income to first-time buyers.',
  'dirt': 'Deposit Interest Retention Tax — 33% tax taken from the interest your savings earn.',
  'equity': 'Equity — the part of the home you truly own: its value minus what you still owe on the mortgage.',
  'equity-share': 'Equity share — the percentage of your home owned by someone else, like the State under the First Home Scheme.',
  'aer': 'Annual Equivalent Rate — the interest rate on savings, including compounding, so you can compare accounts fairly.',
  'aip': 'Approval in Principle — a lender’s letter saying how much they would lend you, before you find a home.',
  'clawback': 'Clawback — money the State can ask you to repay if you break the rules, for example by not living in the home.',
  'service-charge': 'Service charge — the yearly fee on First Home Scheme equity, starting in year 6.',
  'stamp-duty': 'Stamp duty — a tax you pay when you buy a home: 1% of the price up to €1,000,000.',
  'stress-test': 'Stress test — the lender checks you could still afford the mortgage if interest rates rose.',
  'amortisation': 'Amortisation — how each monthly payment is split between interest and paying down the loan.',
  'ber': 'Building Energy Rating — a letter from A to G for how energy-efficient a home is. A and B ratings can qualify for cheaper green mortgages.',
  'deposit': 'Deposit — the money you pay yourself towards the home. First-time buyers need at least 10% of the price.',
  'mortgage': 'Mortgage — a long-term loan from a lender to buy a home, repaid monthly, usually over 25 to 35 years.',
  'htb': 'Help to Buy — a refund of income tax you already paid, up to €35,000, towards the deposit on a new home.',
  'fhs': 'First Home Scheme — the State buys a share of your new home (up to 30%, or 20% with Help to Buy) and you pay it back later as a share of its value.',
  'ms': 'MortgageSaver — a Bank of Ireland regular saver account that pays a €2,000 bonus (€1,340 after tax) when a Bank of Ireland first-time buyer mortgage draws down.',
  'ftb': 'First-time buyer — someone who has never bought or built a home before, in Ireland or anywhere else.'
};


/* ================= data ================= */
var COUNTIES = [
  { name: 'Dublin', daft: 'dublin', ppr: 'Dublin', ceiling: 500000 },
  { name: 'Cork City', daft: 'cork', ppr: 'Cork', ceiling: 500000 },
  { name: 'Wicklow', daft: 'wicklow', ppr: 'Wicklow', ceiling: 500000 },
  { name: 'Cork County', daft: 'cork', ppr: 'Cork', ceiling: 450000 },
  { name: 'Galway County', daft: 'galway', ppr: 'Galway', ceiling: 450000 },
  { name: 'Limerick', daft: 'limerick', ppr: 'Limerick', ceiling: 450000 },
  { name: 'Galway City', daft: 'galway', ppr: 'Galway', ceiling: null },
  { name: 'Waterford', daft: 'waterford', ppr: 'Waterford', ceiling: null },
  { name: 'Kilkenny', daft: 'kilkenny', ppr: 'Kilkenny', ceiling: null },
  { name: 'Meath', daft: 'meath', ppr: 'Meath', ceiling: null },
  { name: 'Kildare', daft: 'kildare', ppr: 'Kildare', ceiling: null },
  { name: 'Donegal', daft: 'donegal', ppr: 'Donegal', ceiling: null },
  { name: 'Sligo', daft: 'sligo', ppr: 'Sligo', ceiling: null },
  { name: 'Mayo', daft: 'mayo', ppr: 'Mayo', ceiling: null },
  { name: 'Clare', daft: 'clare', ppr: 'Clare', ceiling: null },
  { name: 'Kerry', daft: 'kerry', ppr: 'Kerry', ceiling: null },
  { name: 'Tipperary', daft: 'tipperary', ppr: 'Tipperary', ceiling: null },
  { name: 'Wexford', daft: 'wexford', ppr: 'Wexford', ceiling: null },
  { name: 'Laois', daft: 'laois', ppr: 'Laois', ceiling: null },
  { name: 'Offaly', daft: 'offaly', ppr: 'Offaly', ceiling: null },
  { name: 'Westmeath', daft: 'westmeath', ppr: 'Westmeath', ceiling: null },
  { name: 'Longford', daft: 'longford', ppr: 'Longford', ceiling: null },
  { name: 'Leitrim', daft: 'leitrim', ppr: 'Leitrim', ceiling: null },
  { name: 'Roscommon', daft: 'roscommon', ppr: 'Roscommon', ceiling: null },
  { name: 'Monaghan', daft: 'monaghan', ppr: 'Monaghan', ceiling: null },
  { name: 'Cavan', daft: 'cavan', ppr: 'Cavan', ceiling: null },
  { name: 'Carlow', daft: 'carlow', ppr: 'Carlow', ceiling: null }
];
function countyInfo(name) {
  for (var i = 0; i < COUNTIES.length; i++) if (COUNTIES[i].name === name) return COUNTIES[i];
  return COUNTIES[0];
}

/* Read what a Daft.ie listing link can tell us: the ad id, the home type
   and the county. The asking price is never in the link, so the user types it.
   Returns { ok, url, id, type, county } — ok is false for non-Daft links. */
function parseDaftUrl(raw) {
  var out = { ok: false, url: null, id: null, type: null, county: null };
  if (!raw) return out;
  var s = String(raw).trim();
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  var m = s.match(/^https?:\/\/(www\.)?daft\.ie(\/.*)?$/i);
  if (!m) return out;
  var path = (m[2] || '').split(/[?#]/)[0];
  var idm = path.match(/(\d+)\/?$/);
  if (!idm) return out;
  out.ok = true;
  out.url = s;
  out.id = idm[1];
  var slug = path.toLowerCase();
  if (/apartment|duplex/.test(slug)) out.type = 'apartment';
  else if (/house|detached|semi-detached|terraced|townhouse|bungalow|cottage|maisonette/.test(slug)) out.type = 'house';
  /* Longest county tokens first, so "cork-city" wins over "cork". */
  var tokens = [
    ['cork-city', 'Cork City'], ['galway-city', 'Galway City'],
    ['cork', 'Cork County'], ['galway', 'Galway County'],
    ['dublin', 'Dublin'], ['wicklow', 'Wicklow'], ['limerick', 'Limerick'],
    ['waterford', 'Waterford'], ['kilkenny', 'Kilkenny'], ['meath', 'Meath'],
    ['kildare', 'Kildare'], ['donegal', 'Donegal'], ['sligo', 'Sligo'],
    ['mayo', 'Mayo'], ['clare', 'Clare'], ['kerry', 'Kerry'],
    ['tipperary', 'Tipperary'], ['wexford', 'Wexford'], ['laois', 'Laois'],
    ['offaly', 'Offaly'], ['westmeath', 'Westmeath'], ['longford', 'Longford'],
    ['leitrim', 'Leitrim'], ['roscommon', 'Roscommon'], ['monaghan', 'Monaghan'],
    ['cavan', 'Cavan'], ['carlow', 'Carlow']
  ];
  for (var i = 0; i < tokens.length; i++) {
    if (slug.indexOf(tokens[i][0]) !== -1) { out.county = tokens[i][1]; break; }
  }
  return out;
}

var EXAMPLES = [
  {
    id: 'sinead', name: 'Sinéad, 29 — Cork', tag: 'Single buyer',
    story: 'Sinéad earns €55,000 and saves €600 a month towards a €320,000 new-build apartment in Cork City.',
    changed: 'What changed for her: her income only allows a €220,000 mortgage, so the First Home Scheme fills most of the gap — but €4,000 is still left over, which she would need to save on top.',
    plan: { income: 55000, savings: 0, price: 320000, county: 'Cork City', type: 'apartment', build: 'new', taxPaid: 22000, monthlySaving: 600, firstTime: true }
  },
  {
    id: 'couple', name: 'A Dublin couple — €110,000', tag: 'Joint buyers',
    story: 'Two first-time buyers in Dublin earn €110,000 between them and save €1,600 a month towards a €450,000 new-build house.',
    changed: 'What changed for them: Help to Buy covers €25,000 of the deposit, so they only need €20,000 in cash — about a year of saving — and their income covers the €405,000 mortgage.',
    plan: { income: 110000, savings: 0, price: 450000, county: 'Dublin', type: 'house', build: 'new', taxPaid: 25000, monthlySaving: 1600, firstTime: true }
  },
  {
    id: 'tomas', name: 'Tomás, 36 — Limerick', tag: 'Second-hand buyer',
    story: 'Tomás earns €78,000, has €6,000 saved, and wants a €340,000 second-hand house in Limerick. He saves €1,200 a month.',
    changed: 'What changed for him: Help to Buy and the First Home Scheme do not apply to second-hand homes, so the full €34,000 deposit has to come from savings — years of saving, instead of months.',
    plan: { income: 78000, savings: 6000, price: 340000, county: 'Limerick', type: 'house', build: 'second', taxPaid: 21000, monthlySaving: 1200, firstTime: true }
  }
];

var MILESTONES = [
  { id: 'accounts', title: 'Saving accounts opened', note: 'Open the accounts you chose in step 2 and set up the monthly amount.' },
  { id: 'tax', title: 'Help to Buy tax figures checked in myAccount', note: 'Add up the income tax on your Statements of Liability for the last 4 years.' },
  { id: 'ms6', title: '6 consecutive MortgageSaver months done', note: 'Only if your chosen way of saving uses a MortgageSaver — the grant needs 6 months without a miss.' },
  { id: 'halfway', title: 'Halfway to the cash deposit', note: 'Half of the cash deposit saved.' },
  { id: 'deposit', title: 'Cash deposit reached', note: 'The full cash deposit is saved and set aside.' },
  { id: 'aip', title: 'Approval in Principle from a lender', note: 'A lender says in writing how much they would lend you.' },
  { id: 'htb', title: 'Help to Buy applied', note: 'Apply in Revenue myAccount before signing contracts.' },
  { id: 'drawdown', title: 'Mortgage drawn down — keys in hand', note: 'The mortgage is paid out and the home is yours.' }
];

var READINESS_QS = [
  { id: 'income', q: 'Do you have a steady income you can show on payslips?', weight: 15, fix: 'Get 6 months of payslips together, or ask your employer for a salary certificate.' },
  { id: 'habit', q: 'Have you saved regularly for at least 6 months?', weight: 15, fix: 'Start a regular monthly amount now — lenders want to see the habit, not just the balance.' },
  { id: 'statements', q: 'Are your bank statements clean — no gambling or missed payments?', weight: 10, fix: 'Keep statements tidy for 6 months before applying; clear any missed payments.' },
  { id: 'debts', q: 'Are your debts small or cleared?', weight: 15, fix: 'Pay down loans and clear credit card balances — lenders count every monthly debt payment against you.' },
  { id: 'documents', q: 'Do you have your documents ready (ID, payslips, bank statements)?', weight: 10, fix: 'Gather photo ID, 6 months of payslips and bank statements, and proof of address.' },
  { id: 'costs', q: 'Have you budgeted for the extra costs (stamp duty, legal, valuation)?', weight: 15, fix: 'Set aside roughly €7,000–€9,000 on a €450,000 home, on top of the deposit.' },
  { id: 'aip', q: 'Do you have Approval in Principle from a lender?', weight: 20, fix: 'Apply for Approval in Principle once the deposit is within reach — it is free and usually valid for 6–12 months.' }
];

var WIZARD_QS = [
  { id: 'buyer', q: 'Have you ever bought or built a home before?', options: [
    { v: 'ftb', label: 'Never — I am a first-time buyer' },
    { v: 'fresh', label: 'I lost a home through divorce, separation or insolvency' },
    { v: 'owned', label: 'Yes, I own or owned one' } ] },
  { id: 'property', q: 'What kind of home is it?', options: [
    { v: 'new', label: 'New build' },
    { v: 'self', label: 'Self-build' },
    { v: 'second', label: 'Second-hand' } ] },
  { id: 'tax', q: 'Do you know your income tax + DIRT paid over the last 4 years?', options: [
    { v: 'known', label: 'Yes — use the figure in step 1' },
    { v: 'unknown', label: 'Not yet' } ] },
  { id: 'live5', q: 'Will you live in it as your main home for at least 5 years?', options: [
    { v: 'yes', label: 'Yes' },
    { v: 'no', label: 'No' } ] },
  { id: 'ltv', q: 'Will your mortgage be at least 70% of the price?', options: [
    { v: 'yes', label: 'Yes' },
    { v: 'no', label: 'No' },
    { v: 'unsure', label: 'Not sure' } ] },
  { id: 'ms', q: 'MortgageSaver — where are you?', options: [
    { v: 'have', label: 'I already save into one' },
    { v: 'planning', label: 'Planning to open one' },
    { v: 'no', label: 'Not using one' } ] }
];

/* ================= state ================= */
var LS_KEY = 'ie-planner-v1';
function defaultState() {
  return {
    plan: { income: 110000, savings: 0, price: 450000, county: 'Dublin', type: 'house', build: 'new', taxPaid: 25000, monthlySaving: 1600, firstTime: true },
    budget: { takeHome: 3800, partner: 0, rent: 500, food: 150, family: 1000, other: 0, invest: 350, deposit: 800 },
    saveMethod: 'own', ownRate: 0.025,
    lab: { price: 450000, deposit: 45000, rate: 0.031, term: 30 },
    readiness: {},
    wizard: {},
    milestones: {},
    savingsLog: [],
    scenarios: [],
    checkedHomes: [],
    detail: false,
    startedOn: new Date().toISOString().slice(0, 10)
  };
}
var state = defaultState();
function loadState() {
  try {
    var raw = localStorage.getItem(LS_KEY);
    if (!raw) return;
    var saved = JSON.parse(raw);
    var d = defaultState();
    for (var k in d) if (saved[k] !== undefined) state[k] = saved[k];
    for (var k2 in d.plan) if (saved.plan && saved.plan[k2] !== undefined) state.plan[k2] = saved.plan[k2];
    for (var k3 in d.budget) if (saved.budget && saved.budget[k3] !== undefined) state.budget[k3] = saved.budget[k3];
    for (var k4 in d.lab) if (saved.lab && saved.lab[k4] !== undefined) state.lab[k4] = saved.lab[k4];
  } catch (e) { /* start fresh */ }
}
function saveState() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) { /* storage unavailable */ }
}
function currentPlan() {
  var p = state.plan;
  return depositPlan({
    price: p.price, monthlySaving: p.monthlySaving, combinedGrossIncome: p.income,
    taxPaidFourYears: p.taxPaid, firstTimeBuyer: p.firstTime, isNewBuild: p.build === 'new',
    county: p.county, mortgageRate: 0.031, mortgageTermYears: 30
  });
}
function chosenMonthsToTarget(target) {
  return methodMonthsToReach(state.saveMethod, state.plan.monthlySaving, target, state.ownRate);
}
function chosenMethodName() {
  for (var i = 0; i < SAVE_METHODS.length; i++) if (SAVE_METHODS[i].id === state.saveMethod) return SAVE_METHODS[i].name;
  return 'Your own regular saver';
}


/* ================= rendering ================= */
function renderStep1(plan) {
  var p = state.plan;
  el('heroCashDeposit').textContent = fmtEur(plan.cashDepositNeeded);
  el('heroCashSub').textContent = plan.helpToBuy.amount > 0
    ? 'Help to Buy covers ' + fmtEur(plan.helpToBuy.amount) + ' of the ' + fmtEur(plan.deposit) + ' deposit — this is the cash you need to save.'
    : 'No Help to Buy on these answers, so the full 10% deposit comes from savings.';
  var mortgageNeeded = plan.price - plan.deposit;
  var fhs = plan.firstHomeScheme;
  var answer = '<div class="kv"><span>Deposit needed (10%)</span><span>' + fmtEur(plan.deposit) + '</span></div>'
    + '<div class="kv"><span>Help to Buy</span><span>−' + fmtEur(plan.helpToBuy.amount) + '</span></div>'
    + '<div class="kv"><span>Cash deposit to save</span><span class="big">' + fmtEur(plan.cashDepositNeeded) + '</span></div>'
    + '<div class="kv"><span>First Home Scheme equity</span><span>' + (fhs.funding > 0 ? fmtEur(fhs.funding) : '—') + '</span></div>'
    + '<div class="kv"><span>Maximum mortgage (4× income)</span><span>' + fmtEur(plan.maxMortgage) + '</span></div>'
    + '<div class="kv"><span>Mortgage you need</span><span>' + fmtEur(mortgageNeeded) + '</span></div>'
    + '<div class="kv"><span>Monthly payment at 3.10% over 30 years</span><span>' + fmtEur(monthlyRepayment(mortgageNeeded, 0.031, 30)) + '</span></div>'
    + '<div class="kv"><span>Stamp duty (1%)</span><span>' + fmtEur(plan.stampDuty) + '</span></div>';
  if (!plan.helpToBuy.eligible && plan.helpToBuy.reasons.length) {
    answer += '<p style="margin-top:0.6rem">Help to Buy does not apply here: ' + esc(plan.helpToBuy.reasons.join(' ')) + '</p>';
  }
  if (fhs.funding > 0) {
    answer += '<p style="margin-top:0.6rem">The First Home Scheme could fund ' + fmtEur(fhs.funding) + ' (' + fhs.sharePercent + '% of the price) — the State takes that share of the home.</p>';
  } else if (fhs.reasons.length && p.build === 'new') {
    answer += '<p style="margin-top:0.6rem">' + esc(fhs.reasons[0]) + '</p>';
  }
  el('budgetAnswer').innerHTML = answer;
  var months = chosenMonthsToTarget(plan.cashDepositNeeded);
  el('mathsBudget').innerHTML = '<div class="kv"><span>Price</span><span>' + fmtEur(p.price) + '</span></div>'
    + '<div class="kv"><span>Deposit (10%)</span><span>' + fmtEur(plan.deposit) + '</span></div>'
    + '<div class="kv"><span>Help to Buy — lowest of ' + fmtEur(plan.helpToBuy.cap) + ' cap, 10% of price, tax paid over 4 years (' + fmtEur(p.taxPaid) + ')</span><span>' + fmtEur(plan.helpToBuy.amount) + '</span></div>'
    + '<div class="kv"><span>Cash deposit</span><span>' + fmtEur(plan.cashDepositNeeded) + '</span></div>'
    + '<div class="kv"><span>Already saved</span><span>' + fmtEur(p.savings) + '</span></div>'
    + '<div class="kv"><span>Still to save</span><span>' + fmtEur(Math.max(0, plan.cashDepositNeeded - p.savings)) + '</span></div>'
    + '<div class="kv"><span>Months to reach it at ' + fmtEur(p.monthlySaving) + ' a month (' + esc(chosenMethodName()) + ')</span><span>' + (months == null ? 'over 10 years' : months + ' months') + '</span></div>'
    + '<div class="kv"><span>Funding gap for the First Home Scheme</span><span>' + fmtEur(fhs.gap) + '</span></div>'
    + '<p style="margin-top:0.6rem">The funding stack: savings + Help to Buy + First Home Scheme equity + mortgage = the price. If the four do not add up to the price, the shortfall is the funding gap.</p>';
  /* readiness score (step 1, transparent breakdown) */
  var remaining = Math.max(0, plan.cashDepositNeeded - p.savings);
  var depPts = plan.cashDepositNeeded > 0 ? Math.round(40 * (1 - remaining / plan.cashDepositNeeded)) : 40;
  var incPts = mortgageNeeded > 0 ? Math.round(30 * Math.min(1, plan.maxMortgage / mortgageNeeded)) : 30;
  var taxPts = p.taxPaid > 0 ? 15 : 0;
  var buildPts = p.build === 'new' ? 15 : 0;
  var score = depPts + incPts + taxPts + buildPts;
  el('readinessScore').textContent = score + ' / 100';
  el('readinessBar').style.width = score + '%';
  el('readinessBand').textContent = score >= 80 ? 'Mortgage-ready — the numbers work. The next step is Approval in Principle.'
    : score >= 60 ? 'Nearly there — one or two pieces still to sort.'
    : score >= 40 ? 'Building the foundations — keep saving and the score climbs.'
    : 'Just starting out — the plan below shows the first steps.';
  el('mathsReadiness').innerHTML = '<div class="kv"><span>Deposit saved (' + fmtEur(p.savings) + ' of ' + fmtEur(plan.cashDepositNeeded) + ')</span><span>' + depPts + ' / 40</span></div>'
    + '<div class="kv"><span>Income covers the mortgage needed</span><span>' + incPts + ' / 30</span></div>'
    + '<div class="kv"><span>Tax figure entered for Help to Buy</span><span>' + taxPts + ' / 15</span></div>'
    + '<div class="kv"><span>New build (schemes apply)</span><span>' + buildPts + ' / 15</span></div>'
    + '<p style="margin-top:0.6rem">This is a rough guide, not a lender decision. The full 7-question test is in step 2.</p>';
  /* worked examples */
  var exHtml = '';
  EXAMPLES.forEach(function (ex) {
    var ep = depositPlan({ price: ex.plan.price, monthlySaving: ex.plan.monthlySaving, combinedGrossIncome: ex.plan.income, taxPaidFourYears: ex.plan.taxPaid, firstTimeBuyer: ex.plan.firstTime, isNewBuild: ex.plan.build === 'new', county: ex.plan.county });
    var monthsEx = methodMonthsToReach('own', ex.plan.monthlySaving, ep.cashDepositNeeded, 0.025);
    exHtml += '<article class="card example-card"><span class="tag">Fictional example — not a real person</span>'
      + '<h3>' + esc(ex.name) + '</h3><p>' + esc(ex.story) + '</p>'
      + '<div class="kv"><span>Max mortgage (4× income)</span><span>' + fmtEur(ep.maxMortgage) + '</span></div>'
      + '<div class="kv"><span>Help to Buy</span><span>' + (ep.helpToBuy.amount > 0 ? fmtEur(ep.helpToBuy.amount) : 'Not available') + '</span></div>'
      + '<div class="kv"><span>First Home Scheme</span><span>' + (ep.firstHomeScheme.funding > 0 ? fmtEur(ep.firstHomeScheme.funding) : 'Not available') + '</span></div>'
      + '<div class="kv"><span>Cash deposit</span><span>' + fmtEur(ep.cashDepositNeeded) + '</span></div>'
      + '<div class="kv"><span>Months to save it</span><span>' + (monthsEx == null ? 'over 10 years' : 'about ' + monthsEx) + '</span></div>'
      + '<p>' + esc(ex.changed) + '</p>'
      + '<p><button type="button" class="btn secondary small" data-example="' + ex.id + '">Use this example</button></p></article>';
  });
  el('examples').innerHTML = exHtml;
  el('mathsExamples').innerHTML = '<p>Every figure on the cards is worked out live by the same maths as your own plan — nothing is typed in by hand. Change any figure in the 60-second check and the cards stay as they are; tap “Use this example” to load that person’s numbers into the planner.</p>';
}

function renderStep2(plan) {
  var p = state.plan;
  var months = chosenMonthsToTarget(plan.cashDepositNeeded);
  el('heroMonths').textContent = months == null ? 'Over 10 years' : fmtMonths(months);
  el('heroMonthsSub').textContent = 'Saving ' + fmtEur(p.monthlySaving) + ' a month with ' + chosenMethodName() + ' to reach a cash deposit of ' + fmtEur(plan.cashDepositNeeded) + '.';
  /* budget */
  var b = monthlyBudget({ takeHomePay: state.budget.takeHome, partnerTakeHomePay: state.budget.partner, rentAndBills: state.budget.rent, foodAndOther: state.budget.food, familySupport: state.budget.family, otherOutgoings: state.budget.other, investment: state.budget.invest, depositSaving: state.budget.deposit });
  el('budgetResult').innerHTML = '<div class="kv"><span>Total take-home pay</span><span>' + fmtEur(b.totalTakeHome) + '</span></div>'
    + '<div class="kv"><span>Total outgoings</span><span>' + fmtEur(b.totalOutgoings) + '</span></div>'
    + '<div class="kv"><span>Left over each month</span><span class="big">' + fmtEur(b.leftover) + '</span></div>'
    + '<p style="margin-top:0.5rem">' + (b.leftover < 0 ? 'Your outgoings are higher than your take-home pay — the budget does not balance yet.' : b.leftover === 0 ? 'The budget balances exactly, with no buffer left.' : fmtEur(b.leftover) + ' a month is unallocated — a buffer, or extra deposit saving.') + '</p>';
  /* save table */
  var rows = '';
  SAVE_METHODS.forEach(function (m) {
    var f12 = methodForecast(m.id, p.monthlySaving, 12, state.ownRate);
    var mm = methodMonthsToReach(m.id, p.monthlySaving, plan.cashDepositNeeded, state.ownRate);
    var chosen = state.saveMethod === m.id;
    rows += '<tr' + (chosen ? ' class="chosen"' : '') + '>'
      + '<td data-label="Way to save"><strong>' + esc(m.name) + '</strong><br><span style="color:var(--muted);font-size:0.9rem">' + esc(m.desc) + '</span></td>'
      + '<td class="num" data-label="After 12 months">' + fmtEur(f12.balance) + '</td>'
      + '<td class="num" data-label="Interest after DIRT (12 months)">' + fmtEur(f12.interest) + '</td>'
      + '<td class="num" data-label="Drawdown bonus">' + (f12.bonus > 0 ? fmtEur(f12.bonus) : '—') + '</td>'
      + '<td class="num" data-label="Months to cash deposit">' + (mm == null ? 'over 10 years' : mm) + '</td>'
      + '<td class="actions" data-label=""><button type="button" class="btn small' + (chosen ? '' : ' secondary') + '" data-method="' + m.id + '"' + (chosen ? ' disabled' : '') + '>' + (chosen ? '✓ Your choice' : 'Use this') + '</button></td></tr>';
  });
  el('saveTableWrap').innerHTML = '<table class="stacked"><thead><tr><th>Way to save</th><th class="num">After 12 months</th><th class="num">Interest after DIRT</th><th class="num">Drawdown bonus</th><th class="num">Months to cash deposit</th><th></th></tr></thead><tbody>' + rows + '</tbody></table>';
  el('mathsSave').innerHTML = '<p>Deposits at the start of each month, rates held, <button type="button" class="term" data-term="dirt">DIRT</button> 33% on interest. Bank of Ireland SuperSaver 3.00% <button type="button" class="term" data-term="aer">AER</button> for the first 12 months then 2.00%; MortgageSaver 2.00% variable. The €1,340 bonus only pays if you save €200–€2,500 a month into a MortgageSaver for at least 6 months, reach €5,000, and draw down a Bank of Ireland first-time buyer mortgage within 30 months of opening the account. “After 12 months” is the balance after a year of saving ' + fmtEur(p.monthlySaving) + ' a month.</p>';
  /* timeline */
  var target = plan.cashDepositNeeded;
  var horizon = months == null ? 36 : Math.min(months, 36);
  var series = methodSeries(state.saveMethod, p.monthlySaving, horizon, state.ownRate);
  var bars = '';
  for (var m = 1; m <= horizon; m++) {
    var bal = series[m - 1];
    var pct = target > 0 ? Math.min(100, Math.round(100 * bal / target)) : 100;
    if (m % 3 === 0 || m === horizon) {
      bars += '<div style="margin-bottom:0.55rem"><div style="display:flex;justify-content:space-between;font-size:0.92rem"><span>Month ' + m + '</span><span>' + fmtEur(bal) + ' (' + pct + '%)</span></div><div class="progress"><div style="width:' + pct + '%"></div></div></div>';
    }
  }
  var f12b = methodForecast(state.saveMethod, p.monthlySaving, 12, state.ownRate);
  var f24b = methodForecast(state.saveMethod, p.monthlySaving, 24, state.ownRate);
  el('timelineSummary').textContent = 'With ' + chosenMethodName() + ', saving ' + fmtEur(p.monthlySaving) + ' a month, you reach ' + fmtEur(target) + ' in ' + fmtMonths(months) + '.';
  el('timelineBars').innerHTML = bars;
  el('mathsTimeline').innerHTML = '<div class="kv"><span>After 12 months</span><span>' + fmtEur(f12b.balance) + '</span></div>'
    + '<div class="kv"><span>After 24 months</span><span>' + fmtEur(f24b.balance) + '</span></div>'
    + '<div class="kv"><span>Already saved</span><span>' + fmtEur(p.savings) + '</span></div>'
    + '<p style="margin-top:0.5rem">The bars show the balance after <button type="button" class="term" data-term="dirt">DIRT</button>, every three months. The grant, where it applies, is paid at drawdown and is not counted in the timeline.</p>';
  /* readiness test */
  var tq = '';
  READINESS_QS.forEach(function (q, i) {
    var ans = state.readiness[q.id] || '';
    tq += '<div class="wizard-q"><p>' + (i + 1) + '. ' + esc(q.q) + '</p><div class="radio-row" role="group" aria-label="' + esc(q.q) + '">'
      + '<label><input type="radio" name="rq-' + q.id + '" value="yes"' + (ans === 'yes' ? ' checked' : '') + '> Yes</label>'
      + '<label><input type="radio" name="rq-' + q.id + '" value="partly"' + (ans === 'partly' ? ' checked' : '') + '> Partly</label>'
      + '<label><input type="radio" name="rq-' + q.id + '" value="notyet"' + (ans === 'notyet' ? ' checked' : '') + '> Not yet</label>'
      + '</div></div>';
  });
  el('readinessTest').innerHTML = tq;
  var answered = 0, score = 0, fixes = [];
  READINESS_QS.forEach(function (q) {
    var a = state.readiness[q.id];
    if (!a) return;
    answered++;
    if (a === 'yes') score += q.weight;
    else if (a === 'partly') { score += Math.round(q.weight / 2); fixes.push({ w: q.weight, text: q.fix }); }
    else fixes.push({ w: q.weight, text: q.fix });
  });
  fixes.sort(function (a, b) { return b.w - a.w; });
  var band = score >= 80 ? 'Mortgage-ready' : score >= 60 ? 'Nearly there' : score >= 40 ? 'Building the foundations' : 'Just starting out';
  el('readinessTestResult').innerHTML = answered === 0
    ? '<p>Answer the questions and your score appears here.</p>'
    : '<p class="score-ring">' + score + ' / 100</p><p><strong>' + band + '</strong> — ' + answered + ' of 7 answered.</p>'
    + (fixes.length ? '<h3>Sort these first</h3><ol>' + fixes.map(function (f) { return '<li>' + esc(f.text) + '</li>'; }).join('') + '</ol>' : '<p>Everything is in place. The next step is Approval in Principle.</p>');
}


function renderStep3(plan) {
  var p = state.plan;
  var logTotal = state.savingsLog.reduce(function (s, e) { return s + (e.amount || 0); }, 0);
  var saved = (p.savings || 0) + logTotal;
  var target = plan.cashDepositNeeded;
  var pct = target > 0 ? Math.min(100, Math.round(100 * saved / target)) : 100;
  el('heroSaved').textContent = fmtEur(saved) + ' of ' + fmtEur(target);
  el('heroSavedSub').textContent = pct + '% of your cash deposit saved.' + (target - saved > 0 ? ' ' + fmtEur(target - saved) + ' still to go.' : ' Deposit reached — well done.');
  /* milestones */
  var monthsToDeposit = chosenMonthsToTarget(target);
  var start = new Date(state.startedOn + 'T00:00:00');
  function targetDate(offsetMonths) { return fmtDate(addMonths(start, offsetMonths)); }
  var offsets = { accounts: 0, tax: 1, ms6: 6, halfway: monthsToDeposit == null ? 12 : Math.ceil(monthsToDeposit / 2), deposit: monthsToDeposit == null ? 24 : monthsToDeposit, aip: monthsToDeposit == null ? 25 : monthsToDeposit + 1, htb: monthsToDeposit == null ? 26 : monthsToDeposit + 2, drawdown: monthsToDeposit == null ? 27 : monthsToDeposit + 3 };
  var html = '';
  MILESTONES.forEach(function (ms) {
    var st = state.milestones[ms.id] || { status: 'todo' };
    var showMs = ms.id !== 'ms6' || state.saveMethod === 'boi-mix' || state.saveMethod === 'ms-only';
    html += '<div class="milestone' + (st.status === 'done' ? ' done' : '') + '"' + (showMs ? '' : ' style="display:none"') + '>'
      + '<div class="m-body"><div class="m-title">' + esc(ms.title) + '</div>'
      + '<div class="m-note">' + esc(ms.note) + ' Target: ' + targetDate(offsets[ms.id]) + '.</div>'
      + (st.date ? '<div class="m-note">Done: ' + esc(st.date) + '</div>' : '')
      + (st.reminder ? '<div class="m-note">Reminder: ' + esc(st.reminder) + '</div>' : '')
      + (st.note ? '<div class="m-note">Note: ' + esc(st.note) + '</div>' : '')
      + '</div><div class="status-btns">'
      + '<button type="button" class="btn small' + (st.status === 'done' ? '' : ' secondary') + '" data-milestone="' + ms.id + '" data-status="done">' + (st.status === 'done' ? '✓ Done' : 'Done') + '</button>'
      + '<button type="button" class="btn small secondary" data-milestone="' + ms.id + '" data-status="skipped">' + (st.status === 'skipped' ? '✓ Skipped' : 'Skip') + '</button>'
      + '</div></div>';
  });
  el('milestones').innerHTML = html + '<div class="progress"><div style="width:' + pct + '%"></div></div>';
  /* savings log */
  var logHtml = state.savingsLog.length === 0
    ? '<p>No entries yet. Add your first month below.</p>'
    : state.savingsLog.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; }).map(function (e) {
        return '<div class="log-row"><span>' + esc(e.date) + '</span><span><strong>' + fmtEur(e.amount) + '</strong></span><button type="button" class="btn small secondary" data-logdel="' + e.id + '">Delete</button></div>';
      }).join('');
  el('savingsLog').innerHTML = logHtml + '<div class="kv"><span>Logged total</span><span>' + fmtEur(logTotal) + '</span></div>';
  /* MortgageSaver streak */
  if (state.saveMethod === 'boi-mix' || state.saveMethod === 'ms-only') {
    var months = state.savingsLog.length;
    var msTotal = state.saveMethod === 'ms-only' ? logTotal : Math.min(logTotal, 210 * months);
    el('msStreak').innerHTML = '<div class="card soft"><h3>MortgageSaver streak</h3><p>' + months + ' month' + (months === 1 ? '' : 's') + ' logged, ' + fmtEur(msTotal) + ' into the MortgageSaver. The €1,340 bonus needs 6 consecutive months of €200–€2,500 and at least €5,000 saved in total.</p></div>';
  } else {
    el('msStreak').innerHTML = '<p style="color:var(--muted)">Your chosen way of saving does not use a MortgageSaver, so there is no grant streak to track. Pick the Bank of Ireland mix or MortgageSaver only in step 2 if you want the €1,340 bonus.</p>';
  }
}

function renderStep4(plan) {
  var lab = state.lab;
  var mortgage = Math.max(0, lab.price - lab.deposit);
  var pay = monthlyRepayment(mortgage, lab.rate, lab.term);
  var totalPaid = pay * lab.term * 12;
  el('heroPayment').textContent = fmtEur(pay) + ' a month';
  el('heroPaymentSub').textContent = 'Borrowing ' + fmtEur(mortgage) + ' at ' + fmtPct(lab.rate) + ' over ' + lab.term + ' years.';
  el('slPriceOut').textContent = fmtEur(lab.price);
  el('slDepositOut').textContent = fmtEur(lab.deposit);
  el('slRateOut').textContent = fmtPct(lab.rate);
  el('slTermOut').textContent = lab.term + ' years';
  el('mortgageResult').innerHTML = '<div class="kv"><span>Mortgage</span><span>' + fmtEur(mortgage) + '</span></div>'
    + '<div class="kv"><span>Monthly payment</span><span class="big">' + fmtEur(pay) + '</span></div>'
    + '<div class="kv"><span>Total paid over ' + lab.term + ' years</span><span>' + fmtEur(totalPaid) + '</span></div>'
    + '<div class="kv"><span>Total interest</span><span>' + fmtEur(totalPaid - mortgage) + '</span></div>'
    + '<p style="margin-top:0.5rem">The payment moves if you borrow less, stretch the term, or get a lower rate. A longer term cuts the monthly payment but costs more interest overall.</p>'
    + '<p><button type="button" class="btn secondary small" id="labResetBtn">Reset to my plan</button></p>';
  el('mathsMortgage').innerHTML = '<p>Monthly payment = mortgage × monthly rate ÷ (1 − (1 + monthly rate)<sup>−months</sup>). At ' + fmtPct(lab.rate) + ' over ' + lab.term + ' years, ' + fmtEur(mortgage) + ' costs ' + fmtEur(pay) + ' a month. The rate is an example, not an offer.</p>';
  /* amortisation (detail only) */
  var rows = '';
  var bal = mortgage, r = lab.rate / 12;
  for (var y = 1; y <= 5; y++) {
    var paidY = 0, intY = 0;
    for (var mm = 0; mm < 12; mm++) { var intr = bal * r; var prin = pay - intr; bal -= prin; paidY += pay; intY += intr; }
    rows += '<tr><td data-label="Year">Year ' + y + '</td><td class="num" data-label="Paid">' + fmtEur(paidY) + '</td><td class="num" data-label="Interest">' + fmtEur(intY) + '</td><td class="num" data-label="Paid off the loan">' + fmtEur(paidY - intY) + '</td><td class="num" data-label="Balance left">' + fmtEur(Math.max(0, bal)) + '</td></tr>';
  }
  el('amortTable').innerHTML = '<table class="stacked"><thead><tr><th>Year</th><th class="num">Paid</th><th class="num">Interest</th><th class="num">Paid off the loan</th><th class="num">Balance left</th></tr></thead><tbody>' + rows + '</tbody></table>';
  /* rates snapshot, 9 Dec 2026 */
  el('ratesSnapshot').innerHTML = '<div class="kv"><span>Bank of Ireland SuperSaver</span><span>3.00% AER for 12 months, then 2.00%</span></div>'
    + '<div class="kv"><span>Bank of Ireland MortgageSaver</span><span>2.00% variable + €1,340 grant at drawdown</span></div>'
    + '<div class="kv"><span>Bank of Ireland instant access</span><span>0.10%</span></div>'
    + '<div class="kv"><span>Example mortgage rate used in this planner</span><span>3.10%</span></div>'
    + '<div class="kv"><span>Help to Buy cap</span><span>€35,000 (contracts from 7 Oct 2026)</span></div>'
    + '<div class="kv"><span>First Home Scheme</span><span>Up to 30% — 20% with Help to Buy</span></div>'
    + '<p style="margin-top:0.5rem">These are the figures from 9 December 2026. They will have moved since — check the lender’s own page or a comparison site before you act.</p>';
}

function renderStep5(plan) {
  var p = state.plan;
  var totalHelp = plan.helpToBuy.amount + plan.firstHomeScheme.funding;
  el('heroHelp').textContent = fmtEur(totalHelp);
  el('heroHelpSub').textContent = plan.helpToBuy.amount > 0
    ? 'Help to Buy ' + fmtEur(plan.helpToBuy.amount) + (plan.firstHomeScheme.funding > 0 ? ' plus First Home Scheme equity of ' + fmtEur(plan.firstHomeScheme.funding) + '.' : ' — the First Home Scheme is not needed on these figures.')
    : 'No government help applies on these answers. See the wizard below for why.';
  /* routes */
  var routeHtml = '';
  plan.routes.forEach(function (rt) {
    routeHtml += '<div class="verdict' + (rt.incomeCoversIt ? ' pass' : ' maybe') + '"><h3>' + esc(rt.name) + '</h3>'
      + '<div class="kv"><span>Cash deposit needed</span><span>' + fmtEur(rt.cashDepositNeeded) + '</span></div>'
      + '<div class="kv"><span>Mortgage</span><span>' + fmtEur(rt.mortgage) + '</span></div>'
      + '<div class="kv"><span>Income needed (4×)</span><span>' + fmtEur(rt.combinedGrossIncomeNeeded) + '</span></div>'
      + '<div class="kv"><span>Monthly payment at 3.10% / 30 years</span><span>' + fmtEur(rt.monthlyRepayment) + '</span></div>'
      + '<p>' + esc(rt.note) + ' ' + (rt.incomeCoversIt ? 'Your income covers this route.' : 'Your income does not reach this route on its own.') + '</p></div>';
  });
  el('routes').innerHTML = routeHtml;
  el('mathsRoutes').innerHTML = '<p>Every route needs the same 10% deposit (' + fmtEur(plan.deposit) + '). Help to Buy counts towards it, so the cash you save is the deposit minus Help to Buy. The First Home Scheme only fills the gap the deposit and the maximum mortgage leave. A lender can lend at most 4 times your gross income and 90% of the price.</p>';
  /* wizard */
  var wHtml = '';
  WIZARD_QS.forEach(function (q, i) {
    var ans = state.wizard[q.id] || '';
    wHtml += '<div class="wizard-q"><p>' + (i + 1) + '. ' + esc(q.q) + '</p><div class="radio-row" role="group" aria-label="' + esc(q.q) + '">'
      + q.options.map(function (o) { return '<label><input type="radio" name="wz-' + q.id + '" value="' + o.v + '"' + (ans === o.v ? ' checked' : '') + '> ' + esc(o.label) + '</label>'; }).join('')
      + '</div></div>';
  });
  el('wizard').innerHTML = wHtml;
  /* verdicts */
  var w = state.wizard;
  var answered = Object.keys(w).length;
  if (answered === 0) {
    el('wizardVerdicts').innerHTML = '<p>Answer the questions and the verdict for each scheme appears here.</p>';
  } else {
    var isFtb = w.buyer === 'ftb' || w.buyer === 'fresh';
    var isNew = w.property === 'new' || w.property === 'self';
    var liveOk = w.live5 === 'yes';
    var ltvOk = w.ltv === 'yes';
    var ltvUnsure = w.ltv === 'unsure';
    var htbOk = isFtb && isNew && liveOk && ltvOk && p.price <= HTB.maxPrice;
    var htbMaybe = isFtb && isNew && liveOk && ltvUnsure && p.price <= HTB.maxPrice;
    var htbReasons = [];
    if (w.buyer === 'owned') htbReasons.push('You have bought before, so you are not a first-time buyer.');
    if (w.property === 'second') htbReasons.push('Help to Buy is only for new builds and self-builds.');
    if (w.live5 === 'no') htbReasons.push('You must live in the home for at least 5 years.');
    if (w.ltv === 'no') htbReasons.push('The mortgage must be at least 70% of the price.');
    if (p.price > HTB.maxPrice) htbReasons.push('The price is over the €500,000 cap.');
    var htbAmt = (htbOk || htbMaybe) ? (w.tax === 'known' ? plan.helpToBuy.amount : null) : 0;
    var fhsOk = isFtb && isNew && p.price <= plan.firstHomeScheme.priceCeiling;
    var fhs = plan.firstHomeScheme;
    var msVerdict = w.ms === 'have'
      ? { cls: 'pass', label: 'On track', text: 'Keep saving €200–€2,500 a month without missing one. The €1,340 net bonus pays when a Bank of Ireland first-time buyer mortgage draws down, once you have saved at least €5,000 over 6 months.' }
      : w.ms === 'planning'
      ? { cls: 'maybe', label: 'Possible', text: 'Open a MortgageSaver and save €200–€2,500 a month for at least 6 months, reaching €5,000, then take a Bank of Ireland mortgage within 30 months of opening it.' }
      : { cls: 'fail', label: 'Not available', text: 'The bonus only pays on a Bank of Ireland MortgageSaver. Pick that way of saving in step 2 if you want it.' };
    el('wizardVerdicts').innerHTML =
      '<div class="verdict ' + (htbOk ? 'pass' : htbMaybe ? 'maybe' : 'fail') + '"><h3>Help to Buy <span class="pill ' + (htbOk ? 'pass' : htbMaybe ? 'maybe' : 'fail') + '">' + (htbOk ? 'Eligible' : htbMaybe ? 'Probably eligible' : 'Not eligible') + '</span></h3>'
      + '<p>' + (htbOk || htbMaybe
          ? (htbAmt != null ? 'Worth ' + fmtEur(htbAmt) + ' on your figures' + (plan.helpToBuy.amount > 0 && plan.helpToBuy.amount < plan.helpToBuy.cap ? ' — limited by the tax you paid over 4 years.' : '.') : 'Worth up to €35,000 — the exact amount depends on the tax you paid over 4 years.')
          : (htbReasons.length ? esc(htbReasons.join(' ')) : 'Answer the questions above to see why.'))
      + '</p><p>Next step: <a href="https://www.revenue.ie/en/online-services/services/common/myaccount.aspx" target="_blank" rel="noopener">check your figure in Revenue myAccount</a>.</p></div>'
      + '<div class="verdict ' + (fhsOk && fhs.funding > 0 ? 'pass' : fhsOk ? 'maybe' : 'fail') + '"><h3>First Home Scheme <span class="pill ' + (fhsOk && fhs.funding > 0 ? 'pass' : fhsOk ? 'maybe' : 'fail') + '">' + (fhsOk && fhs.funding > 0 ? 'Eligible' : fhsOk ? 'Eligible but not needed' : 'Not eligible') + '</span></h3>'
      + '<p>' + (fhsOk && fhs.funding > 0 ? 'Could fund ' + fmtEur(fhs.funding) + ' (' + fhs.sharePercent + '% of the price). The State takes that share of the home.'
          : fhsOk ? 'You meet the rules, but there is no gap: your deposit plus maximum mortgage already covers the price, so no equity funding is needed.'
          : (w.property === 'second' ? 'The First Home Scheme is only for new builds and self-builds.' : 'The price is over the ' + fmtEur(plan.firstHomeScheme.priceCeiling) + ' ceiling for ' + esc(p.county) + ', or you do not meet the first-time buyer rules.'))
      + '</p><p>Next step: <a href="https://www.firsthomescheme.ie" target="_blank" rel="noopener">run the official eligibility calculator</a>.</p></div>'
      + '<div class="verdict ' + msVerdict.cls + '"><h3>MortgageSaver bonus <span class="pill ' + msVerdict.cls + '">' + msVerdict.label + '</span></h3><p>' + esc(msVerdict.text) + '</p></div>';
  }
  /* HTB table */
  var htbRows = [35000, 30000, 20000, 0].map(function (amt) {
    var cash = Math.max(0, plan.deposit - amt);
    var mm = methodMonthsToReach(state.saveMethod, p.monthlySaving, cash, state.ownRate);
    return '<tr><td data-label="Help to Buy">' + fmtEur(amt) + '</td><td class="num" data-label="Cash deposit needed">' + fmtEur(cash) + '</td><td class="num" data-label="Months to save it">' + (mm == null ? 'over 10 years' : mm) + '</td></tr>';
  }).join('');
  el('htbTable').innerHTML = '<table class="stacked"><thead><tr><th>Help to Buy you actually get</th><th class="num">Cash deposit needed</th><th class="num">Months to save it</th></tr></thead><tbody>' + htbRows + '</tbody></table>'
    + '<p style="margin-top:0.5rem">Months are worked out at ' + fmtEur(p.monthlySaving) + ' a month with ' + esc(chosenMethodName()) + '. The extra costs on top — roughly €7,000–€9,000 for stamp duty, legal fees and valuation — are separate.</p>';
  /* FHS charges (detail only) */
  var funding = plan.firstHomeScheme.funding;
  var chargeRows = FHS.serviceCharge.map(function (s) {
    return '<tr><td data-label="Years">Years ' + s.from + '–' + (s.to >= 99 ? '30+' : s.to) + '</td><td class="num" data-label="Rate a year">' + fmtPct(s.rate) + '</td><td class="num" data-label="On ' + fmtEur(funding) + ' of equity">' + fmtEur(funding * s.rate) + ' a year</td></tr>';
  }).join('');
  el('fhsCharges').innerHTML = funding > 0
    ? '<table class="stacked"><thead><tr><th>Years</th><th class="num">Rate a year</th><th class="num">On ' + fmtEur(funding) + ' of equity</th></tr></thead><tbody><tr><td data-label="Years">Years 1–5</td><td class="num" data-label="Rate a year">0%</td><td class="num" data-label="On ' + fmtEur(funding) + ' of equity">€0</td></tr>' + chargeRows + '</tbody></table>'
    : '<p>No First Home Scheme equity applies on your current figures, so there are no service charges to show. Change the price, income or deposit in step 1 to see them.</p>';
  var sharePct = plan.firstHomeScheme.sharePercent;
  var redRows = [-0.10, 0, 0.10, 0.20].map(function (g) {
    var value = plan.price * (1 + g);
    return '<tr><td data-label="If the home’s value">Home value ' + (g === 0 ? 'stays the same' : (g > 0 ? '+' : '') + Math.round(g * 100) + '%') + ' (' + fmtEur(value) + ')</td><td class="num" data-label="You repay (' + sharePct + '% share)">' + fmtEur(value * sharePct / 100) + '</td></tr>';
  }).join('');
  el('fhsRedemption').innerHTML = funding > 0
    ? '<table class="stacked"><thead><tr><th>If the home’s value</th><th class="num">You repay (' + sharePct + '% share)</th></tr></thead><tbody>' + redRows + '</tbody></table>'
    : '';
}


/* ================= Daft link check ================= */
var daftLast = null;
/* The guided route for one home: deposit, grants, mortgage, payment and time
   to save — worked out on the visitor's own figures from step 1. */
function daftResultHtml(home) {
  var p = state.plan;
  var plan = depositPlan({ price: home.price, monthlySaving: p.monthlySaving, combinedGrossIncome: p.income, taxPaidFourYears: p.taxPaid, firstTimeBuyer: p.firstTime, isNewBuild: home.build === 'new', county: home.county });
  var mortgage = plan.price - plan.deposit;
  var months = chosenMonthsToTarget(plan.cashDepositNeeded);
  var fhs = plan.firstHomeScheme;
  var htb = plan.helpToBuy;
  var route = home.build === 'new' ? (fhs.funding > 0 ? plan.routes[0] : plan.routes[1]) : plan.routes[2];
  var cls = route.incomeCoversIt ? 'pass' : 'fail';
  var verdict = route.incomeCoversIt
    ? 'Your income covers this home — the mortgage on the ' + esc(route.name) + ' route is within 4 times your gross income.'
    : 'Your income does not reach the mortgage this home needs. You would need ' + fmtEur(route.combinedGrossIncomeNeeded) + ' combined gross income for a ' + fmtEur(route.mortgage) + ' mortgage.';
  var html = '<div class="verdict ' + cls + '"><h3>This home: ' + fmtEur(home.price) + ' in ' + esc(home.county) + '</h3>'
    + '<div class="kv"><span>Deposit needed (10%)</span><span>' + fmtEur(plan.deposit) + '</span></div>'
    + '<div class="kv"><span>Help to Buy</span><span>' + (htb.amount > 0 ? fmtEur(htb.amount) : 'Not available') + '</span></div>'
    + (htb.amount === 0 && htb.reasons.length ? '<p>' + esc(htb.reasons.join(' ')) + '</p>' : '')
    + '<div class="kv"><span>First Home Scheme equity</span><span>' + (fhs.funding > 0 ? fmtEur(fhs.funding) : 'Not available') + '</span></div>'
    + (home.build === 'new' && fhs.funding === 0 && fhs.reasons.length ? '<p>' + esc(fhs.reasons[0]) + '</p>' : '')
    + '<div class="kv"><span>Cash deposit to save</span><span class="big">' + fmtEur(plan.cashDepositNeeded) + '</span></div>'
    + '<div class="kv"><span>Mortgage</span><span>' + fmtEur(route.mortgage) + '</span></div>'
    + '<div class="kv"><span>Monthly payment at 3.10% over 30 years</span><span>' + fmtEur(route.monthlyRepayment) + '</span></div>'
    + '<div class="kv"><span>Stamp duty (1%)</span><span>' + fmtEur(plan.stampDuty) + '</span></div>'
    + '<div class="kv"><span>Extra costs (legal, valuation)</span><span>about €7,000–€9,000</span></div>'
    + '<div class="kv"><span>Months to save the cash deposit at ' + fmtEur(p.monthlySaving) + ' a month</span><span>' + (months == null ? 'over 10 years' : months + ' months') + '</span></div>'
    + '<p>' + verdict + '</p>'
    + (home.url ? '<p><a href="' + esc(home.url) + '" target="_blank" rel="noopener">Open the Daft listing →</a></p>' : '')
    + '<p><button type="button" class="btn secondary small" data-loadhome="' + esc(home.key) + '">Use these figures in the planner</button></p></div>';
  return html;
}
function renderDaftHomes() {
  if (!state.checkedHomes || state.checkedHomes.length === 0) { el('daftHomes').innerHTML = ''; return; }
  var rows = state.checkedHomes.map(function (h) {
    var plan = depositPlan({ price: h.price, monthlySaving: state.plan.monthlySaving, combinedGrossIncome: state.plan.income, taxPaidFourYears: state.plan.taxPaid, firstTimeBuyer: state.plan.firstTime, isNewBuild: h.build === 'new', county: h.county });
    var mortgage = plan.price - plan.deposit;
    var label = fmtEur(h.price) + ' in ' + esc(h.county);
    return '<tr><td data-label="Home"><strong>' + (h.url ? '<a href="' + esc(h.url) + '" target="_blank" rel="noopener">' + label + '</a>' : label) + '</strong><br><span style="color:var(--muted);font-size:0.9rem">' + (h.build === 'new' ? 'new build' : 'second-hand') + ' · ' + esc(h.type) + '</span></td>'
      + '<td class="num" data-label="Cash deposit">' + fmtEur(plan.cashDepositNeeded) + '</td>'
      + '<td class="num" data-label="Monthly payment">' + fmtEur(monthlyRepayment(mortgage, 0.031, 30)) + '</td>'
      + '<td class="actions"><button type="button" class="btn small secondary" data-loadhome="' + esc(h.key) + '">Load</button> <button type="button" class="btn small secondary" data-delhome="' + esc(h.key) + '">Remove</button></td></tr>';
  }).join('');
  el('daftHomes').innerHTML = '<h3>Homes you have checked</h3><table class="stacked"><thead><tr><th>Home</th><th class="num">Cash deposit</th><th class="num">Monthly payment</th><th></th></tr></thead><tbody>' + rows + '</tbody></table>';
}

function renderStep6(plan) {
  var p = state.plan;
  var depositAvailable = (p.savings || 0) + plan.helpToBuy.amount;
  var maxPrice = Math.min(depositAvailable / CENTRAL_BANK.minDepositShare, plan.maxMortgage / CENTRAL_BANK.maxLtv);
  maxPrice = Math.max(0, Math.floor(maxPrice / 1000) * 1000);
  el('heroBudget').textContent = fmtEur(maxPrice);
  el('heroBudgetSub').textContent = 'With ' + fmtEur(depositAvailable) + ' for a deposit and a maximum mortgage of ' + fmtEur(plan.maxMortgage) + '. The First Home Scheme can stretch this further on a new build.';
  /* buy links */
  var ci = countyInfo(p.county);
  var typePlural = p.type === 'house' ? 'houses' : 'apartments';
  var typeSingular = p.type === 'house' ? 'house' : 'apartment';
  var price = Math.round(p.price);
  var daftUrl = 'https://www.daft.ie/property-for-sale/' + ci.daft + '/' + typePlural + '?salePrice_to=' + price;
  var myhomeUrl = 'https://www.myhome.ie/residential/' + ci.daft + '/' + typeSingular + '-for-sale?maxprice=' + price;
  var pprUrl = 'https://propertypriceregister.ie/website/npsra/pprweb.nsf/PPR?OpenForm&County=' + encodeURIComponent(ci.ppr);
  el('buyLinks').innerHTML = '<ul class="link-list">'
    + '<li><a href="' + daftUrl + '" target="_blank" rel="noopener">See ' + typePlural + ' up to ' + fmtEur(price) + ' in ' + esc(p.county) + ' on Daft</a><div class="desc">Live listings, price and county carried through.</div></li>'
    + '<li><a href="' + myhomeUrl + '" target="_blank" rel="noopener">See ' + typePlural + ' up to ' + fmtEur(price) + ' in ' + esc(p.county) + ' on MyHome</a><div class="desc">Live listings, price and county carried through.</div></li>'
    + '<li><a href="' + pprUrl + '" target="_blank" rel="noopener">Search ' + esc(p.county) + ' sales on the Property Price Register</a><div class="desc">What homes actually sold for — the Register’s search form opens with the county chosen.</div></li></ul>';
  var ceilingKnown = ci.ceiling != null;
  el('fhsHeadroom').textContent = p.build === 'new'
    ? (ceilingKnown
        ? 'The First Home Scheme ceiling for ' + p.county + ' is ' + fmtEur(ci.ceiling) + ' — a ' + fmtEur(price) + ' home ' + (price <= ci.ceiling ? 'fits under it.' : 'is over it, so the scheme would not apply.')
        : 'The First Home Scheme ceiling for ' + p.county + ' is not in this planner — check it on firsthomescheme.ie before relying on the scheme.')
    : 'Second-hand homes do not qualify for Help to Buy or the First Home Scheme.';
  /* next steps */
  var steps = [
    'Check your Help to Buy figure in Revenue myAccount (step 5).',
    'Open your saving accounts and set up the monthly amount.',
    'Save for 6 months without missing one — lenders want to see the habit.',
    'Get Approval in Principle from a lender.',
    'Apply for Help to Buy — and the First Home Scheme, if you need it — before signing contracts.',
    'Find a solicitor and budget for stamp duty and legal costs.',
    'Make an offer, sign contracts, draw down.'
  ];
  el('nextSteps').innerHTML = steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
  /* scenarios */
  var scHtml = state.scenarios.length === 0
    ? '<p>No scenarios saved yet.</p>'
    : '<table class="stacked"><thead><tr><th>Scenario</th><th class="num">Price</th><th class="num">Cash deposit</th><th class="num">Mortgage</th><th class="num">Monthly payment</th><th></th></tr></thead><tbody>'
    + state.scenarios.map(function (s) {
        var sp = depositPlan({ price: s.plan.price, monthlySaving: s.plan.monthlySaving, combinedGrossIncome: s.plan.income, taxPaidFourYears: s.plan.taxPaid, firstTimeBuyer: s.plan.firstTime, isNewBuild: s.plan.build === 'new', county: s.plan.county });
        return '<tr><td data-label="Scenario"><strong>' + esc(s.name) + '</strong><br><span style="color:var(--muted);font-size:0.9rem">' + esc(s.plan.county) + ' · ' + (s.plan.build === 'new' ? 'new build' : 'second-hand') + '</span></td>'
          + '<td class="num" data-label="Price">' + fmtEur(sp.price) + '</td>'
          + '<td class="num" data-label="Cash deposit">' + fmtEur(sp.cashDepositNeeded) + '</td>'
          + '<td class="num" data-label="Mortgage">' + fmtEur(sp.price - sp.deposit) + '</td>'
          + '<td class="num" data-label="Monthly payment">' + fmtEur(monthlyRepayment(sp.price - sp.deposit, 0.031, 30)) + '</td>'
          + '<td class="actions"><button type="button" class="btn small secondary" data-loadscenario="' + s.id + '">Load</button> <button type="button" class="btn small secondary" data-delscenario="' + s.id + '">Delete</button></td></tr>';
      }).join('') + '</tbody></table>';
  el('scenarios').innerHTML = scHtml;
  /* Daft homes checked: list stays live as the step-1 figures change */
  renderDaftHomes();
  if (daftLast) el('daftResult').innerHTML = daftResultHtml(daftLast);
}

function renderAll() {
  var plan = currentPlan();
  renderStep1(plan);
  renderStep2(plan);
  renderStep3(plan);
  renderStep4(plan);
  renderStep5(plan);
  renderStep6(plan);
}

/* ================= navigation ================= */
var currentStep = 1;
function showStep(n) {
  currentStep = n;
  var sections = document.querySelectorAll('.step');
  sections.forEach(function (s) { s.classList.toggle('active', s.id === 'step-' + n); });
  document.querySelectorAll('#stepnav button, #bottombar button').forEach(function (b) {
    b.setAttribute('aria-current', String(Number(b.getAttribute('data-step')) === n));
  });
  try { history.replaceState(null, '', '#step-' + n); } catch (e) {}
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* Copy the saved plan back into the step-1 form fields. */
function syncPlanForm() {
  el('inIncome').value = state.plan.income;
  el('inSavings').value = state.plan.savings;
  el('inPrice').value = state.plan.price;
  el('inTax').value = state.plan.taxPaid;
  el('inMonthly').value = state.plan.monthlySaving;
  el('inCounty').value = state.plan.county;
  document.querySelectorAll('input[name="inType"]').forEach(function (r) { r.checked = r.value === state.plan.type; });
  document.querySelectorAll('input[name="inBuild"]').forEach(function (r) { r.checked = r.value === state.plan.build; });
  el('inFirstTime').checked = state.plan.firstTime;
}

/* ================= init (browser only) ================= */
if (typeof document !== 'undefined') {
  loadState();
  /* county select */
  el('inCounty').innerHTML = COUNTIES.map(function (c) {
    return '<option value="' + esc(c.name) + '"' + (c.name === state.plan.county ? ' selected' : '') + '>' + esc(c.name) + (c.ceiling != null ? ' — FHS ceiling ' + fmtEur(c.ceiling) : '') + '</option>';
  }).join('');
  el('daftCounty').innerHTML = COUNTIES.map(function (c) {
    return '<option value="' + esc(c.name) + '"' + (c.name === state.plan.county ? ' selected' : '') + '>' + esc(c.name) + '</option>';
  }).join('');
  /* fill forms from state */
  (function fillForm() {
    el('inIncome').value = state.plan.income;
    el('inSavings').value = state.plan.savings;
    el('inPrice').value = state.plan.price;
    el('inTax').value = state.plan.taxPaid;
    el('inMonthly').value = state.plan.monthlySaving;
    el('inCounty').value = state.plan.county;
    document.querySelectorAll('input[name="inType"]').forEach(function (r) { r.checked = r.value === state.plan.type; });
    document.querySelectorAll('input[name="inBuild"]').forEach(function (r) { r.checked = r.value === state.plan.build; });
    el('inFirstTime').checked = state.plan.firstTime;
    el('bTakeHome').value = state.budget.takeHome;
    el('bPartner').value = state.budget.partner;
    el('bRent').value = state.budget.rent;
    el('bFood').value = state.budget.food;
    el('bFamily').value = state.budget.family;
    el('bOther').value = state.budget.other;
    el('bInvest').value = state.budget.invest;
    el('bDeposit').value = state.budget.deposit;
    el('ownRate').value = (state.ownRate * 100).toFixed(2);
    el('slPrice').value = state.lab.price;
    el('slDeposit').value = state.lab.deposit;
    el('slRate').value = (state.lab.rate * 100).toFixed(2);
    el('slTerm').value = state.lab.term;
    if (state.detail) document.body.classList.add('detail-on');
    updateDetailBtn();
  })();

  function updateDetailBtn() {
    var b = el('detailToggle');
    b.setAttribute('aria-pressed', String(state.detail));
    b.textContent = "I'm ready for the detail: " + (state.detail ? 'on' : 'off');
  }
  el('detailToggle').addEventListener('click', function () {
    state.detail = !state.detail;
    document.body.classList.toggle('detail-on', state.detail);
    updateDetailBtn();
    saveState();
  });

  /* plan inputs */
  function bindPlan(id, key, parse) {
    el(id).addEventListener('input', function () {
      var v = parse ? parse(el(id).value) : parseFloat(el(id).value);
      if (!isNaN(v)) { state.plan[key] = v; saveState(); renderAll(); }
    });
  }
  bindPlan('inIncome', 'income');
  bindPlan('inSavings', 'savings');
  bindPlan('inPrice', 'price');
  bindPlan('inTax', 'taxPaid');
  bindPlan('inMonthly', 'monthlySaving');
  el('inCounty').addEventListener('change', function () { state.plan.county = el('inCounty').value; saveState(); renderAll(); });
  document.querySelectorAll('input[name="inType"]').forEach(function (r) {
    r.addEventListener('change', function () { state.plan.type = r.value; saveState(); renderAll(); });
  });
  document.querySelectorAll('input[name="inBuild"]').forEach(function (r) {
    r.addEventListener('change', function () { state.plan.build = r.value; saveState(); renderAll(); });
  });
  el('inFirstTime').addEventListener('change', function () { state.plan.firstTime = el('inFirstTime').checked; saveState(); renderAll(); });

  /* budget inputs */
  [['bTakeHome', 'takeHome'], ['bPartner', 'partner'], ['bRent', 'rent'], ['bFood', 'food'], ['bFamily', 'family'], ['bOther', 'other'], ['bInvest', 'invest'], ['bDeposit', 'deposit']].forEach(function (pair) {
    el(pair[0]).addEventListener('input', function () {
      var v = parseFloat(el(pair[0]).value);
      if (!isNaN(v)) { state.budget[pair[1]] = v; saveState(); renderAll(); }
    });
  });
  el('useLeftoverBtn').addEventListener('click', function () {
    var b = monthlyBudget({ takeHomePay: state.budget.takeHome, partnerTakeHomePay: state.budget.partner, rentAndBills: state.budget.rent, foodAndOther: state.budget.food, familySupport: state.budget.family, otherOutgoings: state.budget.other, investment: state.budget.invest, depositSaving: state.budget.deposit });
    if (b.leftover > 0) {
      state.plan.monthlySaving = b.leftover + state.budget.deposit;
      el('inMonthly').value = state.plan.monthlySaving;
      saveState(); renderAll();
    }
  });
  el('ownRate').addEventListener('input', function () {
    var v = parseFloat(el('ownRate').value);
    if (!isNaN(v) && v >= 0) { state.ownRate = v / 100; saveState(); renderAll(); }
  });

  /* mortgage lab sliders */
  [['slPrice', 'price', 1], ['slDeposit', 'deposit', 1], ['slRate', 'rate', 0.01], ['slTerm', 'term', 1]].forEach(function (cfg) {
    el(cfg[0]).addEventListener('input', function () {
      var v = parseFloat(el(cfg[0]).value);
      if (!isNaN(v)) { state.lab[cfg[1]] = v * cfg[2]; saveState(); renderStep4(currentPlan()); }
    });
  });

  /* delegated clicks: maths toggles, terms, methods, examples, milestones, log, scenarios, step links, wizard/readiness radios */
  document.addEventListener('click', function (e) {
    var t = e.target;
    var mathsBtn = t.closest ? t.closest('.maths-toggle') : null;
    if (mathsBtn) {
      var box = el(mathsBtn.getAttribute('data-maths'));
      if (box) {
        var open = box.classList.toggle('open');
        mathsBtn.textContent = mathsBtn.textContent.replace(open ? '▸' : '▾', open ? '▾' : '▸');
      }
      return;
    }
    var termBtn = t.closest ? t.closest('.term') : null;
    if (termBtn) {
      var def = TERMS[termBtn.getAttribute('data-term')];
      if (!def) return;
      var next = termBtn.nextElementSibling;
      document.querySelectorAll('.term-def').forEach(function (d) { if (d !== next) d.remove(); });
      if (next && next.classList.contains('term-def')) { next.remove(); return; }
      var span = document.createElement('span');
      span.className = 'term-def';
      span.textContent = def;
      termBtn.after(span);
      return;
    }
    var methodBtn = t.closest ? t.closest('[data-method]') : null;
    if (methodBtn) {
      state.saveMethod = methodBtn.getAttribute('data-method');
      saveState(); renderAll();
      return;
    }
    var exBtn = t.closest ? t.closest('[data-example]') : null;
    if (exBtn) {
      var ex = EXAMPLES.filter(function (x) { return x.id === exBtn.getAttribute('data-example'); })[0];
      if (ex) {
        state.plan = Object.assign({}, state.plan, ex.plan);
        el('inIncome').value = state.plan.income;
        el('inSavings').value = state.plan.savings;
        el('inPrice').value = state.plan.price;
        el('inTax').value = state.plan.taxPaid;
        el('inMonthly').value = state.plan.monthlySaving;
        el('inCounty').value = state.plan.county;
        document.querySelectorAll('input[name="inType"]').forEach(function (r) { r.checked = r.value === state.plan.type; });
        document.querySelectorAll('input[name="inBuild"]').forEach(function (r) { r.checked = r.value === state.plan.build; });
        el('inFirstTime').checked = state.plan.firstTime;
        saveState(); renderAll(); showStep(1);
      }
      return;
    }
    var msBtn = t.closest ? t.closest('[data-milestone]') : null;
    if (msBtn) {
      var mid = msBtn.getAttribute('data-milestone');
      var st = state.milestones[mid] || {};
      st.status = msBtn.getAttribute('data-status');
      if (st.status === 'done') st.date = new Date().toISOString().slice(0, 10);
      state.milestones[mid] = st;
      saveState(); renderStep3(currentPlan());
      return;
    }
    var logDel = t.closest ? t.closest('[data-logdel]') : null;
    if (logDel) {
      state.savingsLog = state.savingsLog.filter(function (x) { return String(x.id) !== logDel.getAttribute('data-logdel'); });
      saveState(); renderStep3(currentPlan());
      return;
    }
    var loadSc = t.closest ? t.closest('[data-loadscenario]') : null;
    if (loadSc) {
      var sc = state.scenarios.filter(function (x) { return String(x.id) === loadSc.getAttribute('data-loadscenario'); })[0];
      if (sc) {
        state.plan = Object.assign({}, state.plan, sc.plan);
        el('inIncome').value = state.plan.income;
        el('inSavings').value = state.plan.savings;
        el('inPrice').value = state.plan.price;
        el('inTax').value = state.plan.taxPaid;
        el('inMonthly').value = state.plan.monthlySaving;
        el('inCounty').value = state.plan.county;
        document.querySelectorAll('input[name="inType"]').forEach(function (r) { r.checked = r.value === state.plan.type; });
        document.querySelectorAll('input[name="inBuild"]').forEach(function (r) { r.checked = r.value === state.plan.build; });
        el('inFirstTime').checked = state.plan.firstTime;
        saveState(); renderAll(); showStep(1);
      }
      return;
    }
    var delSc = t.closest ? t.closest('[data-delscenario]') : null;
    if (delSc) {
      state.scenarios = state.scenarios.filter(function (x) { return String(x.id) !== delSc.getAttribute('data-delscenario'); });
      saveState(); renderStep6(currentPlan());
      return;
    }
    var loadHome = t.closest ? t.closest('[data-loadhome]') : null;
    if (loadHome) {
      var home = state.checkedHomes.filter(function (x) { return x.key === loadHome.getAttribute('data-loadhome'); })[0] || daftLast;
      if (home) {
        state.plan.price = home.price;
        state.plan.county = home.county;
        state.plan.type = home.type;
        state.plan.build = home.build;
        syncPlanForm();
        saveState(); renderAll(); showStep(1);
      }
      return;
    }
    var delHome = t.closest ? t.closest('[data-delhome]') : null;
    if (delHome) {
      var key = delHome.getAttribute('data-delhome');
      state.checkedHomes = state.checkedHomes.filter(function (x) { return x.key !== key; });
      if (daftLast && daftLast.key === key) { daftLast = null; el('daftResult').innerHTML = ''; }
      saveState(); renderDaftHomes();
      return;
    }
    var labReset = t.closest ? t.closest('#labResetBtn') : null;
    if (labReset) {
      var plan = currentPlan();
      state.lab = { price: plan.price, deposit: plan.deposit, rate: 0.031, term: 30 };
      el('slPrice').value = state.lab.price;
      el('slDeposit').value = state.lab.deposit;
      el('slRate').value = (state.lab.rate * 100).toFixed(2);
      el('slTerm').value = state.lab.term;
      saveState(); renderStep4(plan);
      return;
    }
    var stepLink = t.closest ? t.closest('.step-link') : null;
    if (stepLink) { e.preventDefault(); showStep(Number(stepLink.getAttribute('data-step'))); return; }
  });

  /* wizard + readiness radios (change events, delegated) */
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t.name && t.name.indexOf('rq-') === 0) {
      state.readiness[t.name.slice(3)] = t.value;
      saveState(); renderStep2(currentPlan());
    } else if (t.name && t.name.indexOf('wz-') === 0) {
      state.wizard[t.name.slice(3)] = t.value;
      saveState(); renderStep5(currentPlan());
    }
  });

  /* savings log */
  el('logDate').value = new Date().toISOString().slice(0, 10);
  el('addLogBtn').addEventListener('click', function () {
    var amt = parseFloat(el('logAmount').value);
    var dt = el('logDate').value;
    if (isNaN(amt) || amt <= 0 || !dt) return;
    state.savingsLog.push({ id: Date.now(), date: dt, amount: amt });
    el('logAmount').value = '';
    saveState(); renderStep3(currentPlan());
  });

  /* scenarios */
  el('saveScenarioBtn').addEventListener('click', function () {
    var name = el('scenarioName').value.trim() || ('Scenario ' + (state.scenarios.length + 1));
    state.scenarios.push({ id: Date.now(), name: name, plan: Object.assign({}, state.plan) });
    el('scenarioName').value = '';
    saveState(); renderStep6(currentPlan());
  });
  el('copySummaryBtn').addEventListener('click', function () {
    var plan = currentPlan();
    var text = 'Ireland Home Deposit Planner — my plan\n'
      + 'Home price: ' + fmtEur(plan.price) + ' in ' + state.plan.county + ' (' + (state.plan.build === 'new' ? 'new build' : 'second-hand') + ')\n'
      + 'Deposit needed (10%): ' + fmtEur(plan.deposit) + '\n'
      + 'Help to Buy: ' + fmtEur(plan.helpToBuy.amount) + '\n'
      + 'Cash deposit to save: ' + fmtEur(plan.cashDepositNeeded) + '\n'
      + 'Mortgage: ' + fmtEur(plan.price - plan.deposit) + ' — about ' + fmtEur(monthlyRepayment(plan.price - plan.deposit, 0.031, 30)) + ' a month at 3.10% over 30 years\n'
      + 'Saving ' + fmtEur(state.plan.monthlySaving) + ' a month with ' + chosenMethodName() + ' — about ' + fmtMonths(chosenMonthsToTarget(plan.cashDepositNeeded)) + ' to the cash deposit.\n'
      + 'Figures are illustrative, checked 9 December 2026. Not financial advice.';
    function done() { el('copySummaryBtn').textContent = 'Copied ✓'; setTimeout(function () { el('copySummaryBtn').textContent = 'Copy a summary'; }, 2000); }
    if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(text).then(done, done); }
    else { done(); }
  });

  /* Daft link check */
  el('daftParseBtn').addEventListener('click', function () {
    var parsed = parseDaftUrl(el('daftUrl').value);
    if (!parsed.ok) {
      el('daftParsed').innerHTML = '<p>That does not look like a Daft listing link. Copy the link from the address bar on the listing page — it ends in a number, like daft.ie/for-sale/house-.../12345678.</p>';
      return;
    }
    if (parsed.type) {
      document.querySelectorAll('input[name="daftType"]').forEach(function (r) { r.checked = r.value === parsed.type; });
    }
    if (parsed.county) el('daftCounty').value = parsed.county;
    el('daftParsed').innerHTML = '<p>Link read: ' + (parsed.type ? esc(parsed.type) : 'home') + (parsed.county ? ' in ' + esc(parsed.county) : '') + (parsed.id ? ' (Daft ad ' + esc(parsed.id) + ')' : '') + '. Add the asking price below — it is not in the link.</p>';
  });
  el('daftCheckBtn').addEventListener('click', function () {
    var price = parseFloat(el('daftPrice').value);
    if (isNaN(price) || price <= 0) {
      el('daftResult').innerHTML = '<p>Add the asking price first — it is the one thing the link cannot tell us.</p>';
      return;
    }
    var parsed = parseDaftUrl(el('daftUrl').value);
    var build = 'second';
    document.querySelectorAll('input[name="daftBuild"]').forEach(function (r) { if (r.checked) build = r.value; });
    var type = 'house';
    document.querySelectorAll('input[name="daftType"]').forEach(function (r) { if (r.checked) type = r.value; });
    var home = {
      key: parsed.ok && parsed.id ? 'daft-' + parsed.id : 'daft-' + Date.now(),
      url: parsed.ok ? parsed.url : '',
      price: Math.round(price),
      county: el('daftCounty').value || 'Dublin',
      type: type,
      build: build
    };
    daftLast = home;
    var found = false;
    state.checkedHomes = state.checkedHomes.map(function (h) {
      if (h.key === home.key) { found = true; return home; }
      return h;
    });
    if (!found) state.checkedHomes.push(home);
    saveState();
    el('daftResult').innerHTML = daftResultHtml(home);
    renderDaftHomes();
  });

  /* step nav */
  document.querySelectorAll('#stepnav button, #bottombar button').forEach(function (b) {
    b.addEventListener('click', function () { showStep(Number(b.getAttribute('data-step'))); });
  });

  /* start on the step in the hash, if any */
  var m = (location.hash || '').match(/step-(\d)/);
  var startStep = m ? Number(m[1]) : 1;
  if (startStep < 1 || startStep > 7) startStep = 1;
  renderAll();
  showStep(startStep);
}
