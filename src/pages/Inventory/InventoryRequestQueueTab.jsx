import { useEffect, useState, useCallback, useMemo } from 'react';
import { Search, AlertCircle, ChevronDown, ChevronRight, X } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Refresh } from '@/components/ui/Refresh';
import { FormSelect } from '@/components/ui/form-select';
import { MobileFilterBar, buildFilterSummaryText } from '@/components/ui/mobile-filter-bar';
import { useIsMobile } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';
import { useToast } from '@/hooks/use-toast';
import {
  getInventorySoQueue,
  issueSoToPreQc,
  reservePartialSoStock,
  raisePoFromSo,
  confirmSoReset,
} from '@/services/saleOrder';
import {
  statusColors,
  isFreeLensFulfillmentAllowed,
  FREE_LENS_APPROVAL,
  freeLensApprovalBadgeStyles,
  formatOrderDateTimeCompact,
} from '@/pages/SaleOrder/SaleOrder.constants';
import { queueBadge, RESET_ELIGIBLE } from '@/constants/saleOrderStatus';
import {
  INVENTORY_QUEUE_STATUSES,
  soRequestQueueFilters,
  soRequestQueueGroupingOptions,
  procurementBadgeStyles,
  getSoQueueStockStatus,
  soQueueStockStatusStyles,
  soQueueStockStatusLabels,
  getQueueEyeBadgeInfo,
  getQueueSoftClaimNote,
  loadSavedSoQueueStatuses,
  saveSoQueueStatuses,
  areAllSoQueueStatusesSelected,
  formatSoQueueStatusLabel,
  hasActiveSoQueueDrawerFilters,
  countActiveSoQueueFilters,
} from './InventoryRequestQueue.constants';
import InventoryRequestQueueFilter, { formatDateRangeSummary } from './InventoryRequestQueueFilter';
import QueueStatusMultiSelect from './QueueStatusMultiSelect';
import RaisePoModal from '@/components/sale-order/RaisePoModal';
import StockPickModal from './StockPickModal';
import QueueCardLensSpecs from './QueueCardLensSpecs';
import LinkedPoBadges from './LinkedPoBadges';

function buildOrderSummary(order) {
  return {
    orderNo: order.orderNo,
    customerName: order.customer?.name,
    customerRefNo: order.customerRefNo,
    lensProductName: order.lensProduct?.lens_name,
    categoryName: order.category?.name || order.lensCategory?.name,
    typeName: order.lensType?.name || order.type?.name,
    coatingName: order.coating?.name,
    status: order.status,
    procurementType: order.procurementType || 'RX',
    rightEye: order.rightEye,
    leftEye: order.leftEye,
    shortageRight: order.shortageRight,
    shortageLeft: order.shortageLeft,
    rightSpherical: order.rightSpherical,
    rightCylindrical: order.rightCylindrical,
    rightAxis: order.rightAxis,
    rightAdd: order.rightAdd,
    rightDia: order.rightDia,
    leftSpherical: order.leftSpherical,
    leftCylindrical: order.leftCylindrical,
    leftAxis: order.leftAxis,
    leftAdd: order.leftAdd,
    leftDia: order.leftDia,
  };
}

function ProcurementBadge({ type }) {
  const procurementType = type || 'RX';
  const style =
    procurementBadgeStyles[procurementType] || procurementBadgeStyles.RX;

  return (
    <Badge variant="outline" className={`text-xs border ${style}`}>
      {procurementType}
    </Badge>
  );
}

function hasActiveLinkedPo(order) {
  // In-flight only — prior RECEIVED PO must not block Raise PO re-raise.
  return order?.purchaseOrders?.some(
    (p) =>
      p.status !== 'CANCELLED' &&
      ['DRAFT', 'PO_PARTIAL_RECEIVED'].includes(p.status)
  );
}

function hasSpecValue(value) {
  return value !== null && value !== undefined && value !== '';
}

function DetailRow({ label, value }) {
  if (!hasSpecValue(value)) return null;
  return (
    <div className="text-xs text-muted-foreground">
      <span className="font-semibold text-foreground">{label}:</span> {value}
    </div>
  );
}

