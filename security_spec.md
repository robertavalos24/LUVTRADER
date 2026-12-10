# Security Specification — ShiftSync Trader Firestore Rules

## 1. Data Invariants

1. **Strict Private Ownership (Zero PII Leakage):**
   - `/users/{userId}` stores PII (`email`, `displayName`, `photoURL`) and personal preferences. Only the authenticated, email-verified owner (`request.auth.uid == userId && request.auth.token.email_verified == true`) can `get`, `create`, `update`, or `delete` their own document. `list` on `/users` is strictly forbidden.
2. **Master Gate Parent Integrity:**
   - A `SavedSession` at `/users/{userId}/savedSessions/{sessionId}` cannot exist unless the parent `/users/{userId}` document exists and belongs to `request.auth.uid`.
   - A `GridPage` at `/users/{userId}/savedSessions/{sessionId}/gridPages/{pageId}` cannot exist unless the parent `SavedSession` exists (or is atomically created in the same batch via `existsAfter`) and belongs to `request.auth.uid`.
3. **Immutable Identity & Temporal Integrity:**
   - `uid` (on `UserProfile`), `ownerId` (on `SavedSession` and `GridPage`), `sessionId` (on `GridPage`), and `createdAt` are immutable after creation.
   - `createdAt == request.time` on `create`; `updatedAt == request.time` on both `create` and `update`.
4. **Strict Schema & Volumetric Boundaries:**
   - All document IDs (`userId`, `sessionId`, `pageId`) must satisfy `isValidId()` (`^[a-zA-Z0-9_\-]+$`, max 128 chars).
   - No shadow/ghost keys are allowed on `create` (`hasAll` + `hasOnly`) or `update` (action-based `affectedKeys().hasOnly(...)`).
   - All strings have explicit `.size()` ceilings and `GridPage.rows` is capped at `<= 50` rows with element-type validation on index 0.
5. **Query-Enforced List Boundaries:**
   - `allow list` on `/users/{userId}/savedSessions` and `gridPages` explicitly verifies `resource.data.ownerId == request.auth.uid` in addition to `isOwner(userId)`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must All Return PERMISSION_DENIED)

1. **Unauthenticated Read of User Profile (`GET /users/uid_alice`):** `auth = null`.
2. **Cross-User PII Read (`GET /users/uid_alice` as `uid_bob`):** Authenticated non-owner attempting to read Alice's email/preferences.
3. **Unverified Email Write (`CREATE /users/uid_alice` with `email_verified: false`):** Spoofed/unverified token trying to write user profile.
4. **Identity Spoofing on Create (`CREATE /users/uid_alice/savedSessions/s1` with `ownerId: "uid_bob"`):** Mismatched `ownerId != request.auth.uid`.
5. **Shadow / Ghost Field Injection (`CREATE /users/uid_alice` with extra `isAdmin: true`):** Unexpected field outside `hasOnly` allowlist.
6. **Privilege / Shadow Update (`UPDATE /users/uid_alice` adding `role: "admin"`):** Ghost key injected on update.
7. **Immutable Field Tampering (`UPDATE /users/uid_alice/savedSessions/s1` changing `createdAt` or `ownerId`):** Modifying an immortal field.
8. **Client-Forged Timestamp (`CREATE /users/uid_alice` with `createdAt: "2020-01-01T00:00:00Z"`):** `createdAt != request.time`.
9. **Path ID Poisoning (`CREATE /users/uid_alice/savedSessions/<200-char-junk-id>`):** Violates `isValidId()`.
10. **Value / Resource Poisoning (`UPDATE /users/uid_alice` setting `displayName` to a 500-char string):** Exceeds `maxLength: 120` in `isValidUserProfile()`.
11. **Orphaned GridPage Write (`CREATE /users/uid_alice/savedSessions/nonexistent/gridPages/p0`):** Fails parent `existsAfter` / `exists` Master Gate.
12. **Unbounded / Malformed GridPage Array (`CREATE gridPages/p0` with 51 rows or `rows: ["not-a-map"]`):** Fails Total Array Guarding (`rows.size() <= 50` and `rows[0] is map`).
