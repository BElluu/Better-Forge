import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, it } from 'node:test'
import bcrypt from 'bcryptjs'
import cookie from '@fastify/cookie'
// Loaded for the `user` property it adds to a request.
import jwt from '@fastify/jwt'
import Fastify, { type FastifyInstance, type InjectOptions } from 'fastify'
import { eq } from 'drizzle-orm'
import { auditDbModule, auditLog, createAudit } from '@better-forge/audit'
import { acceptApiTokens, authDbModule, belongsTo, createAuth, createRoleRegistry, createTokenCatalogue, personalTokens, users, type Auth, type AuthIdentity, type AuthOptions } from '@better-forge/auth'
import { openDatabase, runMigrations, type Database } from '@better-forge/db'

const catalogue = createTokenCatalogue({
  resources: [
    { key: 'notes', label: 'Notes', description: 'Notes', levels: ['read', 'write'] },
    { key: 'stats', label: 'Stats', description: 'Stats', levels: ['read'] },
  ],
  extraScopes: [],
})

const ROLE_SCOPES: Record<string, string[]> = {
  admin: ['notes:read', 'notes:write', 'stats:read'],
  editor: ['notes:read', 'notes:write'],
  reader: ['notes:read', 'stats:read'],
  guest: [],
}

let database: Database<Record<string, unknown>>
let auth: Auth
let revoked: unknown[]
let app: FastifyInstance

function build(overrides: Partial<AuthOptions> = {}): Auth {
  const roles = createRoleRegistry()
  roles.register(['editor', 'reader', 'guest'], { fallback: 'guest', defaultForNewUsers: 'reader' })
  return createAuth({
    db: database.db, sqlite: database.sqlite,
    audit: createAudit({ db: database.db }),
    roles,
    tokens: catalogue,
    secretBox: { encrypt: (s) => s, decrypt: (s) => s },
    cookies: { session: 's', csrf: 'c', oidcFlow: 'f', twoFactorChallenge: 't' },
    apiTokenPrefix: 'tst_',
    personalTokens: { prefix: 'tstpat_', roleScopes: (role) => ROLE_SCOPES[role] ?? [] },
    totpIssuer: 'Test', basePath: '/auth',
    urls: { signIn: '/login', home: '/', ssoConfirm: '/c', ssoTest: '/t' },
    publicUrl: () => '', secureCookies: () => false,
    rateLimits: { signIn: { max: 10, timeWindow: 1000 }, sensitiveAction: { max: 10, timeWindow: 1000 } },
    hooks: { onSessionsRevoked: (match) => { revoked.push(match) } },
    ...overrides,
  })
}

async function addUser(email: string, role: string): Promise<number> {
  return (await database.db.insert(users).values({
    email, role, passwordHash: bcrypt.hashSync('pw-pw-pw-pw', 4), createdAt: Date.now(),
  }).returning({ id: users.id }))[0]!.id
}

const CSRF = 'csrf-value'

