-- =============================================================================
-- Replace Customer master + subsidiary ledgers from
-- "Customer List Updated N.xlsx" (sheet: export, 76 customers)
-- =============================================================================
-- What this file does
--   1. Removes every existing Customer and the child rows that block that delete.
--   2. Removes each customer's subsidiary ledger (code AC-1003-C...).
--   3. Reverses the ledger running balances of the accounting entries that
--      posted to those customer ledgers (customer ledger, its parent
--      Accounts Receivable AC-1003, and the other side such as Sales).
--   4. Inserts the customers from Customer List Updated N.xlsx.
--   5. Creates one Sundry Debtor ledger per customer, under AC-1003, and
--      stores that ledger id on Customer.ledgerId.
--
-- How a customer is linked to the ledger (same rule as the app)
--   Customer.ledgerId -> Ledger.id
--   Ledger.ledgerCode = 'AC-1003-C' || Customer.id
--   Ledger.ledgerName = Customer.name || ' (Customer AR)'
--   Ledger.ledgerType = ASSET
--   Ledger.parentLedgerId = Accounts Receivable (ledgerCode AC-1003)
--   Ledger.accountGroupId = the AC-1003 account group (Sundry Debtors)
--   openingBalance and currentBalance start at 0. The sheet has no outstanding.
--
-- Excel column -> Customer column
--   (generated)      code                VIT-001 ... in sheet order, blank rows skipped
--   Full Name        name
--   AlternateName    shopname
--   MobilePhone      phone               blank or 0 becomes NULL
--   WorkPhone        alternatephone      blank or 0 becomes NULL
--   (none)           email               NULL
--   Address          address
--   CityName         city
--   (from city)      state               Tirupathi = Andhra Pradesh, every other city = Tamil Nadu
--   (from address)   pincode             last 6-digit number in the address, else NULL
--   GSTIN            gstin               blank and '-' become NULL
--   Title + GST Type notes               example: Title: M/s | GST Type: Regular
--   Credit Limit     credit_limit
--   Credit Days      credit_days
--   Sales Person     sale_person_id      existing User with the same name, otherwise a new employee
--   Delivery Person  delivery_person_id  existing User with the same name, otherwise a new employee
--   Sales Person     notes               sheet name is also kept in notes
--   Delivery Person  notes               sheet name is also kept in notes
--   GroupName        (not a column)      every row is Sundry Debtors, so the ledger parent is AC-1003
--
-- Employees
--   "Pradeep Kumar G" already exists and is reused. "Pradeep Kumar" is the same person.
--   "V.DAIVD KUMAR" is stored as "V.DAVID KUMAR" so both spellings share one employee.
--   Any other sales or delivery name is inserted into "User" when missing.
--   New sales employees get the Sales role. New delivery employees get the Delivery role.
--   New employees cannot log in (is_login = false) until an administrator sets a password.
--   COURIER is created as a delivery employee because that value is in the Delivery Person column.
--
-- Sheet notes
--   Blank rows in the workbook are skipped.
--   Deepam Eye Hospital and Deepam Eye Hospital(ThiruVallur) share one GSTIN.
--   Purple Optics branches share GSTIN 33AAFCP0440D1Z3. GSTIN is not unique.
--   SPECSFIT GSTIN is 14 characters (33DCVPS2916HZ5) and is stored as printed.
--   ABBAS OPTICALS: mobile 9094024170, credit days 60, credit limit 300000.
--
-- This script does NOT load prisma/seed/data/opening-outstanding.json.
-- New customer ledgers start at 0.
--
-- WARNING
--   Deletes, for every current customer: price mappings, invoices, payments,
--   credit/debit notes, receipt vouchers, sale orders, dispatch copies, and
--   the financial transactions posted to that customer's ledger.
--   Vendor ledgers, cash, bank, and sales master ledgers are not deleted.
--   Their running balances are reduced only by the reversed customer postings.
--
-- How to run
--   In pgAdmin: open this file and execute the whole script from the first line.
--   If a previous run failed, the session is stuck. This file starts with ROLLBACK
--   so that stuck session is cleared, then the load runs again.
--   psql -h localhost -p 6003 -U postgres -d lens_project_db -v ON_ERROR_STOP=1 -f prisma/seed/replace-customer-master.sql
--   The load is one transaction. If any step fails, the database is unchanged.
--   To change the list, edit the INSERT into _import below. Ledgers are built
--   from those rows, so you do not write a second customer list.
-- =============================================================================

-- Clears a failed earlier attempt. Harmless when nothing is open.
ROLLBACK;

BEGIN;

-- Temporary tables stay for this pgAdmin session, so drop them before creating again.
DROP TABLE IF EXISTS _ctxn;
DROP TABLE IF EXISTS _cled;
DROP TABLE IF EXISTS _cust;
DROP TABLE IF EXISTS _import;
DROP TABLE IF EXISTS _people;
DROP TABLE IF EXISTS _actor;

CREATE TEMP TABLE _actor AS
SELECT COALESCE(
  (SELECT id FROM "User" WHERE email = 'system@lensbilling.com' LIMIT 1),
  (SELECT id FROM "User" ORDER BY id LIMIT 1)
) AS id;

-- Stops here when no user exists, or Accounts Receivable AC-1003 is missing.
SELECT CAST(
  CASE
    WHEN a.id IS NULL THEN 'No User row found. Customer.createdBy and Ledger.createdBy need a user.'
    WHEN l.id IS NULL THEN 'Accounts Receivable ledger AC-1003 is missing. Seed the chart of accounts first.'
    ELSE '1'
  END AS int
)
FROM (SELECT id FROM _actor) a
LEFT JOIN "Ledger" l
  ON l."ledgerCode" = 'AC-1003'
 AND l.delete_status = false;

-- seq, code, name, shopname, phone, alternatephone, email, address, city, state,
-- pincode, gstin, notes, credit_limit, credit_days, sales_person, delivery_person
CREATE TEMP TABLE _import (
  seq              int PRIMARY KEY,
  code             text NOT NULL,
  name             text NOT NULL,
  shopname         text,
  phone            text,
  alternatephone   text,
  email            text,
  address          text,
  city             text,
  state            text,
  pincode          text,
  gstin            text,
  notes            text,
  credit_limit     int,
  credit_days      int,
  sales_person     text,
  delivery_person  text
);

