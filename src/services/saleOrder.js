import { apiClient } from "./apiClient";

/**
 * Get all sale orders with pagination, search, and filters
 */
export const getSaleOrders = async (
    page = 1,
    limit = 10,
    search = "",
    filters = {},
    sortField = "createdAt",
    sortDirection = "desc"
) => {
    try {
        const cleaned = Object.fromEntries(
            Object.entries(filters || {}).filter(
                ([, v]) => v !== null && v !== undefined && v !== ""
            )
        );
        const params = {
            page,
            limit,
            search,
            sortBy: sortField,
            sortOrder: sortDirection,
            ...cleaned,
        };

        const response = await apiClient("get", "/sale-orders", { params });
        return response;
    } catch (error) {
        throw new Error(
            error.response?.data?.message || "Failed to fetch sale orders"
        );
    }
};

/**
 * Sale order list summary cards (filters + search, no pagination)
 */
export const getSaleOrderStats = async (search = "", filters = {}) => {
    try {
        const cleaned = Object.fromEntries(
            Object.entries(filters || {}).filter(
                ([, v]) => v !== null && v !== undefined && v !== ""
            )
        );
        const response = await apiClient("get", "/sale-orders/stats", {
            params: { search, ...cleaned },
        });
        return response;
    } catch (error) {
        throw new Error(
            error.response?.data?.message || "Failed to fetch sale order stats"
        );
    }
};

/**
 * Live Tracking Kanban — Pre-QC / Fitting / Post-QC board
 */
export const getLiveTrackingOrders = async ({ search = "" } = {}) => {
    try {
        const params = {};
        if (search) params.search = search;
        return await apiClient("get", "/sale-orders/live-tracking", { params });
    } catch (error) {
        throw new Error(
            error.response?.data?.message || "Failed to fetch live tracking orders"
        );
    }
};

/**
 * Get single sale order by ID
 */
export const getSaleOrderById = async (id) => {
    try {
        const response = await apiClient("get", `/sale-orders/${id}`);
        return response;
    } catch (error) {
        throw new Error(
            error.response?.data?.message || "Failed to fetch sale order details"
        );
    }
};

export const checkCustomerRef = async (ref, customerId = null, excludeId = null) => {
    try {
        const params = { ref };
        if (customerId) params.customerId = customerId;
        if (excludeId) params.excludeId = excludeId;
        const response = await apiClient("get", "/sale-orders/check-customer-ref", { params });
        return response;
    } catch (error) {
        throw new Error(
            error.response?.data?.message || "Failed to check customer reference"
        );
    }
};

/**
 * Recent active sale orders for a customer (add SO form).
 * Excludes DELIVERED, INVOICED, COMPLETED, CANCELLED.
 */
export const getRecentOrdersByCustomer = async (customerId) => {
    try {
        const response = await apiClient(
            "get",
            `/sale-orders/customers/${customerId}/recent`
        );
        return response;
    } catch (error) {
        throw new Error(
            error.response?.data?.message || "Failed to fetch recent orders"
        );
    }
};

/**
 * Create new sale order
 */
export const createSaleOrder = async (data) => {
    try {
        const response = await apiClient("post", "/sale-orders", { data });
        return response;
    } catch (error) {
        throw new Error(
            error.response?.data?.message || "Failed to create sale order"
        );
    }
};

/**
 * Update existing sale order
 */
export const updateSaleOrder = async (id, data) => {
    try {
        const response = await apiClient("put", `/sale-orders/${id}`, { data });
        return response;
    } catch (error) {
        throw new Error(
            error.response?.data?.message || "Failed to update sale order"
        );
    }
};

/**
 * Delete sale order
 */
export const deleteSaleOrder = async (id) => {
    try {
        const response = await apiClient("delete", `/sale-orders/${id}`);
        return response;
    } catch (error) {
        throw new Error(
            error.response?.data?.message || "Failed to delete sale order"
        );
    }
};

/**
 * Update sale order status only (for status transition buttons)
 */
