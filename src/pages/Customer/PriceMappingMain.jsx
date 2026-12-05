import React, { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { ArrowLeft, Save, Loader2, ChevronDown, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { FormSelect } from "@/components/ui/form-select";
import { useToast } from "@/hooks/use-toast";
import { getCustomerMinimal, getLensProductsWithPrices, getCustomerPriceMappings, bulkUpsertPriceMappings } from "@/services/priceMapping";
import {
  adjustmentSymbol,
  customerCoatingPrice,
  isAdjustmentValueValid,
  priceMappingAdjustmentTypeOptions,
} from "@/lib/priceMappingDiscount";

const defaultAdjustment = () => ({ adjustmentType: "PERCENTAGE", adjustmentValue: "" });

// Helper function to group products by type and organize coating data
const groupProductsByType = (products) => {
  const allCoatingsMap = new Map();
  products.forEach(product => {
    product.prices.forEach(priceEntry => {
      if (!allCoatingsMap.has(priceEntry.coating.id)) {
        allCoatingsMap.set(priceEntry.coating.id, priceEntry.coating);
      }
    });
  });
  
  const allCoatings = Array.from(allCoatingsMap.values()).sort((a, b) => 
    a.name.localeCompare(b.name)
  );

  const grouped = new Map();
  
  products.forEach(product => {
    const groupKey = product.brand;
    if (!grouped.has(groupKey)) {
      grouped.set(groupKey, {
        type_name: groupKey,
        type_id: groupKey,
        coatings: allCoatings,
        products: []
      });
    }
    
    const pricesMap = {};
    product.prices.forEach(priceEntry => {
      pricesMap[priceEntry.coating.id] = priceEntry;
    });
    
    grouped.get(groupKey).products.push({
      ...product,
      pricesMap: pricesMap
    });
  });
  
  return Array.from(grouped.values());
};

function AdjustmentControls({ adjustmentType, adjustmentValue, onTypeChange, onValueChange, standardPrice, inputClassName = "w-16 h-6" }) {
  const max = adjustmentType === "PERCENTAGE" ? 100 : undefined;
  return (
    <div className="flex flex-col items-center gap-0.5">
      <FormSelect
        options={priceMappingAdjustmentTypeOptions}
        value={adjustmentType}
        onChange={onTypeChange}
        className="h-6 text-[10px] w-12 min-w-[3rem]"
        isSearchable={false}
      />
      <div className="flex items-center gap-0.5">
        <Input
          type="number"
          min="0"
          max={max}
          step="0.01"
          value={adjustmentValue === 0 || adjustmentValue === "" ? "" : adjustmentValue}
          onChange={(e) => onValueChange(e.target.value)}
          className={`${inputClassName} text-xs text-center`}
        />
        <span className="text-[10px] text-muted-foreground">{adjustmentSymbol(adjustmentType)}</span>
      </div>
    </div>
  );
}

export default function PriceMappingMain() {
  const { customerId } = useParams();
  const navigate = useNavigate();
  const { toast } = useToast();
  
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [customer, setCustomer] = useState(null);
  const [groupedProducts, setGroupedProducts] = useState([]);
  const [expandedGroups, setExpandedGroups] = useState({});
  const [priceMappings, setPriceMappings] = useState({});
  const [adjustmentInputs, setAdjustmentInputs] = useState({});
  const [groupLevelAdjustment, setGroupLevelAdjustment] = useState(defaultAdjustment());

  useEffect(() => {
    const fetchData = async () => {
      try {
        setIsLoading(true);
        
        const customerResponse = await getCustomerMinimal(customerId);
        if (customerResponse.success) {
          setCustomer(customerResponse.data);
        }

        let allProducts = [];
        let currentPage = 1;
        let hasMore = true;
        
        while (hasMore) {
          const productsResponse = await getLensProductsWithPrices({
            activeStatus: true,
            page: currentPage,
            limit: 100
          });

          if (productsResponse.success && productsResponse.data) {
            allProducts = [...allProducts, ...productsResponse.data];
            const { page, pages } = productsResponse.pagination || {};
            hasMore = page < pages;
            currentPage++;
          } else {
            hasMore = false;
          }
        }

        const grouped = groupProductsByType(allProducts);
        setGroupedProducts(grouped);

        try {
          const mappingsResponse = await getCustomerPriceMappings(customerId);
          if (mappingsResponse.success && mappingsResponse.data) {
            const mappingsMap = {};
            const adjustmentsMap = {};
            
            const mappingsList = Array.isArray(mappingsResponse.data) 
              ? mappingsResponse.data 
              : [];
            
            mappingsList.forEach(mapping => {
              mappingsMap[mapping.lensPrice_id] = mapping;
              adjustmentsMap[mapping.lensPrice_id] = {
                adjustmentType: mapping.adjustmentType || "PERCENTAGE",
                adjustmentValue: mapping.adjustmentValue ?? mapping.discountRate ?? 0,
              };
            });
            
            setPriceMappings(mappingsMap);
            setAdjustmentInputs(adjustmentsMap);
          }
        } catch (mappingError) {
          console.log("No existing price mappings found:", mappingError);
        }
      } catch (error) {
        console.error("Error fetching data:", error);
        toast({
          title: "Error",
          description: error.message || "Failed to load price mapping data",
          variant: "destructive",
        });
      } finally {
        setIsLoading(false);
      }
    };

    if (customerId) {
      fetchData();
    }
  }, [customerId, toast]);

  const getAdjustment = (lensPriceId) =>
    adjustmentInputs[lensPriceId] || defaultAdjustment();

  const setAdjustmentForPrice = (lensPriceId, patch) => {
    setAdjustmentInputs((prev) => {
      const current = prev[lensPriceId] || defaultAdjustment();
      const next = { ...current, ...patch };
      if (
        patch.adjustmentType !== undefined &&
        patch.adjustmentType !== current.adjustmentType &&
        patch.adjustmentValue === undefined
      ) {
        next.adjustmentValue = "";
      }
      return { ...prev, [lensPriceId]: next };
    });
  };

  const toggleGroup = (groupKey) => {
    setExpandedGroups(prev => ({
      ...prev,
      [groupKey]: !prev[groupKey]
    }));
  };

  const applyGroupAdjustment = (group, adjustment) => {
    const { adjustmentType, adjustmentValue } = adjustment;
    const value = parseFloat(adjustmentValue) || 0;
    setAdjustmentInputs((prev) => {
      const next = { ...prev };
      group.products.forEach((product) => {
        Object.values(product.pricesMap).forEach((priceEntry) => {
          if (isAdjustmentValueValid(priceEntry.price, adjustmentType, value)) {
            next[priceEntry.id] = { adjustmentType, adjustmentValue: value };
          }
        });
      });
      return next;
    });
  };

  const handleGroupLevelChange = (group, patch) => {
    setGroupLevelAdjustment((prev) => ({
      ...prev,
      groupId: group.type_id,
      ...patch,
      ...(patch.adjustmentType !== undefined && { adjustmentValue: "" }),
    }));
  };

  const handleProductRowAdjustment = (product, adjustmentType, rawValue) => {
    const adjustmentValue = parseFloat(rawValue) || 0;
    setAdjustmentInputs((prev) => {
      const next = { ...prev };
      Object.values(product.pricesMap).forEach((priceEntry) => {
        if (isAdjustmentValueValid(priceEntry.price, adjustmentType, adjustmentValue)) {
          next[priceEntry.id] = { adjustmentType, adjustmentValue };
        }
      });
      return next;
    });
  };

  const handleSave = async () => {
    try {
      setIsSaving(true);
      
      const mappings = [];
      Object.keys(adjustmentInputs).forEach((lensPriceId) => {
        const adj = adjustmentInputs[lensPriceId];
        const value = adj?.adjustmentValue || 0;
        if (value > 0) {
          mappings.push({
            lensPrice_id: parseInt(lensPriceId, 10),
            adjustmentType: adj.adjustmentType || "PERCENTAGE",
            adjustmentValue: value,
          });
        }
      });

      if (mappings.length === 0) {
        toast({
          title: "No Changes",
          description: "Please set at least one adjustment before saving",
          variant: "default",
        });
        return;
      }

      const response = await bulkUpsertPriceMappings(customerId, mappings);
      
      if (response.success) {
        toast({
          title: "Success",
          description: `Successfully saved ${mappings.length} price mapping(s)`,
        });
        
        try {
          const mappingsResponse = await getCustomerPriceMappings(customerId);
          if (mappingsResponse.success && mappingsResponse.data) {
            const mappingsMap = {};
            const mappingsList = Array.isArray(mappingsResponse.data) 
              ? mappingsResponse.data 
              : [];
            
            mappingsList.forEach(mapping => {
              mappingsMap[mapping.lensPrice_id] = mapping;
            });
            setPriceMappings(mappingsMap);
          }
        } catch (refreshError) {
          console.log("Could not refresh mappings:", refreshError);
        }
      }
    } catch (error) {
      console.error("Error saving price mappings:", error);
      toast({
        title: "Error",
        description: error.message || "Failed to save price mappings",
        variant: "destructive",
      });
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="text-center">
          <Loader2 className="h-8 w-8 animate-spin text-primary mx-auto mb-2" />
          <p className="text-sm text-muted-foreground">Loading price mapping...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full min-h-0 overflow-hidden p-1 sm:p-1 md:p-3 gap-2 sm:gap-2">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h1 className="text-lg sm:text-xl md:text-2xl font-bold">
            Price Mapping
          </h1>
          {customer && (
            <p className="text-xs text-muted-foreground mt-0.5">
              {customer.code} - {customer.name}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="h-8 gap-1.5"
            onClick={() => navigate("/sales/customers")}
            disabled={isSaving}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back
          </Button>
          <Button
            size="xs"
            className="gap-1.5 h-8"
            onClick={handleSave}
            disabled={isSaving}
          >
            {isSaving ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Saving...</span>
              </>
            ) : (
              <>
                <Save className="h-3.5 w-3.5" />
                <span>Save All</span>
              </>
            )}
          </Button>
        </div>
      </div>

      <div className="flex-1 overflow-auto space-y-2">
        {groupedProducts.map((group) => {
          const groupKey = `type_${group.type_id}`;
          const isExpanded = expandedGroups[groupKey];
          const activeGroupAdj =
            groupLevelAdjustment.groupId === group.type_id
              ? groupLevelAdjustment
              : defaultAdjustment();

          return (
            <Card key={groupKey} className="overflow-hidden">
              <div
                className="p-3 cursor-pointer hover:bg-accent/30 transition-colors border-b"
                onClick={() => toggleGroup(groupKey)}
              >
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    {isExpanded ? (
                      <ChevronDown className="h-4 w-4 text-primary" />
                    ) : (
                      <ChevronRight className="h-4 w-4 text-primary" />
                    )}
                    <h3 className="font-semibold text-sm">
                      {group.type_name}
                      <span className="ml-2 text-xs text-muted-foreground font-normal">
                        ({group.products.length} {group.products.length === 1 ? 'product' : 'products'})
                      </span>
                    </h3>
                  </div>
                  <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                    <span className="text-xs text-muted-foreground">Apply to all:</span>
                    <FormSelect
                      options={priceMappingAdjustmentTypeOptions}
                      value={activeGroupAdj.adjustmentType}
                      onChange={(value) => handleGroupLevelChange(group, { adjustmentType: value })}
                      className="h-7 text-xs w-14 min-w-[3.5rem]"
                      isSearchable={false}
                    />
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      placeholder="0"
                      className="w-20 h-7 text-xs"
                      value={
                        activeGroupAdj.adjustmentValue === 0 ||
                        activeGroupAdj.adjustmentValue === ""
                          ? ""
                          : activeGroupAdj.adjustmentValue
                      }
                      onChange={(e) =>
                        handleGroupLevelChange(group, { adjustmentValue: e.target.value })
                      }
                    />
                    <span className="text-xs">{adjustmentSymbol(activeGroupAdj.adjustmentType)}</span>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      className="h-7"
                      onClick={() => {
                        const nextAdj = { ...activeGroupAdj, groupId: group.type_id };
                        setGroupLevelAdjustment(nextAdj);
                        applyGroupAdjustment(group, nextAdj);
                      }}
                    >
                      Apply
                    </Button>
                  </div>
                </div>
              </div>

              {isExpanded && (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-muted/50">
                      <tr>
                        <th className="p-2 text-left font-medium">Product</th>
                        <th className="p-2 text-left font-medium">Code</th>
                        <th className="p-2 text-left font-medium">Apply row</th>
                        <th className="p-2 text-left font-medium">Power Range</th>
                        {group.coatings && group.coatings.map(coating => (
                          <th key={coating.id} className="p-2 text-center font-medium" colSpan="3">
                            {coating.short_name || coating.name}
                          </th>
                        ))}
                      </tr>
                      <tr className="bg-muted/30">
                        <th className="p-2" colSpan={4}></th>
                        {group.coatings && group.coatings.map(coating => (
                          <React.Fragment key={`sub_${coating.id}`}>
                            <th className="p-1 text-center text-[10px] text-muted-foreground">Std</th>
                            <th className="p-1 text-center text-[10px] text-muted-foreground">Adjust</th>
                            <th className="p-1 text-center text-[10px] text-muted-foreground">Customer</th>
                          </React.Fragment>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {group.products.map((product) => (
                        <tr key={product.id} className="border-t hover:bg-muted/20">
                          <td className="p-2">{product.lens_name}</td>
                          <td className="p-2">{product.product_code}</td>
                          <td className="p-2">
                            <ProductRowAdjustment
                              onApply={(type, value) => handleProductRowAdjustment(product, type, value)}
                            />
                          </td>
                          <td className="p-2 text-[10px]">-</td>
                          {group.coatings.map((coating) => {
                            const priceEntry = product.pricesMap[coating.id];
                            if (!priceEntry) {
                              return (
                                <React.Fragment key={`empty_${coating.id}`}>
                                  <td className="p-1 text-center text-muted-foreground">-</td>
                                  <td className="p-1 text-center text-muted-foreground">-</td>
                                  <td className="p-1 text-center text-muted-foreground">-</td>
                                </React.Fragment>
                              );
                            }

                            const adj = getAdjustment(priceEntry.id);
                            const customerPrice = customerCoatingPrice(
                              priceEntry.price,
                              adj.adjustmentType,
                              adj.adjustmentValue
                            );
                            const hasMapping = priceMappings[priceEntry.id];

                            return (
                              <React.Fragment key={priceEntry.id}>
                                <td className="p-1 text-center">
                                  ₹{priceEntry.price.toLocaleString('en-IN')}
                                </td>
                                <td className="p-1 text-center">
                                  <AdjustmentControls
                                    adjustmentType={adj.adjustmentType}
                                    adjustmentValue={adj.adjustmentValue}
                                    standardPrice={priceEntry.price}
                                    onTypeChange={(value) =>
                                      setAdjustmentForPrice(priceEntry.id, {
                                        adjustmentType: value,
                                        adjustmentValue: "",
                                      })
                                    }
                                    onValueChange={(value) =>
                                      setAdjustmentForPrice(priceEntry.id, { adjustmentValue: value })
                                    }
                                    inputClassName={`w-14 h-6 ${hasMapping ? "border-blue-500" : ""}`}
                                  />
                                </td>
                                <td className="p-1 text-center font-medium">
                                  ₹{customerPrice.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </td>
                              </React.Fragment>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          );
        })}

        {groupedProducts.length === 0 && (
          <Card className="p-8 text-center">
            <p className="text-muted-foreground">No lens products available</p>
          </Card>
        )}
      </div>
    </div>
  );
}

function ProductRowAdjustment({ onApply }) {
  const [adjustmentType, setAdjustmentType] = useState("PERCENTAGE");
  const [adjustmentValue, setAdjustmentValue] = useState("");

  return (
    <div className="flex items-center gap-1">
      <FormSelect
        options={priceMappingAdjustmentTypeOptions}
        value={adjustmentType}
        onChange={(value) => {
          setAdjustmentType(value);
          setAdjustmentValue("");
        }}
        className="h-6 text-[10px] w-12 min-w-[3rem]"
        isSearchable={false}
      />
      <Input
        type="number"
        min="0"
        step="0.01"
        className="w-14 h-6 text-xs"
        value={adjustmentValue === 0 || adjustmentValue === "" ? "" : adjustmentValue}
        onChange={(e) => setAdjustmentValue(e.target.value)}
      />
      <Button
        type="button"
        variant="outline"
        size="xs"
        className="h-6 px-1 text-[10px]"
        onClick={() => onApply(adjustmentType, adjustmentValue)}
      >
        Go
      </Button>
    </div>
  );
}