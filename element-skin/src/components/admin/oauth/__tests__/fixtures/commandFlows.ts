import type { OAuthClient, OAuthGrant } from '@/api/oauth'

export const firstApp: OAuthClient = {
  client_id: 'first-app',
  owner_user_id: 'developer',
  name: 'First app',
  description: '',
  redirect_uri: 'https://first.example/callback',
  website_url: '',
  client_type: 'confidential',
  status: 'pending',
  created_at: 1,
  updated_at: 2,
  permissions: ['profile.read.owned'],
  webhook_endpoints: [],
}
export const secondApp: OAuthClient = { ...firstApp, client_id: 'second-app', name: 'Second app' }
export const firstGrant: OAuthGrant = {
  id: 'first-grant',
  user_id: 'owner',
  subject_id: 'owner',
  client_id: firstApp.client_id,
  status: 'active',
  created_at: 1,
  permissions: [],
  oidc_scopes: ['openid'],
}
export const secondGrant: OAuthGrant = { ...firstGrant, id: 'second-grant' }
