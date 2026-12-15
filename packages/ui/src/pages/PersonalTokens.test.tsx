import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { TokenPreset, TokenResource } from '@better-forge/contracts'
import { api } from '../api/client'
import { configureForTests } from '../testing/configure'
import PersonalTokensPage from './PersonalTokens'

vi.mock('../api/client', () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
  getCurrentUser: vi.fn(() => ({ userId: 1, email: 'ed@example.test', role: 'editor' })),
}))

configureForTests()

const resources: TokenResource[] = [
  { key: 'monitors', label: 'Monitors', description: 'Monitors', levels: ['read', 'write'] },
  { key: 'reports', label: 'Reports', description: 'Reports', levels: ['read'] },
]
const presets: TokenPreset[] = [
  { label: 'Read everything', description: 'Look only', scopes: ['monitors:read', 'reports:read'] },
  { label: 'Run monitors', description: 'Change monitors', scopes: ['monitors:write'] },
]
const token = { id: 7, userId: 1, name: 'Laptop', prefix: 'bsppat_Ab12Cd', scopes: ['monitors:read'], createdAt: 1, expiresAt: Date.now() + 86_400_000, lastUsedAt: null }

function renderSection(roleScopes: string[], extra: Partial<Parameters<typeof PersonalTokensPage>[0]> = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(<QueryClientProvider client={queryClient}>
    <PersonalTokensPage resources={resources} presets={presets} roleScopes={roleScopes} {...extra} />
  </QueryClientProvider>)
}

const checkbox = (name: string) => screen.getByRole('checkbox', { name })

describe('PersonalTokensPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(api.get).mockResolvedValue([token])
  })

  it('lists the tokens of the user by prefix with their permissions', async () => {
    renderSection(['monitors:write', 'reports:read'])
    expect(await screen.findByText('Laptop')).toBeInTheDocument()
    expect(api.get).toHaveBeenCalledWith('/admin/personal-tokens')
    expect(screen.getByText('bsppat_Ab12Cd…')).toBeInTheDocument()
    expect(within(screen.getByRole('list', { name: 'Permissions of Laptop' })).getAllByRole('listitem').map((i) => i.textContent)).toEqual(['Monitors · read'])
  })

  it('creates a token that expires in 30 days by default, after the password, and shows the secret once with what to do next', async () => {
    const user = userEvent.setup()
    vi.mocked(api.post).mockResolvedValueOnce({ ...token, id: 8, name: 'CI', token: 'bsppat_full-secret' })
    renderSection(['monitors:write', 'reports:read'], { created: (value) => <p>run with {value}</p> })

    await user.click(await screen.findByRole('button', { name: 'New token' }))
    expect(screen.getByLabelText('Expires')).toHaveValue('30')
    await user.type(screen.getByLabelText('Name'), 'CI')
    await user.click(checkbox('Monitors write'))
    await user.click(screen.getByRole('button', { name: 'Create' }))
    expect(api.post).not.toHaveBeenCalled()
    await user.type(screen.getByLabelText('Your current password'), 'pw')
    await user.click(screen.getByRole('button', { name: 'Create token' }))

    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/personal-tokens', {
      name: 'CI', scopes: expect.arrayContaining(['monitors:read', 'monitors:write']), expiresInDays: 30, currentPassword: 'pw',
    }))
    expect(await screen.findByText('bsppat_full-secret')).toBeInTheDocument()
    expect(screen.getByText('run with bsppat_full-secret')).toBeInTheDocument()
  })

  it('offers no way to keep a token forever', async () => {
    const user = userEvent.setup()
    renderSection(['monitors:write'])
    await user.click(await screen.findByRole('button', { name: 'New token' }))
    const options = within(screen.getByLabelText('Expires')).getAllByRole('option').map((o) => o.textContent)
    expect(options).toEqual(['7 days', '30 days', '90 days', '1 year'])
  })

  it('lets a token hold only what the role of the user has', async () => {
    const user = userEvent.setup()
    renderSection(['monitors:read', 'reports:read'])
    await user.click(await screen.findByRole('button', { name: 'New token' }))
    expect(checkbox('Monitors read')).toBeEnabled()
    expect(checkbox('Reports read')).toBeEnabled()
    expect(checkbox('Monitors write')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Read everything' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Run monitors' })).not.toBeInTheDocument()
  })

  it('says so, and offers nothing, to a role that cannot have tokens', async () => {
    renderSection([])
    expect(await screen.findByText('Your role cannot have personal tokens.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'New token' })).not.toBeInTheDocument()
    expect(api.get).not.toHaveBeenCalled()
  })

  it('revokes a token after a confirmation', async () => {
    const user = userEvent.setup()
    vi.mocked(api.delete).mockResolvedValueOnce(undefined)
    renderSection(['monitors:write'])
    await user.click(await screen.findByRole('button', { name: 'Revoke Laptop' }))
    await user.click(screen.getByRole('button', { name: 'Revoke' }))
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/admin/personal-tokens/7'))
  })

  it('shows the buttons the application adds next to New token', async () => {
    renderSection(['monitors:write'], { actions: <button type="button">Agent access</button> })
    expect(await screen.findByRole('button', { name: 'Agent access' })).toBeInTheDocument()
  })
})
