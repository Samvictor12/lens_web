import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { getBalanceSheet } from "@/services/financialReport";
import { fmt, todayInputDate } from "./reportUtils";
import { ReportExportButtons, downloadExcel } from "./reportExport";
import { ReportDownloadButton, downloadReportPng } from "./reportPng";

function flattenSection(section, depth = 0, lines = []) {
  const indent = "  ".repeat(depth);
  lines.push({
    name: `${indent}${section.groupName || section.group?.groupName || ""}`,
    amount: section.totalBalance,
    depth,
    kind: "group",
  });
  for (const l of section.ledgers || []) {
    lines.push({
      name: `${indent}  ${l.ledgerName}`,
      amount: l.balance ?? l.currentBalance,
      depth: depth + 1,
      kind: "ledger",
    });
  }
  for (const child of section.childGroups || []) {
    flattenSection(
      {
        groupName: child.group?.groupName,
        totalBalance: child.totalBalance,
        ledgers: child.ledgers,
        childGroups: child.childGroups,
      },
      depth + 1,
      lines
    );
  }
  return lines;
}

function groupKey(node, depth) {
  const name = node.groupName || node.group?.groupName || "group";
  const code = node.groupCode || node.group?.groupCode || node.group?.id || name;
  return `${code}:${depth}:${name}`;
}

function startsClosed(node) {
  const name = String(node.groupName || node.group?.groupName || "").toLowerCase();
  return name.includes("sundry debtor") || name.includes("sundry creditor");
}

function collectGroupState(node, depth = 0, state = {}) {
  if (!node) return state;
  state[groupKey(node, depth)] = !startsClosed(node);
  for (const child of node.childGroups || []) collectGroupState(child, depth + 1, state);
  return state;
}