export const updateSaleOrderStatus = async (id, status, remark = undefined, inventoryItemIds = undefined, rejectedEyes = undefined) => {
    try {
        const response = await apiClient("patch", `/sale-orders/${id}/status`, {
            data: { 
                status, 
                ...(remark !== undefined && { remark }),
                ...(inventoryItemIds !== undefined && { inventoryItemIds }),
                ...(rejectedEyes !== undefined && { rejectedEyes }),
            },
        });
        return response;
    } catch (error) {
        throw new Error(
            error.response?.data?.message || "Failed to update sale order status"
        );
    }
};

export const getStatusLog = async (id) => {
    try {
        return await apiClient("get", `/sale-orders/${id}/status-log`);
    } catch (error) {
        throw new Error(error.response?.data?.message || "Failed to fetch status log");
    }
};

export const raisePoFromSo = async (id, { vendorId, source = "USER", rightEye, leftEye } = {}) => {
    try {
        const data = { vendorId, source };
        if (rightEye !== undefined) data.rightEye = Boolean(rightEye);
        if (leftEye !== undefined) data.leftEye = Boolean(leftEye);
        return await apiClient("post", `/sale-orders/${id}/raise-po`, { data });
    } catch (error) {
        throw new Error(error.response?.data?.message || "Failed to raise PO");
    }
};

export const approveFreeLens = async (id, remark = null) => {
    try {
        return await apiClient("post", `/sale-orders/${id}/approve-free-lens`, {
            data: { remark },
        });
    } catch (error) {
        throw new Error(error.response?.data?.message || "Failed to approve Free Lens");
    }
};

export const rejectFreeLens = async (id, remark = null) => {
    try {
        return await apiClient("post", `/sale-orders/${id}/reject-free-lens`, {
            data: { remark },
        });
    } catch (error) {
        throw new Error(error.response?.data?.message || "Failed to reject Free Lens");
    }
};

export const cancelSaleOrder = async (id, remark) => {
    try {
        return await apiClient("post", `/sale-orders/${id}/cancel`, { data: { remark } });
    } catch (error) {
        throw new Error(error.response?.data?.message || "Failed to cancel sale order");
    }
};

export const linkPoToSo = async (id, poId) => {
    try {
        return await apiClient("post", `/sale-orders/${id}/link-po`, { data: { poId } });
    } catch (error) {
        throw new Error(error.response?.data?.message || "Failed to link PO");
    }
};

export const confirmSoReset = async (id, remark) => {
    try {
        return await apiClient("post", `/sale-orders/${id}/confirm-reset`, { data: { remark } });
    } catch (error) {
        throw new Error(error.response?.data?.message || "Failed to reset sale order");
    }
};

export const getInventorySoQueue = async (params = {}) => {
    try {
        return await apiClient("get", "/sale-orders/inventory-queue", { params });
    } catch (error) {
        throw new Error(error.response?.data?.message || "Failed to fetch inventory queue");
    }
};

export const issueSoToPreQc = async (
  id,
  inventoryItemIds = [],
  isAlternate = false,
  eyeItems = {},
  locationTrayId = null
) => {
    try {
        return await apiClient("post", `/sale-orders/${id}/issue-to-pre-qc`, {
            data: {
                inventoryItemIds,
                ...(eyeItems.rightItemId != null ? { rightItemId: eyeItems.rightItemId } : {}),
                ...(eyeItems.leftItemId != null ? { leftItemId: eyeItems.leftItemId } : {}),
                ...(isAlternate ? { isAlternate: true } : {}),
                ...(locationTrayId != null ? { locationTrayId } : {}),
            },
        });
    } catch (error) {
        throw new Error(error.response?.data?.message || "Failed to issue to Pre-QC");
    }
};

/**
 * Get matching available inventory items on a FIFO basis for a sale order
 */
export const getMatchingInventoryFIFO = async (saleOrderId) => {
    try {
        const response = await apiClient("get", `/sale-orders/${saleOrderId}/fifo-matches`);
        return response;
    } catch (error) {
        throw new Error(
            error.response?.data?.message || "Failed to fetch FIFO matching stock"
        );
    }
};

/**
 * Preview available stock for unsaved / draft SO lens specs (after soft-reserve).
 * Request body must include lens details (lens_id + eye/power fields).
 */
export const previewStockAvailability = async (payload) => {
    try {
        const response = await apiClient(
            "post",
            `/sale-orders/preview-stock-availability`,
            { data: payload }
        );
        return response;
    } catch (error) {
        throw new Error(
            error.response?.data?.message ||
                error.message ||
                "Failed to preview stock availability"
        );
    }
};