function QueueCard({
  order,
  onIssue,
  onReservePartial,
  onAlternate,
  onRaisePo,
  onConfirmReset,
  busy,
}) {
  const badge = queueBadge(order.status);
  const statusClass = statusColors[order.status] || statusColors.DRAFT;
  const needsReset = RESET_ELIGIBLE.includes(order.status);
  const freeLensOk = isFreeLensFulfillmentAllowed(order);
  const stockStatus = getSoQueueStockStatus(order);
  const canIssue =
    ['DRAFT', 'PO_RECEIVED', 'PO_CANCELLED'].includes(order.status) &&
    freeLensOk &&
    stockStatus === 'available';
  const canReservePartial =
    ['DRAFT', 'PO_RECEIVED', 'PO_CANCELLED'].includes(order.status) &&
    freeLensOk &&
    stockStatus === 'partial';
  const reservePartialLabel =
    !order.shortageLeft && order.shortageRight
      ? 'Reserve L Eye'
      : !order.shortageRight && order.shortageLeft
        ? 'Reserve R Eye'
        : 'Reserve Available';
  const canRaisePo =
    ['DRAFT', 'PO_CANCELLED', 'PO_RECEIVED'].includes(order.status) &&
    !hasActiveLinkedPo(order) &&
    !order.isStockAvailable &&
    freeLensOk;
  const canAlternate =
    ['DRAFT', 'PO_RECEIVED', 'PO_CANCELLED'].includes(order.status) &&
    freeLensOk &&
    stockStatus !== 'available';

  return (
    <div className="bg-white dark:bg-slate-900 rounded-xl border p-3 sm:p-4 space-y-3 shadow-sm hover:shadow-md transition duration-200 flex flex-col">
      <div className="flex items-start justify-between gap-2">
        <span className="font-semibold text-foreground min-w-0 break-words">{order.orderNo}</span>
        <Badge className={`${statusClass} text-xs border shrink-0`}>
          {order.status?.replace(/_/g, ' ')}
        </Badge>
      </div>

      {badge && (
        <Badge variant="outline" className="text-xs w-fit">
          {badge}
        </Badge>
      )}

      {order.alternateLensNote && (
        <Badge className="text-xs w-fit bg-violet-100 text-violet-800 hover:bg-violet-100 border-violet-200">
          Alternate issued
        </Badge>
      )}

      {order.freeLens && (
        <Badge
          variant="outline"
          className={`text-xs w-fit border ${
            freeLensApprovalBadgeStyles[order.freeLensApprovalStatus] ||
            freeLensApprovalBadgeStyles.PENDING
          }`}
        >
          Free Lens: {order.freeLensApprovalStatus || FREE_LENS_APPROVAL.PENDING}
          {!freeLensOk ? ' — blocked' : ''}
        </Badge>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 flex-1">
        <div className="space-y-2 min-w-0">
          <h4 className="font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider text-[10px]">
            Details
          </h4>
          <div className="space-y-1">
            <DetailRow label="SO Date" value={order.orderDate ? formatOrderDateTimeCompact(order.orderDate) : null} />
            <DetailRow label="Customer" value={order.customer?.name} />
            <DetailRow label="Ref" value={order.customerRefNo} />
            <LinkedPoBadges purchaseOrders={order.purchaseOrders} />
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <span className="font-semibold text-foreground">Procurement:</span>
              <ProcurementBadge type={order.procurementType} />
            </div>
            <div className="flex items-center gap-1.5 text-xs text-muted-foreground mt-0.5">
              <span className="font-semibold text-foreground">Stock Status:</span>
              <Badge
                className={`${soQueueStockStatusStyles[stockStatus]} text-[10px] py-0 px-1.5 uppercase font-bold border`}
              >
                {soQueueStockStatusLabels[stockStatus]}
              </Badge>
            </div>
            {getQueueSoftClaimNote(order, stockStatus) && (
              <div className="text-[11px] font-medium text-amber-700 mt-0.5">
                {getQueueSoftClaimNote(order, stockStatus)}
              </div>
            )}
            {(order.issueReadiness?.right || order.issueReadiness?.left) && (
              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {[
                  ['right', order.rightEye],
                  ['left', order.leftEye],
                ].map(([side, enabled]) => {
                  if (!enabled) return null;
                  const badgeInfo = getQueueEyeBadgeInfo(side, order);
                  return (
                    <Badge
                      key={side}
                      variant="outline"
                      className={`text-[10px] py-0 px-1.5 ${badgeInfo.className}`}
                    >
                      {badgeInfo.label}
                    </Badge>
                  );
                })}
              </div>
            )}
            <DetailRow label="Product" value={order.lensProduct?.lens_name} />
            <DetailRow label="Category" value={order.category?.name || order.lensCategory?.name} />
            <DetailRow label="Type" value={order.lensType?.name || order.type?.name} />
            <DetailRow label="Coating" value={order.coating?.name} />
          </div>
        </div>

        <div className="space-y-2 min-w-0">
          <h4 className="font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider text-[10px]">
            Lens Specifications
          </h4>
          <div className="space-y-2">
            <QueueCardLensSpecs order={order} />
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 pt-2 border-t">
        {needsReset ? (
          <Button
            size="sm"
            variant="outline"
            className="border-amber-300 text-amber-900 hover:bg-amber-50"
            onClick={() => onConfirmReset(order)}
            disabled={busy}
          >
            Confirm reset → Draft
          </Button>
        ) : (
          <>
            {canIssue && (
              <Button size="sm" onClick={() => onIssue(order)} disabled={busy}>
                Issue &amp; Pre-QC
              </Button>
            )}
            {canReservePartial && (
              <Button
                size="sm"
                variant="outline"
                className="border-emerald-300 text-emerald-800 hover:bg-emerald-50"
                onClick={() => onReservePartial(order)}
                disabled={busy}
              >
                {reservePartialLabel}
              </Button>
            )}
          </>
        )}
        {canAlternate && (
          <Button
            size="sm"
            variant="outline"
            className="border-violet-300 text-violet-700 hover:bg-violet-50"
            onClick={() => onAlternate(order)}
            disabled={busy}
          >
            Alternate
          </Button>
        )}
        {canRaisePo && (
          <Button size="sm" variant="outline" onClick={() => onRaisePo(order)} disabled={busy}>
            Raise PO
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          onClick={() => window.open(`${window.location.origin}/sales/orders/view/${order.id}`, "_blank")}
        >
          View SO
        </Button>
      </div>
    </div>
  );
}

export default function InventoryRequestQueueTab({ refreshKey = 0, godownType = 'STOCK' }) {
  const { toast } = useToast();
  const isMobile = useIsMobile();
  const [orders, setOrders] = useState([]);
  const [softReservedQty, setSoftReservedQty] = useState(0);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [localRefreshKey, setLocalRefreshKey] = useState(0);
  const [pickModalOrder, setPickModalOrder] = useState(null);
  const [isAlternatePick, setIsAlternatePick] = useState(false);
  const [isPartialReservePick, setIsPartialReservePick] = useState(false);
  const [raisePoOrder, setRaisePoOrder] = useState(null);
  const [isRaisePoModalOpen, setIsRaisePoModalOpen] = useState(false);
  const [isRaisingPo, setIsRaisingPo] = useState(false);

  const [filters, setFilters] = useState(soRequestQueueFilters);
  const [tempFilters, setTempFilters] = useState(soRequestQueueFilters);
  const [showFilterDialog, setShowFilterDialog] = useState(false);
  const [groupBy, setGroupBy] = useState(null);
  const [expandedGroups, setExpandedGroups] = useState({});
  const [selectedStatuses, setSelectedStatuses] = useState(() =>
    loadSavedSoQueueStatuses(godownType)
  );

  useEffect(() => {
    setSelectedStatuses(loadSavedSoQueueStatuses(godownType));
  }, [godownType]);

  const handleStatusesChange = useCallback(
    (nextStatuses) => {
      const normalized = saveSoQueueStatuses(godownType, nextStatuses);
      setSelectedStatuses(normalized);
    },
    [godownType]
  );

  const hasNonAllStatus = !areAllSoQueueStatusesSelected(selectedStatuses);
  const hasDrawerFilters = hasActiveSoQueueDrawerFilters(filters);
  const hasActiveFilters = hasDrawerFilters || hasNonAllStatus || Boolean(search.trim()) || Boolean(groupBy);

  const activeFilterCount = useMemo(
    () =>
      countActiveSoQueueFilters({
        search,
        groupBy,
        selectedStatuses,
        filters,
      }),
    [search, groupBy, selectedStatuses, filters]
  );

  const queueFilterSummary = useMemo(
    () =>
      buildFilterSummaryText(
        [
          formatSoQueueStatusLabel(selectedStatuses),
          formatDateRangeSummary(filters.startDate, filters.endDate),
          search.trim() ? `Search: ${search.trim()}` : '',
          groupBy ? `Group: ${groupBy}` : '',
          filters.customerId != null ? `Customer #${filters.customerId}` : '',
          filters.lensProductId != null ? `Product #${filters.lensProductId}` : '',
          filters.orderNo?.trim() ? `SO: ${filters.orderNo.trim()}` : '',
          filters.poNumber?.trim() ? `PO: ${filters.poNumber.trim()}` : '',
          filters.customerRefNo?.trim() ? `Ref: ${filters.customerRefNo.trim()}` : '',
        ],
        'All queue orders'
      ),
    [selectedStatuses, search, groupBy, filters]
  );

  useEffect(() => {
    const handle = window.setTimeout(() => setDebouncedSearch(search.trim()), 400);
    return () => window.clearTimeout(handle);
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = {
        limit: 100,
        search: debouncedSearch || undefined,
        customerId: filters.customerId || undefined,
        lensProductId: filters.lensProductId || undefined,
        customerRefNo: filters.customerRefNo?.trim() || undefined,
        orderNo: filters.orderNo?.trim() || undefined,
        poNumber: filters.poNumber?.trim() || undefined,
        startDate: filters.startDate || undefined,
        endDate: filters.endDate || undefined,
        statuses: selectedStatuses.length === 0 ? '__NONE__' : selectedStatuses.join(','),
        procurementType: godownType || undefined,
      };
      const res = await getInventorySoQueue(params);
      if (res.success) {
        setOrders(res.data || []);
        setSoftReservedQty(Number(res.softReservedQty) || 0);
      }
    } catch (e) {
      toast({ title: 'Error', description: e.message, variant: 'destructive' });
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, filters, selectedStatuses, toast, godownType]);

  useEffect(() => {
    load();
  }, [load, refreshKey, localRefreshKey]);

  const handleRefresh = () => {
    setLocalRefreshKey((k) => k + 1);
    toast({
      title: 'Refreshed',
      description: 'SO Request Queue has been refreshed.',
    });
  };

  const handleFilterSheetOpenChange = (nextOpen) => {
    setTempFilters(filters);
    setShowFilterDialog(nextOpen);
  };

  const handleApplyFilters = () => {
    setFilters(tempFilters);
    setShowFilterDialog(false);
  };

  const handleClearFilters = () => {
    const cleared = { ...soRequestQueueFilters };
    setSearch('');
    setDebouncedSearch('');
    setGroupBy(null);
    setExpandedGroups({});
    setFilters(cleared);
    setTempFilters(cleared);
    handleStatusesChange(INVENTORY_QUEUE_STATUSES);
    setShowFilterDialog(false);
  };

  const handleCancelFilters = () => {
    setTempFilters(filters);
    setShowFilterDialog(false);
  };

  const handleIssueClick = (order) => {
    setIsAlternatePick(false);
    setIsPartialReservePick(false);
    setPickModalOrder(order);
  };

  const handleReservePartialClick = (order) => {
    setIsAlternatePick(false);
    setIsPartialReservePick(true);
    setPickModalOrder(order);
  };

  const handleAlternateClick = (order) => {
    setIsAlternatePick(true);
    setIsPartialReservePick(false);
    setPickModalOrder(order);
  };

  const handleConfirmIssue = async (pick) => {
    if (!pickModalOrder) return;
    const itemIds = Array.isArray(pick) ? pick : pick?.itemIds || [];
    const rightItemId = Array.isArray(pick) ? null : pick?.rightItemId ?? null;
    const leftItemId = Array.isArray(pick) ? null : pick?.leftItemId ?? null;
    const locationTrayId = Array.isArray(pick) ? null : pick?.locationTrayId ?? null;
    if (!isPartialReservePick && !locationTrayId) {
      toast({
        title: 'Tray required',
        description: 'Select a destination Tray before issuing to Pre-QC.',
        variant: 'destructive',
      });
      return;
    }
    setBusy(true);
    try {
      const res = isPartialReservePick
        ? await reservePartialSoStock(pickModalOrder.id, itemIds, isAlternatePick, {
            rightItemId,
            leftItemId,
          })
        : await issueSoToPreQc(
            pickModalOrder.id,
            itemIds,
            isAlternatePick,
            { rightItemId, leftItemId },
            locationTrayId
          );
      if (res.success) {
        toast({
          title: isPartialReservePick
            ? 'Available eye stock reserved'
            : isAlternatePick
              ? 'Alternate lens issued to Pre-QC'
              : 'Issued to Pre-QC',
        });
        setPickModalOrder(null);
        setIsAlternatePick(false);
        setIsPartialReservePick(false);
        load();
      }
    } catch (e) {
      toast({
        title: isPartialReservePick ? 'Reserve failed' : 'Issue failed',
        description: e.message,
        variant: 'destructive',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRaisePoClick = (order) => {
    setRaisePoOrder(order);
    setIsRaisePoModalOpen(true);
  };

  const handleConfirmReset = async (order) => {
    const remark = window.prompt(
      `Confirm reset ${order.orderNo} to Draft before reprocess.\nReset remark (required):`
    );
    if (!remark?.trim()) return;
    setBusy(true);
    try {
      const res = await confirmSoReset(order.id, remark.trim());
      if (res.success) {
        toast({ title: 'Reset to Draft', description: `${order.orderNo} is ready to reprocess.` });
        load();
      }
    } catch (e) {
      toast({ title: 'Reset failed', description: e.message, variant: 'destructive' });
    } finally {
      setBusy(false);
    }
  };

  const closeRaisePoModal = () => {
    setIsRaisePoModalOpen(false);
    setRaisePoOrder(null);
  };

  const handleRaisePoConfirm = async (vendorId, eyes = {}) => {
    if (!raisePoOrder) return;
    setIsRaisingPo(true);
    try {
      const res = await raisePoFromSo(raisePoOrder.id, {
        vendorId,
        source: 'INVENTORY',
        rightEye: eyes.rightEye,
        leftEye: eyes.leftEye,
      });
      if (res.success) {
        toast({
          title: 'Success',
          description: `PO ${res.data?.poNumber} raised successfully`,
        });
        closeRaisePoModal();
        load();
      }
    } catch (e) {
      toast({
        title: 'Failed to raise PO',
        description: e.message || 'Could not raise purchase order',
        variant: 'destructive',
      });
      closeRaisePoModal();
    } finally {
      setIsRaisingPo(false);
    }
  };

  const toggleGroup = (groupKey) => {
    setExpandedGroups((prev) => ({
      ...prev,
      [groupKey]: prev[groupKey] === false ? true : false,
    }));
  };

  const getGroupedOrders = () => {
    if (!groupBy) return null;

    return orders.reduce((groups, order) => {
      let key = 'Unknown';
      if (groupBy === 'customer') {
        key = order.customer
          ? (order.customer.code ? `${order.customer.name} (${order.customer.code})` : order.customer.name)
          : 'Unknown Customer';
      } else if (groupBy === 'product') {
        key = order.lensProduct
          ? (order.lensProduct.product_code
              ? `${order.lensProduct.lens_name} (${order.lensProduct.product_code})`
              : order.lensProduct.lens_name)
          : 'Unknown Product';
      }

      if (!groups[key]) {
        groups[key] = [];
      }
      groups[key].push(order);
      return groups;
    }, {});
  };

  const groupedOrders = getGroupedOrders();

  return (
    <div className={cn('flex flex-col gap-2', !isMobile && 'h-full min-h-0 overflow-hidden')}>
      <MobileFilterBar
        title="Search & Filters"
        summary={queueFilterSummary}
        activeCount={activeFilterCount}
        actions={<Refresh onClick={handleRefresh} />}
      >
        <div className="flex flex-col md:flex-row items-stretch md:items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="absolute left-2.5 top-1/2 transform -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              placeholder="Search by SO #, PO #, Ref #, or Customer..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8 h-8 text-xs"
            />
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-muted-foreground whitespace-nowrap">
              Group by:
            </span>
            <div className="flex-1 md:flex-none md:w-40">
              <FormSelect
                name="groupBy"
                options={soRequestQueueGroupingOptions}
                value={groupBy}
                onChange={(value) => {
                  setGroupBy(value);
                  setExpandedGroups({});
                }}
                placeholder="None"
                isSearchable={false}
                isClearable={false}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
            <QueueStatusMultiSelect
              value={selectedStatuses}
              onChange={handleStatusesChange}
              className="w-full sm:w-auto"
            />

            <InventoryRequestQueueFilter
              open={showFilterDialog}
              onOpenChange={handleFilterSheetOpenChange}
              filters={tempFilters}
              onFilterChange={setTempFilters}
              onApply={handleApplyFilters}
              onCancel={handleCancelFilters}
              hasActiveFilters={hasDrawerFilters}
              triggerClassName="w-full sm:w-auto"
            />
          </div>

          <span className="hidden md:inline-flex">
            <Refresh onClick={handleRefresh} />
          </span>

          {hasActiveFilters && (
            <Button
              variant="ghost"
              size="xs"
              className="h-8 px-2 self-end md:self-auto"
              onClick={handleClearFilters}
            >
              <X className="h-3.5 w-3.5" />
              <span className="ml-1">Clear</span>
            </Button>
          )}
        </div>
      </MobileFilterBar>

      {softReservedQty > 0 && (
        <div className="rounded-lg border border-sky-200 bg-sky-50 dark:bg-sky-950/30 dark:border-sky-800 px-3 py-2 text-xs text-sky-900 dark:text-sky-100 flex-shrink-0">
          Soft-reserved to queue: <span className="font-semibold">{softReservedQty}</span> unit
          {softReservedQty === 1 ? '' : 's'} (FIFO display allocation — hard reserve on Issue &amp; Pre-QC)
        </div>
      )}

      <div className={cn(!isMobile && 'flex-1 min-h-0 overflow-y-auto')}>
        {loading ? (
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3 p-0.5 sm:p-1">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-56 w-full rounded-xl" />
            ))}
          </div>
        ) : orders.length === 0 ? (
          <div className="text-center py-12 text-muted-foreground flex flex-col items-center gap-2">
            <AlertCircle className="h-8 w-8" />
            {selectedStatuses.length === 0 ? (
              <>
                <span>No status selected — select a status or reset to All</span>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => handleStatusesChange(INVENTORY_QUEUE_STATUSES)}
                >
                  Select All Statuses
                </Button>
              </>
            ) : (
              'No orders in queue'
            )}
          </div>
        ) : !groupBy ? (
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3 p-0.5 sm:p-1">
            {orders.map((o) => (
              <QueueCard
                key={o.id}
                order={o}
                onIssue={handleIssueClick}
                onReservePartial={handleReservePartialClick}
                onAlternate={handleAlternateClick}
                onRaisePo={handleRaisePoClick}
                onConfirmReset={handleConfirmReset}
                busy={busy}
              />
            ))}
          </div>
        ) : (
          <div className="space-y-4 p-0.5 sm:p-1">
            {Object.entries(groupedOrders).map(([key, groupOrders]) => (
              <div key={key} className="space-y-2">
                <div
                  onClick={() => toggleGroup(key)}
                  className="bg-slate-50 dark:bg-slate-900 border px-3 sm:px-4 py-2 flex flex-wrap justify-between items-center gap-2 rounded-xl cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800 transition duration-200"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {expandedGroups[key] === false ? (
                      <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-muted-foreground shrink-0" />
                    )}
                    <span className="font-semibold text-sm text-foreground break-words">{key}</span>
                  </div>
                  <Badge variant="secondary" className="text-xs bg-slate-200/60 dark:bg-slate-850 text-muted-foreground shrink-0">
                    {groupOrders.length} {groupOrders.length === 1 ? 'order' : 'orders'}
                  </Badge>
                </div>

                {expandedGroups[key] !== false && (
                  <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3 sm:pl-2 transition-all">
                    {groupOrders.map((o) => (
                      <QueueCard
                        key={o.id}
                        order={o}
                        onIssue={handleIssueClick}
                        onReservePartial={handleReservePartialClick}
                        onAlternate={handleAlternateClick}
                        onRaisePo={handleRaisePoClick}
                        onConfirmReset={handleConfirmReset}
                        busy={busy}
                      />
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <RaisePoModal
        open={isRaisePoModalOpen}
        onOpenChange={(open) => {
          if (!open) closeRaisePoModal();
          else setIsRaisePoModalOpen(true);
        }}
        summary={raisePoOrder ? buildOrderSummary(raisePoOrder) : null}
        onConfirm={handleRaisePoConfirm}
        loading={isRaisingPo}
        mode="inventory"
      />

      {pickModalOrder && (
        <StockPickModal
          saleOrderId={pickModalOrder.id}
          requiredEyes={{ rightEye: pickModalOrder.rightEye, leftEye: pickModalOrder.leftEye }}
          issueReadiness={pickModalOrder.issueReadiness || null}
          isAlternate={isAlternatePick}
          isPartialReserve={isPartialReservePick}
          onConfirm={handleConfirmIssue}
          onCancel={() => {
            setPickModalOrder(null);
            setIsAlternatePick(false);
            setIsPartialReservePick(false);
          }}
        />
      )}
    </div>
  );
}
