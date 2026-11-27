-- Set department from Customer List Updated N.xlsx only.
-- Sales Person  -> department Sales
-- Delivery Person -> department Delivery
-- "Pradeep Kumar" is the same employee as "Pradeep Kumar G".
-- "V.DAIVD KUMAR" is the same employee as "V.DAVID KUMAR".
-- Run this after the customer load, so the employees already exist.

INSERT INTO "DepartmentDetails" (department, active_status, delete_status, "createdBy", "updatedAt")
SELECT 'Sales', true, false, 1, NOW()
WHERE NOT EXISTS (
  SELECT 1 FROM "DepartmentDetails"
  WHERE department = 'Sales' AND delete_status = false
);

INSERT INTO "DepartmentDetails" (department, active_status, delete_status, "createdBy", "updatedAt")
SELECT 'Delivery', true, false, 1, NOW()
WHERE NOT EXISTS (
  SELECT 1 FROM "DepartmentDetails"
  WHERE department = 'Delivery' AND delete_status = false
);

UPDATE "User" u
SET department_id = d.id,
    "updatedAt" = NOW()
FROM "DepartmentDetails" d
WHERE d.department = 'Sales'
  AND d.delete_status = false
  AND u.delete_status = false
  AND lower(btrim(u.name)) IN (
    'pradeep kumar g',
    'pradeep kumar',
    'ranjith'
  );

UPDATE "User" u
SET department_id = d.id,
    "updatedAt" = NOW()
FROM "DepartmentDetails" d
WHERE d.department = 'Delivery'
  AND d.delete_status = false
  AND u.delete_status = false
  AND lower(btrim(u.name)) IN (
    's.vijayarajan',
    'v.shiva',
    'courier',
    'r.prathap',
    'b.suresh',
    'v.david kumar',
    'v.daivd kumar'
  );

SELECT u.name, d.department
FROM "User" u
JOIN "DepartmentDetails" d ON d.id = u.department_id
WHERE u.delete_status = false
  AND lower(btrim(u.name)) IN (
    'pradeep kumar g',
    'pradeep kumar',
    'ranjith',
    's.vijayarajan',
    'v.shiva',
    'courier',
    'r.prathap',
    'b.suresh',
    'v.david kumar',
    'v.daivd kumar'
  )
ORDER BY d.department, u.name;