INSERT INTO _import (
  seq, code, name, shopname, phone, alternatephone, email,
  address, city, state, pincode, gstin, notes, credit_limit, credit_days,
  sales_person, delivery_person
) VALUES
  (1, 'VIT-001', 'ABBAS OPTICALS', 'ABBAS OPTICALS', '9094024170', NULL, NULL, '56, 243, Peter''s Rd, Balaji Nagar, Royapettah, Chennai, Tamil Nadu 600014', 'CHENNAI', 'Tamil Nadu', '600014', '33AAWCA0866D1ZN', 'Title: M/s | GST Type: Regular', 300000, 60, 'Pradeep Kumar G', 'V.SHIVA'),
  (2, 'VIT-002', 'American Eye Optics', 'American', '9600115280', '44329530', NULL, '2nd floor, vedhachalam complex, No 33 Arcod road, Valaservakkam chennai 600087', 'CHENNAI', 'Tamil Nadu', '600087', '33AAHHD9567J2ZV', 'Title: Mr. | GST Type: Regular', 250000, 90, 'Ranjith', 'V.SHIVA'),
  (3, 'VIT-003', 'APDP ASSOCIATES', 'APDP ASSOCIATES', '9600115280', '44329530', NULL, 'No.50, Arcot Road, Valasaravakkam, Chennai', 'CHENNAI', 'Tamil Nadu', NULL, NULL, 'Title: M/s | GST Type: Regular', 150000, 90, 'Ranjith', 'V.SHIVA'),
  (4, 'VIT-004', 'D.R.R Opticals', 'D.R.R', '9710406286', '44495276', NULL, '399,Trunk Road,Karaiyanchavdi,Poonamalee', 'CHENNAI', 'Tamil Nadu', NULL, '33AAOPU0492L1Z5', 'Title: Mrs. | GST Type: Regular', 150000, 40, 'Pradeep Kumar', 'S.VIJAYARAJAN'),
  (5, 'VIT-005', 'Deepam Eye Hospital', 'Deepam Eye Hospital', '8270444488', NULL, NULL, 'No.36,MIT Colony, GST Road,Urapakkam,Chennai - 603210', 'CHENNAI', 'Tamil Nadu', '603210', '33AAICD7759C1ZM', 'Title: M/s | GST Type: Regular', 150000, 60, 'Pradeep Kumar', 'V.DAVID KUMAR'),
  (6, 'VIT-006', 'Deepam Eye Hospital(ThiruVallur)', 'Thiruvallur Deepam', '8925926984', NULL, NULL, '77/1,C.V.Naidu salai, Opp. TRS Kalyana Mandapam,Thiruvallur', 'THIRUVALLUR', 'Tamil Nadu', NULL, '33AAICD7759C1ZM', 'Title: M/s | GST Type: Regular', 150000, 60, 'Pradeep Kumar', 'R.PRATHAP'),
  (7, 'VIT-007', 'Dr.Arvind Vision Care', 'Dr.Arvind', '8807395008', NULL, NULL, '2/862, Kalamegam Salai, Mogappair West,', 'CHENNAI', 'Tamil Nadu', NULL, '3388JFD2018A1Z9', 'Title: M/s | GST Type: Regular', 50000, 60, 'Pradeep Kumar', 'R.PRATHAP'),
  (8, 'VIT-008', 'EAGLE VISION OPTICAL', 'EAGLE VISION', '8825646085', '7092097231', NULL, 'NO 9/105, SATHYA NAGER, KUNDRATHUR MAIN ROAD, CHENNAI', 'CHENNAI', 'Tamil Nadu', NULL, NULL, 'Title: Mr. | GST Type: Unregistered', 5000, 30, 'Ranjith', 'S.VIJAYARAJAN'),
  (9, 'VIT-009', 'Eye Sight', 'Eye sight', '9841104145', '4445576720', NULL, '102 Arcod Road,Vadapalani,Chennai 600026', 'CHENNAI', 'Tamil Nadu', '600026', NULL, 'Title: M/s | GST Type: Unregistered', 15000, 30, 'Pradeep Kumar', 'V.SHIVA'),
  (10, 'VIT-010', 'Eye Spot', 'Eye Spot', '7358245707', NULL, NULL, 'NO.163,NEW MILITARY ROAD,AVADI CHENNAI', 'CHENNAI', 'Tamil Nadu', NULL, NULL, 'Title: M/s | GST Type: Unregistered', 10000, 30, 'Pradeep Kumar', 'R.PRATHAP'),
  (11, 'VIT-011', 'FAA OPTICALS', 'FAA OPTICALS', '9976881186', NULL, NULL, 'New No.30, Old No .42, Sri devikupppam Main Road,', 'CHENNAI', 'Tamil Nadu', NULL, NULL, 'Title: Mr. | GST Type: Unregistered', 35000, 30, 'Ranjith', 'V.SHIVA'),
  (12, 'VIT-012', 'Gio Optics', 'Gio Optics', '8807901569', NULL, NULL, '2/104, Mount Poonthamalli Main Road, Ayyappanthangal,', 'CHENNAI', 'Tamil Nadu', NULL, NULL, 'Title: M/s | GST Type: Unregistered', 5000, 30, 'Pradeep Kumar', 'S.VIJAYARAJAN'),
  (13, 'VIT-013', 'JS Optical', 'JS Optical', '7395909756', NULL, NULL, '3, 187, Sakthi Srinivasan Salai Main Rd, Mettukuppam, Thoraipakkam, Chennai, Tamil Nadu 600097', 'CHENNAI', 'Tamil Nadu', '600097', NULL, 'Title: M/s | GST Type: Unregistered', 6000, 30, 'Ranjith', 'B.SURESH'),
  (14, 'VIT-014', 'KERA ASSOCIATES', 'CODE EYE CARE', '9710037362', NULL, NULL, '2nd floor, Vairam Complex, 112, Sir Thyagaraya Rd, T. Nagar, Chennai, Tamil Nadu 600017', 'CHENNAI', 'Tamil Nadu', '600017', '33ABBFK9726F1ZD', 'Title: M/s | GST Type: Regular', 10000, 30, 'Pradeep Kumar G', 'V.SHIVA'),
  (15, 'VIT-015', 'Limbus Optics', 'Limbus Optics', '9092281308', NULL, NULL, '96, VGN Nagar, First Main Road,', 'CHENNAI', 'Tamil Nadu', NULL, NULL, 'Title: M/s | GST Type: Unregistered', 5000, 30, 'Ranjith', 'S.VIJAYARAJAN'),
  (16, 'VIT-016', 'M.V.V Opticals', 'Priyadarshini', '8695883755', NULL, NULL, '25R8+R48, Perumal Koil St, Alapakkam, Govindappa Nagar, Porur, Chennai, Tamil Nadu 600116', 'CHENNAI', 'Tamil Nadu', '600116', NULL, 'Title: M/s | GST Type: Unregistered', 10000, 30, 'Pradeep Kumar G', 'V.SHIVA'),
  (17, 'VIT-017', 'MARS OPTICAL HOUSE (PORUR)', 'MARS PORUR', '7418116871', '44248251', NULL, '13/50, 1ST FLOOR TRUNK ROAD PORUR', 'CHENNAI', 'Tamil Nadu', NULL, NULL, 'Title: M/s | GST Type: Unregistered', 75000, 90, 'Ranjith', 'S.VIJAYARAJAN'),
  (18, 'VIT-018', 'MARS OPTICAL HOUSE (Saligramam)', 'MARS SALIGRAMAM', '9841469646', NULL, NULL, 'NO 31/22, ARNACHALAM ROAD, SALIGRAMAM, CH 93', 'CHENNAI', 'Tamil Nadu', NULL, '33ANSPS2964G1ZI', 'Title: M/s | GST Type: Regular', 40000, 90, 'Ranjith', 'V.SHIVA'),
  (19, 'VIT-019', 'NethraOpticals', 'Nethra', '9791071248', NULL, NULL, 'BMR Mall 1st Floor, 1/398, Near Ganga Sweets,Navalur', 'CHENNAI', 'Tamil Nadu', NULL, '33AANHA5367B1ZK', 'Title: M/s | GST Type: Regular', 150000, 60, 'Ranjith', 'B.SURESH'),
  (20, 'VIT-020', 'PORUR OPTICAL', 'PORUR OPTICAL', '9840086449', NULL, NULL, 'No: 5/85, Karambakkam ,Porur', 'CHENNAI', 'Tamil Nadu', NULL, NULL, 'Title: Mr. | GST Type: Unregistered', 5000, 30, 'Ranjith', 'S.VIJAYARAJAN'),
  (21, 'VIT-021', 'PRO OPTICS', 'PRO OPTICS', '9962047575', '444355660', NULL, 'No 1230, 18th Main Road,Anna Nagar,Chennai -600040', 'CHENNAI', 'Tamil Nadu', '600040', '33CNBPS1928M1ZQ', 'Title: Mr. | GST Type: Regular', 10000, 30, 'Pradeep Kumar G', 'S.VIJAYARAJAN'),
  (22, 'VIT-022', 'PURPLE OPTIC PVT LTD (ANNA.NAGAR)', 'ANNA NAGAR', '9344700292', NULL, NULL, 'AK8, 11th MAIN ROAD, SHANTHI COLONY,', 'CHENNAI', 'Tamil Nadu', NULL, NULL, 'Title: M/s | GST Type: Unregistered', 15000, 90, 'Pradeep Kumar G', 'S.VIJAYARAJAN'),
  (23, 'VIT-023', 'PURPLE OPTIC PVT LTD (ASHOK NAGAR)', 'ASHOK NAGAR', '9344347041', NULL, NULL, '7th Ave, Sarvamangala Colony, Vivekanandapuram, Ashok Nagar, Chennai, Tamil Nadu 600083', 'CHENNAI', 'Tamil Nadu', '600083', '33AAFCP0440D1Z3', 'Title: M/s | GST Type: Regular', 15000, 90, 'Pradeep Kumar G', 'V.SHIVA'),
  (24, 'VIT-024', 'PURPLE OPTIC PVT LTD (Gummidipoondi)', 'Gummidipoondi', '9344700300', '9344700300', NULL, 'No.32,GNT Road, K.R.K, Complex Opposite,Gummidipoondi', 'CHENNAI', 'Tamil Nadu', NULL, '33AAFCP0440D1Z3', 'Title: M/s | GST Type: Regular', 15000, 90, 'Pradeep Kumar G', 'COURIER'),
  (25, 'VIT-025', 'PURPLE OPTIC PVT LTD (OMR KARAPAKKAM)', 'Omr Karappakkam', '6381639722', '6381639722', NULL, '2/324 Rajiv Gandhi Salai,Omr,Karapakkam,Chennai', 'CHENNAI', 'Tamil Nadu', NULL, '33AAFCP0440D1Z3', 'Title: M/s | GST Type: Regular', 10000, 90, 'Pradeep Kumar G', 'B.SURESH'),
  (26, 'VIT-026', 'PURPLE OPTIC PVT LTD (PADUR)', 'Padur', '9344700289', '9344700289', NULL, '1/266 Old Mahaballipuram Main Road,Padur', 'CHENNAI', 'Tamil Nadu', NULL, '33AAFCP0440D1Z3', 'Title: M/s | GST Type: Regular', 10000, 90, 'Pradeep Kumar G', 'B.SURESH'),
  (27, 'VIT-027', 'PURPLE OPTIC PVT LTD (Perambur)', 'PERAMBUR', '9344700261', NULL, NULL, 'No-100/288, Paper Mills Road, Perambur, Chennai - 600011 (Near Sembium Police Station)', 'CHENNAI', 'Tamil Nadu', '600011', '33AAFCP0440D1Z3', 'Title: M/s | GST Type: Regular', 15000, 90, 'Pradeep Kumar G', 'COURIER'),
  (28, 'VIT-028', 'PURPLE OPTIC PVT LTD (REDHILLS)', 'REDHILLS', '9344700275', NULL, NULL, 'No. 286, Naaravaari Kuppam, G.n.t. Road, Redhills, Chennai - 600052', 'CHENNAI', 'Tamil Nadu', '600052', '33AAFCP0440D1Z3', 'Title: M/s | GST Type: Regular', 50000, 90, 'Pradeep Kumar G', 'COURIER'),
  (29, 'VIT-029', 'PURPLE OPTIC PVT LTD (SANTHOME)', 'Santhome', '9344700264', NULL, NULL, '66/136 Santhome High Road,Mylapore,Chennai', 'CHENNAI', 'Tamil Nadu', NULL, '33AAFCP0440D1Z3', 'Title: M/s | GST Type: Regular', 50000, 90, 'Pradeep Kumar G', 'V.SHIVA'),
  (30, 'VIT-030', 'PURPLE OPTIC PVT LTD (T.NAGAR)', 'T.NAGAR', '9344700280', NULL, NULL, '19/38, Brindavan St, Gokulam Colony, Chinmaya Nagar Stage 1, West Mambalam, Chennai, Tamil Nadu 600033', 'CHENNAI', 'Tamil Nadu', '600033', '33AAFCP0440D1Z3', 'Title: M/s | GST Type: Regular', 30000, 90, 'Pradeep Kumar G', 'V.SHIVA'),
  (31, 'VIT-031', 'PURPLE OPTIC PVT LTD (THARAMANI)', 'Tharamani', '9344700283', '7871221661', NULL, '36/46 Dr Ambethkar Street,New Colony,Tharamani,100 ft Link Road,Velachery', 'CHENNAI', 'Tamil Nadu', NULL, '33AAFCP0440D1Z3', 'Title: M/s | GST Type: Regular', 10000, 90, 'Pradeep Kumar G', 'B.SURESH'),
  (32, 'VIT-032', 'PURPLE OPTIC PVT LTD (VELACHERRY)', 'VELACHERRY', '9344700266', NULL, NULL, '31,Dhropathiy Amman 1st Cross Street,Velacherry', 'CHENNAI', 'Tamil Nadu', NULL, '33AAFCP0440D1Z3', 'Title: M/s | GST Type: Regular', 10000, 90, 'Pradeep Kumar G', 'B.SURESH'),
  (33, 'VIT-033', 'PURPLE OPTICS PVT LTD (Anakaputhur)', 'Anakaputhur', '9344700269', NULL, NULL, 'Plot No.3, Door 72, Kamarajar Salai,Anakaputhur', 'CHENNAI', 'Tamil Nadu', NULL, '33AAFCP0440D1Z3', 'Title: M/s | GST Type: Regular', 40000, 90, 'Pradeep Kumar G', 'V.DAVID KUMAR'),
  (34, 'VIT-034', 'PURPLE OPTICS PVT LTD (Arakonam)', 'Arakonam', '9344700295', NULL, NULL, 'No.85 & 86, Gandhi Road, Stuartpet, Arakkonam-(Near Taluk Office)', 'CHENNAI', 'Tamil Nadu', NULL, '33AAFCP0440D1Z3', 'Title: M/s | GST Type: Regular', 60000, 90, 'Pradeep Kumar G', 'COURIER'),
  (35, 'VIT-035', 'PURPLE OPTICS PVT LTD (CHENGELPET)', 'Chengelpet', '9344700274', '9344700274', NULL, '187/96, GST Road, Chengalpet - 603 001', 'CHENNAI', 'Tamil Nadu', NULL, '33AAFCP0440D1Z3', 'Title: M/s | GST Type: Regular', 15000, 90, 'Pradeep Kumar G', 'COURIER'),
  (36, 'VIT-036', 'PURPLE OPTICS PVT LTD (CHROMPET)', 'Chrompet', '9344700276', NULL, NULL, 'Shop No.71, 72, Radha Nagar Main Rd, Srinivasapuram, Chromepet, Tambaram, Tamil Nadu 600044', 'CHENNAI', 'Tamil Nadu', '600044', '33AAFCP0440D1Z3', 'Title: M/s | GST Type: Regular', 20000, 90, 'Pradeep Kumar G', 'V.DAVID KUMAR'),
  (37, 'VIT-037', 'PURPLE OPTICS PVT LTD (GUDUVANCHERY 1 )', 'GUDUVANCHERY 1', '9344700272', NULL, NULL, 'NO.200 NGO Colony G.S.T Road GUDUVANCHERY KANCHIPURAM-603202', 'CHENNAI', 'Tamil Nadu', '603202', '33AAFCP0440D1Z3', 'Title: M/s | GST Type: Regular', 60000, 90, 'Pradeep Kumar G', 'V.DAVID KUMAR'),
  (38, 'VIT-038', 'PURPLE OPTICS PVT LTD (MANGADU)', 'MANGADU', '9344700298', NULL, NULL, '3 & 10, Murugan Street, Kundrathur Main Road, Mangadu, Chennai - 600 122', 'CHENNAI', 'Tamil Nadu', NULL, '33AAFCP0440D1Z3', 'Title: M/s | GST Type: Regular', 20000, 90, 'Pradeep Kumar G', 'S.VIJAYARAJAN'),
  (39, 'VIT-039', 'PURPLE OPTICS PVT LTD (Nanganallur)', 'Naganallur', '9344700294', NULL, NULL, 'D11, Shop No.3&4. 15th Cross MGR road,Hindu Colony,Naganallur , Chennai', 'CHENNAI', 'Tamil Nadu', NULL, '33AAFCP0440D1Z3', 'Title: M/s | GST Type: Regular', 10000, 90, 'Pradeep Kumar G', 'V.DAVID KUMAR'),
  (40, 'VIT-040', 'PURPLE OPTICS PVT LTD (PALLAVRAM 1)', 'PALLAVARAM 1', '9344700265', NULL, NULL, 'No: 4/31, Pillayar Kovil St, C.Pallavaram, Pallavaram, Pallavaram (Contonment), Tamil Nadu 600043', 'CHENNAI', 'Tamil Nadu', '600043', '33AAFCP0440D1Z3', 'Title: M/s | GST Type: Regular', 40000, 90, 'Pradeep Kumar G', 'V.DAVID KUMAR'),
  (41, 'VIT-041', 'PURPLE OPTICS PVT LTD (PALLAVRAM 2)', 'Pallavaram 2', '6374881139', NULL, NULL, 'No.55,P.V. Vaithiyalingam Road,Old Pallavaram', 'CHENNAI', 'Tamil Nadu', NULL, '33AAFCP0440D1Z3', 'Title: M/s | GST Type: Regular', 15000, 90, 'Pradeep Kumar G', 'V.DAVID KUMAR'),
  (42, 'VIT-042', 'PURPLE OPTICS PVT LTD (Pallikaranai)', 'Pallikaranai', '9344700299', NULL, NULL, 'No:132, Velachery Main Rd, Pallikaranai, Chennai, Tamil Nadu 600100', 'CHENNAI', 'Tamil Nadu', '600100', '33AAFCP0440D1Z3', 'Title: M/s | GST Type: Regular', 10000, 90, 'Pradeep Kumar G', 'B.SURESH'),
  (43, 'VIT-043', 'PURPLE OPTICS PVT LTD (Poonamallee-1)', 'Poonamallee-1', '9344700270', NULL, NULL, '4/31, Pillayar Koil Street, C-Pallavaram, Chennai - 600 043', 'CHENNAI', 'Tamil Nadu', NULL, '33AAFCP0440D1Z3', 'Title: M/s | GST Type: Regular', 40000, 90, 'Pradeep Kumar G', 'S.VIJAYARAJAN'),
  (44, 'VIT-044', 'PURPLE OPTICS PVT LTD (SP KOVIL)', 'SP KOVIL', '9344700278', NULL, NULL, '5/33,Chinna Vingiyambakkam,GST Road, SP Koil-600204', 'CHENNAI', 'Tamil Nadu', '600204', '33AAFCP0440D1Z3', 'Title: M/s | GST Type: Regular', 20000, 90, 'Pradeep Kumar G', 'V.DAIVD KUMAR'),
  (45, 'VIT-045', 'PURPLE OPTICS PVT LTD (TAMBARAM)', 'TAMBARAM', '9344700268', NULL, NULL, '20, Siva Shanmugam St, West Tambaram, Tambaram, Tamil Nadu 600045', 'CHENNAI', 'Tamil Nadu', '600045', '33AAFCP0440D1Z3', 'Title: M/s | GST Type: Regular', 120000, 90, 'Pradeep Kumar G', 'V.DAIVD KUMAR'),
  (46, 'VIT-046', 'PURPLE OPTICS PVT LTD (THIRUVALLUR)', 'THIRUVALLUR', '9344700282', NULL, NULL, 'Door No.5, Jawaharlal Nehru Road, Thiruvallur-602 001. (Near Municipality)', 'CHENNAI', 'Tamil Nadu', NULL, '33AAFCP0440D1Z3', 'Title: M/s | GST Type: Regular', 40000, 90, 'Pradeep Kumar G', 'R.PRATHAP'),
  (47, 'VIT-047', 'PURPLE OPTICS PVT LTD (URAPPAKKAM)', 'Urappakkam', '9344700296', NULL, NULL, '95/96. G.S.T.Road, Near School Bus Stop,Urapakkam', 'CHENNAI', 'Tamil Nadu', NULL, '33AAFCP0440D1Z3', 'Title: M/s | GST Type: Regular', 40000, 90, 'Pradeep Kumar G', 'V.DAIVD KUMAR'),
  (48, 'VIT-048', 'Purple Optics Pvt Ltd( Gowrivakkam)', 'Gowrivakkam', '9344700281', NULL, NULL, 'No.251, Velacherry Main Road ,Gowrivakkam', 'CHENNAI', 'Tamil Nadu', NULL, '33AAFCP0440D1Z3', 'Title: M/s | GST Type: Regular', 10000, 90, 'Pradeep Kumar G', 'B.SURESH'),
  (49, 'VIT-049', 'PURPLE OPTICS PVT LTD(KANCHIPURAM)', 'KANCHIPURAM', '9344700297', NULL, NULL, 'No.53B, North raja street,(Sengaluneer Odai Street),Periya Kanchipuram', 'CHENNAI', 'Tamil Nadu', NULL, '33AAFCP0440D1Z3', 'Title: M/s | GST Type: Regular', 40000, 90, 'Pradeep Kumar G', 'COURIER'),
  (50, 'VIT-050', 'PURPLE OPTICS PVT LTD(Kundrathur)', 'Kundrathur', '9080741945', NULL, NULL, 'Thulukka St, Kundrathur, Chennai, Kunrattur, Tamil Nadu 600069', 'CHENNAI', 'Tamil Nadu', '600069', '33AAFCP0440D1Z3', 'Title: M/s | GST Type: Regular', 40000, 90, 'Pradeep Kumar G', 'S.VIJAYARAJAN'),
  (51, 'VIT-051', 'PURPLE OPTICS PVT LTD(PORUR)', 'PORUR', '9344700279', NULL, NULL, 'No:87, Kundrathur Main Rd, MS Nagar, Vigneshwara Nagar, Porur, Chennai, Tamil Nadu 600125', 'CHENNAI', 'Tamil Nadu', '600125', '33AAFCP0440D1Z3', 'Title: M/s | GST Type: Regular', 15000, 90, 'Pradeep Kumar G', 'S.VIJAYARAJAN'),
  (52, 'VIT-052', 'PURPLE OPTICS PVT LTD(THIRUNINDARAVUR)', 'THIRUNINDRAVUR', '9344700293', NULL, NULL, '20, Vasanth Complex, CTH Road, Thirunindravur, Chennai-602024', 'CHENNAI', 'Tamil Nadu', '602024', '33AAFCP0440D1Z3', 'Title: M/s | GST Type: Regular', 50000, 90, 'Pradeep Kumar G', 'R.PRATHAP'),
  (53, 'VIT-053', 'PURPLE OPTICS PVT LTD-VILLUPURAM 01', 'Villupuram -1', '6381629393', NULL, NULL, 'No.14 ,Hospital Road,Near Agri SBI Bank opp Villupuram', 'CHENNAI', 'Tamil Nadu', NULL, NULL, 'Title: M/s | GST Type: Unregistered', 30000, 90, 'Pradeep Kumar G', 'COURIER'),
  (54, 'VIT-054', 'PURPLE OPTICS PVT LTD-VILLUPURAM 02', 'Villupuram -2', '9123581420', NULL, NULL, 'No.154/4, KR Plaza, Trichy Main Road,(near Bharat Petrol Bunk),Villupuram - 605 602', 'CHENNAI', 'Tamil Nadu', NULL, NULL, 'Title: M/s | GST Type: Unregistered', 30000, 90, 'Pradeep Kumar G', 'COURIER'),
  (55, 'VIT-055', 'PURPLE VISION', 'PURPLE VISION', '9094030767', NULL, NULL, '64/1, Arcot Rd, Alwartirunagar, Annex, Chennai, Tamil Nadu 600087', 'CHENNAI', 'Tamil Nadu', '600087', NULL, 'Title: M/s | GST Type: Unregistered', 6000, 30, 'Pradeep Kumar G', 'V.SHIVA'),
  (56, 'VIT-056', 'Ragavendra Opticals', 'Ragavendra Opticals', '9841420591', NULL, NULL, 'No. 30/25, Pallavan Nagar, 1st Main Road, Vallikollaimedu, Thiruverkadu, Chennai, Tamil Nadu 600077.', 'CHENNAI', 'Tamil Nadu', '600077', NULL, 'Title: M/s | GST Type: Unregistered', 15000, 30, 'Pradeep Kumar G', 'S.VIJAYARAJAN'),
  (57, 'VIT-057', 'SARAH OPTICALS', 'SARAH', '8925191778', NULL, NULL, 'NO 19 Alagassan Road Vedaachalam Nagar Nanmayam Complex First Floor Chengalpattu-603001', 'CHENNAI', 'Tamil Nadu', '603001', NULL, 'Title: M/s | GST Type: Unregistered', 150000, 60, 'Ranjith', 'COURIER'),
  (58, 'VIT-058', 'SHALOM CLINIC', 'SHALOM', NULL, '9444297139', NULL, '13A, M.G.ROAD, PATTABIRAM, CHENNAI-72', 'CHENNAI', 'Tamil Nadu', NULL, NULL, 'Title: Mr. | GST Type: Unregistered', 6000, 30, 'Pradeep Kumar G', 'R.PRATHAP'),
  (59, 'VIT-059', 'SHIV ENTERPRISES', 'SHIV TIRU', NULL, NULL, NULL, 'Door No.10-5-243, 2Nd Floor,Doddapuram Street, Thirupathi-517501', 'Tirupathi', 'Andhra Pradesh', '517501', NULL, 'Title: M/s | GST Type: Unregistered', 10000, 30, 'Ranjith', 'COURIER'),
  (60, 'VIT-060', 'Smart Opticals', 'Smart Opticals', '7871428377', NULL, NULL, 'No.19/9, 4th Main Road, Nanganallur, Chennai - 600 061', 'CHENNAI', 'Tamil Nadu', NULL, NULL, 'Title: M/s | GST Type: Unregistered', 30000, 60, 'Pradeep Kumar G', 'V.DAIVD KUMAR'),
  (61, 'VIT-061', 'SPECS GALLERY', 'SPECS GALLERY', '7603898797', NULL, NULL, 'No.5/2,J.N.Road,Opposite To Fire Station,Thiruvallur-602001', 'THIRUVALLUR', 'Tamil Nadu', '602001', NULL, 'Title: M/s | GST Type: Unregistered', 15000, 30, 'Pradeep Kumar G', 'R.PRATHAP'),
  (62, 'VIT-062', 'SPECS MARKET', 'SPECS MARKET', '9629937277', NULL, NULL, 'No.1, Srinivasa Nagar, Alapakkam Main Road,Chennai - 600095', 'CHENNAI', 'Tamil Nadu', '600095', NULL, 'Title: M/s | GST Type: Unregistered', 15000, 30, 'Pradeep Kumar G', 'R.PRATHAP'),
  (63, 'VIT-063', 'SPECSFIT', 'SPECSFIT', '7010777634', NULL, NULL, 'No.166/D1, G.S.T.Road , Srinivasapuram, Guduvanchery', 'CHENNAI', 'Tamil Nadu', NULL, '33DCVPS2916HZ5', 'Title: M/s | GST Type: Regular', 20000, 30, 'Pradeep Kumar G', 'V.DAIVD KUMAR'),
  (64, 'VIT-064', 'Specskart.in', 'Specskart.in', '8675342525', NULL, NULL, 'No.34A,Sri Ranga Nagar,Mangadu Main Road,Moulivakkam', 'CHENNAI', 'Tamil Nadu', NULL, NULL, 'Title: M/s | GST Type: Unregistered', 15000, 30, 'Pradeep Kumar G', 'S.VIJAYARAJAN'),
  (65, 'VIT-065', 'Sri Balaji Opticals AVADI', 'Avadi Balaji', '9840559122', NULL, NULL, '16, Kamaraj Nagar Main Road, Avadi, Near Ramarathna Theatre, Avadi, Chennai - 600071, Tamil Nadu.', 'CHENNAI', 'Tamil Nadu', '600071', NULL, 'Title: M/s | GST Type: Unregistered', 20000, 30, 'Pradeep Kumar G', 'R.PRATHAP'),
  (66, 'VIT-066', 'Sri Jain Optics & Daughters', 'Jain Opticals', NULL, NULL, NULL, 'No, 4/7, Kondichetty Street, Broadway', 'CHENNAI', 'Tamil Nadu', NULL, '33ABQPB1904K3ZT', 'Title: M/s | GST Type: Regular', 50000, 30, 'Ranjith', 'S.VIJAYARAJAN'),
  (67, 'VIT-067', 'SUGANTHI OPTICALS', 'SUGANTHI OPTICALS', '8778568430', '442224552', NULL, 'PLOT NO 26,27 DOOR NO 23, VIGNESWARA NAGER, 2ND STREET, MADIPAKKAM, CHENNAI', 'CHENNAI', 'Tamil Nadu', NULL, '33BHWPS4973E1ZP', 'Title: Dr. | GST Type: Regular', 15000, 30, 'Pradeep Kumar G', 'V.DAIVD KUMAR'),
  (68, 'VIT-068', 'Vision Plus(Guduvancherry)', 'Vision Plus(Guduvanc', '9361564138', NULL, NULL, 'No.262, Ground Floor, GST Road, Guduvancherry', 'CHENNAI', 'Tamil Nadu', NULL, NULL, 'Title: M/s | GST Type: Unregistered', 15000, 30, 'Pradeep Kumar G', 'V.DAIVD KUMAR'),
  (69, 'VIT-069', 'Vision Xperts AMBUR', 'Ambur Vision Xperts', NULL, NULL, NULL, 'No.6 Oomar Road,(Near Indian Bank),Ambur-635 802', 'CHENNAI', 'Tamil Nadu', NULL, NULL, 'Title: M/s | GST Type: Regular', 50000, 90, 'Ranjith', 'COURIER'),
  (70, 'VIT-070', 'Vision Xperts Eye Hospital', 'Vision Xperts', NULL, NULL, NULL, 'Old No:20, New No: 33, Ground Floor, 7th Avenue Ashok Nagar,West Mambalam', 'CHENNAI', 'Tamil Nadu', NULL, '33ADRPI5522P2Z2', 'Title: Mr. | GST Type: Regular', 350000, 90, 'Ranjith', 'V.SHIVA'),
  (71, 'VIT-071', 'VISMAYAA OPTICS', 'VISMAYAA', '9962888824', NULL, NULL, '38, KUNDRATHUR MAIN ROAD, MOULIVAKKAM', 'CHENNAI', 'Tamil Nadu', NULL, NULL, 'Title: Mr. | GST Type: Unregistered', 6000, 30, 'Pradeep Kumar G', 'S.VIJAYARAJAN'),
  (72, 'VIT-072', 'VIVEK OPTICALS', 'VIVEK', '9841025619', NULL, NULL, '71, Arcot Rd, New Colony, Virugambakkam, Chennai, Tamil Nadu 600087', 'CHENNAI', 'Tamil Nadu', '600087', NULL, 'Title: Mr. | GST Type: Unregistered', 5000, 30, 'Pradeep Kumar G', 'V.SHIVA'),
  (73, 'VIT-073', 'WE CARE OPTICALS', 'WE CARE', '9551017838', NULL, NULL, '5, Anna Street, Defence Colony St, near Sairam Vidyalaya School, Defence Colony, Madipakkam, Moovarasampettai, Tamil Nadu 600091', 'CHENNAI', 'Tamil Nadu', '600091', NULL, 'Title: Mr. | GST Type: Unregistered', 6000, 30, 'Ranjith', 'V.DAIVD KUMAR'),
  (74, 'VIT-074', 'Zaheer', 'Zaheer', '7358271125', NULL, NULL, 'Ramapuram', 'CHENNAI', 'Tamil Nadu', NULL, NULL, 'Title: M/s | GST Type: Unregistered', 5000, 30, 'Ranjith', 'V.SHIVA'),
  (75, 'VIT-075', 'Zak Optics', 'Zak', '96220902334', NULL, NULL, '11, Sasthri Nagar, Alamath Maini Road,New Vellanur,Chennai -600062', 'CHENNAI', 'Tamil Nadu', '600062', NULL, 'Title: M/s | GST Type: Unregistered', 10000, 30, 'Pradeep Kumar G', 'R.PRATHAP'),
  (76, 'VIT-076', 'SPECS KARE', 'Speckskare', '9941609949', '7010203367', NULL, 'Valluvar Salai, Rayala Nagar, Gokulam Colony, Ramapuram,', 'CHENNAI', 'Tamil Nadu', NULL, NULL, 'Title: Mr. | GST Type: Unregistered', 60000, 60, NULL, NULL);

