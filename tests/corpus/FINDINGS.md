# What the invoice set found

30 December 2026, AI helper off unless a case needs it. The first run was on commit `f288355` with 254 invoices, 10 of them "your call". Causes 1 to 6, where money could go out wrongly, are fixed. Most of what is left is good invoices that are held.

| The first 254 invoices | Before | After fixing 1 to 6 |
|---|---|---|
| Right | 144 | 175 |
| Paid wrongly | 19 | 0 |
| False alarms | 53 | 52 |
| Wrong reason | 8 | 4 |
| Misread | 20 | 13 |

"Before" is counted again with invoice numbers that do not start with "INV-". In the very first run they all did, which hid some misread numbers (then: 145 right, 21 paid wrongly).

**How far to trust the zero.** The checks were then tried on wording they had not seen (`second-look`), in three rounds, with fixes in between:

| Round | Invoices | Right first time | Bad ones approved | Good ones held |
|---|---|---|---|---|
| 1 | 66 | 57 | 4 | 3 |
| 2 | 30 | 19 | 7 | 1 |
| 3, mostly good invoices | 31 | 30 | 1 | 0 |

So a new way of writing "already paid", or an unusual document title, can still get through. Most of the misses were of those two kinds. Add each one you meet.

## Fixed: money could go out wrongly

1. **Bank details.** Every account and IFSC on the page is read and compared, with more ways of writing the label. If bank details are printed but cannot be read, the invoice is held (V7) instead of saying "No bank details printed".
2. **What the document is, and who it is for.** Held: credit and debit notes, proformas, quotations, receipts and similar (R4), anything that says it is paid or shows an advance (R5), and invoices billed to another company or without our name (R6).
3. **Nearly the same number.** KTS-4001/26-27, KTS-4OO1 and 4001 are held if the total is the same as KTS-4001. A revised copy such as KTS-4001-R1 is held at any total (D6). KTS-4002, another year or another branch is not.
4. **Invoice number.** The title "TAX INVOICE", e-way bills, proformas and dates are no longer read as the number.
5. **Currency.** Signs, words and headings such as "Amount (USD)" count. A remark that only mentions USD does not.
6. **Price far below the PO.** More than 50% lower is held (L5). The limit is `lowPricePct` in `src/config.ts`.

## Fixed: later the same day

- **Crash.** "31 Nov 2026", or a phone number read as a price, ended in "The check did not finish", and checking again could not help. These values now count as not readable, so the invoice is held with a reason. `withinReason` in `src/engine/rules.ts`, limits in `src/config.ts`.
- **Vendor name.** The name has to agree with the tax number. "Pvt Ltd, Jaipur", "(Regd.)", a name without "Pvt Ltd", and lines such as "Authorised dealer: ..." above the name held good invoices. `src/read/vendor.ts`. Unseen names: 23 of 27 right first time, then 11 of 14. All 14 other companies among them were held. The misses were fixed.
- **Item tables.** Every standard Tally invoice was held, because columns were counted from the right. Now a number belongs to the heading it stands under, and quantity × price − discount has to give the amount. If the headings do not explain a row, it is still counted from the right. `src/read/table.ts`. This fixed all 14 invoices of this cause, plus 1 with a name that starts with a number and 3 that were held for the wrong reason or misread.
  - New layouts (`tables`): 25 of 30 good ones were treated correctly the first time, and all 19 bad ones were held. The misses were fixed.
  - Random tables: a temporary test built tables with random columns, headings and positions, half of them with a planted error. The first 260 found 2 bad invoices that were approved, because a discount of -1,480 "explained" an amount that was too high. That is fixed. Then 2,080 new ones, with small fixes in between: all 1,033 bad ones held, 1,039 of 1,047 good ones approved. Of the other 8, 6 have overlapping print, 1 was a fault that is fixed, and 1 has a name on many lines in a very narrow column.
  - An item with its second line below it, such as "Safety Helmet" and "Yellow", is now shown with both lines when it matches nothing. Before, only "Safety Helmet" was shown, next to a button to match it to the white ones.
- **Dates, amounts and totals.** All 16 invoices of these two causes are fixed: "22-Dec-26", "2026/12/22", "Dt.", "14,800/-", "1850.0000", "Invoice Value", "Integrated Tax", two taxes in one row, "Total packages: 3" and the rest. `src/read/dates.ts`, `toNumber` in `src/read/values.ts`, and the totals in `src/read/parse.ts`. Tried on new wording (`amounts`), with fixes in between:

  | Round | Good ones approved first time | Bad ones held first time |
  |---|---|---|
  | 1, before any change | 12 of 49 | 13 of 17 |
  | 1, after the change | 48 of 49 | 17 of 17 |
  | 2, mostly part payments | 14 of 14 | 8 of 18 |
  | 3, part payments in a sentence | 5 of 7 | 1 of 5 |

  - Rounds 2 and 3 found an older gap: "Adv. recd.", "Remaining" or "Balance payable Rs. 12,464.00" under the total, and the full total was approved. Listing words will never be complete, so there is a new rule, T5: any amount in the amount column under the total that nothing on the invoice explains holds it. In a sentence it still depends on the words.
  - Random invoices: the first 260 found 7 bad ones that were approved. In 6 the date of a challan was taken for the missing invoice date, in 1 "Net Balance" was not known. Then 2,080 new ones, with small fixes in between: all 1,039 bad ones held, 1,040 of 1,041 good ones approved.
  - Still held: a total repeated in dollars "for information".
