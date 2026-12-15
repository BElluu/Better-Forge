# @better-forge/ui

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

## 0.4.0

### Minor Changes

- 52383cf: Add an `ssoSections` option to `UsersPage`: a product's own sections in the Single sign-on dialog (say, who gets an account on a first sign-in), opened from the icon strip beside the form like the sections of a monitor, the first one open at once. The dialog's one Save button saves them together with the provider settings, with one password or SSO confirmation, and checks them before anything is saved. The dialog's Options (accepting providers without `email_verified`, disabling password sign-in) moved into the strip too; a product places them with `'options'` among its sections.

## 0.3.0

### Minor Changes

- c731858: The shared pages pass their texts through `uiText`, which calls the `translate` option of `configureUi`, so a product can show them in another language. Without `translate` nothing changes.

## 0.2.0

### Patch Changes

- Updated dependencies [81db866]
  - @better-forge/contracts@0.2.0

## 0.1.1

### Patch Changes

- Updated dependencies [b6b39fb]
  - @better-forge/contracts@0.1.1
