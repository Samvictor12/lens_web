# KB-045 — Finance dashboard profit bridge and downloads

## Pattern
Month profit cards use `getProfitLoss` income, direct cost, gross profit, indirect expenses, and net profit. Margins are those profits divided by income. Collection is customer receipts. The year chart plots sales, gross profit, and net profit. `fyTrend` still returns income and expenses.

## Slice
PRD-4.24, DD-2.1, DD-2.2, FD-2.4, FD-2.6. `GET /api/dashboard/summary?export=lists` is the uncapped Excel payload. The default summary stays capped. PNG capture is `downloadReportPng` and skips `[data-export-ignore]`.

## Reuse
Do not put vendor purchases on the profit row. Do not replace `getProfitLoss`. Do not raise the on-screen list caps to feed Excel.
