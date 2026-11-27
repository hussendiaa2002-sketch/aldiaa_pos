# Security Specification — الضياء POS Firestore Rules

## 1. Data Invariants
1. Every store root document `/stores/{storeId}` belongs strictly to the authenticated, email-verified user whose `request.auth.uid == storeId` (with `ownerUid == request.auth.uid` immutable after creation).
2. Every subcollection document (`staff`, `products`, `invoices`, `debts`, `movements`, `heldCarts`) requires the parent `/stores/{storeId}` document to exist (`exists(...)`), enforces `ownerUid == storeId`, and validates document IDs with `isValidId()`.
3. Staff accounts (`/stores/{storeId}/staff/{staffId}`) store only salted PBKDF2 password hashes (`passwordHash`) and are strictly private to the store owner (`request.auth.uid == storeId`).
4. Completed invoices cannot be altered once `status == 'refunded'` (Terminal State Locking), and closed debts (`paid` / `cancelled`) cannot be modified further.
5. Stock movements (`/stores/{storeId}/movements/{movementId}`) are append-only (`allow update: if false`).
6. All `createdAt` and `updatedAt` timestamps are verified against server `request.time`.

## 2. Dirty Dozen Attack Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read/write to `/stores/uid1/products/prd1`.
2. Unverified email user (`email_verified: false`) attempting to create `/stores/uid1`.
3. Cross-tenant read/list of `/stores/victimUid/staff` by `attackerUid`.
4. Identity spoofing: creating `/stores/attackerUid/products/prd1` with `ownerUid: "victimUid"`.
5. Shadow field injection: creating a product with an extra ghost field `isFree: true`.
6. Path ID poisoning: creating `/stores/uid1/products/bad$id` or 500-char ID.
7. Oversized string DoS: setting `product.name` to 1000+ characters.
8. Negative price/stock injection: creating a product with `price: -10` or `stock: -5`.
9. Client timestamp forgery: creating an invoice with backdated `createdAt` (`!= request.time`).
10. Terminal state bypass: updating a `refunded` invoice back to `completed`.
11. Unbounded array injection: writing `items` with > 100 entries on an invoice.
12. Query scraping: listing `/stores/victimUid/invoices` without owning `storeId`.
