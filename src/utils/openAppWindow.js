/**
 * Check if the current device is a mobile or tablet device.
 * Detects Android tablets, iPads, mobile phones, or touch devices without desktop multi-windowing.
 */
export function isMobileOrTablet() {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  const isMobileUa = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
  const isIPad = navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
  const isSmallTouchScreen =
    (navigator.maxTouchPoints > 0 || "ontouchstart" in window) &&
    window.innerWidth <= 1180;
  return isMobileUa || isIPad || isSmallTouchScreen;
}

/**
 * Check if the app is currently running in installed PWA (standalone) mode.
 */
export function isStandaloneApp() {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: minimal-ui)").matches ||
    Boolean(window.navigator.standalone)
  );
}

/**
 * Open an in-app route in a new browser / PWA window (desktop).
 *
 * Uses an absolute same-origin URL so the new tab loads the SPA correctly.
 * In installed app (standalone) mode, Chromium/Edge often reclaim the existing
 * window for same-origin opens — window features + navigate-new in the
 * web manifest force a separate app window instead of "pushing" Edge.
 *
 * Keeps window.opener so popup pages can close/return to the list.
 *
 * @param {string} path - Absolute path within this app (e.g. "/sales/orders/add")
 * @returns {Window | null}
 */
export function openAppWindow(path) {
  const url = new URL(path, window.location.origin).href;
  const isStandalone = isStandaloneApp();

  if (isStandalone) {
    const width = Math.min(1280, Math.max(960, window.screen.availWidth - 80));
    const height = Math.min(900, Math.max(700, window.screen.availHeight - 80));
    const left = Math.max(0, Math.round((window.screen.availWidth - width) / 2));
    const top = Math.max(0, Math.round((window.screen.availHeight - height) / 2));
    return window.open(
      url,
      "_blank",
      `popup=yes,width=${width},height=${height},left=${left},top=${top}`
    );
  }

  return window.open(url, "_blank");
}

/**
 * Smart navigation helper for in-app routes:
 * - On tablet / mobile devices (or tablet installed PWA): navigates in the SAME window via React Router
 *   so the current tab is NOT closed or replaced by the OS.
 * - On desktop: opens a new tab/window as expected.
 *
 * @param {string} path - In-app route path
 * @param {Function} [navigate] - React Router navigate function
 */
export function openAppOrNavigate(path, navigate = null) {
  if (isMobileOrTablet()) {
    if (typeof navigate === "function") {
      navigate(path);
    } else {
      window.location.assign(path);
    }
    return null;
  }

  return openAppWindow(path);
}

/**
 * Click handler for <a href={path}> links that preserves modifier-key / middle-click
 * behavior while opening via openAppOrNavigate on normal left-click (keeping window.opener).
 *
 * @param {MouseEvent} event - React click event
 * @param {string} path - In-app route path
 * @param {Function} [navigate] - React Router navigate function
 */
export function handleAppLinkClick(event, path, navigate = null) {
  if (
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey ||
    event.button !== 0
  ) {
    return;
  }
  event.preventDefault();
  openAppOrNavigate(path, navigate);
}

/**
 * Close the current child tab/window when opened from an active parent window;
 * otherwise fall back to navigating in the current tab.
 *
 * @param {Function} [navigate] - React Router navigate function
 * @param {string} fallbackPath - Fallback route when tab has no live opener
 * @param {object} [navigateOptions] - Optional options passed to navigate()
 */
export function closeAppOrNavigate(navigate, fallbackPath, navigateOptions) {
  if (typeof window !== "undefined" && window.opener && !window.opener.closed) {
    window.close();
    return;
  }
  if (typeof navigate === "function") {
    navigate(fallbackPath, navigateOptions);
  } else if (typeof window !== "undefined") {
    window.location.assign(fallbackPath);
  }
}

