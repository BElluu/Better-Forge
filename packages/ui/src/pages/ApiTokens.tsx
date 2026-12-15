import { useId, useState, type ReactNode } from 'react'
import { type TokenPreset, type TokenResource } from '@better-forge/contracts'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '../api/client'
import { uiConfig } from '../config'
import { ConfirmIdentityModal } from '../components/ConfirmIdentityModal'
import { ConfirmModal } from '../components/ConfirmModal'
import { ModalFooter, ModalHeader, ModalShell } from '../components/ModalShell'
import { CopyButton } from '../components/CopyButton'
import { TokenPermissions, permissionLabels, tokenErrorMessage } from '../components/TokenPermissions'
import { Alert, EmptyStateLink, EmptyTableRow, ErrorState, LoadingState, PageContainer, PageHeader, useToast, DataTable, DataTh, useTableSort } from '../components/ui'
import { formatDate } from '../lib/dateFormat'
import { uiText } from '../config'

interface ApiToken {
  id: number
  name: string
  prefix: string
  scopes: string[]
  createdAt: number
  expiresAt: number | null
  lastUsedAt: number | null
}

/** Ninety days unless a person decides otherwise: a forgotten token should not work forever. */
const DEFAULT_EXPIRY = '90'
const EXPIRIES = [
  { value: '30',  label: '30 days' },
  { value: '90',  label: '90 days' },
  { value: '365', label: '1 year' },
  { value: 'never', label: 'Never expires' },
]

function expiry(token: ApiToken) {
  if (token.expiresAt === null) return 'Never'
  return token.expiresAt <= Date.now() ? `Expired ${formatDate(token.expiresAt)}` : formatDate(token.expiresAt)
}