- **PO numbers.** "PO/2026/012", "PO2026012", "PO#2026-012" and "2026-012" behind a label are read, and a PO that is only mentioned is not used. All 6 invoices of this cause are fixed. `src/read/orders.ts`. New wording (`orders`), with fixes in between:

  | Round | Good ones approved first time | Bad ones stopped first time, for the right reason |
  |---|---|---|
  | 1, before any change | 8 of 61 | 7 of 19 |
  | 1, after the change | 61 of 61 | 19 of 19 |
  | 2 | 34 of 36 | 6 of 6 |

  - It also closed a gap: when the PO in the header did not exist, was closed, or did not have the goods, they could be paid from a PO that a remark only mentioned. Now they are held.
  - Random invoices: the first 481 found 5 good ones that were held, and 3 that were paid, in full or in part, from a PO that a sentence above the table only mentioned. All are fixed. The next 1,220 had no mistake.
  - Whether a sentence bills a PO or only mentions it still depends on its words. The mistake to expect is a second PO that is named only in an unusual sentence: its lines are then held.

## Fixed on 31 December: wording that was not on a list

A check with 26 new invoices, aimed at weak spots in the code, got 19 of 21 bad ones approved. 13 of the 19 are now held.

- **Buyer** (R6). A sister company such as "Indus Crest Retail Ventures LLP" passed, because our name is a part of its name. Now the whole name has to agree. On a digital page, our tax number alone is no longer enough. One typing mistake in our name ("Indus Crest Retial") passes when our tax number is there. A scan of a sister company's invoice with our tax number on it also passed, and is held now. Still open: on a scan without a tax number, a name two letters away from ours ("Indus West Retail") passes as misread. `src/read/buyer.ts`
- **Bank account without a label** (V4). "Kindly remit to 990088776655" is read as an account. The nearest word decides what a long number is.
- **Another way to pay** (V8, new). Held: "Pay by UPI only", "Our bank is under audit", "Do not use the account above", and a UPI ID without any bank account. A UPI ID below the right bank details is only a note.
- **Paid, draft, cancelled** (R5, R4). Any sentence that says the money has moved holds the invoice, unless it is a term, a habit, or about something else. Before, only listed phrases did.
- **A date read as the total.** "Amount due by 21 Jan 2027" gave a total of 2,027. This held good invoices.

Remarks were written in rounds, each tried once before anything was fixed (`tests/remarks.ts`):

| Round | Good ones passed first time | Bad ones caught first time | Bad ones caught by the version before |
|---|---|---|---|
| 3 | 137 of 142 | 36 of 61 | 3 of 61 |
| 4 | 101 of 108 | 24 of 49 | 4 of 49 |
| 5 | 60 of 65 | 28 of 42 | 4 of 42 |

All of them are right now, but that says little about new wording. Expect about 1 in 3 unusual remarks to get through, and about 1 in 15 unusual but harmless ones to hold an invoice. Bank accounts were the exception: 26 of 26 caught.

Still approved from the 26: other goods with the same model number (2), an amount in words that is lower than the total, another trade name above the real one (2), and the same delivery billed again while the PO has a balance.

## Still open: good invoices are held

After these fixes and commits `a4700f4` and `55cd75b`. Numbers in brackets are invoices of the set that are held. Cause 7 was the item tables, 8 and 9 were amounts and dates, 10 was PO numbers.

11. **Small wording differences** (2). "A 5420", and plurals when the AI helper is off.
12. **Scans** (2). A scan with a line of digital text, such as an email footer, is never sent to text recognition, because 10 words count as a digital page: `readPdf` in `src/read/reader.ts`. In another, text recognition reads 9,490.50 as 1,490.59, so holding it is right.

GST is taken to be 18% on everything, so a correct invoice at 5% or 28% is held too. The set does not count these.

Do not simplify the totals by keeping the first one and ignoring later ones. That approves invoices that are part paid.

## Still open: a confusing message

If the invoice names two POs and its goods are on neither, it says "2 of 3 POs approved" and "Pay ₹0 now", because a PO without any line counts as approved. Nothing is paid. `buildDecision` in `src/engine/pipeline.ts`

## Your call

Approved today, and only wrong if your policy says so: dated in the future, dated before the PO, IGST within the same state, CGST and SGST from another state, no vendor GSTIN, a title that says both "TAX INVOICE" and "CREDIT NOTE", the PO's item code beside different goods, and unknown goods that the AI matches on price and unit. Held today: "PO No: 012" without the rest of the number.

## Not covered

- The layouts are rebuilt from how these programs print, not taken from real vendor files. Add the layout of each real invoice that goes wrong.
- The real AI models were not called. A stand-in that is always right, or always wrong, was used.
- Only one font in the set. Handwriting and languages other than English are not included.
