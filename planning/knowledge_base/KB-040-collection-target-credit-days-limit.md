# KB-040 — Collection target follows the 30 / 60 / 90+ splits

**Refs:** PRD-4.1, PRD-4.3, PRD-4.15, PRD-4.16, DD-2.1, req-036 (2026-11-27)

## Rule

Collection target uses the three credit-analysis splits, counted as days past the stored due date: **30** (0–30, including not yet due), **60** (31–60), **90+** (61 and older).

- Credit days of 30 or less, and a blank credit limit: include 30, 60, and 90+.
- Credit days of 31 through 60 (40, 50, 60): include 60 and 90+. Leave out 30.
- Credit days above 60 (90, 120, and longer): include 90+ only.

Do not rewrite `Invoice.dueDate`. Balance is that unpaid sum. Actual stays the receipt window. Target = Balance + Actual. The KPI and the Customer 360 collection-target card show Balance.

## Examples

ABBAS OPTICALS, 60 credit days: the 0–30 amount stays out. Balance is the 60 and 90+ amounts, ₹2,22,547.

D.R.R Opticals, 40 credit days: ₹56,365 sits in 0–30, so the collection target is ₹0.
