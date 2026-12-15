# @better-forge/auth

Users, sessions, 2FA, SSO/OIDC, roles, API tokens and sign-in routes.

Status: skeleton. Depends on: `@better-forge/db`, `@better-forge/audit`.

## Creating accounts at the first SSO sign-in

Without a hook an SSO sign-in only matches an existing user. `hooks.resolveUnknownSsoUser({ email, subject, issuer, claims, returnTo })` lets the application create one: return `{ role }` to create the account, `null` to refuse.

- It is called only after the ID token was validated, the email is present and verified, and no user matches.
- `claims` are the validated ID token claims, for mapping groups to a role. `returnTo` is the `returnTargets` entry the sign-in started with; the browser picks it, so use it to tell which sign-in page was used, not to decide who to trust.
- Any registered role may be returned, `admin` included; an unregistered one refuses the sign-in. The library does not limit what the hook grants, so the application enforces its own rules (an email-domain allow-list, an exact group match, no default role when nothing matches).
- The role is set when the account is created. Later sign-ins, and a change of groups at the provider, do not change it.
- Return `reason` to say which rule gave the role; it is written to the audit log as `rule` next to the role, and the test sign-in shows it.
- The hook is not called for confirmations. The test sign-in runs it without `returnTo` and reports the role in `OidcTestResult.role`.

## Personal tokens

An API token belongs to the installation. A personal token belongs to a user: it acts as them, with their email and role, and an audit entry names the user as the actor and the token in `via`. It is opt-in:

```ts
createAuth({
  apiTokenPrefix: 'app_',
  personalTokens: { prefix: 'apppat_', roleScopes: (role) => scopesOf(role) },
  ...
})
```

- The prefixes must differ and neither may start with the other; `createAuth` throws otherwise. Without `personalTokens` no such token is accepted and the routes refuse to make one.
- The identity of a request made with one has `apiToken.kind === 'personal'` (an API token has `'api'`), so every restriction on tokens applies to it. Its `scopes` are what the token holds and the user's role allows **now**, worked out on every request: a role that is lowered or changed narrows the token at once, and a deleted user's token stops working. Ids of the two kinds overlap; tell them apart by `kind`.
- `roleScopes(role)` gives what a role may hand to a token (permissions of the token catalogue); a role with none cannot have a token. A token can hold at most that, and never more than it was created with.
- A personal token always expires: 30 days by default, 365 at most (`PERSONAL_TOKEN_DEFAULT_DAYS`, `PERSONAL_TOKEN_MAX_DAYS` in `@better-forge/contracts`). It is made from a session only, after the user confirmed who they are, and never by another token.
- `routes.personalTokens` is the signed-in user's own list (`GET /`, `POST /`, `DELETE /:id`). `routes.personalTokensAdmin` lists everybody's with `userEmail` and revokes one; nobody can make a token for somebody else. Mount both in a group with `noTokens`; they answer 403 to a token anyway.
- Deleting a user deletes their tokens. The user changing their own password, turning off their own two-factor sign-in or signing out everywhere, and an administrator resetting a user's password or two-factor sign-in, revoke the user's tokens (one audit entry each) and fires `onSessionsRevoked({ userId })`; revoking one token fires it with `sessionId: 'personal-token:<id>'`.
- A personal token skips single sign-on and two-factor, as an API token does: its expiry, the confirmation when it is made and the administrator's list limit that. A user removed only at the identity provider keeps a working token until it expires or the account is deleted here.
