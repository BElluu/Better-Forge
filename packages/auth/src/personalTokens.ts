import { randomBytes } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { tokenAllows } from '@better-forge/contracts'
import type { Actor } from '@better-forge/audit'
import { personalTokens, users } from './tables.js'
import type { AuthOptions } from './context.js'
import type { ApiTokens } from './apiTokens.js'

const LAST_USED_RESOLUTION_MS = 60_000

/** A personal token still usable now, with the account it acts for. */
export interface UsablePersonalToken {
  token: typeof personalTokens.$inferSelect
  user: typeof users.$inferSelect
  role: string
  /** What the request may do: the permissions of the token that the user's role still allows. */
  scopes: string[]
}

export function createPersonalTokens(ctx: AuthOptions, apiTokens: ApiTokens) {
  const { db, roles, audit } = ctx
  const hooks = ctx.hooks ?? {}
  const options = ctx.personalTokens
  const { hashApiToken, parseScopes } = apiTokens

  function isPersonalToken(value: string): boolean {
    return !!options && value.startsWith(options.prefix)
  }

  /** What a role may give a token. Empty when the module has no personal tokens. */
  function roleScopes(role: string): readonly string[] {
    return options ? options.roleScopes(role) : []
  }

  /** The permissions of `granted` that `role` has now. Writing a part needs write on the role as well. */
  function effectiveScopes(granted: readonly string[], role: string): string[] {
    const allowed = roleScopes(role)
    return granted.filter((scope) => tokenAllows(allowed, scope))
  }

  /** 256 random bits, so a plain SHA-256 is enough to store them. The plaintext is shown once and never kept. */
  function generatePersonalToken(): { token: string; hash: string; prefix: string } {
    if (!options) throw new Error('Personal tokens are not enabled')
    const token = `${options.prefix}${randomBytes(32).toString('base64url')}`
    return { token, hash: hashApiToken(token), prefix: token.slice(0, options.prefix.length + 6) }
  }

  /** The token and its user when the token may be used right now: it exists, has not expired and its user still exists. */
  async function findUsablePersonalToken(plain: string): Promise<UsablePersonalToken | null> {
    if (!isPersonalToken(plain)) return null
    // Two queries: the driver maps the columns of a join by position and mixes the tables up.
    const token = (await db.select().from(personalTokens).where(eq(personalTokens.tokenHash, hashApiToken(plain))))[0]
    if (!token) return null
    const now = Date.now()
    if (token.expiresAt <= now) return null
    const user = (await db.select().from(users).where(eq(users.id, token.userId)))[0]
    if (!user) return null
    if (token.lastUsedAt === null || now - token.lastUsedAt >= LAST_USED_RESOLUTION_MS) {
      await db.update(personalTokens).set({ lastUsedAt: now }).where(eq(personalTokens.id, token.id))
    }
    const role = roles.normalize(user.role)
    return { token, user, role, scopes: effectiveScopes(parseScopes(token.scopes), role) }
  }

  /**
   * Revokes every personal token of a user, for an event that makes them untrustworthy (an administrator reset the
   * password or the second factor). Each one gets an audit entry; live connections the user had are closed.
   */
  async function revokeUserPersonalTokens(userId: number, who: Actor, reason: string): Promise<number> {
    const rows = await db.delete(personalTokens).where(eq(personalTokens.userId, userId)).returning()
    for (const row of rows) {
      await audit.write(who, 'delete', 'personal_token', row.id, row.name, audit.snapshot({ name: row.name, prefix: row.prefix, reason }))
    }
    if (rows.length > 0) hooks.onSessionsRevoked?.({ userId })
    return rows.length
  }

  return {
    enabled: !!options,
    isPersonalToken,
    roleScopes,
    effectiveScopes,
    generatePersonalToken,
    findUsablePersonalToken,
    revokeUserPersonalTokens,
  }
}

export type PersonalTokens = ReturnType<typeof createPersonalTokens>
