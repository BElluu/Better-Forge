import { useId, useState, type ReactNode } from 'react'
import { PERSONAL_TOKEN_DEFAULT_DAYS, PERSONAL_TOKEN_MAX_DAYS, type TokenPreset, type TokenResource } from '@better-forge/contracts'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../api/client'
import { uiText } from '../config'
import { formatDate } from '../lib/dateFormat'
import { ConfirmIdentityModal } from '../components/ConfirmIdentityModal'
import { ConfirmModal } from '../components/ConfirmModal'
import { CopyButton } from '../components/CopyButton'
import { ModalFooter, ModalHeader, ModalShell } from '../components/ModalShell'
import { TokenPermissions, permissionLabels, tokenErrorMessage } from '../components/TokenPermissions'
import { Alert, DataTable, DataTh, EmptyStateLink, EmptyTableRow, ErrorState, LoadingState, PageContainer, PageHeader, useToast, useTableSort } from '../components/ui'

/** A personal token as the API lists it. `userEmail` is there when an administrator lists everybody's. */
export interface PersonalToken {
  id: number
  name: string
  prefix: string
  scopes: string[]
  createdAt: number
  expiresAt: number
  lastUsedAt: number | null
  userId?: number
  userEmail?: string
}

/** Where the signed-in user's own tokens are served, and where an administrator lists and revokes everybody's. */
export const PERSONAL_TOKENS_PATH = '/admin/personal-tokens'
export const ALL_PERSONAL_TOKENS_PATH = '/admin/user-personal-tokens'

const EXPIRIES = [
  { value: '7', label: '7 days' },
  { value: String(PERSONAL_TOKEN_DEFAULT_DAYS), label: `${PERSONAL_TOKEN_DEFAULT_DAYS} days` },
  { value: '90', label: '90 days' },
  { value: String(PERSONAL_TOKEN_MAX_DAYS), label: '1 year' },
]

export function personalTokenExpiry(token: Pick<PersonalToken, 'expiresAt'>) {
  return token.expiresAt <= Date.now() ? `Expired ${formatDate(token.expiresAt)}` : formatDate(token.expiresAt)
}

/**
 * The signed-in user's personal tokens: a table with Revoke and a form to make one (the secret is shown once). A token
 * acts as its user with at most what their role allows, so `roleScopes`, the permissions of the user's role, limits
 * what can be ticked; with none the user is told their role cannot have tokens. `created` shows what to do with a new
 * token (a command to copy, say), and `actions` are buttons next to New token for what the application adds.
 */
