-- Reset opening outstanding for two customers, then load the shifted aging set.
--
-- Source: AGE WISE Nov.xlsx (sheet tmp3CD2), cutover 2026-11-01.
-- Bucket shift requested: 0-14 -> 30 days, 30 days -> 60 days, 31-60 -> 90 days.
-- 61-90 and 90+ are zero for both customers and are not loaded.
-- GST is 0. taxableAmount is the GST-inclusive total (same rule as the opening-outstanding seed).
--
-- Deepam Eye Hospital                         total 104144.00
--   30 days (was 0-14)   22055.00   legacy invoices: (none)
--   60 days (was 30)     43302.00   legacy invoices: 9247
--   90 days (was 31-60)  38787.00   legacy invoices: 9171
--
-- Deepam Eye Hospital(ThiruVallur)            total 59647.82
--   30 days (was 0-14)   21494.82   legacy invoices: (none)
--   60 days (was 30)     13377.00   legacy invoices: 9248
--   90 days (was 31-60)  24776.00   legacy invoices: 9172
--
-- Scope: only opening-migration invoices (notes contain "Opening balance migration"
-- or invoice number starts with INV-MIG-). Other invoices, receipts, and sale orders
-- for these customers are left in place. The script stops if a migration invoice
-- already has a payment, voucher allocation, credit note, debit note, or sale order.
--
-- Ledger: undoes currentBalance on the posted ledgers and their parents, deletes
-- those financial transactions, then posts the new invoices the same way as
-- postInvoice (Dr customer AR, Cr AC-3001). openingBalance is not changed.
-- outstanding_credit is an integer: subtract ROUND(old totals), add ROUND(new totals).
--
-- Safe to run again: the second run removes the invoices this script inserted and
-- posts the same amounts again.
--
-- Review the SELECT at the end, then commit. On any error the transaction rolls back.

BEGIN;

