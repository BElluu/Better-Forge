# @better-forge/auth

## 0.5.0

### Minor Changes

- 0d7d561: Add personal access tokens: a second kind of token that belongs to a user and acts with their role. Opt in with `personalTokens: { prefix, roleScopes }` in `createAuth`.

  - `contracts`: `TokenKind`, `PERSONAL_TOKEN_DEFAULT_DAYS` (30) and `PERSONAL_TOKEN_MAX_DAYS` (365), the `personal_token` audit entity and `AuditLogEntry.via`.
  - `audit`: the `audit_log.via` column. `actor(identity)` of a personal token names the user and sets `via` to `personal token "<name>" (#id)`.
  - `auth`: the `personal_tokens` table (deleted with the user), `AuthIdentity.apiToken.kind` (`'api'` or `'personal'`, so every restriction on tokens applies), scopes narrowed to the user's current role on every request, the routes `personalTokens` and `personalTokensAdmin`, revocation when the user changes their password or turns off two-factor, signs out everywhere, or an administrator resets either, and a check that the two prefixes do not overlap. `consumeApiTokenBudget` takes a string or a number as the key, so the two kinds do not share a limit.
  - `mcp`: `authenticate` may throw `McpAuthError` to tell the caller why a token is refused.
  - `ui`: `PersonalTokensPage` (a user's own tokens, limited by `roleScopes`), a personal tokens button per user on `UsersPage` (`personalTokens` option) that lists a user's tokens and revokes them, and `TokenPermissions` shared with the API tokens page. The audit log page shows `via` under the user. `SettingsPage` takes `actions`, buttons in its header.

### Patch Changes

- Updated dependencies [0d7d561]
  - @better-forge/contracts@0.3.0
  - @better-forge/audit@0.3.0

## 0.4.1

### Patch Changes

- e3022b3: `resolveUnknownSsoUser` may return a `reason`, the rule that gave the role. It is recorded as `rule` with the account created by SSO in the audit log, and shown in the test sign-in result.

## 0.4.0

### Minor Changes

- 126754e: `resolveUnknownSsoUser` receives the ID token claims and the `returnTo` of the sign-in. **Security-relevant:** the library no longer refuses `admin` for an account created by SSO, so a hook that passes a role through must enforce its own rules. `OidcTestResult` reports the `role` a test sign-in would create.

## 0.3.0

### Minor Changes

- dd295c6: Add a `fetch` option to `createAuth`: it sends the requests to the SSO provider (discovery, token exchange, keys), so a product can route them through an outbound proxy.

## 0.2.0

### Patch Changes

- Updated dependencies [81db866]
  - @better-forge/contracts@0.2.0
  - @better-forge/audit@0.2.0
  - @better-forge/db@0.2.0

## 0.1.1

### Patch Changes

- Updated dependencies [b6b39fb]
  - @better-forge/contracts@0.1.1
  - @better-forge/audit@0.1.1
  - @better-forge/db@0.1.1
