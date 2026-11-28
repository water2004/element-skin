import type { ExternalIdentity, IdentityProvider, User } from '@/api/types'

export const identityProvider: IdentityProvider = {
  id: 'microsoft-provider',
  name: 'Microsoft',
  adapter: 'microsoft',
  icon_url: '',
  login_enabled: true,
  link_enabled: true,
}

export const externalIdentity: ExternalIdentity = {
  id: 'identity-1',
  provider_id: identityProvider.id,
  provider_name: identityProvider.name,
  provider_adapter: identityProvider.adapter,
  provider_icon_url: '',
  provider_enabled: true,
  provider_link_enabled: true,
  subject: 'microsoft-subject',
  label: '主要账户',
  email: 'user@example.com',
  email_verified: true,
  display_name: 'Microsoft User',
  avatar_url: '',
  created_at: 1000,
  updated_at: 1000,
  last_login_at: 1000,
  authorization_status: 'active',
  last_refresh_at: 1000,
  last_refresh_error_at: null,
}

export const identityManager: User = {
  id: 'user-1',
  email: 'user@example.com',
  permissions: [
    'external_identity.read.owned',
    'external_identity.create.owned',
    'external_identity.update.owned',
    'external_identity.delete.owned',
    'official_profile.read.owned',
  ],
}

export const identityRename = { value: '  New label  ', expected: 'New label' }
export const identityAuthorization = 'https://provider.example.test/authorize?state=preview-state'
export const invalidIdentityAuthorization = 'javascript:alert(1)'
