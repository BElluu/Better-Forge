import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '../api/client'
import { uiText } from '../config'
import { formatDate } from '../lib/dateFormat'
import { ConfirmModal } from './ConfirmModal'
import { ModalHeader, ModalShell } from './ModalShell'
import { ALL_PERSONAL_TOKENS_PATH, personalTokenExpiry, type PersonalToken } from '../pages/PersonalTokens'
import { tokenErrorMessage } from './TokenPermissions'
import { useToast } from './ui'

/** One user's personal tokens, for an administrator to see and revoke. Nobody can make a token for somebody else. */
export function UserPersonalTokensModal({ email, tokens, onClose }: { email: string; tokens: readonly PersonalToken[]; onClose: () => void }) {
  const qc = useQueryClient()
  const toast = useToast()
  const [target, setTarget] = useState<PersonalToken | null>(null)

  const revoke = useMutation({
    mutationFn: (id: number) => api.delete(`${ALL_PERSONAL_TOKENS_PATH}/${id}`),
    onSuccess: () => {
      toast.success(target ? `Revoked ${target.name}.` : 'Token revoked.')
      setTarget(null)
      qc.invalidateQueries({ queryKey: ['user-personal-tokens'] })
    },
    onError: (err) => {
      setTarget(null)
      toast.error(tokenErrorMessage(err, uiText('Failed to revoke token')))
    },
  })

  return (
    <ModalShell align="top" onClose={onClose} label={`Personal tokens of ${email}`}>
      <div className="rounded-2xl w-full max-w-xl my-8" style={{ background: 'var(--m3-surface-container-low)', border: '1px solid var(--m3-outline-variant)' }}>
        <ModalHeader icon="key" title={`Personal tokens of ${email}`} onClose={onClose} />
        <div className="p-4 sm:p-6">
          {tokens.length === 0 ? (
            <p className="text-sm" style={{ color: 'var(--m3-secondary)' }}>{uiText('This user has no personal tokens.')}</p>
          ) : (
            <ul className="divide-y" style={{ borderColor: 'var(--m3-outline-variant)' }}>
              {tokens.map((token) => (
                <li key={token.id} className="flex items-center gap-4 py-3">
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-sm" style={{ color: 'var(--m3-on-surface)' }}>{token.name}</p>
                    <p className="font-mono text-xs" style={{ color: 'var(--m3-secondary)' }}>
                      {token.prefix}… · expires {personalTokenExpiry(token)} · last used {token.lastUsedAt === null ? 'never' : formatDate(token.lastUsedAt)}
                    </p>
                  </div>
                  <button type="button" onClick={() => setTarget(token)} className="btn btn-secondary btn-sm" aria-label={`Revoke ${token.name}`}>
                    {uiText('Revoke')}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {target && (
        <ConfirmModal
          title={uiText('Revoke token')}
          message={`Revoke "${target.name}" of ${email}? Anything still using it stops working immediately.`}
          confirmLabel={uiText('Revoke')}
          pending={revoke.isPending}
          pendingLabel="Revoking…"
          onConfirm={() => revoke.mutate(target.id)}
          onCancel={() => setTarget(null)}
        />
      )}
    </ModalShell>
  )
}
