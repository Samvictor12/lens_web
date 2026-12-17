import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Warehouse, RotateCcw } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Refresh } from '@/components/ui/Refresh';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Table } from '@/components/ui/table';
import { FormSelect } from '@/components/ui/form-select';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { useIsMobile } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';
import { getInventoryInwardQueue, dispositionQcReturn } from '@/services/inventory';
import { getLocations } from '@/services/location';
import { getTraysByLocation } from '@/services/tray';
import { godownTypeToSlug, inventoryInwardDetailPath } from './inventoryGodown';
import InventoryPaginationFooter from './InventoryPaginationFooter';

const formatDate = (value) => {
  if (!value) return '-';
  return new Date(value).toLocaleDateString('en-IN');
};

export default function InventoryInwardQueueTab({ refreshKey = 0, godownType = 'STOCK' }) {
  const navigate = useNavigate();
  const { toast } = useToast();
  const isMobile = useIsMobile();

  const [queueItems, setQueueItems] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [pageIndex, setPageIndex] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  const [totalCount, setTotalCount] = useState(0);
  const [localRefreshKey, setLocalRefreshKey] = useState(0);

  const [dispositionRow, setDispositionRow] = useState(null);
  const [dispositionAction, setDispositionAction] = useState(null); // REUSE | DISPOSE
  const [dispositionRemark, setDispositionRemark] = useState('');
  const [isSubmittingDisposition, setIsSubmittingDisposition] = useState(false);

  const [locations, setLocations] = useState([]);
  const [trays, setTrays] = useState([]);
  const [locationId, setLocationId] = useState(null);
  const [trayId, setTrayId] = useState(null);
  const [loadingTrays, setLoadingTrays] = useState(false);

  useEffect(() => {
    const loadQueue = async () => {
      try {
        setIsLoading(true);
        const response = await getInventoryInwardQueue({
          page: pageIndex + 1,
          limit: pageSize,
          search: searchQuery,
          godownType,
        });

        if (response.success) {
          setQueueItems(response.data || []);
          setTotalCount(response.pagination?.totalItems || 0);
          return;
        }

        throw new Error(response.message || 'Failed to load inward queue');
      } catch (error) {
        toast({
          title: 'Error',
          description: error.message || 'Failed to load inward queue',
          variant: 'destructive',
        });
        setQueueItems([]);
        setTotalCount(0);
      } finally {
        setIsLoading(false);
      }
    };

    loadQueue();
  }, [pageIndex, pageSize, refreshKey, searchQuery, toast, localRefreshKey, godownType]);

  useEffect(() => {
    if (dispositionAction !== 'REUSE') return;
    let cancelled = false;
    getLocations(1, 200, '', { activeStatus: true, godownType })
      .then((res) => {
        if (cancelled) return;
        if (res.success) {
          setLocations(
            (res.data || []).map((loc) => ({
              value: loc.id,
              label: loc.name,
            }))
          );
        }
      })
      .catch(() => {
        if (!cancelled) setLocations([]);
      });
    return () => {
      cancelled = true;
    };
  }, [dispositionAction, godownType]);

  useEffect(() => {
    if (!locationId || dispositionAction !== 'REUSE') {
      setTrays([]);
      setTrayId(null);
      return;
    }
    let cancelled = false;
    setLoadingTrays(true);
    getTraysByLocation(locationId)
      .then((res) => {
        if (cancelled) return;
        if (res.success) {
          setTrays(
            (res.data || []).map((t) => ({
              value: t.id,
              label: t.name,
            }))
          );
        } else {
          setTrays([]);
        }
      })
      .catch(() => {
        if (!cancelled) setTrays([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingTrays(false);
      });
    return () => {
      cancelled = true;
    };
  }, [locationId, dispositionAction]);

  const openDisposition = (item, action) => {
    setDispositionRow(item);
    setDispositionAction(action);
    setDispositionRemark('');
    setLocationId(item.location?.id || null);
    setTrayId(null);
    setTrays([]);
  };

  const closeDisposition = (force = false) => {
    if (isSubmittingDisposition && !force) return;
    setDispositionRow(null);
    setDispositionAction(null);
    setDispositionRemark('');
    setLocationId(null);
    setTrayId(null);
    setTrays([]);
  };

  const submitDisposition = async () => {
    if (!dispositionRow?.qcReturnId || !dispositionAction) return;
    if (dispositionAction === 'REUSE' && (!locationId || !trayId)) {
      toast({
        title: 'Location and bin required',
        description: 'Select a location and bin before confirming Reuse.',
        variant: 'destructive',
      });
      return;
    }
    try {
      setIsSubmittingDisposition(true);
      const response = await dispositionQcReturn(dispositionRow.qcReturnId, {
        disposition: dispositionAction,
        remark: dispositionRemark.trim() || undefined,
        ...(dispositionAction === 'REUSE'
          ? { locationId, trayId }
          : {}),
      });
      if (!response.success) {
        throw new Error(response.message || 'Failed to process return');
      }
      toast({
        title: dispositionAction === 'REUSE' ? 'Returned to stock' : 'Disposed',
        description:
          dispositionAction === 'REUSE'
            ? 'Lens is AVAILABLE with a REUSED tag at the selected bin.'
            : 'Lens marked damaged and not usable.',
      });
      closeDisposition(true);
      setLocalRefreshKey((prev) => prev + 1);
    } catch (error) {
      toast({
        title: 'Error',
        description: error.message || 'Failed to process return',
        variant: 'destructive',
      });
    } finally {
      setIsSubmittingDisposition(false);
    }
  };

  const renderStatusBadge = (item) =>
    item.queueType === 'QC_RETURN' ? (
      <Badge
        variant="outline"
        className="text-xs bg-amber-50 text-amber-800 border-amber-200 shrink-0"
      >
        Pending disposition
      </Badge>
    ) : (
      <Badge
        variant="outline"
        className="text-xs bg-orange-50 text-orange-700 border-orange-200 shrink-0"
      >
        Pending {item.pendingQty}
      </Badge>
    );

  const renderRowActions = (item) =>
    item.queueType === 'QC_RETURN' ? (
      <div className="flex items-center gap-1.5">
        <Button
          variant="outline"
          size="xs"
          className="h-7 gap-1 text-xs text-emerald-700 border-emerald-300 hover:bg-emerald-50"
          onClick={() => openDisposition(item, 'REUSE')}
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Reuse
        </Button>
        <Button
          variant="outline"
          size="xs"
          className="h-7 gap-1 text-xs text-red-700 border-red-300 hover:bg-red-50"
          onClick={() => openDisposition(item, 'DISPOSE')}
        >
          Dispose
        </Button>
      </div>
    ) : (
      <Button
        variant="outline"
        size="xs"
        className="h-7 gap-1 text-xs text-primary border-primary/30 hover:bg-primary/5"
        onClick={() =>
          navigate(
            inventoryInwardDetailPath(
              godownTypeToSlug(godownType),
              item.purchaseOrderId,
              item.receiptId
            )
          )
        }
      >
        <Warehouse className="h-3.5 w-3.5" />
        Start Inward
      </Button>
    );

  const columns = useMemo(
    () => [
      {
        accessorKey: 'receiptNumber',
        header: 'Receipt / Order',
        cell: (item) => (
          <div>
            <div className="flex items-center gap-1.5">
              <div className="text-xs font-medium text-primary">{item.receiptNumber}</div>
              {item.queueType === 'QC_RETURN' && (
                <Badge
                  variant="outline"
                  className="text-[10px] px-1.5 py-0 h-5 bg-amber-50 text-amber-800 border-amber-200"
                >
                  QC Return
                </Badge>
              )}
              {item.eyeSide && (
                <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-5">
                  {item.eyeSide === 'RIGHT' ? 'R' : 'L'}
                </Badge>
              )}
            </div>
            <div className="text-xs text-muted-foreground">
              {item.queueType === 'QC_RETURN'
                ? item.sourceLabel || 'QC Return'
                : `PO: ${item.poNumber}`}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'vendor',
        header: 'Vendor / Customer',
        cell: (item) => (
          <div>
            <div className="text-xs font-medium">{item.vendor?.name || '-'}</div>
            <div className="text-xs text-muted-foreground">
              {item.queueType === 'QC_RETURN'
                ? item.eyeSummary || item.lensProduct?.lens_name || '-'
                : item.lensProduct?.lens_name || '-'}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'quantities',
        header: 'Received / Inward / Pending',
        cell: (item) =>
          item.queueType === 'QC_RETURN' ? (
            <div className="text-xs text-muted-foreground max-w-[180px] truncate" title={item.rejectRemark || ''}>
              {item.rejectRemark || '—'}
            </div>
          ) : (
            <div className="flex items-center gap-1.5 text-xs">
              <span>{item.totalReceivedQty}</span>
              <span className="text-muted-foreground">/</span>
              <span className="text-green-700">{item.inwardedQty}</span>
              <span className="text-muted-foreground">/</span>
              <span className="font-semibold text-orange-600">{item.pendingQty}</span>
            </div>
          ),
      },
      {
        accessorKey: 'receivedDate',
        header: 'Date',
        cell: (item) => (
          <span className="text-xs">{formatDate(item.receivedDate || item.createdAt)}</span>
        ),
      },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: (item) => renderStatusBadge(item),
      },
      {
        accessorKey: 'actions',
        header: 'Actions',
        cell: (item) => renderRowActions(item),
      },
    ],
    [navigate, godownType]
  );

  const canConfirmReuse =
    dispositionAction !== 'REUSE' || (Boolean(locationId) && Boolean(trayId));

  return (
    <div className={cn('flex flex-col gap-2', !isMobile && 'h-full min-h-0 overflow-hidden')}>
      <Card className="p-2 flex-shrink-0">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              placeholder="Search receipt, PO, SO, vendor, customer, lens, remark..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPageIndex(0);
              }}
              className="pl-9 h-8 text-sm"
            />
          </div>
          <div className="flex justify-end">
            <Refresh
              onClick={() => {
                setLocalRefreshKey((prev) => prev + 1);
                setPageIndex(0);
              }}
            />
          </div>
        </div>
      </Card>

      <div className={cn(!isMobile && 'flex-1 min-h-0')}>
        <div className="md:hidden space-y-2">
          {isLoading ? (
            <Card className="p-6 text-center text-xs text-muted-foreground bg-white">
              Loading inward queue...
            </Card>
          ) : queueItems.length === 0 ? (
            <Card className="p-8 text-center text-xs text-muted-foreground bg-white">
              No pending inward receipts or QC returns found
            </Card>
          ) : (
            queueItems.map((item, idx) => (
              <Card
                key={item.qcReturnId || item.receiptId || `inward-${idx}`}
                className="p-3 space-y-2 bg-white shadow-sm"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold text-primary break-words">
                        {item.receiptNumber}
                      </span>
                      {item.queueType === 'QC_RETURN' && (
                        <Badge
                          variant="outline"
                          className="text-[10px] px-1.5 py-0 h-5 bg-amber-50 text-amber-800 border-amber-200"
                        >
                          QC Return
                        </Badge>
                      )}
                      {item.eyeSide && (
                        <Badge variant="outline" className="text-[10px] px-1.5 py-0 h-5">
                          {item.eyeSide === 'RIGHT' ? 'R' : 'L'}
                        </Badge>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {item.queueType === 'QC_RETURN'
                        ? item.sourceLabel || 'QC Return'
                        : `PO: ${item.poNumber}`}
                    </div>
                  </div>
                  {renderStatusBadge(item)}
                </div>

                <div className="text-xs space-y-0.5">
                  <div className="font-medium text-foreground">{item.vendor?.name || '-'}</div>
                  <div className="text-muted-foreground">
                    {item.queueType === 'QC_RETURN'
                      ? item.eyeSummary || item.lensProduct?.lens_name || '-'
                      : item.lensProduct?.lens_name || '-'}
                  </div>
                </div>

                {item.queueType === 'QC_RETURN' ? (
                  item.rejectRemark ? (
                    <div className="rounded bg-amber-50/60 border border-amber-100 px-2 py-1 text-xs text-muted-foreground">
                      {item.rejectRemark}
                    </div>
                  ) : null
                ) : (
                  <div className="grid grid-cols-3 gap-1.5 pt-1 text-center text-[11px]">
                    <div className="rounded bg-slate-50 px-1.5 py-1">
                      <span className="block text-[10px] text-muted-foreground">Received</span>
                      <span className="font-semibold">{item.totalReceivedQty}</span>
                    </div>
                    <div className="rounded bg-green-50 px-1.5 py-1 text-green-800">
                      <span className="block text-[10px]">Inwarded</span>
                      <span className="font-semibold">{item.inwardedQty}</span>
                    </div>
                    <div className="rounded bg-orange-50 px-1.5 py-1 text-orange-700">
                      <span className="block text-[10px]">Pending</span>
                      <span className="font-semibold">{item.pendingQty}</span>
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 pt-1.5 border-t">
                  <span className="text-[11px] text-muted-foreground">
                    {formatDate(item.receivedDate || item.createdAt)}
                  </span>
                  {renderRowActions(item)}
                </div>
              </Card>
            ))
          )}
          <InventoryPaginationFooter
            pageIndex={pageIndex}
            pageSize={pageSize}
            totalCount={totalCount}
            onPageChange={setPageIndex}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPageIndex(0);
            }}
          />
        </div>

        <div className={cn('hidden md:block', !isMobile && 'h-full min-h-0')}>
          <Table
            data={queueItems}
            columns={columns}
            pageIndex={pageIndex}
            pageSize={pageSize}
            totalCount={totalCount}
            onPageChange={setPageIndex}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPageIndex(0);
            }}
            loading={isLoading}
            pagination={true}
            fillHeight={!isMobile}
            emptyMessage="No pending inward receipts or QC returns found"
          />
        </div>
      </div>

      <Dialog open={Boolean(dispositionRow)} onOpenChange={(open) => !open && closeDisposition()}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {dispositionAction === 'REUSE' ? 'Reuse lens' : 'Dispose lens'}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <div className="rounded-md border bg-muted/40 px-3 py-2 space-y-1">
              <div>
                <span className="text-muted-foreground">Order: </span>
                {dispositionRow?.receiptNumber || '—'}
              </div>
              <div>
                <span className="text-muted-foreground">Source: </span>
                {dispositionRow?.sourceLabel || '—'}
              </div>
              {dispositionRow?.eyeSide ? (
                <div>
                  <span className="text-muted-foreground">Eye: </span>
                  {dispositionRow.eyeSide === 'RIGHT' ? 'Right' : 'Left'}
                </div>
              ) : null}
              {dispositionRow?.rejectRemark ? (
                <div>
                  <span className="text-muted-foreground">QC remark: </span>
                  {dispositionRow.rejectRemark}
                </div>
              ) : null}
            </div>
            <p className="text-muted-foreground text-xs">
              {dispositionAction === 'REUSE'
                ? 'Select location and bin. Lens becomes AVAILABLE with a persistent REUSED tag.'
                : 'Lens will be marked DAMAGED and not usable.'}
            </p>
            {dispositionAction === 'REUSE' && (
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium">
                    Location <span className="text-red-500">*</span>
                  </Label>
                  <FormSelect
                    name="reuseLocationId"
                    options={locations}
                    value={locationId}
                    onChange={(val) => {
                      setLocationId(val);
                      setTrayId(null);
                    }}
                    placeholder="Select location"
                    isSearchable
                  />
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium">
                    Bin <span className="text-red-500">*</span>
                  </Label>
                  <FormSelect
                    name="reuseTrayId"
                    options={trays}
                    value={trayId}
                    onChange={setTrayId}
                    placeholder={
                      !locationId
                        ? 'Select location first'
                        : loadingTrays
                          ? 'Loading bins…'
                          : 'Select bin'
                    }
                    isSearchable
                    disabled={!locationId || loadingTrays}
                  />
                </div>
              </div>
            )}
            <div className="space-y-1.5">
              <label className="text-xs font-medium">Inventory note (optional)</label>
              <Textarea
                value={dispositionRemark}
                onChange={(e) => setDispositionRemark(e.target.value)}
                placeholder="Optional note for this disposition"
                rows={3}
                className="text-sm"
              />
            </div>
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              onClick={closeDisposition}
              disabled={isSubmittingDisposition}
            >
              Cancel
            </Button>
            <Button
              onClick={submitDisposition}
              disabled={isSubmittingDisposition || !canConfirmReuse}
              className={
                dispositionAction === 'DISPOSE'
                  ? 'bg-red-600 hover:bg-red-700 text-white'
                  : undefined
              }
            >
              {isSubmittingDisposition
                ? 'Saving…'
                : dispositionAction === 'REUSE'
                  ? 'Confirm Reuse'
                  : 'Confirm Dispose'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
