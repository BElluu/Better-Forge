import type { FastifyInstance } from 'fastify'
import { and, eq } from 'drizzle-orm'
import { PERSONAL_TOKEN_DEFAULT_DAYS, PERSONAL_TOKEN_MAX_DAYS, tokenAllows } from '@better-forge/contracts'
import { personalTokens, users } from './tables.js'
import { requestIdentity } from './middleware.js'
import type { AuthOptions } from './context.js'
import type { ApiTokens } from './apiTokens.js'
import type { IdentityConfirmation } from './identityConfirmation.js'
import type { PersonalTokens } from './personalTokens.js'

const MAX_NAME_LENGTH = 80

const DAY_MS = 24 * 60 * 60 * 1000

type TokenRow = typeof personalTokens.$inferSelect

export function createPersonalTokenRoutes(ctx: AuthOptions, apiTokens: ApiTokens, tokens: PersonalTokens, identityConfirmation: IdentityConfirmation) {
  const { db, audit } = ctx
  const hooks = ctx.hooks ?? {}
  const { parseScopes } = apiTokens
  const { confirmIdentity } = identityConfirmation

  function publicToken(row: TokenRow) {
    const { tokenHash: _tokenHash, scopes, ...rest } = row
    return { ...rest, scopes: parseScopes(scopes) }
  }

  async function revoke(row: TokenRow, who: ReturnType<typeof audit.actor>) {
    await db.delete(personalTokens).where(eq(personalTokens.id, row.id))
    // A live event stream opened with the token must not outlast it.
    hooks.onSessionsRevoked?.({ sessionId: `personal-token:${row.id}` })
    await audit.write(who, 'delete', 'personal_token', row.id, row.name,
      audit.snapshot({ name: row.name, permissions: parseScopes(row.scopes).join(', '), prefix: row.prefix }))
  }

  /** A token never reaches these routes: one that could mint tokens would renew itself and outlive its expiry. */
  async function sessionOnly(req: Parameters<typeof requestIdentity>[0], reply: { code(n: number): { send(body: unknown): unknown } }) {
    if (requestIdentity(req).apiToken) return reply.code(403).send({ error: 'Personal tokens are managed from a signed-in session' })
  }

  /** The signed-in user's own tokens. */
  async function ownRoutes(app: FastifyInstance) {
    app.addHook('preHandler', sessionOnly as never)

    app.get('/', async (req) => {
      const rows = await db.select().from(personalTokens).where(eq(personalTokens.userId, requestIdentity(req).userId))
      return rows.map(publicToken)
    })

    app.post<{ Body: { name?: unknown; scopes?: unknown; expiresInDays?: unknown; currentPassword?: unknown } }>('/', {
      config: { rateLimit: ctx.rateLimits.sensitiveAction },
    }, async (req, reply) => {
      const identity = requestIdentity(req)
      if (!tokens.enabled || tokens.roleScopes(identity.role).length === 0) {
        return reply.code(403).send({ error: 'Your role cannot have personal tokens' })
      }
      const { name, scopes: requested, expiresInDays = PERSONAL_TOKEN_DEFAULT_DAYS } = req.body ?? {}
      if (typeof name !== 'string' || !name.trim() || name.trim().length > MAX_NAME_LENGTH) {
        return reply.code(400).send({ error: `Name is required (up to ${MAX_NAME_LENGTH} characters)` })
      }
      const scopes = ctx.tokens.normalize(requested)
      if (!scopes) return reply.code(400).send({ error: 'scopes must be a list with at least one known permission' })
      const allowed = tokens.roleScopes(identity.role)
      if (!scopes.every((scope) => tokenAllows(allowed, scope))) {
        return reply.code(400).send({ error: 'A token cannot hold a permission your role does not have' })
      }
      if (!Number.isInteger(expiresInDays) || (expiresInDays as number) < 1 || (expiresInDays as number) > PERSONAL_TOKEN_MAX_DAYS) {
        return reply.code(400).send({ error: `expiresInDays must be a whole number from 1 to ${PERSONAL_TOKEN_MAX_DAYS}; a personal token always expires` })
      }
      if (!await confirmIdentity(identity, req.body?.currentPassword, reply)) return reply

      const now = Date.now()
      const generated = tokens.generatePersonalToken()
      const row = (await db.insert(personalTokens).values({
        userId: identity.userId,
        name: name.trim(),
        tokenHash: generated.hash,
        prefix: generated.prefix,
        scopes: JSON.stringify(scopes),
        createdAt: now,
        expiresAt: now + (expiresInDays as number) * DAY_MS,
      }).returning())[0]!
      await audit.write(audit.actor(identity), 'create', 'personal_token', row.id, row.name,
        audit.snapshot({ name: row.name, permissions: scopes.join(', '), prefix: row.prefix, expiresAt: row.expiresAt }))
      // The only time the plaintext token leaves the server.
      return { ...publicToken(row), token: generated.token }
    })

    app.delete<{ Params: { id: string } }>('/:id', async (req, reply) => {
      const identity = requestIdentity(req)
      const id = Number(req.params.id)
      const existing = Number.isSafeInteger(id)
        ? (await db.select().from(personalTokens).where(and(eq(personalTokens.id, id), eq(personalTokens.userId, identity.userId))))[0]
        : undefined
      if (!existing) return reply.code(404).send({ error: 'Not found' })
      await revoke(existing, audit.actor(identity))
      return reply.code(204).send()
    })
  }

  /** Every user's tokens, for an administrator to see and revoke. Creating one for somebody else is not possible. */
  async function adminRoutes(app: FastifyInstance) {
    app.addHook('preHandler', sessionOnly as never)

    app.get('/', async () => {
      // Two queries: the driver maps the columns of a join by position and mixes the tables up.
      const [rows, owners] = await Promise.all([db.select().from(personalTokens), db.select({ id: users.id, email: users.email }).from(users)])
      const emails = new Map(owners.map((owner) => [owner.id, owner.email]))
      return rows.map((token) => ({ ...publicToken(token), userEmail: emails.get(token.userId) ?? '' }))
    })

    app.delete<{ Params: { id: string } }>('/:id', async (req, reply) => {
      const id = Number(req.params.id)
      const existing = Number.isSafeInteger(id) ? (await db.select().from(personalTokens).where(eq(personalTokens.id, id)))[0] : undefined
      if (!existing) return reply.code(404).send({ error: 'Not found' })
      await revoke(existing, audit.actor(requestIdentity(req)))
      return reply.code(204).send()
    })
  }

  return { ownRoutes, adminRoutes }
}
