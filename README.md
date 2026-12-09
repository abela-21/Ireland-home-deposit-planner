# Ireland Home Deposit Planner — static web app

A free, plain-English planner for first-time buyers in Ireland: work out your
deposit, Help to Buy, the First Home Scheme and your mortgage. No account, no
sign-in, nothing you type leaves your device — your plan is saved only in your
own browser (localStorage).

## Files

- `index.html` — the whole planner: a 7-step journey (Start, Save, Track,
  Mortgage, Government help, Find & buy, Sources). Step 6 has a "Found a
  home on Daft?" check: paste a Daft.ie listing link, add the asking price,
  and the planner works out the deposit, grants, mortgage and monthly payment
  for that exact home, and keeps a list of homes checked.
- `styles.css` — clean, calm, mobile-first styling (system fonts only)
- `app.js` — all logic, no build step, no dependencies
- `vercel.json` — static site config for Vercel

## Run it locally

Any static server works, for example:

```bash
python3 -m http.server 8000
# then open http://localhost:8000
```

Or just open `index.html` in a browser (all features work from `file://`
except nothing — everything is local).

## Deploy to Vercel (free)

```bash
npx vercel
```

Or connect the GitHub repo to Vercel and let it deploy on every push. The
site is fully static, so it fits the Vercel Hobby (free) plan.

## Figures

Checked 9 December 2026:

- Help to Buy cap **€35,000** (contracts 7 Oct 2026 – 31 Dec 2029; €30,000
  before), new builds ≤ €500,000, mortgage ≥ 70% of price
- First Home Scheme up to **30%** of the price, **20%** with Help to Buy;
  no income limit; Dublin ceiling €500,000
- Bank of Ireland SuperSaver **3.00% AER** for the first 12 months, then
  2.00% variable; MortgageSaver **2.00%** variable with a **€2,000 grant
  (less DIRT = €1,340 net)** at drawdown
- Central Bank: borrow up to **4× gross income**, **90% LTV** for
  first-time buyers
- DIRT **33%** on deposit interest; stamp duty **1%** up to €1,000,000

Rates and scheme rules change. Recheck on revenue.ie, firsthomescheme.ie and
bankofireland.com before acting. This is general information, not
personalised financial, tax or legal advice.

## Tests

```bash
node test.mjs
```

Checks the calculation engine against the verified figures (deposit, Help to
Buy, First Home Scheme, savings forecast, months to deposit) and verifies
that every element id the JavaScript uses exists in `index.html`.
