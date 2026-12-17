import { useState } from "react";
import { Share2, FileDown, MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

/**
 * Reusable Share dropdown (Download PDF + WhatsApp Message) for Invoice & Dispatch Challan.
 */
export default function ShareDocumentMenu({
  pdfLabel = "Share PDF",
  messageLabel = "WhatsApp Message",
  onSharePdf,
  onShareMessage,
  size = "sm",
  variant = "outline",
  className = "gap-1.5",
  disabled = false,
  align = "start",
}) {
  const [isDownloading, setIsDownloading] = useState(false);

  const handleSharePdf = async () => {
    if (!onSharePdf || isDownloading) return;
    try {
      setIsDownloading(true);
      await onSharePdf();
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant={variant}
          size={size}
          className={className}
          disabled={disabled || isDownloading}
        >
          {isDownloading ? (
            <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
          ) : (
            <Share2 className="h-3.5 w-3.5" />
          )}
          {isDownloading ? "Downloading..." : "Share"}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align}>
        <DropdownMenuItem onClick={handleSharePdf} disabled={isDownloading}>
          <FileDown className="h-4 w-4 mr-2" />
          {pdfLabel}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onShareMessage?.()} disabled={isDownloading}>
          <MessageSquare className="h-4 w-4 mr-2" />
          {messageLabel}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
