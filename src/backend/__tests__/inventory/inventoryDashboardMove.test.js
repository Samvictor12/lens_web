import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import {
  DASHBOARD_GODOWN_OPTIONS,
  inventoryTabPath,
  parseInventoryPath,
  resolveInventoryDashboardGodown,
} from '../../../pages/Inventory/inventoryGodown.js';
import { isSidebarNavItemActive } from '../../../components/layout/sidebarNavActive.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const readRepoFile = (relPath) => readFileSync(path.join(ROOT, relPath), 'utf8');

describe('Inventory godown & route defaults after removing Inventory Dashboard tab', () => {
  it('defaults inventory paths and legacy dashboard/items/reports segments to requestQueue', () => {
    expect(parseInventoryPath('/inventory/stock')).toEqual({
      slug: 'stock',
      godownType: 'STOCK',
      activeTab: 'requestQueue',
    });
    expect(parseInventoryPath('/inventory/rx')).toEqual({
      slug: 'rx',
      godownType: 'RX',
      activeTab: 'requestQueue',
    });
    expect(parseInventoryPath('/inventory/stock/dashboard')).toEqual({
      slug: 'stock',
      godownType: 'STOCK',
      activeTab: 'requestQueue',
    });
    expect(parseInventoryPath('/inventory/rx/dashboard')).toEqual({
      slug: 'rx',
      godownType: 'RX',
      activeTab: 'requestQueue',
    });
    expect(parseInventoryPath('/inventory/stock/reports').activeTab).toBe('requestQueue');
    expect(parseInventoryPath('/inventory/stock/items').activeTab).toBe('requestQueue');
    expect(inventoryTabPath('stock')).toBe('/inventory/stock/request-queue');
    expect(inventoryTabPath('rx', 'dashboard')).toBe('/inventory/rx/request-queue');
  });

  it('keeps non-dashboard inventory tabs intact', () => {
    expect(parseInventoryPath('/inventory/stock/inward').activeTab).toBe('inward');
    expect(parseInventoryPath('/inventory/rx/request-queue').activeTab).toBe('requestQueue');
    expect(parseInventoryPath('/inventory/stock/transactions').activeTab).toBe('transactions');
    expect(parseInventoryPath('/inventory/stock/stock').activeTab).toBe('stock');
    expect(parseInventoryPath('/inventory/rx/audit').activeTab).toBe('audit');
  });

  it('resolves Inventory Dashboard godown strictly to STOCK or RX with STOCK default and no ALL option', () => {
    expect(resolveInventoryDashboardGodown()).toBe('STOCK');
    expect(resolveInventoryDashboardGodown('')).toBe('STOCK');
    expect(resolveInventoryDashboardGodown('stock')).toBe('STOCK');
    expect(resolveInventoryDashboardGodown('all')).toBe('STOCK');
    expect(resolveInventoryDashboardGodown('ALL')).toBe('STOCK');
    expect(resolveInventoryDashboardGodown('rx')).toBe('RX');
    expect(resolveInventoryDashboardGodown('RX')).toBe('RX');
    expect(DASHBOARD_GODOWN_OPTIONS.map((o) => o.value)).toEqual(['STOCK', 'RX']);
  });
});

