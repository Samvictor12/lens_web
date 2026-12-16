# KB-062 Expense breakup credit accounts

Opening an expense category on the financial dashboard lists the accounts credited on posted transactions that debited that category ledger in the dashboard From/To range.

Group those credits by ledger and sum the amounts. Ten payments to the same liability are one line. Leave out the category’s own ledger and a summed amount of zero. The API still returns zero-amount categories; the chart hides them. Customer and product do not filter this block.

Refs: PRD-4.42, PRD-4.6, DD-2.1, FD-2.4, req-060
