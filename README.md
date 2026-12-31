# Invoice checks

Upload a vendor invoice (PDF, scan or phone photo). The page reads it, matches it to purchase orders already in the database, and gives a decision with reasons. Each PO on an invoice gets its own decision.

**Live page:** https://vedjaw.github.io/invoice-checks/

All companies, invoices and numbers are fictional. Do not upload real invoices.

## How it works

Everything runs in the browser. There is no server.

| Step | What happens | Code |
|---|---|---|
| 1. Received | Save the file, refuse exact copies | `src/engine/pipeline.ts` |
| 2. Read | Digital PDF: take the text. Scan or photo: straighten, even out the light, OCR (Tesseract) | `src/read/` |
| 3. Vendor and duplicates | Is it an invoice, unpaid, and billed to us? Then tax number, company name, every bank account printed, and earlier invoices with the same or nearly the same number | `src/engine/rules.ts` |
| 4. POs found | Does each PO exist, belong to this vendor, and stay open? | `src/engine/rules.ts` |
| 5. Lines matched | Item code, then same words, then model number, then AI | `src/engine/matching.ts` |
| 6. Numbers checked | Price (too high, or far too low), tax, total, and quantity against what earlier invoices already used. Tax inside the prices is taken out first | `src/engine/rules.ts` |
| 7. Decision | One result per PO, then one for the invoice | `src/engine/pipeline.ts` |

- **Database:** PostgreSQL running in the browser ([PGlite](https://pglite.dev)). 11 tables in `src/db/schema.ts`, sample data in `src/db/seed.ts`. Each visitor has their own copy, kept in their browser.
- **Who is billing:** the tax number finds the vendor, and the company name has to agree with it. A tax number is printed on every invoice, so anyone can copy one. Capitals, spaces and "Pvt" or "Private" make no difference. A town, branch or "(Regd.)" behind the name is ignored, and so are lines about dealers, brands and groups. Any other name is held, and so is a name or bank account number that cannot be read.
- **AI is a fallback.** It is asked only about lines the rules cannot match. Its suggestion is used only if the model number, or the unit and price, agree. It uses free models through OpenRouter.
- **Tax inside the prices:** the arithmetic decides. If the lines alone add up to the total, tax is inside them, so it is taken out before comparing with the PO. If no tax is shown and the price is then far below the PO, the invoice is held, because the vendor may have forgotten the tax.
- **Discounts:** the price compared with the PO is always the one before any discount, so a discount cannot hide a price increase. Discounts can be on an item or on the whole invoice, in rupees or as a percentage. One that is printed in both places is taken off once.
- **PO numbers:** `PO/2026/012`, `PO2026012`, `PO#2026-012` and, behind a label such as "PO No:", `2026-012` all mean `PO-2026-012`. If the header or the item table names a PO, one that a remark only mentions is not used. The "POs found" step says so.
- **Part paid:** an advance or a balance under the total holds the invoice, also in a sentence. So does any other amount there that nothing on the invoice explains.
- **Extra charges** (freight, packing, surcharge, insurance and similar) count together against one limit: 5% of goods and at most ₹5,000.
- **Bundled lines** ("IT equipment, 1 lot") always wait for a person. If the price equals everything still open on the PO, the page suggests that match.
- **No key in the code.** This page is public, so each person connects their own OpenRouter account with the "AI helper" button. The key stays in their browser.
- **Pace:** each step is shown for at least 0.45 seconds so people can follow. The times printed are the real ones.

## Run it

```bash
npm ci
npm run dev
npm test
npm run corpus   # 790 different invoices, see tests/corpus/README.md
```

`uv run tools/make_samples.py` recreates the sample invoices and the two in `tests/files` (on a Mac, for the fonts).

## Limits

- Reading uses labels, positions and arithmetic, not AI. An unusual layout or a blurry photo goes on hold instead of being guessed.
- GST is assumed to be 18% on everything, and all POs are in rupees.
- Data is not shared between people or devices.
