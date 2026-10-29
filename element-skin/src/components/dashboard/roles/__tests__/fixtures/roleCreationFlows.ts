import type { ExternalIdentity, YggdrasilImportResult } from '@/api/types'

export function identity(id: string, changes: Partial<ExternalIdentity> = {}): ExternalIdentity {
  return {
    id,
    provider_id: 'microsoft-provider',
    provider_name: 'Microsoft',
    provider_adapter: 'microsoft',
    provider_icon_url: '',
    provider_enabled: true,
    provider_link_enabled: true,
    subject: `${id}-subject`,
    label: id,
    email: `${id}@example.com`,
    email_verified: true,
    display_name: id,
    avatar_url: '',
    created_at: 1000,
    updated_at: 1000,
    last_login_at: 1000,
    authorization_status: 'active',
    last_refresh_at: 1000,
    last_refresh_error_at: null,
    ...changes,
  }
}

export const usableIdentities = [identity('identity-1'), identity('identity-2')]
export const unavailableIdentities = [
  identity('identity-1', { provider_enabled: false }),
  identity('identity-1', { authorization_status: 'reauthorization_required' }),
  identity('identity-1', { provider_adapter: 'generic_oidc' }),
]
export const invalidations = ['account', 'generation', 'permission', 'close', 'unmount'] as const
export const knownFailure = {
  response: {
    status: 409,
    data: { error: { object: 'profile', operation: 'create', reason: 'conflict' } },
  },
}
export const reauthorizationFailure = {
  response: {
    status: 409,
    data: { error: { object: 'identity', operation: 'authorize', reason: 'required' } },
  },
}
export const remoteCredentials = {
  api_url: 'https://remote.example/api',
  username: 'steve@example.com',
  password: 'test-password',
}
export const remoteProfiles = [
  { id: 'p1', name: 'Steve' },
  { id: 'p2', name: 'Alex' },
  { id: 'p3', name: 'Herobrine' },
]
export const selectedPayload = [
  { profile_id: 'p1', profile_name: 'Steve' },
  { profile_id: 'p2', profile_name: 'Alex' },
]
export function importResult(success = 2, failure = 0): YggdrasilImportResult {
  return { items: [], success_count: success, failure_count: failure, failed: [] }
}