CREATE UNIQUE INDEX _import_code_uidx ON _import (code);
CREATE UNIQUE INDEX _import_name_uidx ON _import (lower(btrim(name)));
ALTER TABLE _import
  ADD CONSTRAINT _import_name_not_blank CHECK (btrim(name) <> '' AND btrim(code) <> '');

-- Customers and ledgers that will be removed.
CREATE TEMP TABLE _cust AS
SELECT id, "ledgerId" FROM "Customer";

CREATE TEMP TABLE _cled AS
SELECT l.id
FROM "Ledger" l
WHERE l."ledgerCode" LIKE 'AC-1003-C%'
   OR l.id IN (SELECT "ledgerId" FROM _cust WHERE "ledgerId" IS NOT NULL);

CREATE TEMP TABLE _ctxn AS
SELECT DISTINCT te."transactionId" AS id
FROM "TransactionEntry" te
WHERE te."ledgerId" IN (SELECT id FROM _cled);

-- Undo currentBalance the same way postTransaction applied it,
-- including the parent-ledger rollup, then delete those transactions.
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
  WHERE te."transactionId" IN (SELECT id FROM _ctxn)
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
  WHERE te."transactionId" IN (SELECT id FROM _ctxn)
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

DELETE FROM "FinancialTransaction"
WHERE id IN (SELECT id FROM _ctxn);
-- TransactionEntry rows cascade with the transaction.