describe('Inventory Dashboard relocation, permissions, and color pattern wiring', () => {
  it('comments out the Dashboard tab in InventoryMain.jsx', () => {
    const src = readRepoFile('src/pages/Inventory/InventoryMain.jsx');
    expect(src).toMatch(/\/\/\s*dashboard:\s*'Dashboard'/);
    expect(src).toMatch(/\{\/\*\s*<TabsContent value="dashboard"/);
  });

  it('routes /inventory-dashboard with inventory permission and redirects legacy inventory dashboard URLs', () => {
    const appSrc = readRepoFile('src/App.jsx');
    expect(appSrc).toMatch(
      /<Route path="\/inventory-dashboard" element=\{<ProtectedRoute allowedPermission="inventory"><Dashboard \/><\/ProtectedRoute>\} \/>/
    );
    expect(appSrc).toMatch(/to="\/inventory\/stock\/request-queue" replace/);
    expect(appSrc).toMatch(/to="\/inventory\/rx\/request-queue" replace/);

    const sidebarSrc = readRepoFile('src/components/layout/AppSidebar.jsx');
    expect(sidebarSrc).toMatch(/alsoActive:\s*\[[^\]]*"\/inventory-dashboard"/);
    expect(sidebarSrc).toMatch(/url:\s*"\/inventory\/stock\/request-queue"/);

    const homeSrc = readRepoFile('src/constants/homeRoutes.js');
    expect(homeSrc).toMatch(/key:\s*"inventory",\s*path:\s*"\/inventory\/stock\/request-queue"/);
  });

  it('adds Inventory Dashboard as the 3rd Dashboard tab gated by inventory screen permission', () => {
    const switchSrc = readRepoFile('src/pages/dashboardDateRange.jsx');
    expect(switchSrc).toContain('Operation Dashboard');
    expect(switchSrc).toContain('Financial Dashboard');
    expect(switchSrc).toContain('Inventory Dashboard');
    expect(switchSrc).toMatch(/roleCtx\.has\("inventory",\s*"Screen"\)/);
    expect(switchSrc).toMatch(/go\("\/inventory-dashboard"\)/);

    const dashSrc = readRepoFile('src/pages/Dashboard.jsx');
    expect(dashSrc).toMatch(/pathname\.startsWith\("\/inventory-dashboard"\)/);
    expect(dashSrc).toContain('<InventoryDashboardPane headerSwitch={<DashboardPaneSwitch />} />');
    expect(dashSrc).toMatch(/inventory:\s*"\/inventory-dashboard"/);
  });

  it('applies Dashboard theme palette and PNG exports to InventoryDashboard', () => {
    const paneSrc = readRepoFile('src/pages/Inventory/InventoryDashboardPane.jsx');
    expect(paneSrc).toContain('DASHBOARD_CANVAS_CLASS');
    expect(paneSrc).toContain('resolveInventoryDashboardGodown');
    expect(paneSrc).toContain('DASHBOARD_GODOWN_OPTIONS');

    const invDashSrc = readRepoFile('src/pages/Inventory/InventoryDashboard.jsx');
    expect(invDashSrc).toContain('DASHBOARD_CARD');
    expect(invDashSrc).toContain('DashboardIconChip');
    expect(invDashSrc).toContain('DashboardWhiteCard');
    expect(invDashSrc).toContain('ReportDownloadButton');
    expect(invDashSrc).toContain('downloadReportPng');
    // Keeps its own range selectors intact
    expect(invDashSrc).toContain('Last 30 Days');
    expect(invDashSrc).toContain('Last 60d');
  });

  it('does not highlight Inventory sidebar item when visiting /inventory-dashboard', () => {
    const dashboardItem = {
      title: 'Dashboard',
      url: '/dashboard',
      alsoActive: ['/accounts/finance-dashboard', '/inventory-dashboard'],
    };
    const inventoryItem = {
      title: 'Inventory',
      url: '/inventory/stock/request-queue',
      activePrefix: '/inventory',
    };

    expect(isSidebarNavItemActive(dashboardItem, '/inventory-dashboard')).toBe(true);
    expect(isSidebarNavItemActive(inventoryItem, '/inventory-dashboard')).toBe(false);
    expect(isSidebarNavItemActive(inventoryItem, '/inventory/stock/request-queue')).toBe(true);
    expect(isSidebarNavItemActive(inventoryItem, '/inventory/rx/inward')).toBe(true);
    expect(isSidebarNavItemActive(dashboardItem, '/inventory/stock/request-queue')).toBe(false);
  });

  it('keeps Dispatch inactive when visiting /dispatch/window', () => {
    const dispatchItem = {
      title: 'Dispatch',
      url: '/dispatch',
      exact: true,
    };
    const dispatchWindowItem = {
      title: 'Dispatch Window',
      url: '/dispatch/window',
    };

    expect(isSidebarNavItemActive(dispatchItem, '/dispatch')).toBe(true);
    expect(isSidebarNavItemActive(dispatchWindowItem, '/dispatch')).toBe(false);
    expect(isSidebarNavItemActive(dispatchItem, '/dispatch/window')).toBe(false);
    expect(isSidebarNavItemActive(dispatchWindowItem, '/dispatch/window')).toBe(true);
  });
});
