import { useNavigate } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CUSTOMER_360_PATH } from "@/constants/accountingPaths";
import { downloadExcel } from "../FinancialReports/reportExport";
import { ReportDownloadButton } from "../FinancialReports/reportPng";

function fmtMoney(n) {
  const amount = Number.isFinite(Number(n)) ? Number(n) : 0;
  return `₹${amount.toLocaleString("en-IN", { minimumFractionDigits: 2 })}`;
}

export default function CollectionByCustomerTable({ rows, loading, asOf }) {
  const navigate = useNavigate();
  const list = Array.isArray(rows) ? rows : [];
  const totals = list.reduce(
    (acc, r) => ({
      target: acc.target + (Number(r.target) || 0),
      actual: acc.actual + (Number(r.actual) || 0),
      balance: acc.balance + (Number(r.balance) || 0),
    }),
    { target: 0, actual: 0, balance: 0 }
  );

  return (
    <Card className="shadow-none h-full rounded-2xl border-slate-200/80 bg-white">
      <CardHeader className="pb-1 pt-3 px-3 sm:px-4">
        <CardTitle className="text-sm font-bold text-slate-900 flex w-full flex-wrap items-center justify-between gap-2">
          <span>Collection — Target vs Actual</span>
          <ReportDownloadButton
            label="Download Excel"
            onClick={() =>
              downloadExcel({
                filename: asOf ? `collection-by-customer-${asOf}` : "collection-by-customer",
                sheetName: "Collection",
                headers: ["Customer", "Credit days", "Target", "Actual", "Balance to collect"],
                rows: list.map((r) => [
                  r.customerName,
                  r.creditDays == null ? "" : r.creditDays,
                  Number(r.target) || 0,
                  Number(r.actual) || 0,
                  Number(r.balance) || 0,
                ]),
              })
            }
          />
        </CardTitle>
      </CardHeader>
      <CardContent className="px-3 sm:px-4 pb-4">
        {loading ? (
          <div className="h-56 flex items-center justify-center text-sm text-muted-foreground">Loading…</div>
        ) : (
          <div className="max-h-72 overflow-auto">
            <table className="w-full min-w-[28rem] text-xs sm:text-sm border-separate border-spacing-0">
              <thead className="sticky top-0 z-10">
                <tr className="bg-muted text-xs">
                  <th className="p-2 text-left bg-muted">Customer</th>
                  <th className="p-2 text-right bg-muted">Credit days</th>
                  <th className="p-2 text-right bg-muted">Target</th>
                  <th className="p-2 text-right bg-muted">Actual</th>
                  <th className="p-2 text-right bg-muted">Balance to collect</th>
                </tr>
              </thead>
              <tbody>
                {list.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="p-4 text-center text-muted-foreground text-xs">
                      No collection target or receipts in this range
                    </td>
                  </tr>
                ) : (
                  list.map((r) => (
                    <tr key={r.customerId} className="border-b">
                      <td className="p-2">
                        <button
                          type="button"
                          className="text-primary hover:underline text-left"
                          onClick={() => navigate(`${CUSTOMER_360_PATH}?customerId=${r.customerId}`)}
                        >
                          {r.customerName}
                        </button>
                      </td>
                      <td className="p-2 text-right">{r.creditDays == null ? "" : r.creditDays}</td>
                      <td className="p-2 text-right">{fmtMoney(r.target)}</td>
                      <td className="p-2 text-right">{fmtMoney(r.actual)}</td>
                      <td className="p-2 text-right font-medium">{fmtMoney(r.balance)}</td>
                    </tr>
                  ))
                )}
              </tbody>
              {list.length > 0 && (
                <tfoot className="sticky bottom-0 z-10">
                  <tr className="bg-muted font-semibold text-sm">
                    <td className="p-2 bg-muted">Total</td>
                    <td className="p-2 bg-muted" />
                    <td className="p-2 text-right bg-muted">{fmtMoney(totals.target)}</td>
                    <td className="p-2 text-right bg-muted">{fmtMoney(totals.actual)}</td>
                    <td className="p-2 text-right bg-muted">{fmtMoney(totals.balance)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