-- Child documents that reference Customer (all ON DELETE RESTRICT).
DELETE FROM "CustomerPaymentVoucherItem"
WHERE "voucherId" IN (SELECT id FROM "CustomerPaymentVoucher" WHERE "customerId" IN (SELECT id FROM _cust))
   OR "invoiceId" IN (SELECT id FROM "Invoice" WHERE "customerId" IN (SELECT id FROM _cust));

DELETE FROM "Payment"
WHERE "invoiceId" IN (SELECT id FROM "Invoice" WHERE "customerId" IN (SELECT id FROM _cust));

DELETE FROM "CreditNote"
WHERE "customerId" IN (SELECT id FROM _cust);

DELETE FROM "DebitNote"
WHERE "customerId" IN (SELECT id FROM _cust);

UPDATE "SaleOrder"
SET "invoiceId" = NULL,
    "dispatchCopyId" = NULL,
    "parentId" = NULL
WHERE "customerId" IN (SELECT id FROM _cust)
   OR "parentId" IN (SELECT id FROM "SaleOrder" WHERE "customerId" IN (SELECT id FROM _cust));

UPDATE "InventoryItem"
SET "saleOrderId" = NULL
WHERE "saleOrderId" IN (SELECT id FROM "SaleOrder" WHERE "customerId" IN (SELECT id FROM _cust));

