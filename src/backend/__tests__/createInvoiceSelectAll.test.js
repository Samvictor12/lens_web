import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "../../..");

describe("CreateInvoiceDialog Select All orders checkbox", () => {
  it("adds header Checkbox left of Order supporting indeterminate state, all listed orders, and auto-clear on filter changes", () => {
    const src = fs.readFileSync(
      path.join(rootDir, "src/pages/Billing/CreateInvoiceDialog.jsx"),
      "utf8"
    );

    expect(src).toContain('import { Checkbox } from "@/components/ui/checkbox"');
    expect(src).toContain("const allListedSelected =");
    expect(src).toContain("deliveredOrders.length > 0 && selectedOrders.length === deliveredOrders.length");
    expect(src).toContain("const someListedSelected =");
    expect(src).toContain("const toggleSelectAll = () =>");
    expect(src).toContain("setSelectedOrderIds(allListedSelected ? [] : deliveredOrders.map((o) => o.id))");
    expect(src).toContain('aria-label="Select all orders"');
    expect(src).toContain('someListedSelected ? "indeterminate" : false');
    // Auto-clear preserved when changing customer or Created Date From/To
    expect(src).toContain("setStartDate(e.target.value);\n                    setSelectedOrderIds([]);");
    expect(src).toContain("setEndDate(e.target.value);\n                    setSelectedOrderIds([]);");
  });
});
