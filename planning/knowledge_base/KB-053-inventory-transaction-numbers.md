# KB-053 Inventory transaction numbers

**Refs:** PRD-4.9, SD-1.1, req-049 (2026-12-10)

`InventoryTransaction.transactionNo` is `IT-{localYear}-{MM}-{suffix}`. The suffix is one greater than the highest integer suffix already stored for that prefix, or 1 when none exist. Pad to at least 3 digits. Write 1000 and above in full.

Do not pick the next number with `findFirst` and `orderBy transactionNo desc`. Text order ranks `IT-YYYY-MM-999` above `IT-YYYY-MM-1000`, so the next insert reuses 1000 and Prisma raises a unique constraint on `transactionNo`.

Read that maximum on the caller's Prisma client after `pg_advisory_xact_lock` for the prefix. The same transaction then sees uncommitted rows, and a concurrent create waits. Do not catch the unique violation and continue inside that Postgres transaction. Do not renumber existing values.
