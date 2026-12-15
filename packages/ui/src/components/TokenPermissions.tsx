import { VAULT_USE_SCOPE, tokenAllows, type TokenPreset, type TokenResource } from '@better-forge/contracts'
import { uiConfig, uiText } from '../config'

const read = (key: string) => `${key}:read`
const write = (key: string) => `${key}:write`

/** What a token may do, for a list: each part with its highest level, the vault permission last. */
export function permissionLabels(scopes: readonly string[], resources: readonly TokenResource[]): string[] {
  const labels = resources.flatMap((resource) => {
    if (scopes.includes(write(resource.key))) return [`${resource.label} · write`]
    if (scopes.includes(read(resource.key))) return [`${resource.label} · read`]
    return []
  })
  return scopes.includes(VAULT_USE_SCOPE) ? [...labels, 'Vault secrets'] : labels
}

export function tokenErrorMessage(err: unknown, fallback: string) {
  return err instanceof Error && err.message ? err.message : fallback
}

/** Writing a part includes reading it, so ticking Write ticks Read and unticking Read unticks Write. */
function toggled(current: readonly string[], scope: string, on: boolean): string[] {
  const next = new Set(current)
  const [key, level] = scope.split(':') as [string, string]
  if (on) {
    next.add(scope)
    if (level === 'write') next.add(read(key))
  } else {
    next.delete(scope)
    if (level === 'read') next.delete(write(key))
  }
  return [...next]
}

/**
 * The permissions of a token to tick: ready-made sets, then a table of the parts with Read and Write, then the vault
 * permission. With `allowed` only what that list grants can be ticked (what a user's role may give a token).
 */
export function TokenPermissions({ resources, presets, scopes, onChange, allowed }: {
  resources: readonly TokenResource[]
  presets: readonly TokenPreset[]
  scopes: readonly string[]
  onChange: (scopes: string[]) => void
  allowed?: readonly string[]
}) {
  const can = (scope: string) => !allowed || tokenAllows(allowed, scope)
  const available = (preset: TokenPreset) => preset.scopes.every(can)
  const set = (scope: string, on: boolean) => onChange(toggled(scopes, scope, on))

  return (
    <fieldset className="mt-4">
      <legend className="text-xs mb-1.5" style={{ color: 'var(--m3-secondary)' }}>{uiText('Permissions')}</legend>
      <div className="flex flex-wrap gap-2 mb-3">
        {presets.filter(available).map((preset) => (
          <button
            key={preset.label}
            type="button"
            title={preset.description}
            onClick={() => onChange([...preset.scopes])}
            className="btn btn-secondary btn-sm"
          >
            {preset.label}
          </button>
        ))}
        <button type="button" onClick={() => onChange([])} className="btn btn-ghost btn-sm">{uiText('Clear')}</button>
      </div>
      <div className="rounded-xl overflow-x-auto" style={{ border: '1px solid var(--m3-outline-variant)' }}>
        <table className="w-full min-w-[480px] text-sm">
          <thead>
            <tr style={{ background: 'var(--m3-surface-container)' }}>
              <th className="px-4 py-2 text-left font-mono text-xs uppercase tracking-wider" style={{ color: 'var(--m3-secondary)' }}>{uiText('Part')}</th>
              <th className="px-4 py-2 w-20 font-mono text-xs uppercase tracking-wider" style={{ color: 'var(--m3-secondary)' }}>{uiText('Read')}</th>
              <th className="px-4 py-2 w-20 font-mono text-xs uppercase tracking-wider" style={{ color: 'var(--m3-secondary)' }}>{uiText('Write')}</th>
            </tr>
          </thead>
          <tbody>
            {resources.map((resource, index) => (
              <tr key={resource.key} style={{ borderTop: index > 0 ? '1px solid var(--m3-outline-variant)' : 'none' }}>
                <td className="px-4 py-2">
                  <span style={{ color: 'var(--m3-on-surface)' }}>{resource.label}</span>
                  <span className="block text-xs" style={{ color: 'var(--m3-secondary)' }}>{resource.description}</span>
                </td>
                {(['read', 'write'] as const).map((level) => (
                  <td key={level} className="px-4 py-2 text-center">
                    {resource.levels.includes(level) && (
                      <input
                        type="checkbox"
                        aria-label={`${resource.label} ${level}`}
                        checked={scopes.includes(`${resource.key}:${level}`)}
                        disabled={!can(`${resource.key}:${level}`)}
                        onChange={(e) => set(`${resource.key}:${level}`, e.target.checked)}
                      />
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <label className="flex items-start gap-3 mt-3 text-sm" style={{ color: 'var(--m3-on-surface)' }}>
        <input
          type="checkbox"
          className="mt-1"
          checked={scopes.includes(VAULT_USE_SCOPE)}
          disabled={!can(VAULT_USE_SCOPE)}
          onChange={(e) => set(VAULT_USE_SCOPE, e.target.checked)}
        />
        <span>
          Use vault secrets
          <span className="block text-xs" style={{ color: 'var(--m3-secondary)' }}>
            Lets the token attach a vault secret to {uiConfig().texts.tokenVaultTargets}, or change one that already uses a vault. Without it the token cannot read or use credentials from a vault.
          </span>
        </span>
      </label>
    </fieldset>
  )
}
