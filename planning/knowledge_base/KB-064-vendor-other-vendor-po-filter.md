# KB-064 Vendor Other Vendor flag and PO Lens-supplier filter

Checked **Other Vendor** (`Vendor.other_vendor=true`, default) means Other Vendor. Unchecked means Lens Supplier.

PO add/edit and Raise PO pickers must call `getVendorDropdown({ lensSupplier: true })`. Do not filter Vendor Master, Vendor Payments, PO list filters, or vendor bills.

`POST`/`PUT` purchase orders and `raisePoFromSo` reject Other Vendors with 400 `OTHER_VENDOR_NOT_ALLOWED`. PO edit may keep the current vendor if it was later marked Other Vendor.

Existing vendors migrate to Other Vendor. Uncheck Lens Suppliers in Vendor Master before they appear on new POs.

Refs: PRD-4.44, DD-1.1, SD-1.1, FD-1.1, req-062
