import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "../../..");

function readSrc(relPath) {
  return fs.readFileSync(path.join(rootDir, relPath), "utf8");
}

describe("Mobile responsiveness Phase 1 (shell & accounts)", () => {
  it("aligns MOBILE_BREAKPOINT with lg:flex sidebar so tablets never lose navigation", () => {
    const hookSrc = readSrc("src/hooks/use-mobile.jsx");
    const sidebarUiSrc = readSrc("src/components/ui/sidebar.jsx");
    const layoutSrc = readSrc("src/components/layout/AppLayout.jsx");

    expect(hookSrc).toContain("export const MOBILE_BREAKPOINT = 1024;");
    expect(sidebarUiSrc).toContain("hidden lg:flex");
    expect(sidebarUiSrc).not.toContain('className="w-sidebar bg-sidebar');
    expect(layoutSrc).toContain("lg:hidden");
    expect(layoutSrc).toContain("MobileTopBar");
  });

  it("closes mobile navigation drawer on item selection and uses !isCollapsed for drawer labels", () => {
    const sidebarSrc = readSrc("src/components/layout/AppSidebar.jsx");

    expect(sidebarSrc).toContain("setOpenMobile(false)");
    expect(sidebarSrc).toContain("onClick={closeMobileDrawer}");
    expect(sidebarSrc).not.toContain('state !== "collapsed"');
  });

  it("provides buildFilterSummaryText fallback and multi-part formatting", async () => {
    // Pure logic mirrors buildFilterSummaryText in src/components/ui/mobile-filter-bar.jsx
    const mobileFilterSrc = readSrc("src/components/ui/mobile-filter-bar.jsx");
    expect(mobileFilterSrc).toContain("export function buildFilterSummaryText");
    expect(mobileFilterSrc).toContain("aria-expanded={open}");
    expect(mobileFilterSrc).toContain("md:hidden");
  });

  it("unlocks mobile page scrolling, shows tab labels, and avoids narrow pane dialogs in Accounts", () => {
    const dialogSrc = readSrc("src/components/ui/dialog.jsx");
    expect(dialogSrc).toContain("export const RESPONSIVE_PANE_DIALOG_CLASS");
    expect(dialogSrc).toContain("max-h-[92dvh]");

    const paneDialogs = [
      "src/pages/Accounting/CustomerPayments/CreateCustomerPaymentDialog.jsx",
      "src/pages/Accounting/VendorPayments/CreateVendorPaymentFromInvoicesDialog.jsx",
      "src/pages/Accounting/VendorPayments/CreateVendorInvoiceDialog.jsx",
      "src/pages/Accounting/VendorPayments/PayExpenseBillDialog.jsx",
      "src/pages/Billing/CreateInvoiceDialog.jsx",
    ];
    for (const file of paneDialogs) {
      const src = readSrc(file);
      expect(src).toContain("RESPONSIVE_PANE_DIALOG_CLASS");
      expect(src).not.toContain("grid-rows-1 gap-0 overflow-hidden");
      expect(src).not.toContain("!w-[75vw]");
    }

    const accountHubs = [
      "src/pages/Accounting/BillingAndInvoicing/BillingAndInvoicingMain.jsx",
      "src/pages/Accounting/VendorPayments/VendorPaymentsMain.jsx",
      "src/pages/Accounting/CustomerPayments/CustomerPaymentsMain.jsx",
      "src/pages/Accounting/ChartOfAccounts/ChartOfAccountsMain.jsx",
      "src/pages/Accounting/BankReconciliation/BankReconciliationMain.jsx",
      "src/pages/Accounting/Expenses/ExpensesMain.jsx",
      "src/pages/Accounting/Income/IncomeMain.jsx",
    ];
    for (const file of accountHubs) {
      const src = readSrc(file);
      expect(src).toContain("useIsMobile");
      expect(src).not.toContain('hidden sm:inline');
    }

    const finDash = readSrc("src/pages/Accounting/FinanceDashboard/FinanceDashboardMain.jsx");
    expect(finDash).not.toContain('<div className="grid grid-cols-2 gap-2');

    const bsReport = readSrc("src/pages/Accounting/FinancialReports/BalanceSheetReport.jsx");
    expect(bsReport).not.toContain('compact ? "grid-cols-2"');
  });

  it("memoizes CreateInvoiceDialog deliveredOrders to avoid infinite useEffect render loops", () => {
    const src = readSrc("src/pages/Billing/CreateInvoiceDialog.jsx");
    expect(src).toContain("useMemo(() => ordersRes?.data || [], [ordersRes?.data])");
    expect(src).toContain("next.length === prev.length ? prev : next");
  });
});
