import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
    ChevronRight,
    ChevronDown,
    Percent,
    Package,
    Layers,
    Search,
    Save,
    RotateCcw,
    AlertCircle,
    User,
    ChevronsDownUp,
    ChevronsUpDown,
    ArrowLeft,
} from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { apiClient } from '@/services/apiClient';
import { FormSelect } from '@/components/ui/form-select';
import {
    adjustmentSymbol,
    customerCoatingPrice,
    getStandardListPrice,
    isAdjustmentValueValid,
    priceMappingAdjustmentTypeOptions,
} from '@/lib/priceMappingDiscount';

function isRealDiscountPrice(value) {
    const price = Number(value);
    return Number.isFinite(price) && price > 0;
}

/** Coating display value from a resolved mapping. Null when there is nothing to show. */
function mappingDisplayAdjustment(mapping) {
    if (!mapping) return null;
    const adjustmentType = mapping.adjustmentType || 'PERCENTAGE';
    const typedValue = Number(mapping.adjustmentValue);
    const rateValue = Number(mapping.discountRate);
    // A saved percent can sit in discountRate while adjustmentValue is still 0.
    const rawValue = adjustmentType === 'PERCENTAGE' && !(typedValue > 0) && rateValue > 0
        ? rateValue
        : (Number.isFinite(typedValue) ? typedValue : 0);

    if (adjustmentType === 'AMOUNT') {
        const shown = rawValue > 0 ? rawValue : Number(mapping.discountPrice);
        if (!isRealDiscountPrice(shown)) return null;
        return { adjustmentType: 'AMOUNT', adjustmentValue: shown };
    }

    if (rawValue > 0) {
        return { adjustmentType: 'PERCENTAGE', adjustmentValue: rawValue };
    }

    return null;
}

/**
 * Product-group or variant editor.
 * Every mapped coating sharing one adjustment fills that adjustment.
 * One adjustment shared by more than one coating, plus other coatings at their own
 * prices, still fills the shared value. The coating rows keep their own prices.
 * No single shared adjustment leaves the editor blank.
 */
function sharedRowAdjustment(priceRows) {
    const groups = new Map();
    for (const row of priceRows || []) {
        const adjustment = mappingDisplayAdjustment(row.priceMappings?.[0]);
        if (!adjustment) continue;
        const key = `${adjustment.adjustmentType}:${Number(adjustment.adjustmentValue)}`;
        const existing = groups.get(key);
        if (existing) {
            existing.count += 1;
        } else {
            groups.set(key, {
                adjustmentType: adjustment.adjustmentType,
                adjustmentValue: adjustment.adjustmentValue,
                count: 1,
            });
        }
    }

    if (groups.size === 0) return null;
    if (groups.size === 1) {
        const only = groups.values().next().value;
        return { adjustmentType: only.adjustmentType, adjustmentValue: only.adjustmentValue };
    }

    const repeated = [...groups.values()].filter((group) => group.count > 1);
    if (repeated.length !== 1) return null;
    return {
        adjustmentType: repeated[0].adjustmentType,
        adjustmentValue: repeated[0].adjustmentValue,
    };
}

function deriveGroupAdjustments(brands) {
    const brandAdjustments = {};
    const productAdjustments = {};

    (brands || []).forEach((brand) => {
        const brandRows = [];
        (brand.lensProductMasters || []).forEach((product) => {
            const rows = product.lensPriceMasters || [];
            brandRows.push(...rows);
            const productShared = sharedRowAdjustment(rows);
            if (productShared) productAdjustments[product.id] = productShared;
        });
        const brandShared = sharedRowAdjustment(brandRows);
        if (brandShared) brandAdjustments[brand.id] = brandShared;
    });

    return { brandAdjustments, productAdjustments };
}