/** The parts of the API a token can be given, and the ready-made sets of permissions, are the application's. */
export default function ApiTokensPage({ resources, presets, actions }: { resources: readonly TokenResource[]; presets: readonly TokenPreset[]; /** Buttons shown next to New token, for what a product adds to tokens. */ actions?: ReactNode }) {
  const qc = useQueryClient()
  const toast = useToast()
  const nameInputId = useId()
  const [showCreate, setShowCreate] = useState(false)
  const [name, setName] = useState('')
  const [scopes, setScopes] = useState<string[]>([])
  const [expiresInDays, setExpiresInDays] = useState(DEFAULT_EXPIRY)
  const [created, setCreated] = useState<{ name: string; token: string } | null>(null)
  const [revokeTarget, setRevokeTarget] = useState<ApiToken | null>(null)
  const [confirming, setConfirming] = useState(false)

  const { data: tokens = [], isLoading, isError, refetch } = useQuery<ApiToken[]>({
    queryKey: ['api-tokens'],
    queryFn: () => api.get('/admin/api-tokens'),
  })
  const { rows: sortedTokens, sort } = useTableSort(tokens, {
    name: (t) => t.name,
    token: (t) => t.prefix,
    expires: (t) => t.expiresAt ?? Number.MAX_SAFE_INTEGER,
    'last used': (t) => t.lastUsedAt,
  })

  async function createToken(currentPassword: string | undefined) {
    const data = await api.post<ApiToken & { token: string }>('/admin/api-tokens', {
      name,
      scopes,
      expiresInDays: expiresInDays === 'never' ? null : Number(expiresInDays),
      currentPassword,
    })
    qc.invalidateQueries({ queryKey: ['api-tokens'] })
    setCreated({ name: data.name, token: data.token })
    setShowCreate(false)
    setName('')
    setScopes([])
    setExpiresInDays(DEFAULT_EXPIRY)
  }

  const revokeMutation = useMutation({
    mutationFn: (id: number) => api.delete(`/admin/api-tokens/${id}`),
    onSuccess: () => {
      toast.success(revokeTarget ? `Revoked ${revokeTarget.name}.` : 'Token revoked.')
      setRevokeTarget(null)
      qc.invalidateQueries({ queryKey: ['api-tokens'] })
    },
    onError: (err) => {
      setRevokeTarget(null)
      toast.error(tokenErrorMessage(err, uiText('Failed to revoke token')))
    },
  })

  function openCreate() {
    setShowCreate(true)
    setCreated(null)
  }

  const canCreate = name.trim().length > 0 && scopes.length > 0

  return (
    <PageContainer>
      <PageHeader
        title={uiText('API tokens')}
        subtitle={isLoading || isError ? undefined : `${tokens.length} token${tokens.length !== 1 ? 's' : ''}`}
        actions={
          <>
            {actions}
            <button type="button" onClick={openCreate} className="btn btn-primary">
              <span className="material-symbols-outlined" aria-hidden="true">add</span>
              New token
            </button>
          </>
        }
      />

      <p className="text-sm max-w-2xl" style={{ color: 'var(--m3-secondary)' }}>
        Tokens let scripts and CI call the admin API with <code className="font-mono">Authorization: Bearer &lt;token&gt;</code>.
        A token has only the permissions you tick. It cannot manage {uiConfig().texts.tokenCannotManage}. It belongs to no user, so revoke the tokens of an administrator who leaves.
      </p>

      {showCreate && (
        <ModalShell align="top" onClose={() => setShowCreate(false)} label={uiText('New token')}>
        <div className="rounded-2xl w-full max-w-2xl my-8" style={{ background: 'var(--m3-surface-container-low)', border: '1px solid var(--m3-outline-variant)' }}>
        <ModalHeader icon="key" title={uiText('New token')} onClose={() => setShowCreate(false)} />
        <form onSubmit={(e) => { e.preventDefault(); if (canCreate) setConfirming(true) }}>
        <div className="p-4 sm:p-6">
          <label htmlFor={nameInputId} className="block text-xs mb-1.5" style={{ color: 'var(--m3-secondary)' }}>{uiText('Name')}</label>
          <div className="flex flex-wrap gap-3">
            <input
              id={nameInputId}
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={80}
              placeholder={uiText('GitHub Actions')}
              className="input-sig flex-1 min-w-[200px]"
            />
            <select aria-label={uiText('Expires')} value={expiresInDays} onChange={(e) => setExpiresInDays(e.target.value)} className="input-sig w-auto">
              {EXPIRIES.map((x) => <option key={x.value} value={x.value}>{x.label}</option>)}
            </select>
          </div>

          <TokenPermissions resources={resources} presets={presets} scopes={scopes} onChange={setScopes} />

        </div>

        <ModalFooter>
          <button type="button" onClick={() => setShowCreate(false)} className="btn btn-secondary">{uiText('Cancel')}</button>
          <button type="submit" disabled={!canCreate} className="btn btn-primary">
            Create
          </button>
        </ModalFooter>
        </form>
        </div>
        </ModalShell>
      )}

      {confirming && (
        <ConfirmIdentityModal
          title={uiText('Create token')}
          message="A token can act on the admin API without you being signed in. Confirm it's you to create it."
          confirmLabel={uiText('Create token')}
          pendingLabel="Creating…"
          action={createToken}
          onClose={() => setConfirming(false)}
        />
      )}

      {created && (
        <Alert tone="success" title={<>Token <strong>{created.name}</strong> created</>} onDismiss={() => setCreated(null)}>
          <p className="text-xs mb-3" style={{ color: 'var(--m3-secondary)' }}>
            Copy it now. It will not be shown again; if you lose it, revoke it and create a new one.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <code
              className="font-mono text-sm px-4 py-2 rounded-xl select-all break-all"
              style={{ background: 'var(--m3-surface-container)', color: 'var(--m3-on-surface)' }}
            >
              {created.token}
            </code>
            <CopyButton value={created.token} />
          </div>
        </Alert>
      )}

      {isLoading ? (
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
              {sortedTokens.map((token, i) => (
                <tr key={token.id} style={{ borderTop: i > 0 ? '1px solid var(--m3-outline-variant)' : 'none' }}>
                  <td className="px-4 py-3 font-medium" style={{ color: 'var(--m3-on-surface)' }}>{token.name}</td>
                  <td className="px-4 py-3 font-mono text-xs" style={{ color: 'var(--m3-secondary)' }}>{token.prefix}…</td>
                  <td className="px-4 py-3">
                    <ul className="flex flex-wrap gap-1.5" aria-label={`Permissions of ${token.name}`}>
                      {permissionLabels(token.scopes, resources).map((label) => (
                        <li key={label} className="text-xs font-semibold px-2 py-0.5 rounded-lg" style={{ background: 'var(--m3-surface-container)', color: 'var(--m3-on-surface)' }}>
                          {label}
                        </li>
                      ))}
                    </ul>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs" style={{ color: 'var(--m3-secondary)' }}>{expiry(token)}</td>
                  <td className="px-4 py-3 font-mono text-xs" style={{ color: 'var(--m3-secondary)' }}>
                    {token.lastUsedAt === null ? 'Never' : formatDate(token.lastUsedAt)}
                  </td>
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
                  colSpan={7}
                  icon="key"
                  title={uiText('No API tokens yet.')}
                  description={<><EmptyStateLink onClick={openCreate}>{uiText('Create a token')}</EmptyStateLink> to call the admin API from scripts and CI.</>}
                />
              )}
            </tbody>
          </DataTable>
        </div>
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