UPDATE "InventoryTransaction"
SET "saleOrderId" = NULL
WHERE "saleOrderId" IN (SELECT id FROM "SaleOrder" WHERE "customerId" IN (SELECT id FROM _cust));

UPDATE "PurchaseOrder"
SET "saleOrderId" = NULL
WHERE "saleOrderId" IN (SELECT id FROM "SaleOrder" WHERE "customerId" IN (SELECT id FROM _cust));

DELETE FROM "InventoryQcReturn"
WHERE "saleOrderId" IN (SELECT id FROM "SaleOrder" WHERE "customerId" IN (SELECT id FROM _cust));

DELETE FROM "SaleOrderItem"
WHERE "saleOrderId" IN (SELECT id FROM "SaleOrder" WHERE "customerId" IN (SELECT id FROM _cust));

DELETE FROM "SaleOrder"
WHERE "customerId" IN (SELECT id FROM _cust);

DELETE FROM "DispatchCopy"
WHERE "customerId" IN (SELECT id FROM _cust);

DELETE FROM "Invoice"
WHERE "customerId" IN (SELECT id FROM _cust);

DELETE FROM "CustomerPaymentVoucher"
WHERE "customerId" IN (SELECT id FROM _cust);

DELETE FROM "PriceMapping"
WHERE customer_id IN (SELECT id FROM _cust);

