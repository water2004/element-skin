import type { AdminIdentityProvider } from '@/api/types'

export const redirectUri = 'https://skin.example/api/v2/auth/oidc/callback'
export const provider: AdminIdentityProvider = {
  id: 'provider-1',
  name: 'Microsoft',
  adapter: 'microsoft',
  icon_url: '',
  login_enabled: true,
  link_enabled: true,
  issuer_url: 'https://login.microsoftonline.com/9188040d-6c67-4c5b-b112-36a304b66dad/v2.0',
  authorization_endpoint: 'https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize',
  token_endpoint: 'https://login.microsoftonline.com/consumers/oauth2/v2.0/token',
  userinfo_endpoint: 'https://graph.microsoft.com/oidc/userinfo',
  jwks_uri: 'https://login.microsoftonline.com/consumers/discovery/v2.0/keys',
  client_id: 'client-id',
  has_client_secret: true,
  scopes: ['openid', 'profile', 'email', 'XboxLive.signin', 'offline_access'],
  enabled: true,
  display_order: 1,
  created_at: 1000,
  updated_at: 1000,
}

export const editorPermissions = ['identity_provider.read.any', 'identity_provider.update.any']

export const createDraft = {
  name: 'Created',
  issuer_url: 'https://issuer.example',
  client_id: 'client-id',
  client_secret: 'create-secret',
}

export const unchangedSecretProviderPayload = {
  name: 'Updated',
  issuer_url: provider.issuer_url,
  client_id: 'client-id',
  scopes: ['openid', 'profile', 'email', 'XboxLive.signin', 'offline_access'],
  adapter: 'microsoft',
  icon_url: '',
  enabled: true,
  login_enabled: true,
  link_enabled: true,
  display_order: 1,
}

export const changedProviderPayload = {
  ...unchangedSecretProviderPayload,
  name: 'Changed',
  client_secret: 'replacement-secret',
}