export default function DiscountManagement() {
    const { customerId: urlCustomerId } = useParams();
    const navigate = useNavigate();
    const { toast } = useToast();
    const [loading, setLoading] = useState(false);
    const [saving, setSaving] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');

    // Check if in embedded mode (customer ID from URL)
    const isEmbeddedMode = !!urlCustomerId;

    // Customer selection
    const [customers, setCustomers] = useState([]);
    const [selectedCustomer, setSelectedCustomer] = useState(null);
    const [customerHasPriceMapping, setCustomerHasPriceMapping] = useState(false);

    // Hierarchical data structure
    const [brandsData, setBrandsData] = useState([]);

    // Expansion states
    const [expandedBrands, setExpandedBrands] = useState(new Set());
    const [expandedProducts, setExpandedProducts] = useState(new Set());
    const [isAllExpanded, setIsAllExpanded] = useState(false);

    // Discount changes tracking
    const [discountChanges, setDiscountChanges] = useState({});
    const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

    // Store brand and product level discount values for display only
    const [brandAdjustments, setBrandAdjustments] = useState({});
    const [productAdjustments, setProductAdjustments] = useState({});

    // Fetch customers on mount (only in standalone mode)
    useEffect(() => {
        if (!isEmbeddedMode) {
            fetchCustomers();
        }
    }, [isEmbeddedMode]);

    // Load customer from URL in embedded mode
    useEffect(() => {
        if (isEmbeddedMode && urlCustomerId) {
            // Fetch the specific customer details
            const loadCustomerFromUrl = async () => {
                try {
                    const response = await apiClient('get', `/customer-master/${urlCustomerId}`);
                    if (response.success) {
                        setSelectedCustomer(response.data);
                    }
                } catch (error) {
                    console.error('Error fetching customer:', error);
                    toast({
                        title: 'Error',
                        description: 'Failed to load customer details',
                        variant: 'destructive',
                    });
                }
            };
            loadCustomerFromUrl();
        }
    }, [isEmbeddedMode, urlCustomerId, toast]);

    // Fetch hierarchical data when customer is selected
    useEffect(() => {
        if (selectedCustomer) {
            fetchDiscountData();
        }
    }, [selectedCustomer]);

    const fetchCustomers = async () => {
        try {
            const response = await apiClient('get', '/customer-master/dropdown');
            if (response.success) {
                setCustomers(response.data || []);
            }
        } catch (error) {
            console.error('Error fetching customers:', error);
            toast({
                title: 'Error',
                description: 'Failed to load customers',
                variant: 'destructive',
            });
        }
    };

    const fetchDiscountData = async () => {
        if (!selectedCustomer) return;

        setLoading(true);
        try {
            const response = await apiClient('get', `/V1/lens-products/discount-hierarchy/${selectedCustomer.id}`);
            if (response.success) {
                console.log("Discount data fetched:", response.data);

                const brands = response.data.brands || [];
                setBrandsData(brands);
                setCustomerHasPriceMapping(response.data.hasPriceMapping || false);

                // Refill group editors from stored rows. Coating prices stay on the
                // mapping until the user edits, so this load is not an unsaved change.
                const derived = deriveGroupAdjustments(brands);
                setBrandAdjustments(derived.brandAdjustments);
                setProductAdjustments(derived.productAdjustments);
                setDiscountChanges({});
                setHasUnsavedChanges(false);
            }
        } catch (error) {
            console.error('Error fetching discount data:', error);
            toast({
                title: 'Error',
                description: 'Failed to load discount data',
                variant: 'destructive',
            });
        } finally {
            setLoading(false);
        }
    };

    // Toggle expansion
    const toggleBrand = (brandId) => {
        const newExpanded = new Set(expandedBrands);
        if (newExpanded.has(brandId)) {
            newExpanded.delete(brandId);
        } else {
            newExpanded.add(brandId);
        }
        setExpandedBrands(newExpanded);
    };

    const toggleProduct = (productId) => {
        const newExpanded = new Set(expandedProducts);
        if (newExpanded.has(productId)) {
            newExpanded.delete(productId);
        } else {
            newExpanded.add(productId);
        }
        setExpandedProducts(newExpanded);
    };

    // Toggle Expand/Collapse all functionality
    const toggleExpandCollapseAll = () => {
        if (isAllExpanded) {
            // Collapse all
            setExpandedBrands(new Set());
            setExpandedProducts(new Set());
            setIsAllExpanded(false);

            toast({
                title: 'Collapsed All',
                description: 'All brands and products are now collapsed',
            });
        } else {
            // Expand all
            const allBrandIds = new Set(brandsData.map(b => b.id));
            const allProductIds = new Set();

            brandsData.forEach(brand => {
                brand.lensProductMasters?.forEach(product => {
                    allProductIds.add(product.id);
                });
            });

            setExpandedBrands(allBrandIds);
            setExpandedProducts(allProductIds);
            setIsAllExpanded(true);

            toast({
                title: 'Expanded All',
                description: 'All brands and products are now expanded',
            });
        }
    };

    // Handle discount changes - Optimized to directly update coating prices
    const buildCoatingChange = (brandId, productId, priceData, adjustmentType, adjustmentValue) => ({
        type: 'coating',
        brandId,
        productId,
        coatingId: priceData.coating.id,
        priceId: priceData.id,
        adjustmentType,
        adjustmentValue,
        discount: adjustmentType === 'PERCENTAGE' ? adjustmentValue : 0,
    });

    const handleBrandDiscount = (brandId, adjustmentType, value) => {
        const adjustmentValue = parseFloat(value) || 0;
        const brand = brandsData.find(b => b.id === brandId);
        if (!brand || !brand.lensProductMasters) return;

        setBrandAdjustments(prev => ({
            ...prev,
            [brandId]: { adjustmentType, adjustmentValue: value }
        }));

        const newChanges = { ...discountChanges };
        const newProductAdjustments = { ...productAdjustments };

        brand.lensProductMasters.forEach(product => {
            newProductAdjustments[product.id] = { adjustmentType, adjustmentValue: value };
            if (product.lensPriceMasters) {
                product.lensPriceMasters.forEach(priceData => {
                    const standard = getStandardListPrice(priceData);
                    if (!isAdjustmentValueValid(standard, adjustmentType, adjustmentValue)) return;
                    newChanges[`coating_${priceData.id}`] = buildCoatingChange(
                        brandId,
                        product.id,
                        priceData,
                        adjustmentType,
                        adjustmentValue
                    );
                });
            }
        });

        setProductAdjustments(newProductAdjustments);
        setDiscountChanges(newChanges);
        setHasUnsavedChanges(true);

        toast({
            title: 'Brand Discount Applied',
            description: `Adjustment applied to all products and coatings in ${brand.name}`,
        });
    };

    const handleProductDiscount = (brandId, productId, adjustmentType, value) => {
        const adjustmentValue = parseFloat(value) || 0;
        const brand = brandsData.find(b => b.id === brandId);
        if (!brand) return;

        const product = brand.lensProductMasters?.find(p => p.id === productId);
        if (!product || !product.lensPriceMasters) return;

        setProductAdjustments(prev => ({
            ...prev,
            [productId]: { adjustmentType, adjustmentValue: value }
        }));

        const newChanges = { ...discountChanges };
        product.lensPriceMasters.forEach(priceData => {
            const standard = getStandardListPrice(priceData);
            if (!isAdjustmentValueValid(standard, adjustmentType, adjustmentValue)) return;
            newChanges[`coating_${priceData.id}`] = buildCoatingChange(
                brandId,
                productId,
                priceData,
                adjustmentType,
                adjustmentValue
            );
        });

        setDiscountChanges(newChanges);
        setHasUnsavedChanges(true);

        toast({
            title: 'Product Discount Applied',
            description: `Adjustment applied to all coatings in ${product.lens_name}`,
        });
    };

    const handleCoatingDiscount = (brandId, productId, coatingId, priceId, priceData, adjustmentType, value) => {
        const isEmpty = value === '' || value === null || value === undefined;
        const adjustmentValue = isEmpty ? '' : parseFloat(value) || 0;
        const standard = getStandardListPrice(priceData);
        if (!isEmpty && !isAdjustmentValueValid(standard, adjustmentType, adjustmentValue)) {
            toast({
                title: 'Invalid Adjustment',
                description: adjustmentType === 'PERCENTAGE'
                    ? 'Percentage must be between 0 and 100'
                    : 'Fixed price must be zero or greater',
                variant: 'destructive',
            });
            return;
        }

        setDiscountChanges((prev) => ({
            ...prev,
            [`coating_${priceId}`]: {
                type: 'coating',
                brandId,
                productId,
                coatingId,
                priceId,
                adjustmentType,
                adjustmentValue,
                discount:
                    adjustmentType === 'PERCENTAGE' && !isEmpty ? adjustmentValue : 0,
            },
        }));
        setHasUnsavedChanges(true);
    };

    // Save all discount changes
    const saveDiscounts = async () => {
        if (Object.keys(discountChanges).length === 0) {
            toast({
                title: 'No Changes',
                description: 'No discount changes to save',
            });
            return;
        }

        if (!selectedCustomer) {
            toast({
                title: 'Error',
                description: 'Please select a customer first',
                variant: 'destructive',
            });
            return;
        }

        setSaving(true);
        try {
            const response = await apiClient('post', '/v1/lens-products/apply-discounts', {
                data: {
                    customerId: selectedCustomer.id,
                    discounts: Object.values(discountChanges)
                },
            });

            if (response.success) {
                toast({
                    title: 'Success',
                    description: `Discounts applied successfully to ${response.data.affected} items`,
                });
                setDiscountChanges({});
                setBrandAdjustments({});
                setProductAdjustments({});
                setHasUnsavedChanges(false);
                fetchDiscountData(); // Refresh data
            }
        } catch (error) {
            console.error('Error saving discounts:', error);
            toast({
                title: 'Error',
                description: error.message || 'Failed to save discounts',
                variant: 'destructive',
            });
        } finally {
            setSaving(false);
        }
    };

    // Reset changes
    const resetChanges = () => {
        const derived = deriveGroupAdjustments(brandsData);
        setDiscountChanges({});
        setBrandAdjustments(derived.brandAdjustments);
        setProductAdjustments(derived.productAdjustments);
        setHasUnsavedChanges(false);
        toast({
            title: 'Changes Reset',
            description: 'All unsaved changes have been discarded',
        });
    };

    const getCoatingAdjustment = (priceData) => {
        const change = discountChanges[`coating_${priceData.id}`];
        if (change) {
            return {
                adjustmentType: change.adjustmentType || 'PERCENTAGE',
                adjustmentValue: change.adjustmentValue ?? change.discount ?? '',
            };
        }
        return mappingDisplayAdjustment(priceData.priceMappings?.[0]) || {
            adjustmentType: 'PERCENTAGE',
            adjustmentValue: '',
        };
    };

    // Filter brands based on search
    const filteredBrands = brandsData.filter((brand) =>
        brand.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        brand.lensProductMasters?.some((product) =>
            product.lens_name.toLowerCase().includes(searchQuery.toLowerCase())
        )
    );

    // Render coating row
    const renderCoating = (brand, product, coating, priceData) => {
        const { adjustmentType, adjustmentValue } = getCoatingAdjustment(priceData);
        const originalPrice = getStandardListPrice(priceData);
        const customerPrice = customerCoatingPrice(originalPrice, adjustmentType, adjustmentValue);
        const hasAdjustment = (parseFloat(adjustmentValue) || 0) > 0;

        return (
            <div
                key={priceData.id}
                className="flex items-center justify-between p-3 bg-muted/30 rounded border border-muted hover:border-primary/20 transition-colors"
            >
                <div className="flex items-center gap-3 flex-1">
                    <Layers className="h-4 w-4 text-muted-foreground" />
                    <div className="flex-1">
                        <div className="font-medium text-sm">{coating.name}</div>
                        <div className="text-xs text-muted-foreground mt-0.5">
                            Standard: ₹{originalPrice.toFixed(2)}
                            {hasAdjustment && (
                                <>
                                    <span className="ml-2 text-green-600 font-medium">
                                        → ₹{customerPrice.toFixed(2)}
                                    </span>
                                    {adjustmentType === 'PERCENTAGE' && (
                                        <Badge variant="secondary" className="ml-2">
                                            -{adjustmentValue}%
                                        </Badge>
                                    )}
                                </>
                            )}
                        </div>

                    </div>
                </div>

                <div className="flex items-center gap-2">
                    <FormSelect
                        options={priceMappingAdjustmentTypeOptions}
                        value={adjustmentType}
                        onChange={(value) =>
                            handleCoatingDiscount(
                                brand.id,
                                product.id,
                                coating.id,
                                priceData.id,
                                priceData,
                                value,
                                ''
                            )
                        }
                        className="h-8 text-xs w-14 min-w-[3.5rem]"
                        isSearchable={false}
                    />
                    <div className="flex items-center gap-1">
                        <Input
                            type="number"
                            min="0"
                            step="0.1"
                            placeholder="0"
                            value={adjustmentValue === 0 || adjustmentValue === '' ? '' : adjustmentValue}
                            onChange={(e) =>
                                handleCoatingDiscount(
                                    brand.id,
                                    product.id,
                                    coating.id,
                                    priceData.id,
                                    priceData,
                                    adjustmentType,
                                    e.target.value
                                )
                            }
                            className="w-20 h-8 text-sm"
                        />
                        <span className="text-xs text-muted-foreground w-3">{adjustmentSymbol(adjustmentType)}</span>
                    </div>

                </div>
            </div>
        );
    };

    // Render product row
    const renderProduct = (brand, product) => {
        const isExpanded = expandedProducts.has(product.id);
        const hasCoatings = product.lensPriceMasters && product.lensPriceMasters.length > 0;
        const productAdj = productAdjustments[product.id] || { adjustmentType: 'PERCENTAGE', adjustmentValue: '' };

        return (
            <div key={product.id} className="border-l-2 border-primary/20 ml-6 pl-4 space-y-2">
                <div
                    className="flex items-center justify-between p-3 bg-background rounded border hover:shadow-sm transition-shadow cursor-pointer"
                    onClick={() => hasCoatings && toggleProduct(product.id)}
                >
                    <div className="flex items-center gap-3 flex-1">
                        {hasCoatings && (
                            <Button
                                variant="ghost"
                                size="sm"
                                className="h-6 w-6 p-0"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    toggleProduct(product.id);
                                }}
                            >
                                {isExpanded ? (
                                    <ChevronDown className="h-4 w-4" />
                                ) : (
                                    <ChevronRight className="h-4 w-4" />
                                )}
                            </Button>
                        )}
                        {!hasCoatings && <div className="w-6" />}

                        <Package className="h-5 w-5 text-primary" />
                        <div className="flex-1">
                            <div className="font-semibold text-sm">{product.lens_name}</div>
                            <div className="text-xs text-muted-foreground mt-0.5">
                                {product.product_code}
                                {hasCoatings && (
                                    <span className="ml-2">• {product.lensPriceMasters.length} coating(s)</span>
                                )}
                            </div>
                        </div>
                    </div>

                    <div className="flex items-center gap-2">
                            <Label className="text-xs text-muted-foreground mr-2">
                                Apply to all coatings:
                            </Label>
                            <FormSelect
                                options={priceMappingAdjustmentTypeOptions}
                                value={productAdj.adjustmentType}
                                onChange={(value) => {
                                    setProductAdjustments((prev) => ({
                                        ...prev,
                                        [product.id]: { adjustmentType: value, adjustmentValue: '' },
                                    }));
                                }}
                                onClick={(e) => e.stopPropagation()}
                                className="h-8 text-xs w-14 min-w-[3.5rem]"
                                isSearchable={false}
                            />
                            <div className="flex items-center gap-1">
                                <Input
                                    type="number"
                                    min="0"
                                    step="0.1"
                                    placeholder="0"
                                    value={
                                        productAdj.adjustmentValue === 0 ||
                                        productAdj.adjustmentValue === ''
                                            ? ''
                                            : productAdj.adjustmentValue
                                    }
                                    onChange={(e) => {
                                        e.stopPropagation();
                                        handleProductDiscount(brand.id, product.id, productAdj.adjustmentType, e.target.value);
                                    }}
                                    onClick={(e) => e.stopPropagation()}
                                    className="w-20 h-8 text-sm"
                                />
                                <span className="text-xs text-muted-foreground">{adjustmentSymbol(productAdj.adjustmentType)}</span>
                            </div>
                        </div>
                </div>

                {/* Coatings */}
                {isExpanded && hasCoatings && (
                    <div className="ml-8 space-y-2">
                        {product.lensPriceMasters.map((priceData) =>
                            renderCoating(brand, product, priceData.coating, priceData)
                        )}
                    </div>
                )}
            </div>
        );
    };

    // Render brand row
    const renderBrand = (brand) => {
        const isExpanded = expandedBrands.has(brand.id);
        const hasProducts = brand.lensProductMasters && brand.lensProductMasters.length > 0;
        const brandAdj = brandAdjustments[brand.id] || { adjustmentType: 'PERCENTAGE', adjustmentValue: '' };
        return (
            <Card key={brand.id} className="mb-4">
                <CardContent className="p-4">
                    <div
                        className="flex items-center justify-between cursor-pointer"
                        onClick={() => hasProducts && toggleBrand(brand.id)}
                    >
                        <div className="flex items-center gap-3 flex-1">
                            {hasProducts && (
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-8 w-8 p-0"
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        toggleBrand(brand.id);
                                    }}
                                >
                                    {isExpanded ? (
                                        <ChevronDown className="h-5 w-5" />
                                    ) : (
                                        <ChevronRight className="h-5 w-5" />
                                    )}
                                </Button>
                            )}
                            {!hasProducts && <div className="w-8" />}

                            <div className="h-10 w-10 rounded-full bg-primary/10 flex items-center justify-center">
                                <span className="text-lg font-bold text-primary">
                                    {brand.name.charAt(0).toUpperCase()}
                                </span>
                            </div>

                            <div className="flex-1">
                                <h3 className="font-bold text-lg">{brand.name}</h3>
                                {hasProducts && (
                                    <p className="text-sm text-muted-foreground">
                                        {brand.lensProductMasters.length} product(s)
                                    </p>
                                )}
                            </div>
                        </div>

                            <div className="flex items-center gap-2">
                                <Label className="text-sm text-muted-foreground mr-2">
                                    Apply to all products:
                                </Label>
                                <FormSelect
                                    options={priceMappingAdjustmentTypeOptions}
                                    value={brandAdj.adjustmentType}
                                    onChange={(value) => {
                                        setBrandAdjustments((prev) => ({
                                            ...prev,
                                            [brand.id]: { adjustmentType: value, adjustmentValue: '' },
                                        }));
                                    }}
                                    onClick={(e) => e.stopPropagation()}
                                    className="h-9 text-xs w-14 min-w-[3.5rem]"
                                    isSearchable={false}
                                />
                                <div className="flex items-center gap-1">
                                    <Input
                                        type="number"
                                        min="0"
                                        step="0.1"
                                        placeholder="0"
                                        value={
                                            brandAdj.adjustmentValue === 0 ||
                                            brandAdj.adjustmentValue === ''
                                                ? ''
                                                : brandAdj.adjustmentValue
                                        }
                                        onChange={(e) => {
                                            e.stopPropagation();
                                            handleBrandDiscount(brand.id, brandAdj.adjustmentType, e.target.value);
                                        }}
                                        onClick={(e) => e.stopPropagation()}
                                        className="w-24 h-9"
                                    />
                                    <span className="text-sm text-muted-foreground">{adjustmentSymbol(brandAdj.adjustmentType)}</span>
                                </div>
                            </div>
                    </div>

                    {/* Products */}
                    {isExpanded && hasProducts && (
                        <div className="mt-4 space-y-3">
                            {brand.lensProductMasters.map((product) => renderProduct(brand, product))}
                        </div>
                    )}
                </CardContent>
            </Card>
        );
    };

    return (
        <div className="flex flex-col h-full p-3 gap-3">
            {/* Header */}
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                    {isEmbeddedMode && (
                        <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            onClick={() => navigate("/sales/customers")}
                            disabled={saving}
                        >
                            <ArrowLeft className="h-4 w-4" />
                        </Button>
                    )}
                    <div>
                        <h1 className="text-2xl font-bold">
                            {'Customer Discount Management'}
                        </h1>
                        <p className="text-sm text-muted-foreground mt-1">
                            {isEmbeddedMode
                                ? `Manage pricing for ${selectedCustomer?.name || 'Customer'}`
                                : 'Apply customer-specific discounts at brand, product, or coating level'
                            }
                        </p>
                    </div>
                </div>

                <div className="flex items-center gap-2">
                    {hasUnsavedChanges && (
                        <Badge variant="destructive" className="flex items-center gap-1">
                            <AlertCircle className="h-3 w-3" />
                            {Object.keys(discountChanges).length} unsaved change(s)
                        </Badge>
                    )}
                    <Button
                        variant="outline"
                        onClick={resetChanges}
                        disabled={!hasUnsavedChanges || saving || !selectedCustomer}
                    >
                        <RotateCcw className="h-4 w-4 mr-2" />
                        Reset
                    </Button>
                    <Button
                        onClick={saveDiscounts}
                        disabled={!hasUnsavedChanges || saving || !selectedCustomer}
                    >
                        <Save className="h-4 w-4 mr-2" />
                        {saving ? 'Saving...' : 'Save Discounts'}
                    </Button>
                </div>
            </div>

            {/* Customer Selection - Compact */}
            <Card>
                <CardContent className="p-3">
                    <div className="flex items-center gap-3">
                        {/* Customer Dropdown or Read-only Display */}
                        <div className="flex-1">
                            {isEmbeddedMode ? (
                                <div className="flex items-center gap-2 px-3 py-2 bg-muted rounded-md">
                                    <User className="h-4 w-4 text-muted-foreground" />
                                    <div className="flex-1">
                                        <p className="text-sm font-medium">
                                            {selectedCustomer?.name || 'Loading...'}
                                        </p>
                                        <p className="text-xs text-muted-foreground">
                                            {selectedCustomer?.code} {selectedCustomer?.shopname && `• ${selectedCustomer.shopname}`}
                                        </p>
                                    </div>
                                </div>
                            ) : (
                                <FormSelect
                                    value={selectedCustomer?.id || ''}
                                    onChange={(value) => {
                                        const customer = customers.find(c => c.id === parseInt(value));
                                        setSelectedCustomer(customer || null);
                                        setBrandsData([]);
                                        setDiscountChanges({});
                                        setBrandAdjustments({});
                                        setProductAdjustments({});
                                        setExpandedBrands(new Set());
                                        setExpandedProducts(new Set());
                                        setIsAllExpanded(false);
                                        setHasUnsavedChanges(false);
                                    }}
                                    options={customers.map(c => ({
                                        value: c.id,
                                        label: `${c.name} (${c.code}) - ${c.shopname || 'N/A'}`
                                    }))}
                                    placeholder="Select Customer..."
                                    className="w-full"
                                />
                            )}
                        </div>

                        {/* Search Box - Only visible when customer selected */}
                        {selectedCustomer && (
                            <div className="flex-1">
                                <div className="relative">
                                    <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                                    <Input
                                        placeholder="Search brands or products..."
                                        value={searchQuery}
                                        onChange={(e) => setSearchQuery(e.target.value)}
                                        className="pl-9"
                                    />
                                </div>
                            </div>
                        )}

                        {/* Pricing Status Badge */}
                        {selectedCustomer && (
                            <Badge
                                variant={customerHasPriceMapping ? "default" : "secondary"}
                                className="px-3 py-1.5"
                            >
                                {customerHasPriceMapping ? '✓ Custom Pricing' : '○ Standard Pricing'}
                            </Badge>
                        )}

                        {/* Expand/Collapse All Toggle Button */}
                        {selectedCustomer && brandsData.length > 0 && (
                            <Button
                                variant="outline"
                                size="icon"
                                onClick={toggleExpandCollapseAll}
                                title={isAllExpanded ? "Collapse All" : "Expand All"}
                            >
                                {isAllExpanded ? (
                                    <ChevronsUpDown className="h-4 w-4" />
                                ) : (
                                    <ChevronsDownUp className="h-4 w-4" />
                                )}
                            </Button>
                        )}
                    </div>
                </CardContent>
            </Card>

            {/* Brands List */}
            <div className="flex-1 overflow-y-auto">
                {!selectedCustomer ? (
                    <Card className="border-2 border-dashed">
                        <CardContent className="p-8 text-center">
                            <User className="h-12 w-12 text-muted-foreground mx-auto mb-3 opacity-50" />
                            <h3 className="text-lg font-semibold text-muted-foreground mb-1">
                                No Customer Selected
                            </h3>
                            <p className="text-sm text-muted-foreground">
                                Select a customer to manage discounts
                            </p>
                        </CardContent>
                    </Card>
                ) : loading ? (
                    <Card>
                        <CardContent className="p-8 text-center">
                            <p className="text-muted-foreground">Loading discount data...</p>
                        </CardContent>
                    </Card>
                ) : filteredBrands.length === 0 ? (
                    <Card>
                        <CardContent className="p-8 text-center">
                            <p className="text-muted-foreground">
                                {searchQuery ? 'No brands or products found' : 'No brands available'}
                            </p>
                        </CardContent>
                    </Card>
                ) : (
                    filteredBrands.map((brand) => renderBrand(brand))
                )}
            </div>
        </div>
    );
}
