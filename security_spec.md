# Security Specification — Kalahari Dispatch Firestore Rules

## 1. Data Invariants
1. Every domain document (`vehicles`, `drivers`, `trips`, `documents`, `complianceAlerts`, `actionLogs`) MUST carry an immutable `ownerId` matching `request.auth.uid`.
2. Private PII (`users/{userId}` email/profile and `drivers/{driverId}` WhatsApp phone numbers) is strictly owner-only on `get` and `list`.
3. `actionLogs` are append-only: once created, users cannot update or delete audit history.
4. `documents` reach a terminal locked state once `billingStage == 'DISPATCHER_APPROVED_BILLING'`, rejecting further updates.
5. Every document ID matches `^[a-zA-Z0-9_\-]+$` and is `<= 128` chars.
6. Every string field enforces `.size()` limits to prevent storage exhaustion.
7. Every `allow list` rule enforces `resource.data.ownerId == request.auth.uid` (no blanket signed-in reads).
8. Every `allow update` wraps its action branches inside the entity's `isValid[Entity]` validator and uses `affectedKeys().hasOnly(...)`.

## 2. Dirty Dozen Adversarial Payloads
1. Unauthenticated read on `/trips/trip-1` → `PERMISSION_DENIED`
2. Cross-tenant `get` on `/vehicles/veh-other` owned by another UID → `PERMISSION_DENIED`
3. Unscoped `list` query on `/documents` without `where('ownerId', '==', uid)` → `PERMISSION_DENIED`
4. Identity spoofing `create` on `/trips/t1` with `ownerId: 'victim'` → `PERMISSION_DENIED`
5. Shadow field injection `create` on `/vehicles/v1` with `isAdmin: true` → `PERMISSION_DENIED`
6. Path ID poisoning `create` on `/trips/bad$id!!` → `PERMISSION_DENIED`
7. Oversized string `create` on `/actionLogs/l1` with 2KB `summary` → `PERMISSION_DENIED`
8. Terminal state mutation `update` on `/documents/d1` where `existing().billingStage == 'DISPATCHER_APPROVED_BILLING'` → `PERMISSION_DENIED`
9. Immutable field tamper `update` on `/trips/t1` changing `ownerId` → `PERMISSION_DENIED`
10. Value poisoning `update` on `/trips/t1` setting `bursStatus: 'INVALID_STATUS'` → `PERMISSION_DENIED`
11. Audit log tampering `update` or `delete` on `/actionLogs/l1` → `PERMISSION_DENIED`
12. Unverified email write `create` on `/drivers/d1` with `email_verified: false` → `PERMISSION_DENIED`
