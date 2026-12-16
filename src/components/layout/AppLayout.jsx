import { useCallback, useEffect, useState } from "react";
import { SidebarProvider, useSidebar } from "@/components/ui/sidebar";
import { useCompany } from "@/contexts/CompanyContext";
import { AppSidebar } from "./AppSidebar";
// import { AppHeader } from "./AppHeader";
import { Menu } from "lucide-react";
import { Button } from "@/components/ui/button";

const SIDEBAR_COLLAPSED_STORAGE_KEY = "sidebarCollapsed";

function getStoredSidebarCollapsed() {
  try {
    return localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function persistSidebarCollapsed(collapsed) {
  try {
    localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, String(collapsed));
  } catch {
    // Ignore storage errors (e.g. restricted browser storage)
  }
}

/** Mobile/tablet top bar: always exposes the menu trigger below the `lg` sidebar breakpoint. */
function MobileTopBar() {
  const { isMobile, toggleSidebar } = useSidebar();
  const { company } = useCompany();

  if (!isMobile) return null;

  const appName = company?.companyName || "Lens Management";

  return (
    <header className="flex lg:hidden h-12 shrink-0 items-center justify-between gap-2 border-b bg-card px-3">
      <div className="flex items-center gap-2 min-w-0">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-9 w-9 shrink-0 border"
          onClick={toggleSidebar}
          aria-label="Open menu"
        >
          <Menu className="h-5 w-5" />
        </Button>
        {company?.logo && (
          <img
            src={company.logo}
            alt="Company logo"
            className="h-7 w-7 shrink-0 rounded object-contain"
          />
        )}
        <span className="truncate text-sm font-semibold text-foreground">
          {appName}
        </span>
      </div>
    </header>
  );
}

export const AppLayout = ({ children }) => {
  const [isCollapsed, setIsCollapsed] = useState(getStoredSidebarCollapsed);

  useEffect(() => {
    try {
      const stored = localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY);
      if (stored !== "true" && stored !== "false") {
        persistSidebarCollapsed(false);
      }
    } catch {
      // Ignore storage errors
    }

    // Keep sidebar open/collapsed state synchronized across all open tabs.
    const handleStorage = (event) => {
      if (event.key !== null && event.key !== SIDEBAR_COLLAPSED_STORAGE_KEY) {
        return;
      }
      setIsCollapsed(event.newValue === "true");
    };

    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, []);

  const handleSidebarOpenChange = useCallback((nextOpen) => {
    const nextCollapsed = !nextOpen;
    setIsCollapsed(nextCollapsed);
    persistSidebarCollapsed(nextCollapsed);
  }, []);

  return (
    <SidebarProvider open={!isCollapsed} onOpenChange={handleSidebarOpenChange}>
      <div className="min-h-dvh h-dvh flex w-full bg-background overflow-hidden">
        <AppSidebar />
        <div className="flex-1 flex flex-col w-full min-w-0 h-full overflow-hidden">
          {/* Header moved into sidebar (logo top + user footer). Kept for reference.
          <AppHeader />
          */}
          <MobileTopBar />
          <main className="flex-1 min-h-0 overflow-hidden flex flex-col">
            <div className="max-w-[1920px] mx-auto w-full flex-1 min-h-0 overflow-y-auto overflow-x-hidden flex flex-col">
              {children}
            </div>
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
};