UPDATE "Customer"
SET "ledgerId" = NULL
WHERE id IN (SELECT id FROM _cust);

DELETE FROM "Ledger" l
WHERE l.id IN (SELECT id FROM _cled)
  AND l."isSystemLedger" = false
  AND l."ledgerCode" <> 'AC-1003'
  AND NOT EXISTS (SELECT 1 FROM "Vendor" v WHERE v."ledgerId" = l.id)
  AND NOT EXISTS (SELECT 1 FROM "Customer" c WHERE c."ledgerId" = l.id);

DELETE FROM "Customer"
WHERE id IN (SELECT id FROM _cust);

-- One employee per sales or delivery name. Reuse a User when the name already exists.
UPDATE _import
SET sales_person = 'Pradeep Kumar G'
WHERE lower(btrim(sales_person)) = 'pradeep kumar';

UPDATE _import
SET delivery_person = 'V.DAVID KUMAR'
WHERE lower(replace(btrim(delivery_person), ' ', '')) IN ('v.daivdkumar', 'v.davidkumar');

CREATE TEMP TABLE _people (
  person_name text PRIMARY KEY,
  kind        text NOT NULL
);

INSERT INTO _people (person_name, kind)
SELECT btrim(sales_person), 'sales'
FROM _import
WHERE sales_person IS NOT NULL AND btrim(sales_person) <> ''
GROUP BY btrim(sales_person);

