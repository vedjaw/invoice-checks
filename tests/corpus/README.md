# Invoice set

1,033 different invoices, each sent through the real system: file bytes, reading, matching, rules, database, decision. Most are digital PDFs. 47 are scans, photos or odd files.

```bash
npm run corpus                  # everything, about a minute
npm run corpus -- catch         # one group
npm run corpus -- -t tally      # by name
```

The invoices are saved in `tests/corpus/out/`, so any of them can also be uploaded to the page by hand. `out/results.json` has the details of every result.

## What the result means

Each invoice is drawn from known facts (`facts.ts`), so the right answer never comes from the reader itself.

| Result | Meaning | Goal |
|---|---|---|
| PAID WRONGLY | A bad invoice was approved | Always 0. Never accept a change that raises it |
| FALSE ALARM | A good invoice was held or rejected | As low as possible |
| WRONG REASON | Stopped, but not by the check that should catch it. It can get through once the other mistake is fixed | 0 |
| MISREAD | Right decision, but a field was read wrongly | 0 |
| YOUR CALL | Depends on company policy. Listed, not counted | Decide, then remove `policy: true` |

Making a check stricter usually lowers the first number and raises the second. Run the whole set after every change and look at both.

## Groups

| File | What is in it | Right answer |
|---|---|---|
| `tables` | Item tables of many programs: Tally settings, grouped GST headings, MRP, two price or quantity columns, names on two lines | Approve the good ones, hold the ones with an error |
| `layouts` | Tally, Zoho Books, QuickBooks, marketplace, GST columns, two pages, wrapped names | Approve |
| `fields` | One field written differently each time: dates, numbers, amounts, bank details, units | Approve |
| `amounts` | Dates, amounts, names of totals and taxes, and part payments, in wording the reader had not seen | Both |
| `orders` | PO numbers in other forms, several POs, and POs that a remark only mentions | Both |
| `remarks` | Ordinary sentences with words like "GST" or "total" and a number | Approve |
| `wording` | Right goods under other names, and wrong goods that look right | Both |
| `catch` | Price, quantity, PO, bank, tax, currency, credit notes, wrong buyer | Stop, for the right reason |
| `near-misses` | Wording that comes close to a problem: "until paid in full", a proforma number, shipped to another company | Approve |
| `second-look` | Wording the checks were tried on after they were written | Both |
| `notices` | A sister company as the buyer, accounts without a label, requests to pay by UPI, and unusual ways to say paid, draft or cancelled | Both |
| `names` | The vendor's name printed in other ways, and other companies using its tax number | Both |
| `history` | Split deliveries and duplicates | Both |
| `scans`, `photos`, `bad-pictures` | Pictures from clean to barely readable | Both |

## Adding an invoice that went wrong

Add one entry to the group it belongs to. Say what is different and leave out the rest:

```ts
good('date-short-year', 'Date as 22-Dec-26', { meta: header(1, 'Invoice Date:', '22-Dec-26') }),
bad('tax-28', 'GST at 28%', ['T2'], { po: '012', taxRate: 28 }),
```

`po: '012'` fills in the vendor, items, prices, tax and bank details from the sample database. All settings are in `Doc` in `sheet.ts`. Do not run this at the same time as `npm test`: both read pictures, and the slower one can time out. Never copy a real invoice in here, because this repository is public. Rebuild its layout with the sample vendors.

This is not part of `npm test`, so known failures do not block publishing. Once it is all green, add `npm run corpus` to `.github/workflows/publish.yml`.