DO $$
DECLARE
  v_user_id INT := 1;
  v_sales_ledger_id INT;
  v_cust_count INT;
  v_blocked INT;
  v_invoice_seq INT;
  v_txn_seq INT;
  v_line RECORD;
  v_invoice_id INT;
  v_invoice_no TEXT;
  v_txn_no TEXT;
  v_txn_id INT;
  v_notes TEXT;
  v_rounded INT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "User" WHERE id = v_user_id) THEN
    RAISE EXCEPTION 'System user id=1 was not found';
  END IF;

  SELECT id INTO v_sales_ledger_id
  FROM "Ledger"
  WHERE "ledgerCode" = 'AC-3001' AND "delete_status" = false;
  IF v_sales_ledger_id IS NULL THEN
    RAISE EXCEPTION 'Sales ledger AC-3001 was not found';
  END IF;

  CREATE TEMP TABLE _cust ON COMMIT DROP AS
  SELECT c.id, c.name, c."ledgerId"
  FROM "Customer" c
  WHERE c.delete_status = false
    AND btrim(c.name) IN ('Deepam Eye Hospital', 'Deepam Eye Hospital(ThiruVallur)');

  SELECT COUNT(*) INTO v_cust_count FROM _cust;
  IF v_cust_count <> 2 THEN
    RAISE EXCEPTION 'Expected 2 customers, found %. Names must match exactly.', v_cust_count;
  END IF;

  IF EXISTS (SELECT 1 FROM _cust WHERE "ledgerId" IS NULL) THEN
    RAISE EXCEPTION 'One of the Deepam customers has no subsidiary ledger';
  END IF;

  CREATE TEMP TABLE _old_inv ON COMMIT DROP AS
  SELECT i.id, i."invoiceNo", i."customerId", i."totalAmount"
  FROM "Invoice" i
  JOIN _cust c ON c.id = i."customerId"
  WHERE i."deleteStatus" = false
    AND (
      COALESCE(i.notes, '') ILIKE '%Opening balance migration%'
      OR i."invoiceNo" LIKE 'INV-MIG-%'
    );

  SELECT COUNT(*) INTO v_blocked
  FROM _old_inv o
  WHERE EXISTS (SELECT 1 FROM "Payment" p WHERE p."invoiceId" = o.id)
     OR EXISTS (SELECT 1 FROM "CustomerPaymentVoucherItem" v WHERE v."invoiceId" = o.id)
     OR EXISTS (SELECT 1 FROM "CreditNote" n WHERE n."invoiceId" = o.id)
     OR EXISTS (SELECT 1 FROM "DebitNote" n WHERE n."invoiceId" = o.id)
     OR EXISTS (SELECT 1 FROM "SaleOrder" s WHERE s."invoiceId" = o.id)
     OR EXISTS (
       SELECT 1 FROM "Invoice" i
       WHERE i.id = o.id AND (i."paidAmount" <> 0 OR i.status IN ('PAID', 'PARTIALLY_PAID'))
     );
  IF v_blocked > 0 THEN
    RAISE EXCEPTION '% opening invoice(s) already have payments, notes, or sale orders. Nothing was changed.', v_blocked;
  END IF;

  CREATE TEMP TABLE _old_txn ON COMMIT DROP AS
  SELECT DISTINCT ft.id
  FROM "FinancialTransaction" ft
  JOIN _old_inv o ON ft."referenceType" = 'INVOICE'
   AND (ft."referenceId" = o.id OR ft."referenceNumber" = o."invoiceNo");

  WITH deltas AS (
    SELECT te."ledgerId" AS ledger_id,
      CASE
        WHEN l."ledgerType" IN ('ASSET', 'EXPENSE') AND te."entryType" = 'DEBIT' THEN te.amount
        WHEN l."ledgerType" IN ('ASSET', 'EXPENSE') AND te."entryType" = 'CREDIT' THEN -te.amount
        WHEN te."entryType" = 'CREDIT' THEN te.amount
        ELSE -te.amount
      END AS delta
    FROM "TransactionEntry" te
    JOIN "Ledger" l ON l.id = te."ledgerId"
    WHERE te."transactionId" IN (SELECT id FROM _old_txn)
    UNION ALL
    SELECT l."parentLedgerId",
      CASE
        WHEN p."ledgerType" IN ('ASSET', 'EXPENSE') AND te."entryType" = 'DEBIT' THEN te.amount
        WHEN p."ledgerType" IN ('ASSET', 'EXPENSE') AND te."entryType" = 'CREDIT' THEN -te.amount
        WHEN te."entryType" = 'CREDIT' THEN te.amount
        ELSE -te.amount
      END
    FROM "TransactionEntry" te
    JOIN "Ledger" l ON l.id = te."ledgerId"
    JOIN "Ledger" p ON p.id = l."parentLedgerId"
    WHERE te."transactionId" IN (SELECT id FROM _old_txn)
      AND l."parentLedgerId" IS NOT NULL
  ),
  agg AS (
    SELECT ledger_id, SUM(delta) AS delta
    FROM deltas
    GROUP BY ledger_id
  )
  UPDATE "Ledger" dst
  SET "currentBalance" = dst."currentBalance" - agg.delta,
      "updatedAt" = NOW()
  FROM agg
  WHERE dst.id = agg.ledger_id;

  UPDATE "Customer" c
  SET outstanding_credit = GREATEST(
        0,
        COALESCE(c.outstanding_credit, 0) - COALESCE(old.rounded_total, 0)
      ),
      "updatedAt" = NOW(),
      "updatedBy" = v_user_id
  FROM (
    SELECT "customerId", SUM(ROUND("totalAmount"))::int AS rounded_total
    FROM _old_inv
    GROUP BY "customerId"
  ) old
  WHERE c.id = old."customerId";

  DELETE FROM "FinancialTransaction"
  WHERE id IN (SELECT id FROM _old_txn);

  DELETE FROM "Invoice"
  WHERE id IN (SELECT id FROM _old_inv);

  CREATE TEMP TABLE _lines (
    customer_name TEXT NOT NULL,
    bucket TEXT NOT NULL,
    bucket_label TEXT NOT NULL,
    amount NUMERIC(15, 2) NOT NULL,
    legacy_refs TEXT NOT NULL,
    bill_date DATE NOT NULL,
    due_date DATE NOT NULL
  ) ON COMMIT DROP;

  INSERT INTO _lines (customer_name, bucket, bucket_label, amount, legacy_refs, bill_date, due_date) VALUES
    ('Deepam Eye Hospital', '0_30', '30', 22055.00, '(none)', DATE '2026-10-01', DATE '2026-10-30'),
    ('Deepam Eye Hospital', '31_60', '60', 43302.00, '9247', DATE '2026-09-01', DATE '2026-09-30'),
    ('Deepam Eye Hospital', '90+', '90+', 38787.00, '9171', DATE '2026-07-01', DATE '2026-07-30'),
    ('Deepam Eye Hospital(ThiruVallur)', '0_30', '30', 21494.82, '(none)', DATE '2026-10-01', DATE '2026-10-30'),
    ('Deepam Eye Hospital(ThiruVallur)', '31_60', '60', 13377.00, '9248', DATE '2026-09-01', DATE '2026-09-30'),
    ('Deepam Eye Hospital(ThiruVallur)', '90+', '90+', 24776.00, '9172', DATE '2026-07-01', DATE '2026-07-30');

  SELECT COALESCE(MAX(split_part("invoiceNo", '-', 4)::int), 0)
  INTO v_invoice_seq
  FROM "Invoice"
  WHERE "invoiceNo" LIKE 'INV-MIG-2026-%';

  SELECT COALESCE(MAX(split_part("transactionNumber", '-', 3)::int), 0)
  INTO v_txn_seq
  FROM "FinancialTransaction"
  WHERE "transactionNumber" LIKE 'TXN-2026-%';

  FOR v_line IN
    SELECT l.*, c.id AS customer_id, c."ledgerId"
    FROM _lines l
    JOIN _cust c ON c.name = l.customer_name
    ORDER BY c.id, l.due_date DESC
  LOOP
    v_invoice_seq := v_invoice_seq + 1;
    v_txn_seq := v_txn_seq + 1;
    v_invoice_no := 'INV-MIG-2026-' || lpad(v_invoice_seq::text, 4, '0');
    v_txn_no := 'TXN-2026-' || lpad(v_txn_seq::text, 5, '0');
    v_notes :=
      'Opening balance migration (cutover 2026-11-01).' || E'\n' ||
      'Legacy invoice(s): ' || v_line.legacy_refs || '.' || E'\n' ||
      'Bucket: ' || v_line.bucket || '.' || E'\n' ||
      'migrationKey=' || v_line.customer_name || '|' || v_line.bucket_label || '|2026-11-01';

    INSERT INTO "Invoice" (
      "invoiceNo", status, "customerId", "totalAmount", "taxAmount", "paidAmount",
      "billDate", "dueDate", notes, "activeStatus", "deleteStatus",
      "createdAt", "updatedAt", "createdBy", "updatedBy"
    ) VALUES (
      v_invoice_no, 'ISSUED', v_line.customer_id, v_line.amount, 0, 0,
      v_line.bill_date, v_line.due_date, v_notes, true, false,
      NOW(), NOW(), v_user_id, v_user_id
    )
    RETURNING id INTO v_invoice_id;

    INSERT INTO "FinancialTransaction" (
      "transactionNumber", "transactionDate", "transactionType",
      "referenceType", "referenceId", "referenceNumber",
      description, "totalAmount", "isPosted",
      "createdAt", "updatedAt", "createdBy"
    ) VALUES (
      v_txn_no, v_line.bill_date, 'SALE',
      'INVOICE', v_invoice_id, v_invoice_no,
      'Invoice — ' || v_invoice_no, v_line.amount, true,
      NOW(), NOW(), v_user_id
    )
    RETURNING id INTO v_txn_id;

    INSERT INTO "TransactionEntry" (
      "transactionId", "ledgerId", "entryType", amount, description,
      "createdAt", "updatedAt", "createdBy"
    ) VALUES
      (v_txn_id, v_line."ledgerId", 'DEBIT', v_line.amount, 'Invoice raised — ' || v_invoice_no, NOW(), NOW(), v_user_id),
      (v_txn_id, v_sales_ledger_id, 'CREDIT', v_line.amount, 'Sales revenue — ' || v_invoice_no, NOW(), NOW(), v_user_id);

    UPDATE "Ledger" l
    SET "currentBalance" = l."currentBalance" + v_line.amount,
        "updatedAt" = NOW()
    WHERE l.id = v_line."ledgerId"
       OR l.id = (SELECT "parentLedgerId" FROM "Ledger" WHERE id = v_line."ledgerId");

    UPDATE "Ledger" l
    SET "currentBalance" = l."currentBalance" + v_line.amount,
        "updatedAt" = NOW()
    WHERE l.id = v_sales_ledger_id
       OR l.id = (SELECT "parentLedgerId" FROM "Ledger" WHERE id = v_sales_ledger_id);

    v_rounded := ROUND(v_line.amount)::int;
    UPDATE "Customer"
    SET outstanding_credit = COALESCE(outstanding_credit, 0) + v_rounded,
        "updatedAt" = NOW(),
        "updatedBy" = v_user_id
    WHERE id = v_line.customer_id;
  END LOOP;
END $$;

SELECT c.name,
       c.outstanding_credit,
       l."ledgerCode",
       l."openingBalance",
       l."currentBalance",
       i."invoiceNo",
       i."totalAmount",
       i."billDate"::date AS bill_date,
       i."dueDate"::date AS due_date,
       i.notes
FROM "Customer" c
JOIN "Ledger" l ON l.id = c."ledgerId"
LEFT JOIN "Invoice" i
  ON i."customerId" = c.id
 AND i."deleteStatus" = false
 AND COALESCE(i.notes, '') ILIKE '%Opening balance migration%'
WHERE c.delete_status = false
  AND btrim(c.name) IN ('Deepam Eye Hospital', 'Deepam Eye Hospital(ThiruVallur)')
ORDER BY c.name, i."dueDate" DESC;

-- COMMIT;
-- ROLLBACK;