INSERT INTO _people (person_name, kind)
SELECT d.person_name, 'delivery'
FROM (
  SELECT btrim(delivery_person) AS person_name
  FROM _import
  WHERE delivery_person IS NOT NULL AND btrim(delivery_person) <> ''
  GROUP BY btrim(delivery_person)
) d
WHERE NOT EXISTS (
  SELECT 1 FROM _people p WHERE lower(p.person_name) = lower(d.person_name)
);

INSERT INTO "User" (
  name, email, usercode, username, password,
  is_login, role_id, active_status, delete_status,
  "createdBy", "updatedAt"
)
SELECT
  p.person_name,
  'import.' || s.slug || '@lens.local',
  'IMP-' || upper(s.slug),
  'import_' || s.slug,
  '$2b$10$a4l4yWJUV.GBURtEAtJMH.KRaRgx/yuh5cr/h0M4yXYYqCWMgS9vK',
  false,
  r.id,
  true,
  false,
  a.id,
  NOW()
FROM _people p
CROSS JOIN _actor a
CROSS JOIN LATERAL (
  SELECT lower(regexp_replace(btrim(p.person_name), '[^a-zA-Z0-9]+', '', 'g')) AS slug
) s
LEFT JOIN "Role" r
  ON r.name = CASE WHEN p.kind = 'sales' THEN 'Sales' ELSE 'Delivery' END