/**
 * Get alternate-lens (power-only: SPH/CYL/ADD) matching inventory for a sale order (M2)
 */
export const getAlternateMatchingInventory = async (saleOrderId) => {
    try {
        const response = await apiClient("get", `/sale-orders/${saleOrderId}/alternate-matches`);
        return response;
    } catch (error) {
        throw new Error(
            error.response?.data?.message || "Failed to fetch alternate matching stock"
        );
    }
};

/**
 * Get lens price ID from LensPriceMaster based on lens and coating
 */
export const getLensPriceId = async (lensId, coatingId) => {
    try {
        // Get all prices for the lens
        const response = await apiClient("get", `/v1/lens-products/${lensId}/prices`);

        if (response.success && response.data) {
            // Find the price entry that matches the coating
            const priceEntry = response.data.find(
                (price) => price.coating_id === coatingId
            );

            if (priceEntry) {
                return {
                    success: true,
                    data: priceEntry,
                };
            } else {
                return {
                    success: false,
                    message: "No price found for this lens and coating combination",
                };
            }
        }

        return {
            success: false,
            message: "No prices available for this lens",
        };
    } catch (error) {
        throw new Error(
            error.response?.data?.message || "Failed to fetch lens price"
        );
    }
};

/**
 * Fetch customer credit information: credit_limit, outstanding_credit, reserved_amount
 */
export const checkCreditLimit = async (data) => {
    try {
        const customer = await apiClient("get", "/customer-master/" + data);
        if (customer.success && customer.data) {
            return {
                outstanding_credit: customer.data.outstanding_credit || 0,
                credit_limit: customer.data.credit_limit || null,
                reserved_amount: customer.data.reserved_amount || 0,
            };
        } else {
            return null;
        }
    } catch (error) {
        throw new Error(
            error.response?.data?.message || "Failed to fetch credit limit"
        );
    }
};


/**
 * Calculate product cost with customer discount
 */
export const calculateProductCost = async (data) => {
    try {
        const payload = {
            customer_id: data.customer_id,
            lensPrice_id: data.lensPrice_id,
            quantity: data.quantity || 1,
        };
        if (data.fitting_id) {
            payload.fitting_id = data.fitting_id;
        }
        const response = await apiClient("post", "/v1/lens-products/calculate-cost", {
            data: payload,
        });
        return response;
    } catch (error) {
        throw new Error(
            error.response?.data?.message || "Failed to calculate product cost"
        );
    }
};

/**
 * Get dropdown options for customers
 */
export const getCustomersDropdown = async () => {
    try {
        const response = await apiClient("get", "/customer-master/dropdown");
        return response;
    } catch (error) {
        throw new Error(
            error.response?.data?.message || "Failed to fetch customers"
        );
    }
};

/**
 * Get dropdown options for lens products
 */
export const getLensProductsDropdown = async () => {
    try {
        const response = await apiClient("get", "/v1/lens-products/dropdown");
        return response;
    } catch (error) {
        throw new Error(
            error.response?.data?.message || "Failed to fetch lens products"
        );
    }
};

/**
 * Get dropdown options for lens categories
 */
export const getLensCategoriesDropdown = async () => {
    try {
        const response = await apiClient("get", "/v1/lens-categories/dropdown");
        return response;
    } catch (error) {
        throw new Error(
            error.response?.data?.message || "Failed to fetch lens categories"
        );
    }
};

/**
 * Get dropdown options for lens types
 */
export const getLensTypesDropdown = async () => {
    try {
        const response = await apiClient("get", "/v1/lens-types/dropdown");
        return response;
    } catch (error) {
        throw new Error(
            error.response?.data?.message || "Failed to fetch lens types"
        );
    }
};

/**
 * Get dropdown options for lens dia
 */
export const getLensDiaDropdown = async () => {
    try {
        const response = await apiClient("get", "/lens-dias/dropdown");
        return response;
    } catch (error) {
        throw new Error(
            error.response?.data?.message || "Failed to fetch lens dia options"
        );
    }
};

/**
 * Get dropdown options for lens fittings
 */