/** The signed-in session of a user, as the sign-in routes would have attached it (with its row, so the CSRF check passes). */
function session(userId: number, email: string, role: string): AuthIdentity {
  const sessionId = `sess-${userId}`
  const now = Date.now()
  database.sqlite.prepare('INSERT OR IGNORE INTO auth_sessions (id, user_id, csrf_token_hash, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(sessionId, userId, createHash('sha256').update(CSRF).digest('hex'), now, now, now + 3_600_000)
  return { userId, email, role, sessionId, mustChangePassword: false, twoFactorEnabled: false, authMethod: 'password' }
}

/** A request from the browser: the CSRF cookie and header every session request carries. A Bearer request ignores them. */
function send(request: string | InjectOptions) {
  const options = typeof request === 'string' ? { url: request } : request
  return app.inject({ ...options, headers: { cookie: `c=${CSRF}`, 'x-csrf-token': CSRF, ...options.headers } })
}

/** An app with a notes part, an accounts group no token may reach, and the personal token routes behind a fake session. */
async function buildApp(as: () => AuthIdentity | null): Promise<FastifyInstance> {
  const server = Fastify({ logger: false })
  await server.register(cookie)
  await server.register(jwt, { secret: 'test-secret-with-sufficient-entropy' })
  server.addHook('onRequest', async (req) => { const who = as(); if (who && !req.headers.authorization) req.user = who })
  await server.register(async (admin) => {
    acceptApiTokens(admin)
    admin.addHook('preHandler', auth.middleware.requireAuth)
    await admin.register(async (notes) => {
      belongsTo(notes, 'notes')
      notes.get('/notes', async (req) => ({ who: (req.user as AuthIdentity).email, scopes: (req.user as AuthIdentity).apiToken?.scopes }))
      notes.post('/notes', async () => ({ ok: true }))
    })
    await admin.register(async (stats) => {
      belongsTo(stats, 'stats')
      stats.get('/stats', async () => ({ ok: true }))
    })
    await admin.register(async (accounts) => {
      acceptApiTokens(accounts, false)
      await accounts.register(auth.routes.signIn, { prefix: '/auth' })
      await accounts.register(auth.routes.personalTokens, { prefix: '/personal-tokens' })
      await accounts.register(async (scope) => {
        scope.addHook('preHandler', auth.middleware.requireRole('admin'))
        await scope.register(auth.routes.personalTokensAdmin, { prefix: '/all-personal-tokens' })
        await scope.register(auth.routes.users, { prefix: '/users' })
      })
    })
  }, { prefix: '/admin' })
  await server.ready()
  return server
}

async function createToken(server: FastifyInstance, body: Record<string, unknown> = {}) {
  const response = await send({
    method: 'POST', url: '/admin/personal-tokens',
    payload: { name: 'CI', scopes: ['notes:write'], currentPassword: 'pw-pw-pw-pw', ...body },
  })
  return { response, token: (response.json() as { token?: string }).token ?? '' }
}

const bearer = (token: string) => ({ authorization: `Bearer ${token}` })

let current: AuthIdentity | null

beforeEach(async () => {
  database = openDatabase({ path: ':memory:', schema: { ...authDbModule.tables, ...auditDbModule.tables } })
  runMigrations(database.sqlite, [auditDbModule, authDbModule], { log: () => undefined })
  revoked = []
  auth = build()
  current = null
  app = await buildApp(() => current)
})

afterEach(async () => {
  await app.close()
  database.close()
})

describe('personal token prefix', () => {
  it('must not overlap the API token prefix, in either direction', () => {
    assert.throws(() => build({ personalTokens: { prefix: 'tst_pat_', roleScopes: () => [] } }), /must differ/)
    assert.throws(() => build({ apiTokenPrefix: 'tstpat_x', personalTokens: { prefix: 'tstpat_', roleScopes: () => [] } }), /must differ/)
    assert.throws(() => build({ personalTokens: { prefix: '', roleScopes: () => [] } }), /must differ/)
  })
})

describe('creating a token', () => {
  it('stores only the hash, shows the token once, expires in 30 days by default and audits it as the user', async () => {
    const id = await addUser('ed@example.test', 'editor')
    current = session(id, 'ed@example.test', 'editor')
    const { response, token } = await createToken(app)
    assert.equal(response.statusCode, 200)
    assert.match(token, /^tstpat_/)
    const body = response.json() as { expiresAt: number; scopes: string[]; tokenHash?: string }
    assert.equal(body.tokenHash, undefined)
    assert.deepEqual(body.scopes, ['notes:read', 'notes:write'])
    assert.ok(Math.abs(body.expiresAt - (Date.now() + 30 * 86_400_000)) < 60_000)
    const [row] = await database.db.select().from(personalTokens)
    assert.equal(row?.userId, id)
    assert.notEqual(row?.tokenHash, token)
    assert.equal(JSON.stringify(row).includes(token), false)

    const listed = (await send('/admin/personal-tokens')).json() as Array<{ name: string; token?: string }>
    assert.deepEqual(listed.map((t) => [t.name, t.token]), [['CI', undefined]])

    const [entry] = await database.db.select().from(auditLog)
    assert.deepEqual([entry?.userEmail, entry?.entityType, entry?.action], ['ed@example.test', 'personal_token', 'create'])
  })

  it('refuses to create one without the password, with no expiry, for too long, or beyond the role', async () => {
    const id = await addUser('ed@example.test', 'editor')
    current = session(id, 'ed@example.test', 'editor')
    assert.equal((await createToken(app, { currentPassword: 'wrong' })).response.statusCode, 400)
    assert.equal((await createToken(app, { expiresInDays: null })).response.statusCode, 400)
    assert.equal((await createToken(app, { expiresInDays: 366 })).response.statusCode, 400)
    assert.equal((await createToken(app, { expiresInDays: 365 })).response.statusCode, 200)
    const beyond = await createToken(app, { scopes: ['stats:read'] })
    assert.equal(beyond.response.statusCode, 400)
    assert.equal((await database.db.select().from(personalTokens)).length, 1)
  })

  it('is not open to a role that has no permissions, such as a viewer', async () => {
    const id = await addUser('g@example.test', 'guest')
    current = session(id, 'g@example.test', 'guest')
    assert.equal((await createToken(app)).response.statusCode, 403)
  })

  it('is not open to a token, so a token cannot renew itself', async () => {
    const id = await addUser('ed@example.test', 'editor')
    current = session(id, 'ed@example.test', 'editor')
    const { token } = await createToken(app)
    current = null
    const response = await send({ method: 'POST', url: '/admin/personal-tokens', headers: bearer(token), payload: { name: 'x', scopes: ['notes:read'], currentPassword: 'pw-pw-pw-pw' } })
    assert.equal(response.statusCode, 403)
    assert.equal((await send({ url: '/admin/personal-tokens', headers: bearer(token) })).statusCode, 403)
  })
})

describe('using a token', () => {
  it('acts as its user, with the scopes it holds', async () => {
    const id = await addUser('ed@example.test', 'editor')
    current = session(id, 'ed@example.test', 'editor')
    const { token } = await createToken(app, { scopes: ['notes:read'] })
    current = null
    const read = await send({ url: '/admin/notes', headers: bearer(token) })
    assert.deepEqual(read.json(), { who: 'ed@example.test', scopes: ['notes:read'] })
    assert.equal((await send({ method: 'POST', url: '/admin/notes', headers: bearer(token), payload: {} })).statusCode, 403)
    assert.equal((await send({ url: '/admin/stats', headers: bearer(token) })).statusCode, 403)
  })

  it('never reaches a group that refuses tokens, even as an administrator', async () => {
    const id = await addUser('root@example.test', 'admin')
    current = session(id, 'root@example.test', 'admin')
    const { token } = await createToken(app, { scopes: ['notes:read'] })
    current = null
    assert.equal((await send({ url: '/admin/users', headers: bearer(token) })).statusCode, 403)
    assert.equal((await send({ url: '/admin/all-personal-tokens', headers: bearer(token) })).statusCode, 403)
  })

  it('is refused once it expired, and an API token is not read as one', async () => {
    const id = await addUser('ed@example.test', 'editor')
    current = session(id, 'ed@example.test', 'editor')
    const { token } = await createToken(app)
    current = null
    await database.db.update(personalTokens).set({ expiresAt: Date.now() - 1 })
    assert.equal((await send({ url: '/admin/notes', headers: bearer(token) })).statusCode, 401)
    assert.equal((await send({ url: '/admin/notes', headers: bearer('tstpat_unknown') })).statusCode, 401)
  })

  it('is cut down to the role the user has now, on every request', async () => {
    const id = await addUser('ed@example.test', 'editor')
    current = session(id, 'ed@example.test', 'editor')
    const { token } = await createToken(app, { scopes: ['notes:write'] })
    current = null
    assert.equal((await send({ method: 'POST', url: '/admin/notes', headers: bearer(token), payload: {} })).statusCode, 200)

    await database.db.update(users).set({ role: 'reader' }).where(eq(users.id, id))
    assert.equal((await send({ method: 'POST', url: '/admin/notes', headers: bearer(token), payload: {} })).statusCode, 403)
    assert.deepEqual((await send({ url: '/admin/notes', headers: bearer(token) })).json(), { who: 'ed@example.test', scopes: ['notes:read'] })

    await database.db.update(users).set({ role: 'guest' }).where(eq(users.id, id))
    assert.equal((await send({ url: '/admin/notes', headers: bearer(token) })).statusCode, 403)
  })

  it('does not share its rate limit with an API token that has the same number', async () => {
    const { consumeApiTokenBudget } = auth.apiTokens
    for (let i = 0; i < 300; i++) assert.equal(consumeApiTokenBudget(1), true)
    assert.equal(consumeApiTokenBudget(1), false)
    assert.equal(consumeApiTokenBudget('personal:1'), true)
  })
})

describe('ending a token', () => {
  it('stops working when its owner revokes it, and closes what it had open', async () => {
    const id = await addUser('ed@example.test', 'editor')
    current = session(id, 'ed@example.test', 'editor')
    const { token } = await createToken(app)
    const [row] = await database.db.select().from(personalTokens)
    assert.equal((await send({ method: 'DELETE', url: `/admin/personal-tokens/${row!.id}` })).statusCode, 204)
    assert.deepEqual(revoked, [{ sessionId: `personal-token:${row!.id}` }])
    current = null
    assert.equal((await send({ url: '/admin/notes', headers: bearer(token) })).statusCode, 401)
  })

  it('cannot be revoked by another user through the own routes, but an administrator can through the admin ones', async () => {
    const edId = await addUser('ed@example.test', 'editor')
    const otherId = await addUser('other@example.test', 'editor')
    const rootId = await addUser('root@example.test', 'admin')
    current = session(edId, 'ed@example.test', 'editor')
    const { token } = await createToken(app)
    const [row] = await database.db.select().from(personalTokens)

    current = session(otherId, 'other@example.test', 'editor')
    assert.equal((await send({ method: 'DELETE', url: `/admin/personal-tokens/${row!.id}` })).statusCode, 404)
    assert.equal((await send({ url: '/admin/all-personal-tokens' })).statusCode, 403)

    current = session(rootId, 'root@example.test', 'admin')
    const all = (await send('/admin/all-personal-tokens')).json() as Array<{ userEmail: string }>
    assert.deepEqual(all.map((t) => t.userEmail), ['ed@example.test'])
    assert.equal((await send({ method: 'DELETE', url: `/admin/all-personal-tokens/${row!.id}` })).statusCode, 204)
    const entries = await database.db.select().from(auditLog)
    assert.equal(entries.at(-1)?.userEmail, 'root@example.test')

    current = null
    assert.equal((await send({ url: '/admin/notes', headers: bearer(token) })).statusCode, 401)
  })

  it('goes with its user, which also closes the connections that user had', async () => {
    const edId = await addUser('ed@example.test', 'editor')
    const rootId = await addUser('root@example.test', 'admin')
    current = session(edId, 'ed@example.test', 'editor')
    const { token } = await createToken(app)
    current = session(rootId, 'root@example.test', 'admin')
    assert.equal((await send({ method: 'DELETE', url: `/admin/users/${edId}` })).statusCode, 200)
    assert.deepEqual(await database.db.select().from(personalTokens), [])
    assert.ok(revoked.some((match) => (match as { userId?: number }).userId === edId))
    current = null
    assert.equal((await send({ url: '/admin/notes', headers: bearer(token) })).statusCode, 401)
  })

  it('is revoked when its user signs out everywhere or changes their own password, as whoever had the old password may have made it', async () => {
    const id = await addUser('ed@example.test', 'editor')
    current = session(id, 'ed@example.test', 'editor')
    const first = await createToken(app)
    assert.equal((await send({ method: 'POST', url: '/admin/auth/logout-all' })).statusCode, 204)
    assert.deepEqual(await database.db.select().from(personalTokens), [])
    current = null
    assert.equal((await send({ url: '/admin/notes', headers: bearer(first.token) })).statusCode, 401)

    current = session(id, 'ed@example.test', 'editor')
    await createToken(app)
    const changed = await send({ method: 'POST', url: '/admin/auth/change-password', payload: { currentPassword: 'pw-pw-pw-pw', newPassword: 'another-long-password' } })
    assert.equal(changed.statusCode, 200, changed.body)
    assert.deepEqual(await database.db.select().from(personalTokens), [])
    const reasons = (await database.db.select().from(auditLog)).filter((e) => e.entityType === 'personal_token' && e.action === 'delete').map((e) => e.diff)
    assert.ok(reasons.some((diff) => String(diff).includes('logout_all')) && reasons.some((diff) => String(diff).includes('password_change')))
  })

  it('is revoked when an administrator resets the password of its user, and audited as that administrator', async () => {
    const edId = await addUser('ed@example.test', 'editor')
    const rootId = await addUser('root@example.test', 'admin')
    current = session(edId, 'ed@example.test', 'editor')
    const { token } = await createToken(app)
    const other = await createToken(app, { name: 'Second' })
    current = session(rootId, 'root@example.test', 'admin')
    const reset = await send({ method: 'POST', url: `/admin/users/${edId}/reset-password`, payload: { currentPassword: 'pw-pw-pw-pw' } })
    assert.equal(reset.statusCode, 200)
    assert.deepEqual(await database.db.select().from(personalTokens), [])
    const deleted = (await database.db.select().from(auditLog)).filter((e) => e.action === 'delete' && e.entityType === 'personal_token')
    assert.deepEqual(deleted.map((e) => e.userEmail), ['root@example.test', 'root@example.test'])
    current = null
    assert.equal((await send({ url: '/admin/notes', headers: bearer(token) })).statusCode, 401)
    assert.equal((await send({ url: '/admin/notes', headers: bearer(other.token) })).statusCode, 401)
  })

  it('is revoked when an administrator resets the two-factor sign-in of its user', async () => {
    const edId = await addUser('ed@example.test', 'editor')
    const rootId = await addUser('root@example.test', 'admin')
    await database.db.update(users).set({ totpEnabled: 1, totpSecret: 'secret' }).where(eq(users.id, edId))
    current = session(edId, 'ed@example.test', 'editor')
    await createToken(app)
    current = session(rootId, 'root@example.test', 'admin')
    const reset = await send({ method: 'POST', url: `/admin/users/${edId}/reset-2fa`, payload: { currentPassword: 'pw-pw-pw-pw' } })
    assert.equal(reset.statusCode, 200)
    assert.deepEqual(await database.db.select().from(personalTokens), [])
  })
})

describe('the audit trail of what a token does', () => {
  it('names the user as the actor and the token in `via`; an API token keeps its own name and no via', () => {
    const audit = createAudit({ db: database.db })
    const base = { userId: 7, email: 'ed@example.test' }
    assert.deepEqual(audit.actor({ ...base, apiToken: { id: 4, name: 'CI', kind: 'personal', scopes: [] } }),
      { userId: 7, userEmail: 'ed@example.test', via: 'personal token "CI" (#4)' })
    assert.deepEqual(audit.actor({ userId: 0, email: 'token: Hook', apiToken: { id: 4, name: 'Hook', kind: 'api', scopes: [] } }),
      { userId: 0, userEmail: 'token: Hook' })
    assert.deepEqual(audit.actor(base), { userId: 7, userEmail: 'ed@example.test' })
  })

  it('is written with the entry and read back', async () => {
    const audit = createAudit({ db: database.db })
    await audit.write({ userId: 7, userEmail: 'ed@example.test', via: 'personal token "CI" (#4)' }, 'update', 'note', 1, 'First')
    await audit.write({ userId: 7, userEmail: 'ed@example.test' }, 'update', 'note', 1, 'Second')
    const rows = await database.db.select().from(auditLog)
    assert.deepEqual(rows.map((r) => r.via), ['personal token "CI" (#4)', null])
  })
})

describe('without personal tokens', () => {
  it('accepts none, and the routes refuse to make any', async () => {
    await app.close()
    auth = build({ personalTokens: undefined as never })
    app = await buildApp(() => current)
    const id = await addUser('ed@example.test', 'editor')
    current = session(id, 'ed@example.test', 'editor')
    assert.equal((await createToken(app)).response.statusCode, 403)
    current = null
    assert.equal((await send({ url: '/admin/notes', headers: bearer('tstpat_anything') })).statusCode, 401)
  })
})