WHERE s.slug <> ''
  AND NOT EXISTS (
    SELECT 1
    FROM "User" u
    WHERE u.delete_status = false
      AND lower(btrim(u.name)) = lower(btrim(p.person_name))
  );

-- New customer master. ledgerId is filled in the next step, after the ledger row exists.
INSERT INTO "Customer" (
  code, name, shopname, phone, alternatephone, email,
  address, city, state, pincode, gstin, notes,
  credit_limit, credit_days, sale_person_id, delivery_person_id,
  active_status, delete_status, "createdBy", "updatedAt"
)
SELECT
  i.code,
  i.name,
  i.shopname,
  i.phone,
  i.alternatephone,
  i.email,
  i.address,
  i.city,
  i.state,
  i.pincode,
  i.gstin,
  concat_ws(
    ' | ',
    NULLIF(i.notes, ''),
    CASE
      WHEN i.sales_person IS NOT NULL AND btrim(i.sales_person) <> ''
        THEN 'Sales Person: ' || i.sales_person
    END,
    CASE
      WHEN i.delivery_person IS NOT NULL AND btrim(i.delivery_person) <> ''
        THEN 'Delivery Person: ' || i.delivery_person
    END
  ),
  i.credit_limit,
  i.credit_days,
  (
    SELECT u.id
    FROM "User" u
    WHERE u.delete_status = false
      AND lower(btrim(u.name)) = lower(btrim(i.sales_person))
    ORDER BY u.id
    LIMIT 1
  ),
  (
    SELECT u.id
    FROM "User" u
    WHERE u.delete_status = false
      AND lower(btrim(u.name)) = lower(btrim(i.delivery_person))
    ORDER BY u.id
    LIMIT 1
  ),
  true,
  false,
  a.id,
  NOW()
FROM _import i
CROSS JOIN _actor a
ORDER BY i.seq;

-- One subsidiary ledger per customer, then link it back.
INSERT INTO "Ledger" (
  "ledgerCode", "ledgerName", "ledgerType",
  "parentLedgerId", "accountGroupId",
  "isGroupLedger", "allowsDirectPosting", "isSystemLedger",
  "openingBalance", "currentBalance",
  description, active_status, delete_status,
  "createdBy", "updatedAt"
)
SELECT
  'AC-1003-C' || c.id,
  left(c.name || ' (Customer AR)', 191),
  'ASSET'::"LedgerType",
  parent.id,
  parent."accountGroupId",
  false,
  true,
  false,
  0,
  0,
  'Sundry Debtor imported from Customer List Updated N.xlsx',
  true,
  false,
  c."createdBy",
  NOW()
FROM "Customer" c
JOIN "Ledger" parent
  ON parent."ledgerCode" = 'AC-1003'
 AND parent.delete_status = false;

UPDATE "Customer" c
SET "ledgerId" = l.id,
    "updatedAt" = NOW()
FROM "Ledger" l
WHERE l."ledgerCode" = 'AC-1003-C' || c.id;

-- Stops the transaction when a customer or its ledger was not created.
SELECT CAST(
  CASE
    WHEN (SELECT COUNT(*) FROM "Customer") <> (SELECT COUNT(*) FROM _import)
      THEN 'Customer count does not match the import list'
    WHEN (
      SELECT COUNT(*)
      FROM "Customer" c
      LEFT JOIN "Ledger" l ON l.id = c."ledgerId"
      WHERE c."ledgerId" IS NULL
         OR l.id IS NULL
         OR l."ledgerCode" IS DISTINCT FROM ('AC-1003-C' || c.id::text)
         OR l."parentLedgerId" IS DISTINCT FROM (
           SELECT id FROM "Ledger" WHERE "ledgerCode" = 'AC-1003' AND delete_status = false LIMIT 1
         )
    ) <> 0
      THEN 'A customer is missing its AC-1003-C ledger'
    ELSE '1'
  END AS int
);

COMMIT;
