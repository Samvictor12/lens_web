import { useCallback, useEffect, useState } from "react";
import { SidebarProvider, useSidebar } from "@/components/ui/sidebar";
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

/** Mobile-only: 3-line control to open the sidebar sheet when it is closed. */
function MobileMenuButton() {
  const { isMobile, openMobile, toggleSidebar } = useSidebar();

  if (!isMobile || openMobile) return null;

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="fixed top-3 left-3 z-40 h-9 w-9 border bg-card shadow-sm"
      onClick={toggleSidebar}
      aria-label="Open menu"
    >
      <Menu className="h-5 w-5" />
    </Button>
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
      <div className="min-h-svh h-svh flex w-full bg-background overflow-hidden">
        <AppSidebar />
        <div className="flex-1 flex flex-col w-full min-w-0 h-full overflow-hidden">
          {/* Header moved into sidebar (logo top + user footer). Kept for reference.
          <AppHeader />
          */}
          <MobileMenuButton />
          <main className="flex-1 min-h-0 overflow-hidden flex flex-col max-md:pt-12">
            <div className="max-w-[1920px] mx-auto w-full flex-1 min-h-0 overflow-y-auto flex flex-col">
              {children}
            </div>
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
};
