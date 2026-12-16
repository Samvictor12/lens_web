# KB-061 Dashboard day book date

The financial dashboard range end is the last day of the selected month, not today. The Day book must not use that end date.

Keep a day-book date that starts at local today (`todayInputDate`). The tile count and the posted rows both use that date. Changing From/To reloads the other statements and Cash and bank, and leaves the Day book date alone. Cash and bank still uses the range end.

Refs: PRD-4.41, PRD-4.25, DD-2.1, FD-2.4, req-059
