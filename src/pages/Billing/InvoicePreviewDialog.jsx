import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Printer, X } from "lucide-react";
import ShareDocumentMenu from "@/components/ui/ShareDocumentMenu";
import { useCompany } from "@/contexts/CompanyContext";
import {
  buildInvoiceHtml,
  printInvoice,
  whatsappShareInvoiceMessage,
  whatsappShareInvoicePdf,
} from "./Billing.constants";

/**
 * InvoicePreviewDialog
 * Same A4 HTML as print. Scroll happens inside the iframe (viewport-sized),
 * not via a stretched iframe — that pattern traps wheel events and blocks scroll.
 */
export default function InvoicePreviewDialog({ invoice, open, onClose }) {
  const { company } = useCompany();
  const companyForPrint = invoice?.company || company;
  const html = invoice ? buildInvoiceHtml(invoice, companyForPrint) : "";

  return (
    <Dialog open={open} onOpenChange={onClose} size="wide">
      <DialogContent className="!flex h-[92vh] max-h-[92vh] flex-col gap-3 overflow-hidden p-4 sm:p-6">
        <DialogHeader className="shrink-0 pr-8">
          <DialogTitle>
            Tax Invoice Preview{invoice ? ` - ${invoice.invoiceNo}` : ""}
          </DialogTitle>
          <DialogDescription>
            A4 print layout (210 × 297 mm) — same sheet as Print / Save as PDF.
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-hidden rounded-md border border-border bg-slate-300/70">
          <iframe
            key={invoice?.id || invoice?.invoiceNo || "preview"}
            srcDoc={html}
            title="Invoice preview"
            className="block h-full w-full border-0 bg-slate-300/70"
            style={{ minHeight: 0 }}
          />
        </div>

        <DialogFooter className="shrink-0 gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            <X className="h-4 w-4 mr-2" />
            Close
          </Button>
          <ShareDocumentMenu
            pdfLabel="Invoice PDF"
            messageLabel="Invoice Message"
            onSharePdf={() => whatsappShareInvoicePdf(invoice, companyForPrint)}
            onShareMessage={() => whatsappShareInvoiceMessage(invoice)}
            disabled={!invoice}
          />
          <Button
            type="button"
            onClick={() => printInvoice(invoice, companyForPrint)}
            className="gap-2"
          >
            <Printer className="h-4 w-4" />
            Print
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