export default function PersonalTokensPage({ resources, presets, roleScopes, created, actions }: {
  resources: readonly TokenResource[]
  presets: readonly TokenPreset[]
  roleScopes: readonly string[]
  created?: (token: string) => ReactNode
  actions?: ReactNode
}) {
  const qc = useQueryClient()
  const toast = useToast()
  const nameInputId = useId()
  const [showCreate, setShowCreate] = useState(false)
  const [name, setName] = useState('')
  const [scopes, setScopes] = useState<string[]>([])
  const [expiresInDays, setExpiresInDays] = useState(String(PERSONAL_TOKEN_DEFAULT_DAYS))
  const [confirming, setConfirming] = useState(false)
  const [made, setMade] = useState<{ name: string; token: string } | null>(null)
  const [revokeTarget, setRevokeTarget] = useState<PersonalToken | null>(null)
  const allowedToHave = roleScopes.length > 0

  const { data: tokens = [], isLoading, isError, refetch } = useQuery<PersonalToken[]>({
    queryKey: ['personal-tokens'],
    queryFn: () => api.get(PERSONAL_TOKENS_PATH),
    enabled: allowedToHave,
  })

  async function createToken(currentPassword: string | undefined) {
    const data = await api.post<PersonalToken & { token: string }>(PERSONAL_TOKENS_PATH, {
      name, scopes, expiresInDays: Number(expiresInDays), currentPassword,
    })
    qc.invalidateQueries({ queryKey: ['personal-tokens'] })
    setMade({ name: data.name, token: data.token })
    setShowCreate(false)
    setName('')
    setScopes([])
    setExpiresInDays(String(PERSONAL_TOKEN_DEFAULT_DAYS))
  }

  const revokeMutation = useMutation({
    mutationFn: (id: number) => api.delete(`${PERSONAL_TOKENS_PATH}/${id}`),
    onSuccess: () => {
      toast.success(revokeTarget ? `Revoked ${revokeTarget.name}.` : 'Token revoked.')
      setRevokeTarget(null)
      qc.invalidateQueries({ queryKey: ['personal-tokens'] })
    },
    onError: (err) => {
      setRevokeTarget(null)
      toast.error(tokenErrorMessage(err, uiText('Failed to revoke token')))
    },
  })

  function openCreate() {
    setShowCreate(true)
    setMade(null)
  }

  const canCreate = name.trim().length > 0 && scopes.length > 0

  const { rows: sorted, sort } = useTableSort(tokens, {
    name: (t) => t.name,
    token: (t) => t.prefix,
    expires: (t) => t.expiresAt,
    'last used': (t) => t.lastUsedAt,
  })

  return (
    <PageContainer>
      <PageHeader
        title={uiText('Personal access tokens')}
        subtitle={allowedToHave && !isLoading && !isError ? `${tokens.length} token${tokens.length !== 1 ? 's' : ''}` : undefined}
        actions={
          <>
            {actions}
            {allowedToHave && (
              <button type="button" onClick={openCreate} className="btn btn-primary">
                <span className="material-symbols-outlined" aria-hidden="true">add</span>
                New token
              </button>
            )}
          </>
        }
      />
      <p className="text-sm max-w-2xl" style={{ color: 'var(--m3-secondary)' }}>
        A personal token lets a script or an agent act as you, with the permissions you tick and never more than your role has now. What it does appears in the audit log under your name.
        It always expires, and it stops working when you change your password or two-factor sign-in, sign out everywhere, or an administrator resets them or deletes your account.
        A token skips single sign-on and two-factor, so keep it secret and short-lived.
      </p>

      {!allowedToHave && (
        <Alert tone="info">{uiText('Your role cannot have personal tokens.')}</Alert>
      )}

      {made && (
        <Alert tone="success" title={<>Token <strong>{made.name}</strong> created</>} onDismiss={() => setMade(null)}>
          <p className="text-xs mb-3" style={{ color: 'var(--m3-secondary)' }}>
            Copy it now. It will not be shown again; if you lose it, revoke it and create a new one.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <code className="font-mono text-sm px-4 py-2 rounded-xl select-all break-all" style={{ background: 'var(--m3-surface-container)', color: 'var(--m3-on-surface)' }}>
              {made.token}
            </code>
            <CopyButton value={made.token} />
          </div>
          {created?.(made.token)}
        </Alert>
      )}

      {allowedToHave && (isLoading ? (
        <LoadingState label={uiText('Loading tokens…')} />
      ) : isError ? (
        <ErrorState message="Could not load tokens." onRetry={() => void refetch()} />
      ) : (
        <div className="rounded-2xl overflow-x-auto" style={{ background: 'var(--m3-surface-container-low)', border: '1px solid var(--m3-outline-variant)' }}>
          <DataTable sort={sort} className="w-full min-w-[760px] text-sm">
            <thead>
              <tr style={{ borderBottom: '1px solid var(--m3-outline-variant)' }}>
                {['Name', 'Token', 'Permissions', 'Expires', 'Last used', ''].map((h) => (
                  <DataTh
                    key={h}
                    resizable={h !== ''}
                    {...(h !== '' && h !== 'Permissions' && { sortKey: h.toLowerCase() })}
                    className={`px-4 py-3 font-mono text-xs uppercase tracking-wider ${h === '' ? 'text-right' : 'text-left'}`}
                    style={{ color: 'var(--m3-secondary)', background: 'var(--m3-surface-container)' }}
                  >
                    {h === '' ? <span className="sr-only">{uiText('Actions')}</span> : h}
                  </DataTh>
                ))}
              </tr>
            </thead>
            <tbody>
              {sorted.map((token, i) => (
                <tr key={token.id} style={{ borderTop: i > 0 ? '1px solid var(--m3-outline-variant)' : 'none' }}>
                  <td className="px-4 py-3 font-medium" style={{ color: 'var(--m3-on-surface)' }}>{token.name}</td>
                  <td className="px-4 py-3 font-mono text-xs" style={{ color: 'var(--m3-secondary)' }}>{token.prefix}…</td>
                  <td className="px-4 py-3">
                    <ul className="flex flex-wrap gap-1.5" aria-label={`Permissions of ${token.name}`}>
                      {permissionLabels(token.scopes, resources).map((label) => (
                        <li key={label} className="text-xs font-semibold px-2 py-0.5 rounded-lg" style={{ background: 'var(--m3-surface-container)', color: 'var(--m3-on-surface)' }}>{label}</li>
                      ))}
                    </ul>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs whitespace-nowrap" style={{ color: 'var(--m3-secondary)' }}>{personalTokenExpiry(token)}</td>
                  <td className="px-4 py-3 font-mono text-xs whitespace-nowrap" style={{ color: 'var(--m3-secondary)' }}>{token.lastUsedAt === null ? 'Never' : formatDate(token.lastUsedAt)}</td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end">
                      <button
                        type="button"
                        onClick={() => setRevokeTarget(token)}
                        title={uiText('Revoke token')}
                        aria-label={`Revoke ${token.name}`}
                        className="w-8 h-8 flex items-center justify-center rounded-lg transition-colors text-xs focus-ring"
                        style={{ color: 'var(--m3-secondary)' }}
                        onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--m3-error-container)'; e.currentTarget.style.color = 'var(--m3-on-error-container)' }}
                        onMouseLeave={(e) => { e.currentTarget.style.background = ''; e.currentTarget.style.color = 'var(--m3-secondary)' }}
                      >
                        <span className="material-symbols-outlined" aria-hidden="true" style={{ fontSize: '16px' }}>delete</span>
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {tokens.length === 0 && (
                <EmptyTableRow
                  colSpan={6}
                  icon="key"
                  title={uiText('No personal tokens yet.')}
                  description={<><EmptyStateLink onClick={openCreate}>{uiText('Create a token')}</EmptyStateLink> to let a script or an agent act as you.</>}
                />
              )}
            </tbody>
          </DataTable>
        </div>
      ))}

      {showCreate && (
        <ModalShell align="top" onClose={() => setShowCreate(false)} label={uiText('New personal token')}>
          <div className="rounded-2xl w-full max-w-2xl my-8" style={{ background: 'var(--m3-surface-container-low)', border: '1px solid var(--m3-outline-variant)' }}>
            <ModalHeader icon="key" title={uiText('New personal token')} onClose={() => setShowCreate(false)} />
            <form onSubmit={(e) => { e.preventDefault(); if (canCreate) setConfirming(true) }}>
              <div className="p-4 sm:p-6">
                <label htmlFor={nameInputId} className="block text-xs mb-1.5" style={{ color: 'var(--m3-secondary)' }}>{uiText('Name')}</label>
                <div className="flex flex-wrap gap-3">
                  <input id={nameInputId} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder={uiText('Claude Code')} className="input-sig flex-1 min-w-[200px]" />
                  <select aria-label={uiText('Expires')} value={expiresInDays} onChange={(e) => setExpiresInDays(e.target.value)} className="input-sig w-auto">
                    {EXPIRIES.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
                  </select>
                </div>
                <TokenPermissions resources={resources} presets={presets} scopes={scopes} onChange={setScopes} allowed={roleScopes} />
              </div>
              <ModalFooter>
                <button type="button" onClick={() => setShowCreate(false)} className="btn btn-secondary">{uiText('Cancel')}</button>
                <button type="submit" disabled={!canCreate} className="btn btn-primary">Create</button>
              </ModalFooter>
            </form>
          </div>
        </ModalShell>
      )}

      {confirming && (
        <ConfirmIdentityModal
          title={uiText('Create token')}
          message="A personal token acts as you without you being signed in. Confirm it's you to create it."
          confirmLabel={uiText('Create token')}
          pendingLabel="Creating…"
          action={createToken}
          onClose={() => setConfirming(false)}
        />
      )}

      {revokeTarget && (
        <ConfirmModal
          title={uiText('Revoke token')}
          message={`Revoke "${revokeTarget.name}"? Anything still using it stops working immediately.`}
          confirmLabel={uiText('Revoke')}
          pending={revokeMutation.isPending}
          pendingLabel="Revoking…"
          onConfirm={() => revokeMutation.mutate(revokeTarget.id)}
          onCancel={() => setRevokeTarget(null)}
        />
      )}
    </PageContainer>
  )
}