function NestedGroup({ node, compact, depth = 0, expanded, onToggle }) {
  const name = node.groupName || node.group?.groupName;
  const ledgers = node.ledgers || [];
  const children = node.childGroups || [];
  const key = groupKey(node, depth);
  const open = !compact || Boolean(expanded[key]);
  const pad = { paddingLeft: `${depth * 12}px` };

  return (
    <div className="space-y-0.5">
      {name && (
        <div
          className={`flex justify-between font-semibold ${compact ? "cursor-pointer text-xs" : "text-sm"}`}
          style={pad}
          onClick={compact ? () => onToggle(key) : undefined}
          role={compact ? "button" : undefined}
          aria-expanded={compact ? open : undefined}
        >
          <span className="inline-flex items-center gap-1">
            {compact ? open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" /> : null}
            {name}
          </span>
          <span>{fmt(node.totalBalance)}</span>
        </div>
      )}
      {open &&
        ledgers.map((l) => (
          <div
            key={l.id || l.ledgerCode}
            className={`flex justify-between text-muted-foreground ${compact ? "text-xs" : "text-sm"}`}
            style={{ paddingLeft: `${(depth + 1) * 12}px` }}
          >
            <span>
              <span className="font-mono text-[10px] mr-1">{l.ledgerCode}</span>
              {l.ledgerName}
            </span>
            <span>{fmt(l.balance ?? l.currentBalance)}</span>
          </div>
        ))}
      {open &&
        children.map((child) => (
          <NestedGroup
            key={child.group?.groupCode || child.group?.id}
            node={child}
            compact={compact}
            depth={depth + 1}
            expanded={expanded}
            onToggle={onToggle}
          />
        ))}
    </div>
  );
}

export default function BalanceSheetReport({ defaultAsOf, defaultFrom, defaultTo, compact = false }) {
  const { toast } = useToast();
  const [asOf, setAsOf] = useState(defaultAsOf || todayInputDate());
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState({});
  const bodyRef = useRef(null);

  const load = async (asOfDate = asOf, fromDate = defaultFrom) => {
    setLoading(true);
    try {
      const res = await getBalanceSheet({
        asOf: asOfDate || undefined,
        from: fromDate || undefined,
        to: asOfDate || undefined,
      });
      setData(res.data);
    } catch {
      toast({ variant: "destructive", title: "Failed to load balance sheet" });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (compact) return;
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!compact) return;
    const next = defaultTo || defaultAsOf || todayInputDate();
    setAsOf(next);
    load(next, defaultFrom);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compact, defaultAsOf, defaultFrom, defaultTo]);

  useEffect(() => {
    if (!compact || !data) return;
    const assetsSection = data.sections?.find((s) => s.groupCode === "GRP-ASSETS");
    const liabilitiesSection = data.sections?.find((s) => s.groupCode === "GRP-LIABILITIES");
    const state = {};
    collectGroupState(assetsSection, 0, state);
    collectGroupState(liabilitiesSection, 0, state);
    setExpanded(state);
  }, [compact, data]);

  const assets = data?.sections?.find((s) => s.groupCode === "GRP-ASSETS");
  const liabilities = data?.sections?.find((s) => s.groupCode === "GRP-LIABILITIES");
  const toggle = (key) => setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));

  const handleExcel = () => {
    if (!data) return;
    const rows = [];
    const max = Math.max(flattenSection(assets || {}).length, flattenSection(liabilities || {}).length);
    const aLines = flattenSection(assets || {});
    const lLines = flattenSection(liabilities || {});
    for (let i = 0; i < max; i++) {
      rows.push([
        aLines[i]?.name || "",
        aLines[i] != null ? aLines[i].amount : "",
        lLines[i]?.name || "",
        lLines[i] != null ? lLines[i].amount : "",
      ]);
    }
    rows.push(["Total Assets", data.totalAssets, "Liabilities + Capital", data.totalLiabilitiesAndCapital]);
    downloadExcel({
      filename: `balance-sheet_${asOf}`,
      sheetName: "Balance Sheet",
      headers: ["Assets", "Amount", "Liabilities", "Amount"],
      rows,
    });
  };

  const balanceChip = data ? (
    <Badge variant={data.isBalanced ? "default" : "destructive"}>
      {data.isBalanced ? "Balanced" : "Out of balance"}
    </Badge>
  ) : null;

  return (
    <div className={compact ? "group relative overflow-visible space-y-4" : "space-y-4"}>
      {compact && (
        <ReportDownloadButton
          floating
          label="Download balance sheet"
          onClick={() => {
            downloadReportPng(bodyRef.current, { filename: "balance-sheet", asOf });
            handleExcel();
          }}
        />
      )}
      {!compact && (
        <div className="flex flex-wrap gap-2 items-end">
          <div className="space-y-1">
            <Label className="text-xs">As Of</Label>
            <Input type="date" className="h-8 w-36 text-sm" value={asOf} onChange={(e) => setAsOf(e.target.value)} />
          </div>
          <Button size="sm" onClick={() => load()} disabled={loading}>
            {loading ? "Loading..." : "Generate"}
          </Button>
          {balanceChip}
          <ReportExportButtons disabled={!data} onExcel={handleExcel} />
        </div>
      )}
      <div ref={bodyRef} className="space-y-3">
        {compact && balanceChip}
        {data && (
          <div className="space-y-3">
            <div className="grid gap-4 sm:gap-6 grid-cols-1 md:grid-cols-2">
              <div className="space-y-2 rounded-md border p-3">
                <h3 className={`font-semibold uppercase ${compact ? "text-xs" : "text-sm"}`}>Assets</h3>
                {assets ? (
                  <NestedGroup node={assets} compact={compact} expanded={expanded} onToggle={toggle} />
                ) : (
                  <p className="text-xs text-muted-foreground">No asset groups</p>
                )}
                {!compact && (
                  <div className="flex justify-between border-t pt-2 font-bold">
                    <span>Total Assets</span>
                    <span>{fmt(data.totalAssets)}</span>
                  </div>
                )}
              </div>
              <div className="space-y-2 rounded-md border p-3">
                <h3 className={`font-semibold uppercase ${compact ? "text-xs" : "text-sm"}`}>Liabilities</h3>
                {liabilities ? (
                  <NestedGroup node={liabilities} compact={compact} expanded={expanded} onToggle={toggle} />
                ) : (
                  <p className="text-xs text-muted-foreground">No liability groups</p>
                )}
                {!compact && (
                  <div className="flex justify-between border-t pt-2 font-bold">
                    <span>Liabilities + Capital</span>
                    <span>{fmt(data.totalLiabilitiesAndCapital)}</span>
                  </div>
                )}
              </div>
            </div>
            {compact && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-6">
                <div className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold text-slate-900">
                  <span>Total Assets</span>
                  <span>{fmt(data.totalAssets)}</span>
                </div>
                <div className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm font-bold text-slate-900">
                  <span>Liabilities + Capital</span>
                  <span>{fmt(data.totalLiabilitiesAndCapital)}</span>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
