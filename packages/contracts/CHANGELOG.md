# @better-forge/contracts

## 0.3.0

### Minor Changes

- 0d7d561: Add personal access tokens: a second kind of token that belongs to a user and acts with their role. Opt in with `personalTokens: { prefix, roleScopes }` in `createAuth`.

  - `contracts`: `TokenKind`, `PERSONAL_TOKEN_DEFAULT_DAYS` (30) and `PERSONAL_TOKEN_MAX_DAYS` (365), the `personal_token` audit entity and `AuditLogEntry.via`.
  - `audit`: the `audit_log.via` column. `actor(identity)` of a personal token names the user and sets `via` to `personal token "<name>" (#id)`.
  - `auth`: the `personal_tokens` table (deleted with the user), `AuthIdentity.apiToken.kind` (`'api'` or `'personal'`, so every restriction on tokens applies), scopes narrowed to the user's current role on every request, the routes `personalTokens` and `personalTokensAdmin`, revocation when the user changes their password or turns off two-factor, signs out everywhere, or an administrator resets either, and a check that the two prefixes do not overlap. `consumeApiTokenBudget` takes a string or a number as the key, so the two kinds do not share a limit.
  - `mcp`: `authenticate` may throw `McpAuthError` to tell the caller why a token is refused.
  - `ui`: `PersonalTokensPage` (a user's own tokens, limited by `roleScopes`), a personal tokens button per user on `UsersPage` (`personalTokens` option) that lists a user's tokens and revokes them, and `TokenPermissions` shared with the API tokens page. The audit log page shows `via` under the user. `SettingsPage` takes `actions`, buttons in its header.

## 0.2.0

### Minor Changes

- 81db866: Add a Twilio channel type: text messages and voice calls. The recipient may be a placeholder such as `{{phone}}` that the application fills in for each event; the auth token is masked and can come from a vault.

## 0.1.1

### Patch Changes

- b6b39fb: First release made by the Release workflow, with npm provenance.
