/** Match an exact path or nested sub-path on a "/" segment boundary. */
export function matchesPathPrefix(pathname, prefix) {
  if (!pathname || !prefix) return false;
  const cleanPrefix = prefix.endsWith("/") && prefix.length > 1 ? prefix.slice(0, -1) : prefix;
  return pathname === cleanPrefix || pathname.startsWith(`${cleanPrefix}/`);
}

export function isSubmenuActive(subItems, pathname) {
  return Boolean(subItems?.some((item) => matchesPathPrefix(pathname, item.url)));
}

export function isSidebarNavItemActive(item, pathname) {
  if (item.alsoActive?.some((path) => matchesPathPrefix(pathname, path))) {
    return true;
  }
  // Enforce "/" segment boundary so activePrefix "/inventory" does not highlight on "/inventory-dashboard".
  if (item.activePrefix) {
    return matchesPathPrefix(pathname, item.activePrefix);
  }
  if (item.subItems) {
    return isSubmenuActive(item.subItems, pathname);
  }
  if (!item.url) return false;
  // Exact match (ignoring trailing slash) keeps parent routes like "/dispatch" inactive on "/dispatch/window".
  if (item.exact) {
    const cleanPath = pathname.endsWith("/") && pathname.length > 1 ? pathname.slice(0, -1) : pathname;
    return cleanPath === item.url;
  }
  return matchesPathPrefix(pathname, item.url);
}
