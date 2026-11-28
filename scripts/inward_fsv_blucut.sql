-- =====================================================================
-- INWARD SQL SCRIPT FOR FSV BLUCUT INVENTORY
-- Generated: 2026-11-26T12:07:30.280Z
-- Total Records: 181 | Total Lenses: 1408
-- =====================================================================

BEGIN;

-- 1. Ensure Trays Exist in TrayMaster
INSERT INTO "TrayMaster" ("id", "name", "location_id", "capacity", "activeStatus", "deleteStatus", "createdAt", "updatedAt", "createdBy")
VALUES (7, 'Tray 1', 1, 250, true, false, NOW(), NOW(), 1)
ON CONFLICT ("id") DO UPDATE SET "capacity" = GREATEST("TrayMaster"."capacity", 250);
INSERT INTO "TrayMaster" ("id", "name", "location_id", "capacity", "activeStatus", "deleteStatus", "createdAt", "updatedAt", "createdBy")
VALUES (8, 'Tray 2', 1, 250, true, false, NOW(), NOW(), 1)
ON CONFLICT ("id") DO UPDATE SET "capacity" = GREATEST("TrayMaster"."capacity", 250);
INSERT INTO "TrayMaster" ("id", "name", "location_id", "capacity", "activeStatus", "deleteStatus", "createdAt", "updatedAt", "createdBy")
VALUES (9, 'Tray 3', 1, 250, true, false, NOW(), NOW(), 1)
ON CONFLICT ("id") DO UPDATE SET "capacity" = GREATEST("TrayMaster"."capacity", 250);
INSERT INTO "TrayMaster" ("id", "name", "location_id", "capacity", "activeStatus", "deleteStatus", "createdAt", "updatedAt", "createdBy")
VALUES (10, 'Tray 4', 1, 250, true, false, NOW(), NOW(), 1)
ON CONFLICT ("id") DO UPDATE SET "capacity" = GREATEST("TrayMaster"."capacity", 250);
INSERT INTO "TrayMaster" ("id", "name", "location_id", "capacity", "activeStatus", "deleteStatus", "createdAt", "updatedAt", "createdBy")
VALUES (11, 'Tray 5', 1, 250, true, false, NOW(), NOW(), 1)
ON CONFLICT ("id") DO UPDATE SET "capacity" = GREATEST("TrayMaster"."capacity", 250);
INSERT INTO "TrayMaster" ("id", "name", "location_id", "capacity", "activeStatus", "deleteStatus", "createdAt", "updatedAt", "createdBy")
VALUES (12, 'Tray 6', 1, 250, true, false, NOW(), NOW(), 1)
ON CONFLICT ("id") DO UPDATE SET "capacity" = GREATEST("TrayMaster"."capacity", 250);
INSERT INTO "TrayMaster" ("id", "name", "location_id", "capacity", "activeStatus", "deleteStatus", "createdAt", "updatedAt", "createdBy")
VALUES (13, 'Tray 7', 1, 250, true, false, NOW(), NOW(), 1)
ON CONFLICT ("id") DO UPDATE SET "capacity" = GREATEST("TrayMaster"."capacity", 250);
INSERT INTO "TrayMaster" ("id", "name", "location_id", "capacity", "activeStatus", "deleteStatus", "createdAt", "updatedAt", "createdBy")
VALUES (14, 'Tray 8', 1, 250, true, false, NOW(), NOW(), 1)
ON CONFLICT ("id") DO UPDATE SET "capacity" = GREATEST("TrayMaster"."capacity", 250);
INSERT INTO "TrayMaster" ("id", "name", "location_id", "capacity", "activeStatus", "deleteStatus", "createdAt", "updatedAt", "createdBy")
VALUES (15, 'Tray 9', 1, 250, true, false, NOW(), NOW(), 1)
ON CONFLICT ("id") DO UPDATE SET "capacity" = GREATEST("TrayMaster"."capacity", 250);
INSERT INTO "TrayMaster" ("id", "name", "location_id", "capacity", "activeStatus", "deleteStatus", "createdAt", "updatedAt", "createdBy")
VALUES (16, 'Tray 10', 1, 250, true, false, NOW(), NOW(), 1)
ON CONFLICT ("id") DO UPDATE SET "capacity" = GREATEST("TrayMaster"."capacity", 250);
INSERT INTO "TrayMaster" ("id", "name", "location_id", "capacity", "activeStatus", "deleteStatus", "createdAt", "updatedAt", "createdBy")
VALUES (17, 'Tray 11', 1, 250, true, false, NOW(), NOW(), 1)
ON CONFLICT ("id") DO UPDATE SET "capacity" = GREATEST("TrayMaster"."capacity", 250);
INSERT INTO "TrayMaster" ("id", "name", "location_id", "capacity", "activeStatus", "deleteStatus", "createdAt", "updatedAt", "createdBy")
VALUES (18, 'Tray 12', 1, 250, true, false, NOW(), NOW(), 1)
ON CONFLICT ("id") DO UPDATE SET "capacity" = GREATEST("TrayMaster"."capacity", 250);