export const getLensFittingsDropdown = async () => {
    try {
        const response = await apiClient("get", "/lens-fittings/dropdown");
        return response;
    } catch (error) {
        throw new Error(
            error.response?.data?.message || "Failed to fetch lens fittings"
        );
    }
};

/**
 * Get dropdown options for lens coatings
 */
export const getLensCoatingsDropdown = async () => {
    try {
        const response = await apiClient("get", "/v1/lens-coatings/dropdown");
        return response;
    } catch (error) {
        throw new Error(
            error.response?.data?.message || "Failed to fetch lens coatings"
        );
    }
};

/**
 * Get dropdown options for lens materials
 */
export const getLensMaterialsDropdown = async () => {
    try {
        const response = await apiClient("get", "/v1/lens-materials/dropdown");
        return response;
    } catch (error) {
        throw new Error(
            error.response?.data?.message || "Failed to fetch lens materials"
        );
    }
};

/**
 * Get dropdown options for lens tintings
 * @param {Object} filters - Optional filters { name, short_name }
 */
export const getLensTintingsDropdown = async (filters = {}) => {
    try {
        const params = {};
        if (filters.name) params.name = filters.name;
        if (filters.short_name) params.short_name = filters.short_name;

        const response = await apiClient("get", "/v1/lens-tintings/dropdown", { params });
        return response;
    } catch (error) {
        throw new Error(
            error.response?.data?.message || "Failed to fetch lens tintings"
        );
    }
};

/**
 * Get dropdown options for users (for assigned person)
 */
export const getUsersDropdown = async () => {
    try {
        const response = await apiClient("get", "/user-master/dropdown");
        return response;
    } catch (error) {
        throw new Error(
            error.response?.data?.message || "Failed to fetch users"
        );
    }
};

/**
 * Get lens product details by ID including min/max ranges and extra charges
 */
export const getLensProductById = async (lensId) => {
    try {
        const response = await apiClient("get", `/v1/lens-products/${lensId}`);
        return response;
    } catch (error) {
        throw new Error(
            error.response?.data?.message || "Failed to fetch lens product details"
        );
    }
};

/**
 * Get fitting details by ID including fitting price
 */
export const getFittingById = async (fittingId) => {
    try {
        const response = await apiClient("get", `/lens-fittings/${fittingId}`);
        return response;
    } catch (error) {
        throw new Error(
            error.response?.data?.message || "Failed to fetch fitting details"
        );
    }
};

/**
 * Get tinting details by ID including tinting price
 */
export const getTintingById = async (tintingId) => {
    try {
        const response = await apiClient("get", `/v1/lens-tintings/${tintingId}`);
        return response;
    } catch (error) {
        throw new Error(
            error.response?.data?.message || "Failed to fetch tinting details"
        );
    }
};

/**
 * Get dropdown options for sale orders
 */
export const getSaleOrdersDropdown = async () => {
    try {
        const response = await apiClient("get", "/sale-orders/dropdown");
        return response;
    } catch (error) {
        throw new Error(
            error.response?.data?.message || "Failed to fetch sale orders"
        );
    }
};
/**
 * Get lens products dropdown filtered by type and category
 */
export const getLensProductsFiltered = async (typeId, categoryId) => {
    try {
        const params = new URLSearchParams();
        if (typeId) params.append("type_id", typeId);
        if (categoryId) params.append("category_id", categoryId);
        const response = await apiClient("get", `/v1/lens-products/dropdown?${params.toString()}`);
        return response;
    } catch (error) {
        throw new Error(
            error.response?.data?.message || "Failed to fetch filtered lens products"
        );
    }
};

/**
 * Get coatings available for a specific lens product (via LensPriceMaster)
 */
/**
 * Close an existing sale order and create a new duplicate as its parent
 */
export const closeAndCreateSaleOrder = async (id) => {
    try {
        const response = await apiClient("post", `/sale-orders/${id}/close-and-create`);
        return response;
    } catch (error) {
        throw new Error(
            error.response?.data?.message || "Failed to close and create sale order"
        );
    }
};

export const getLensCoatingsByLensProduct = async (lensId) => {
    try {
        const response = await apiClient("get", `/v1/lens-coatings/by-lens-product?lens_id=${lensId}`);
        return response;
    } catch (error) {
        throw new Error(
            error.response?.data?.message || "Failed to fetch coatings for lens product"
        );
    }
};