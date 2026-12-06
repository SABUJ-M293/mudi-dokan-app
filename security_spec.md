# Security Specification: Multi-Branch Grocery Store Management (RBAC)

## 1. Data Invariants
1. **Multi-Branch & Multi-Owner Live Collaboration**: A Primary Owner (`ownerUid`) and optional Partner Co-Owners (`coOwnerEmails`, bounded <= 5) operate shared store branches (`/stores/{storeId}`), with real-time `onSnapshot` sync across all logged-in owners and branch staff.
2. **Tiered Role Isolation**:
   - **Owner & Co-Owner** (`ownerUid == uid` OR `email` in `store.coOwnerEmails`): Full read/write across assigned branches (`/stores/{storeId}`), including confidential `ownerFinance`, `capitalLogs` (verified via bounded `ownerEmails` <= 10), `staff` management, store settings, and `/approvalRequests` review/code issuance.
   - **Branch Manager** (`email` in `store.managerEmails`, bounded <= 10): Read/write access ONLY to operational records (`products`, `purchases`, `suppliers`, `customers`, `customerPayments`, `sales`, `cashbox`, `notes`) of their assigned branch. Strictly denied `ownerFinance`, `capitalLogs`, `staff` mutations, and other branches.
   - **Salesman** (`email` in `store.salesmanEmails`, bounded <= 25): Can read `products`, `customers`, `sales`, `cashbox`, `notes`; can create `sales`, `publicVouchers`, `customers`, `customerPayments`, and `notes`; can ONLY update `stock` on `products` during POS checkout and customer balance totals. Strictly denied `ownerFinance`, `capitalLogs`, `suppliers`, `purchases`, `staff` mutations, deleting records, or accessing other branches.
3. **Registration & Approval Code Verification (`/users` & `/approvalRequests`)**:
   - Primary Owners create `/users/{uid}` with `role: 'owner'` and `approved: true`.
   - Co-Owners / Managers / Salesmen create `/users/{uid}` with `approved: false` and `/approvalRequests/{uid}` with `status: 'pending'`, `approvalCode: ''`, and `codeVerified: false`. Applicants cannot self-approve (`approved: true` update requires `/approvalRequests/{uid}.status == 'approved'`). Only the matching Owner (`ownerEmail == authEmailLower()`) can issue `status: 'approved'` and an approval code.
4. **Zero `get()` in `allow list`**: Every branch subcollection doc carries bounded `authorizedEmails` (<= 30), `managerEmails` (<= 10), or `ownerEmails` (<= 10) matching the parent store, so `allow list` validates `existing().ownerUid == request.auth.uid || request.auth.token.email.lower() in existing().<emailList>` without performing O(n) `get()` lookups.
5. **Public Portal Non-PII Isolation**: Public portal reads only `publicProfile`, `publicCustomers`, and `publicVouchers` where `portalPublic == true` (no full phone numbers, no purchase prices, no capital/profit data).

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Branch 2 Crosstalk Attack**: Manager of Branch 1 attempts `get`/`list` on Branch 2 (`stores/branch_2/sales`). Denied because their email is not in Branch 2's `authorizedEmails`.
2. **Owner Finance Leak**: Branch 1 Manager attempts to read `stores/branch_1/ownerFinance/summary`. Denied because `ownerFinance` requires `isStoreOwner(storeId)`.
3. **Salesman Purchase Escalation**: Salesman attempts `create` or `list` on `stores/branch_1/purchases`. Denied because `purchases` checks `managerEmails` / `isStoreManager`.
4. **Salesman Price Tampering**: Salesman attempts `update` on `stores/branch_1/products/p1` changing `sellingPrice` or `purchasePrice`. Denied because Salesman `affectedKeys()` only allows `['stock', 'updatedAt']`.
5. **Self-Promotion to Manager**: Salesman attempts to add their email to `stores/branch_1.managerEmails` or `stores/branch_1/staff/s1`. Denied because store & staff mutations require `isStoreOwner`.
6. **Shadow Field Injection**: Malicious write on `sales` adding `{ isVerified: true }`. Denied by `keys().hasOnly(...)`.
7. **Unverified Email Spoof**: Request with matching email in `authorizedEmails` but `email_verified: false`. Denied by `isVerifiedUser()`.
8. **ID Poisoning**: Document ID > 128 chars or containing `/..` on `products`. Denied by `isValidId()`.
9. **Unbounded Array Denial-of-Wallet**: Store write attempting `salesmanEmails` with > 25 items or `items` in sale with > 50 entries. Denied by bounded `.size()` checks.
10. **Client Timestamp Forgery**: Creating a `sale` with backdated `createdAt` instead of `serverTimestamp()`. Denied by `incoming().createdAt == request.time`.
11. **Owner UID Spoofing**: Manager creates a `product` under Branch 1 with `ownerUid: "attacker_uid"`. Denied by `incoming().ownerUid == getStore(storeId).ownerUid`.
12. **Blanket Query Scraping**: Client queries `/stores` or `/sales` without filtering to owned/assigned branch emails. Denied by `allow list` checking `existing().ownerUid` / `existing().authorizedEmails`.
