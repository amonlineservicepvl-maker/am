# Security Specification: AM Designs & Online Service Centre

## 1. Data Invariants
1. **Role Isolation (Public vs Customer vs Shop Owner)**:
   - Public visitors read `/reviews` (zero PII).
   - Verified Registered Customers (Google email-verified OR Firebase Phone OTP verified `sign_in_provider == 'phone'`) have strictly locked `role: 'customer'` and can read/write ONLY their own `/users/{uid}` profile, create/view/cancel-pending their own `/service_requests/{id}`, and view `/bills` tagged with `customerUid == request.auth.uid`.
   - Shop Owner (`amonlineservicepvl@gmail.com` with `email_verified == true`) exclusively manages `/bills`, `/customer_credits`, `/shop_inventory`, `/nalavariyam_records`, `/service_enquiries`, `/staff_attendance`, `/staff_payslips`, `/shop_staff_profiles`, customer request statuses, and registered customer directory.
   - Public / mobile-only customers can submit validated `Pending` enquiries into `/service_enquiries/{id}`, while `get`/`list`/`update`/`delete` access to customer PII (`customerPhone`, `customerName`) is strictly restricted to the Shop Owner (or matching verified `customerUid`).
2. **Non-Deletable Permanent Financial Bills**: `/bills/{billId}` enforces `allow delete: if false;` so saved customer bills can never be erased once created (only updated/edited via validated `allow update`).
3. **Strict Schema Enforcement & Query Security**: Every write requires exact `hasAll` + `hasOnly` field sets, string length caps, bounded line-item lists (`1..50`), and server timestamps (`request.time`). Every `allow list` on `/bills`, `/service_requests`, and `/service_enquiries` enforces `isShopOwner() || resource.data.customerUid == request.auth.uid` without `get()`/`exists()` inside list rules.
4. **Immutable Fields**: `uid`, `role`, `billNo`, `id`, `docId`, `payslipNo`, `customerUid`, and `createdAtTs` cannot be mutated after creation.

## 2. Adversarial Payloads Rejected (`PERMISSION_DENIED`)
1. Customer attempting to create `/users/{uid}` with `role: 'shop_owner'` or `role: 'admin'`.
2. Customer attempting to read or list `/users/{otherUid}` or `/customer_credits/{phone}`.
3. Customer attempting to query `/bills` without `where('customerUid', '==', uid)` or read walk-in bills (`customerUid == ''`).
4. Customer attempting to create `/service_requests/{id}` with `status: 'Completed'` or spoofed `customerUid`.
5. Customer attempting to update `/service_requests/{id}` status after creation.
6. Unverified email spoof (`email_verified == false`) claiming `amonlineservicepvl@gmail.com`.
7. Public visitor attempting to read `/shop_inventory`, `/customer_credits`, `/bills`, `/staff_attendance`, `/staff_payslips`, or `/shop_staff_profiles`.
8. Shadow field injection (`isAdmin: true`) on any document.
9. Over-length string or out-of-range integer (`rating: 99`, `items.size() > 50`).
10. Forged `createdAtTs` or `updatedAtTs` not matching `request.time`.
11. Any user (even verified Shop Owner) attempting to delete any protected business record (`allow delete: if false;` across all collections).
12. Non-owner attempting to read or write `/staff_attendance`, `/staff_payslips`, `/shop_staff_profiles`, `/admin_settings`, `/shop_services`, `/settlement_*`, `/audit_logs`, `/data_backups`, `/bill_sequences`, or `/bill_payments`.
13. Attempting to store plain-text `password` or `passwordHash` fields in `/admin_settings/{id}` or `/shop_staff_profiles/{id}` (strictly rejected by `keys().hasOnly(...)`).
14. Attempting to mutate immutable `id` or `createdAtTs` on `/admin_settings/{id}` or write an invalid `defaultPaperSize` or out-of-range `defaultGstRate`.
15. Attempting to write over-length `pdfFileName` (>160 chars) or shadow fields while recording a bill PDF reference on `/bills/{billId}`.

