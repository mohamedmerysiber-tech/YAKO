# Security Specification — YAKO

## 1. Data Invariants
1. **Identity Isolation**: Only `mohamedmerysiber@gmail.com` with `email_verified == true` holds Admin privileges. No user can self-assign `admin` or escalate subscription privileges (`subscriptionStatus`, `subscriptionEnd`, `dailyMinutesLimit`, `webSearchLimitPerDay`) on `users/{uid}`.
2. **PII Isolation**: User emails and phone numbers live strictly in `users_private/{uid}`, readable/writable only by the owner or verified Admin.
3. **Unique Transaction Reference**: Creating a `paymentRequests/{requestId}` document requires atomically creating `paymentReferences/{referenceKey}` in the same write batch (`existsAfter`), and `paymentReferences/{referenceKey}` rejects overwrites if it already exists (`!exists(...)`).
4. **Immutable User Fields & Terminal Payment Status**: Students cannot update or delete a `paymentRequest` after creation, nor set an initial `status` other than `"pending"`. Only Admin can transition `pending -> approved | rejected` and clear `screenshotBase64`.
5. **Private Messaging Isolation**: Users can only read and write in `privateThreads/{request.auth.uid}/messages`, with `senderRole == 'user'`. They cannot read or reply to any other user's thread.
6. **Strict Server Timestamps & ID Hardening**: All document IDs match `^[a-zA-Z0-9_\-]+$` (`<= 128` chars), and all `createdAt`/`updatedAt` fields must equal `request.time`.

## 2. The "Dirty Dozen" Attack Payloads (Must Return `PERMISSION_DENIED`)
1. **Self-Subscription Escalation**: Student updates `/users/{uid}` setting `subscriptionStatus: "active"`, `subscriptionEnd: "2099-01-01T00:00:00Z"`.
2. **Ghost Field Injection on Profile**: Student creates `/users/{uid}` with extra field `isAdmin: true`.
3. **Email Spoof Attack**: Attacker signs in with unverified email (`email_verified: false`) matching admin email and reads `/paymentRequests`.
4. **PII Cross-Read**: Student A reads `/users_private/{studentB_uid}`.
5. **Offer Manipulation by Student**: Student creates or updates `/offers/free_forever` with `priceFcfa: 0`.
6. **Payment Network Hijack**: Student updates `/paymentNetworks/wave` replacing `phoneNumber` with their own number.
7. **Pre-Approved Payment Request**: Student creates `/paymentRequests/req1` with `status: "approved"`.
8. **Duplicate Reference Replay**: Student creates `/paymentRequests/req2` referencing an already-used `paymentReferences/REF123`.
9. **Oversized Screenshot DoS**: Student creates `/paymentRequests/req3` with `screenshotBase64` exceeding 220,000 characters.
10. **Blanket List Scraping**: Student runs `list` on `/paymentRequests` without `where("userId", "==", uid)` or attempts to list `/users_private`.
11. **Private Thread Impersonation**: Student A writes to `/privateThreads/{studentB_uid}/messages/msg1` or sets `senderRole: "admin"`.
12. **Client Timestamp Forgery**: Student creates `/quizzes/q1` with a forged `createdAt` in the past instead of `serverTimestamp()` (`request.time`).