-- 2. Insert Inventory Items & Transactions
-- Item 1: Sph 0.00, Cyl 0.00, Qty 10 -> Tray 1
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 7, 10, 0, 'AVAILABLE', true, false, '0.00', '0.00', NOW(), NOW(), NOW(), 1);
-- Item 2: Sph 0.00, Cyl -0.25, Qty 4 -> Tray 4
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 10, 4, 0, 'AVAILABLE', true, false, '0.00', '-0.25', NOW(), NOW(), NOW(), 1);
-- Item 3: Sph 0.00, Cyl -0.75, Qty 1 -> Tray 4
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 10, 1, 0, 'AVAILABLE', true, false, '0.00', '-0.75', NOW(), NOW(), NOW(), 1);
-- Item 4: Sph 0.00, Cyl -1.00, Qty 10 -> Tray 4
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 10, 10, 0, 'AVAILABLE', true, false, '0.00', '-1.00', NOW(), NOW(), NOW(), 1);
-- Item 5: Sph 0.00, Cyl -1.25, Qty 32 -> Tray 4
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 10, 32, 0, 'AVAILABLE', true, false, '0.00', '-1.25', NOW(), NOW(), NOW(), 1);
-- Item 6: Sph 0.00, Cyl -1.50, Qty 36 -> Tray 4
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 10, 36, 0, 'AVAILABLE', true, false, '0.00', '-1.50', NOW(), NOW(), NOW(), 1);
-- Item 7: Sph 0.00, Cyl -1.75, Qty 5 -> Tray 4
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 10, 5, 0, 'AVAILABLE', true, false, '0.00', '-1.75', NOW(), NOW(), NOW(), 1);
-- Item 8: Sph 0.00, Cyl -2.00, Qty 5 -> Tray 4
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 10, 5, 0, 'AVAILABLE', true, false, '0.00', '-2.00', NOW(), NOW(), NOW(), 1);
-- Item 9: Sph -0.25, Cyl 0.00, Qty 58 -> Tray 1
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 7, 58, 0, 'AVAILABLE', true, false, '-0.25', '0.00', NOW(), NOW(), NOW(), 1);
-- Item 10: Sph -0.25, Cyl -0.25, Qty 26 -> Tray 6
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 12, 26, 0, 'AVAILABLE', true, false, '-0.25', '-0.25', NOW(), NOW(), NOW(), 1);
-- Item 11: Sph -0.25, Cyl -0.50, Qty 30 -> Tray 7
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 13, 30, 0, 'AVAILABLE', true, false, '-0.25', '-0.50', NOW(), NOW(), NOW(), 1);
-- Item 12: Sph -0.25, Cyl -0.75, Qty 24 -> Tray 9
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 15, 24, 0, 'AVAILABLE', true, false, '-0.25', '-0.75', NOW(), NOW(), NOW(), 1);
-- Item 13: Sph -0.25, Cyl -1.00, Qty 35 -> Tray 10
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 16, 35, 0, 'AVAILABLE', true, false, '-0.25', '-1.00', NOW(), NOW(), NOW(), 1);
-- Item 14: Sph -0.25, Cyl -1.25, Qty 25 -> Tray 12
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 18, 25, 0, 'AVAILABLE', true, false, '-0.25', '-1.25', NOW(), NOW(), NOW(), 1);
-- Item 15: Sph -0.25, Cyl -1.50, Qty 11 -> Tray 12
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 18, 11, 0, 'AVAILABLE', true, false, '-0.25', '-1.50', NOW(), NOW(), NOW(), 1);
-- Item 16: Sph -0.25, Cyl -1.75, Qty 2 -> Tray 12
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 18, 2, 0, 'AVAILABLE', true, false, '-0.25', '-1.75', NOW(), NOW(), NOW(), 1);
-- Item 17: Sph -0.25, Cyl -2.00, Qty 7 -> Tray 12
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 18, 7, 0, 'AVAILABLE', true, false, '-0.25', '-2.00', NOW(), NOW(), NOW(), 1);
-- Item 18: Sph -0.50, Cyl -0.25, Qty 19 -> Tray 6
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 12, 19, 0, 'AVAILABLE', true, false, '-0.50', '-0.25', NOW(), NOW(), NOW(), 1);
-- Item 19: Sph -0.50, Cyl -0.50, Qty 68 -> Tray 7
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 13, 68, 0, 'AVAILABLE', true, false, '-0.50', '-0.50', NOW(), NOW(), NOW(), 1);
-- Item 20: Sph -0.50, Cyl -0.75, Qty 21 -> Tray 9
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 15, 21, 0, 'AVAILABLE', true, false, '-0.50', '-0.75', NOW(), NOW(), NOW(), 1);
-- Item 21: Sph -0.50, Cyl -1.00, Qty 17 -> Tray 10
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 16, 17, 0, 'AVAILABLE', true, false, '-0.50', '-1.00', NOW(), NOW(), NOW(), 1);
-- Item 22: Sph -0.50, Cyl -1.25, Qty 4 -> Tray 12
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 18, 4, 0, 'AVAILABLE', true, false, '-0.50', '-1.25', NOW(), NOW(), NOW(), 1);
-- Item 23: Sph -0.50, Cyl -1.50, Qty 1 -> Tray 12
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 18, 1, 0, 'AVAILABLE', true, false, '-0.50', '-1.50', NOW(), NOW(), NOW(), 1);
-- Item 24: Sph -0.50, Cyl -2.00, Qty 1 -> Tray 12
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 18, 1, 0, 'AVAILABLE', true, false, '-0.50', '-2.00', NOW(), NOW(), NOW(), 1);
-- Item 25: Sph -0.75, Cyl -0.25, Qty 19 -> Tray 6
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 12, 19, 0, 'AVAILABLE', true, false, '-0.75', '-0.25', NOW(), NOW(), NOW(), 1);
-- Item 26: Sph -0.75, Cyl -0.50, Qty 32 -> Tray 7
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 13, 32, 0, 'AVAILABLE', true, false, '-0.75', '-0.50', NOW(), NOW(), NOW(), 1);
-- Item 27: Sph -0.75, Cyl -1.00, Qty 61 -> Tray 10
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 16, 61, 0, 'AVAILABLE', true, false, '-0.75', '-1.00', NOW(), NOW(), NOW(), 1);
-- Item 28: Sph -0.75, Cyl -2.00, Qty 1 -> Tray 12
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 18, 1, 0, 'AVAILABLE', true, false, '-0.75', '-2.00', NOW(), NOW(), NOW(), 1);
-- Item 29: Sph -1.00, Cyl 0.00, Qty 4 -> Tray 1
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 7, 4, 0, 'AVAILABLE', true, false, '-1.00', '0.00', NOW(), NOW(), NOW(), 1);
-- Item 30: Sph -1.00, Cyl -0.25, Qty 21 -> Tray 6
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 12, 21, 0, 'AVAILABLE', true, false, '-1.00', '-0.25', NOW(), NOW(), NOW(), 1);
-- Item 31: Sph -1.00, Cyl -0.50, Qty 21 -> Tray 7
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 13, 21, 0, 'AVAILABLE', true, false, '-1.00', '-0.50', NOW(), NOW(), NOW(), 1);
-- Item 32: Sph -1.00, Cyl -0.75, Qty 25 -> Tray 9
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 15, 25, 0, 'AVAILABLE', true, false, '-1.00', '-0.75', NOW(), NOW(), NOW(), 1);
-- Item 33: Sph -1.00, Cyl -1.00, Qty 24 -> Tray 10
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 16, 24, 0, 'AVAILABLE', true, false, '-1.00', '-1.00', NOW(), NOW(), NOW(), 1);
-- Item 34: Sph -1.00, Cyl -1.25, Qty 4 -> Tray 12
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 18, 4, 0, 'AVAILABLE', true, false, '-1.00', '-1.25', NOW(), NOW(), NOW(), 1);
-- Item 35: Sph -1.00, Cyl -1.50, Qty 2 -> Tray 12
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 18, 2, 0, 'AVAILABLE', true, false, '-1.00', '-1.50', NOW(), NOW(), NOW(), 1);
-- Item 36: Sph -1.25, Cyl 0.00, Qty 22 -> Tray 1
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 7, 22, 0, 'AVAILABLE', true, false, '-1.25', '0.00', NOW(), NOW(), NOW(), 1);
-- Item 37: Sph -1.25, Cyl -0.25, Qty 9 -> Tray 6
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 12, 9, 0, 'AVAILABLE', true, false, '-1.25', '-0.25', NOW(), NOW(), NOW(), 1);
-- Item 38: Sph -1.25, Cyl -0.50, Qty 3 -> Tray 7
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 13, 3, 0, 'AVAILABLE', true, false, '-1.25', '-0.50', NOW(), NOW(), NOW(), 1);
-- Item 39: Sph -1.25, Cyl -0.75, Qty 25 -> Tray 9
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 15, 25, 0, 'AVAILABLE', true, false, '-1.25', '-0.75', NOW(), NOW(), NOW(), 1);
-- Item 40: Sph -1.25, Cyl -1.00, Qty 8 -> Tray 10
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 16, 8, 0, 'AVAILABLE', true, false, '-1.25', '-1.00', NOW(), NOW(), NOW(), 1);
-- Item 41: Sph -1.50, Cyl 0.00, Qty 3 -> Tray 1
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 7, 3, 0, 'AVAILABLE', true, false, '-1.50', '0.00', NOW(), NOW(), NOW(), 1);
-- Item 42: Sph -1.50, Cyl -0.25, Qty 18 -> Tray 6
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 12, 18, 0, 'AVAILABLE', true, false, '-1.50', '-0.25', NOW(), NOW(), NOW(), 1);
-- Item 43: Sph -1.50, Cyl -0.50, Qty 4 -> Tray 7
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 13, 4, 0, 'AVAILABLE', true, false, '-1.50', '-0.50', NOW(), NOW(), NOW(), 1);
-- Item 44: Sph -1.50, Cyl -0.75, Qty 25 -> Tray 9
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 15, 25, 0, 'AVAILABLE', true, false, '-1.50', '-0.75', NOW(), NOW(), NOW(), 1);
-- Item 45: Sph -1.50, Cyl -1.00, Qty 19 -> Tray 10
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 16, 19, 0, 'AVAILABLE', true, false, '-1.50', '-1.00', NOW(), NOW(), NOW(), 1);
-- Item 46: Sph -1.50, Cyl -1.50, Qty 5 -> Tray 12
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 18, 5, 0, 'AVAILABLE', true, false, '-1.50', '-1.50', NOW(), NOW(), NOW(), 1);
-- Item 47: Sph -1.75, Cyl 0.00, Qty 2 -> Tray 1
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 7, 2, 0, 'AVAILABLE', true, false, '-1.75', '0.00', NOW(), NOW(), NOW(), 1);
-- Item 48: Sph -1.75, Cyl -0.25, Qty 4 -> Tray 6
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 12, 4, 0, 'AVAILABLE', true, false, '-1.75', '-0.25', NOW(), NOW(), NOW(), 1);
-- Item 49: Sph -1.75, Cyl -0.50, Qty 6 -> Tray 7
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 13, 6, 0, 'AVAILABLE', true, false, '-1.75', '-0.50', NOW(), NOW(), NOW(), 1);
-- Item 50: Sph -1.75, Cyl -0.75, Qty 12 -> Tray 9
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 15, 12, 0, 'AVAILABLE', true, false, '-1.75', '-0.75', NOW(), NOW(), NOW(), 1);
-- Item 51: Sph -1.75, Cyl -1.00, Qty 22 -> Tray 11
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 17, 22, 0, 'AVAILABLE', true, false, '-1.75', '-1.00', NOW(), NOW(), NOW(), 1);
-- Item 52: Sph -1.75, Cyl -1.50, Qty 3 -> Tray 12
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 18, 3, 0, 'AVAILABLE', true, false, '-1.75', '-1.50', NOW(), NOW(), NOW(), 1);
-- Item 53: Sph -2.00, Cyl 0.00, Qty 10 -> Tray 1
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 7, 10, 0, 'AVAILABLE', true, false, '-2.00', '0.00', NOW(), NOW(), NOW(), 1);
-- Item 54: Sph -2.00, Cyl -0.25, Qty 13 -> Tray 6
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 12, 13, 0, 'AVAILABLE', true, false, '-2.00', '-0.25', NOW(), NOW(), NOW(), 1);
-- Item 55: Sph -2.00, Cyl -0.50, Qty 5 -> Tray 8
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 14, 5, 0, 'AVAILABLE', true, false, '-2.00', '-0.50', NOW(), NOW(), NOW(), 1);
-- Item 56: Sph -2.00, Cyl -0.75, Qty 10 -> Tray 9
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 15, 10, 0, 'AVAILABLE', true, false, '-2.00', '-0.75', NOW(), NOW(), NOW(), 1);
-- Item 57: Sph -2.00, Cyl -1.00, Qty 11 -> Tray 11
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 17, 11, 0, 'AVAILABLE', true, false, '-2.00', '-1.00', NOW(), NOW(), NOW(), 1);
-- Item 58: Sph -2.00, Cyl -1.25, Qty 7 -> Tray 12
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 18, 7, 0, 'AVAILABLE', true, false, '-2.00', '-1.25', NOW(), NOW(), NOW(), 1);
-- Item 59: Sph -2.00, Cyl -1.75, Qty 1 -> Tray 12
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 18, 1, 0, 'AVAILABLE', true, false, '-2.00', '-1.75', NOW(), NOW(), NOW(), 1);
-- Item 60: Sph -2.00, Cyl -2.00, Qty 1 -> Tray 12
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 18, 1, 0, 'AVAILABLE', true, false, '-2.00', '-2.00', NOW(), NOW(), NOW(), 1);
-- Item 61: Sph -2.25, Cyl 0.00, Qty 22 -> Tray 1
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 7, 22, 0, 'AVAILABLE', true, false, '-2.25', '0.00', NOW(), NOW(), NOW(), 1);
-- Item 62: Sph -2.25, Cyl -0.25, Qty 4 -> Tray 6
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 12, 4, 0, 'AVAILABLE', true, false, '-2.25', '-0.25', NOW(), NOW(), NOW(), 1);
-- Item 63: Sph -2.25, Cyl -1.00, Qty 2 -> Tray 11
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 17, 2, 0, 'AVAILABLE', true, false, '-2.25', '-1.00', NOW(), NOW(), NOW(), 1);
-- Item 64: Sph -2.25, Cyl -1.50, Qty 4 -> Tray 12
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 18, 4, 0, 'AVAILABLE', true, false, '-2.25', '-1.50', NOW(), NOW(), NOW(), 1);
-- Item 65: Sph -2.25, Cyl -2.00, Qty 1 -> Tray 12
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 18, 1, 0, 'AVAILABLE', true, false, '-2.25', '-2.00', NOW(), NOW(), NOW(), 1);
-- Item 66: Sph -2.50, Cyl -0.50, Qty 26 -> Tray 8
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 14, 26, 0, 'AVAILABLE', true, false, '-2.50', '-0.50', NOW(), NOW(), NOW(), 1);
-- Item 67: Sph -2.50, Cyl -0.75, Qty 4 -> Tray 9
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 15, 4, 0, 'AVAILABLE', true, false, '-2.50', '-0.75', NOW(), NOW(), NOW(), 1);
-- Item 68: Sph -2.50, Cyl -1.00, Qty 1 -> Tray 11
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 17, 1, 0, 'AVAILABLE', true, false, '-2.50', '-1.00', NOW(), NOW(), NOW(), 1);
-- Item 69: Sph -2.50, Cyl -1.25, Qty 3 -> Tray 12
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 18, 3, 0, 'AVAILABLE', true, false, '-2.50', '-1.25', NOW(), NOW(), NOW(), 1);
-- Item 70: Sph -2.50, Cyl -1.75, Qty 1 -> Tray 12
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 18, 1, 0, 'AVAILABLE', true, false, '-2.50', '-1.75', NOW(), NOW(), NOW(), 1);
-- Item 71: Sph -2.75, Cyl 0.00, Qty 30 -> Tray 2
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 8, 30, 0, 'AVAILABLE', true, false, '-2.75', '0.00', NOW(), NOW(), NOW(), 1);
-- Item 72: Sph -2.75, Cyl -0.25, Qty 5 -> Tray 6
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 12, 5, 0, 'AVAILABLE', true, false, '-2.75', '-0.25', NOW(), NOW(), NOW(), 1);
-- Item 73: Sph -2.75, Cyl -0.50, Qty 10 -> Tray 8
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 14, 10, 0, 'AVAILABLE', true, false, '-2.75', '-0.50', NOW(), NOW(), NOW(), 1);
-- Item 74: Sph -2.75, Cyl -0.75, Qty 1 -> Tray 9
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 15, 1, 0, 'AVAILABLE', true, false, '-2.75', '-0.75', NOW(), NOW(), NOW(), 1);
-- Item 75: Sph -2.75, Cyl -1.00, Qty 1 -> Tray 11
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 17, 1, 0, 'AVAILABLE', true, false, '-2.75', '-1.00', NOW(), NOW(), NOW(), 1);
-- Item 76: Sph -2.75, Cyl -1.25, Qty 10 -> Tray 12
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 18, 10, 0, 'AVAILABLE', true, false, '-2.75', '-1.25', NOW(), NOW(), NOW(), 1);
-- Item 77: Sph -2.75, Cyl -1.75, Qty 1 -> Tray 12
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 18, 1, 0, 'AVAILABLE', true, false, '-2.75', '-1.75', NOW(), NOW(), NOW(), 1);
-- Item 78: Sph -3.00, Cyl 0.00, Qty 9 -> Tray 2
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 8, 9, 0, 'AVAILABLE', true, false, '-3.00', '0.00', NOW(), NOW(), NOW(), 1);
-- Item 79: Sph -3.00, Cyl -0.25, Qty 5 -> Tray 6
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 12, 5, 0, 'AVAILABLE', true, false, '-3.00', '-0.25', NOW(), NOW(), NOW(), 1);
-- Item 80: Sph -3.00, Cyl -0.75, Qty 3 -> Tray 9
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 15, 3, 0, 'AVAILABLE', true, false, '-3.00', '-0.75', NOW(), NOW(), NOW(), 1);
-- Item 81: Sph -3.25, Cyl -0.50, Qty 2 -> Tray 8
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 14, 2, 0, 'AVAILABLE', true, false, '-3.25', '-0.50', NOW(), NOW(), NOW(), 1);
-- Item 82: Sph -3.50, Cyl 0.00, Qty 15 -> Tray 2
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 8, 15, 0, 'AVAILABLE', true, false, '-3.50', '0.00', NOW(), NOW(), NOW(), 1);
-- Item 83: Sph -3.50, Cyl -0.25, Qty 2 -> Tray 6
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 12, 2, 0, 'AVAILABLE', true, false, '-3.50', '-0.25', NOW(), NOW(), NOW(), 1);
-- Item 84: Sph -3.50, Cyl -0.50, Qty 3 -> Tray 8
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 14, 3, 0, 'AVAILABLE', true, false, '-3.50', '-0.50', NOW(), NOW(), NOW(), 1);
-- Item 85: Sph -3.50, Cyl -0.75, Qty 4 -> Tray 9
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 15, 4, 0, 'AVAILABLE', true, false, '-3.50', '-0.75', NOW(), NOW(), NOW(), 1);
-- Item 86: Sph -3.50, Cyl -1.25, Qty 3 -> Tray 12
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 18, 3, 0, 'AVAILABLE', true, false, '-3.50', '-1.25', NOW(), NOW(), NOW(), 1);
-- Item 87: Sph -3.50, Cyl -1.50, Qty 2 -> Tray 12
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 18, 2, 0, 'AVAILABLE', true, false, '-3.50', '-1.50', NOW(), NOW(), NOW(), 1);
-- Item 88: Sph -3.75, Cyl 0.00, Qty 9 -> Tray 2
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 8, 9, 0, 'AVAILABLE', true, false, '-3.75', '0.00', NOW(), NOW(), NOW(), 1);
-- Item 89: Sph -3.75, Cyl -0.50, Qty 11 -> Tray 8
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 14, 11, 0, 'AVAILABLE', true, false, '-3.75', '-0.50', NOW(), NOW(), NOW(), 1);
-- Item 90: Sph -3.75, Cyl -1.00, Qty 3 -> Tray 11
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 17, 3, 0, 'AVAILABLE', true, false, '-3.75', '-1.00', NOW(), NOW(), NOW(), 1);
-- Item 91: Sph -3.75, Cyl -1.25, Qty 1 -> Tray 12
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 18, 1, 0, 'AVAILABLE', true, false, '-3.75', '-1.25', NOW(), NOW(), NOW(), 1);
-- Item 92: Sph -4.00, Cyl 0.00, Qty 14 -> Tray 3
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 9, 14, 0, 'AVAILABLE', true, false, '-4.00', '0.00', NOW(), NOW(), NOW(), 1);
-- Item 93: Sph -4.00, Cyl -0.50, Qty 14 -> Tray 8
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 14, 14, 0, 'AVAILABLE', true, false, '-4.00', '-0.50', NOW(), NOW(), NOW(), 1);
-- Item 94: Sph -4.00, Cyl -0.75, Qty 1 -> Tray 9
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 15, 1, 0, 'AVAILABLE', true, false, '-4.00', '-0.75', NOW(), NOW(), NOW(), 1);
-- Item 95: Sph -4.00, Cyl -1.00, Qty 2 -> Tray 11
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 17, 2, 0, 'AVAILABLE', true, false, '-4.00', '-1.00', NOW(), NOW(), NOW(), 1);
-- Item 96: Sph -4.25, Cyl 0.00, Qty 53 -> Tray 3
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 9, 53, 0, 'AVAILABLE', true, false, '-4.25', '0.00', NOW(), NOW(), NOW(), 1);
-- Item 97: Sph -4.25, Cyl -0.50, Qty 15 -> Tray 8
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 14, 15, 0, 'AVAILABLE', true, false, '-4.25', '-0.50', NOW(), NOW(), NOW(), 1);
-- Item 98: Sph -4.50, Cyl 0.00, Qty 15 -> Tray 3
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 9, 15, 0, 'AVAILABLE', true, false, '-4.50', '0.00', NOW(), NOW(), NOW(), 1);
-- Item 99: Sph -4.50, Cyl -0.50, Qty 13 -> Tray 8
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 14, 13, 0, 'AVAILABLE', true, false, '-4.50', '-0.50', NOW(), NOW(), NOW(), 1);
-- Item 100: Sph -4.50, Cyl -1.00, Qty 2 -> Tray 11
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 17, 2, 0, 'AVAILABLE', true, false, '-4.50', '-1.00', NOW(), NOW(), NOW(), 1);
-- Item 101: Sph -4.75, Cyl 0.00, Qty 4 -> Tray 3
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 9, 4, 0, 'AVAILABLE', true, false, '-4.75', '0.00', NOW(), NOW(), NOW(), 1);
-- Item 102: Sph -4.75, Cyl -0.50, Qty 4 -> Tray 8
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 14, 4, 0, 'AVAILABLE', true, false, '-4.75', '-0.50', NOW(), NOW(), NOW(), 1);
-- Item 103: Sph -5.00, Cyl -0.50, Qty 4 -> Tray 8
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 14, 4, 0, 'AVAILABLE', true, false, '-5.00', '-0.50', NOW(), NOW(), NOW(), 1);
-- Item 104: Sph -5.50, Cyl 0.00, Qty 3 -> Tray 3
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 9, 3, 0, 'AVAILABLE', true, false, '-5.50', '0.00', NOW(), NOW(), NOW(), 1);
-- Item 105: Sph -5.50, Cyl -1.50, Qty 2 -> Tray 12
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 18, 2, 0, 'AVAILABLE', true, false, '-5.50', '-1.50', NOW(), NOW(), NOW(), 1);
-- Item 106: Sph -5.75, Cyl 0.00, Qty 4 -> Tray 3
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 9, 4, 0, 'AVAILABLE', true, false, '-5.75', '0.00', NOW(), NOW(), NOW(), 1);
-- Item 107: Sph -5.75, Cyl -0.50, Qty 1 -> Tray 8
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 14, 1, 0, 'AVAILABLE', true, false, '-5.75', '-0.50', NOW(), NOW(), NOW(), 1);
-- Item 108: Sph -6.00, Cyl 0.00, Qty 2 -> Tray 3
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 9, 2, 0, 'AVAILABLE', true, false, '-6.00', '0.00', NOW(), NOW(), NOW(), 1);
-- Item 109: Sph -6.00, Cyl -0.50, Qty 6 -> Tray 8
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 14, 6, 0, 'AVAILABLE', true, false, '-6.00', '-0.50', NOW(), NOW(), NOW(), 1);
-- Item 110: Sph 0.00, Cyl -0.25, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '0.00', '-0.25', NOW(), NOW(), NOW(), 1);
-- Item 111: Sph 0.00, Cyl -1.25, Qty 2 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 2, 0, 'AVAILABLE', true, false, '0.00', '-1.25', NOW(), NOW(), NOW(), 1);
-- Item 112: Sph 0.00, Cyl -1.50, Qty 3 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 3, 0, 'AVAILABLE', true, false, '0.00', '-1.50', NOW(), NOW(), NOW(), 1);
-- Item 113: Sph 0.00, Cyl -1.75, Qty 36 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 36, 0, 'AVAILABLE', true, false, '0.00', '-1.75', NOW(), NOW(), NOW(), 1);
-- Item 114: Sph 0.00, Cyl NaN, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '0.00', 'NaN', NOW(), NOW(), NOW(), 1);
-- Item 115: Sph -0.25, Cyl 0.00, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-0.25', '0.00', NOW(), NOW(), NOW(), 1);
-- Item 116: Sph -0.25, Cyl -0.50, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-0.25', '-0.50', NOW(), NOW(), NOW(), 1);
-- Item 117: Sph -0.25, Cyl -0.75, Qty 2 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 2, 0, 'AVAILABLE', true, false, '-0.25', '-0.75', NOW(), NOW(), NOW(), 1);
-- Item 118: Sph -0.50, Cyl -0.50, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-0.50', '-0.50', NOW(), NOW(), NOW(), 1);
-- Item 119: Sph -0.50, Cyl -0.75, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-0.50', '-0.75', NOW(), NOW(), NOW(), 1);
-- Item 120: Sph -0.50, Cyl -1.00, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-0.50', '-1.00', NOW(), NOW(), NOW(), 1);
-- Item 121: Sph -0.50, Cyl -1.25, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-0.50', '-1.25', NOW(), NOW(), NOW(), 1);
-- Item 122: Sph -0.50, Cyl -1.50, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-0.50', '-1.50', NOW(), NOW(), NOW(), 1);
-- Item 123: Sph -0.75, Cyl -1.25, Qty 2 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 2, 0, 'AVAILABLE', true, false, '-0.75', '-1.25', NOW(), NOW(), NOW(), 1);
-- Item 124: Sph -0.75, Cyl -1.75, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-0.75', '-1.75', NOW(), NOW(), NOW(), 1);
-- Item 125: Sph -0.75, Cyl NaN, Qty 2 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 2, 0, 'AVAILABLE', true, false, '-0.75', 'NaN', NOW(), NOW(), NOW(), 1);
-- Item 126: Sph -1.00, Cyl 0.00, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-1.00', '0.00', NOW(), NOW(), NOW(), 1);
-- Item 127: Sph -1.00, Cyl -0.25, Qty 3 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 3, 0, 'AVAILABLE', true, false, '-1.00', '-0.25', NOW(), NOW(), NOW(), 1);
-- Item 128: Sph -1.00, Cyl -1.25, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-1.00', '-1.25', NOW(), NOW(), NOW(), 1);
-- Item 129: Sph -1.25, Cyl -0.25, Qty 2 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 2, 0, 'AVAILABLE', true, false, '-1.25', '-0.25', NOW(), NOW(), NOW(), 1);
-- Item 130: Sph -1.25, Cyl -0.50, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-1.25', '-0.50', NOW(), NOW(), NOW(), 1);
-- Item 131: Sph -1.25, Cyl -0.75, Qty 2 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 2, 0, 'AVAILABLE', true, false, '-1.25', '-0.75', NOW(), NOW(), NOW(), 1);
-- Item 132: Sph -1.25, Cyl -1.00, Qty 2 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 2, 0, 'AVAILABLE', true, false, '-1.25', '-1.00', NOW(), NOW(), NOW(), 1);
-- Item 133: Sph -1.25, Cyl -1.25, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-1.25', '-1.25', NOW(), NOW(), NOW(), 1);
-- Item 134: Sph -1.25, Cyl -1.50, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-1.25', '-1.50', NOW(), NOW(), NOW(), 1);
-- Item 135: Sph -1.25, Cyl NaN, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-1.25', 'NaN', NOW(), NOW(), NOW(), 1);
-- Item 136: Sph -1.50, Cyl -0.75, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-1.50', '-0.75', NOW(), NOW(), NOW(), 1);
-- Item 137: Sph -1.50, Cyl -1.75, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-1.50', '-1.75', NOW(), NOW(), NOW(), 1);
-- Item 138: Sph -1.75, Cyl 0.00, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-1.75', '0.00', NOW(), NOW(), NOW(), 1);
-- Item 139: Sph -1.75, Cyl -0.25, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-1.75', '-0.25', NOW(), NOW(), NOW(), 1);
-- Item 140: Sph -1.75, Cyl -0.50, Qty 2 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 2, 0, 'AVAILABLE', true, false, '-1.75', '-0.50', NOW(), NOW(), NOW(), 1);
-- Item 141: Sph -1.75, Cyl -0.75, Qty 3 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 3, 0, 'AVAILABLE', true, false, '-1.75', '-0.75', NOW(), NOW(), NOW(), 1);
-- Item 142: Sph -1.75, Cyl -1.00, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-1.75', '-1.00', NOW(), NOW(), NOW(), 1);
-- Item 143: Sph -1.75, Cyl -1.25, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-1.75', '-1.25', NOW(), NOW(), NOW(), 1);
-- Item 144: Sph -1.75, Cyl NaN, Qty 2 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 2, 0, 'AVAILABLE', true, false, '-1.75', 'NaN', NOW(), NOW(), NOW(), 1);
-- Item 145: Sph -2.00, Cyl -0.25, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-2.00', '-0.25', NOW(), NOW(), NOW(), 1);
-- Item 146: Sph -2.00, Cyl -0.50, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-2.00', '-0.50', NOW(), NOW(), NOW(), 1);
-- Item 147: Sph -2.00, Cyl -1.00, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-2.00', '-1.00', NOW(), NOW(), NOW(), 1);
-- Item 148: Sph -2.00, Cyl -1.75, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-2.00', '-1.75', NOW(), NOW(), NOW(), 1);
-- Item 149: Sph -2.25, Cyl -1.00, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-2.25', '-1.00', NOW(), NOW(), NOW(), 1);
-- Item 150: Sph -2.25, Cyl -1.50, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-2.25', '-1.50', NOW(), NOW(), NOW(), 1);
-- Item 151: Sph -2.50, Cyl -0.25, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-2.50', '-0.25', NOW(), NOW(), NOW(), 1);
-- Item 152: Sph -2.50, Cyl -0.75, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-2.50', '-0.75', NOW(), NOW(), NOW(), 1);
-- Item 153: Sph -2.50, Cyl -1.00, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-2.50', '-1.00', NOW(), NOW(), NOW(), 1);
-- Item 154: Sph -2.75, Cyl -0.50, Qty 2 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 2, 0, 'AVAILABLE', true, false, '-2.75', '-0.50', NOW(), NOW(), NOW(), 1);
-- Item 155: Sph -3.00, Cyl -0.75, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-3.00', '-0.75', NOW(), NOW(), NOW(), 1);
-- Item 156: Sph -3.00, Cyl NaN, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-3.00', 'NaN', NOW(), NOW(), NOW(), 1);
-- Item 157: Sph -3.25, Cyl -1.00, Qty 3 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 3, 0, 'AVAILABLE', true, false, '-3.25', '-1.00', NOW(), NOW(), NOW(), 1);
-- Item 158: Sph -3.25, Cyl -1.50, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-3.25', '-1.50', NOW(), NOW(), NOW(), 1);
-- Item 159: Sph -3.50, Cyl -0.25, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-3.50', '-0.25', NOW(), NOW(), NOW(), 1);
-- Item 160: Sph -3.50, Cyl -0.50, Qty 2 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 2, 0, 'AVAILABLE', true, false, '-3.50', '-0.50', NOW(), NOW(), NOW(), 1);
-- Item 161: Sph -3.50, Cyl -1.00, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-3.50', '-1.00', NOW(), NOW(), NOW(), 1);
-- Item 162: Sph -3.50, Cyl -1.25, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-3.50', '-1.25', NOW(), NOW(), NOW(), 1);
-- Item 163: Sph -3.75, Cyl 0.00, Qty 2 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 2, 0, 'AVAILABLE', true, false, '-3.75', '0.00', NOW(), NOW(), NOW(), 1);
-- Item 164: Sph -3.75, Cyl -0.50, Qty 2 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 2, 0, 'AVAILABLE', true, false, '-3.75', '-0.50', NOW(), NOW(), NOW(), 1);
-- Item 165: Sph -3.75, Cyl -0.75, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-3.75', '-0.75', NOW(), NOW(), NOW(), 1);
-- Item 166: Sph -3.75, Cyl -1.00, Qty 2 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 2, 0, 'AVAILABLE', true, false, '-3.75', '-1.00', NOW(), NOW(), NOW(), 1);
-- Item 167: Sph -3.75, Cyl -1.25, Qty 2 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 2, 0, 'AVAILABLE', true, false, '-3.75', '-1.25', NOW(), NOW(), NOW(), 1);
-- Item 168: Sph -4.00, Cyl 0.00, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-4.00', '0.00', NOW(), NOW(), NOW(), 1);
-- Item 169: Sph -4.00, Cyl -0.50, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-4.00', '-0.50', NOW(), NOW(), NOW(), 1);
-- Item 170: Sph -4.25, Cyl 0.00, Qty 5 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 5, 0, 'AVAILABLE', true, false, '-4.25', '0.00', NOW(), NOW(), NOW(), 1);
-- Item 171: Sph -4.25, Cyl -0.25, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-4.25', '-0.25', NOW(), NOW(), NOW(), 1);
-- Item 172: Sph -4.50, Cyl -1.00, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-4.50', '-1.00', NOW(), NOW(), NOW(), 1);
-- Item 173: Sph -4.75, Cyl 0.00, Qty 2 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 2, 0, 'AVAILABLE', true, false, '-4.75', '0.00', NOW(), NOW(), NOW(), 1);
-- Item 174: Sph -5.00, Cyl 0.00, Qty 2 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 2, 0, 'AVAILABLE', true, false, '-5.00', '0.00', NOW(), NOW(), NOW(), 1);
-- Item 175: Sph -5.00, Cyl -0.75, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-5.00', '-0.75', NOW(), NOW(), NOW(), 1);
-- Item 176: Sph -5.25, Cyl 0.00, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-5.25', '0.00', NOW(), NOW(), NOW(), 1);
-- Item 177: Sph -5.50, Cyl -0.50, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-5.50', '-0.50', NOW(), NOW(), NOW(), 1);
-- Item 178: Sph -5.75, Cyl 0.00, Qty 2 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 2, 0, 'AVAILABLE', true, false, '-5.75', '0.00', NOW(), NOW(), NOW(), 1);
-- Item 179: Sph -6.00, Cyl 0.00, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-6.00', '0.00', NOW(), NOW(), NOW(), 1);
-- Item 180: Sph -6.00, Cyl -1.00, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-6.00', '-1.00', NOW(), NOW(), NOW(), 1);
-- Item 181: Sph -6.00, Cyl -1.25, Qty 1 -> Tray 5
INSERT INTO "InventoryItem" ("lens_id", "category_id", "Type_id", "location_id", "tray_id", "quantity", "costPrice", "status", "rightEye", "leftEye", "rightSpherical", "rightCylindrical", "inwardDate", "createdAt", "updatedAt", "createdBy")
VALUES (2, 1, 2, 1, 11, 1, 0, 'AVAILABLE', true, false, '-6.00', '-1.25', NOW(), NOW(), NOW(), 1);

COMMIT;
