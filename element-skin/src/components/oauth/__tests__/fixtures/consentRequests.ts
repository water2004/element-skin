import type {
  DeviceAuthorizationDetails,
  OAuthAuthorizationDetails,
  OAuthAuthorizationRequest,
  OAuthClient,
} from '@/api/oauth'

export const consentPermissions = ['account.read.self', 'oauth_grant.read.owned']

export const consentClient: OAuthClient = {
  client_id: '0123456789abcdef0123456789abcdef',
  owner_user_id: 'developer',
  name: 'Test consent app',
  description: 'Test request',
  redirect_uri: 'https://client.example/callback?existing=1',
  website_url: '',
  client_type: 'confidential',
  status: 'active',
  permissions: [],
  webhook_endpoints: [],
  created_at: 1000,
  updated_at: 1000,
}

export const authorizationRequest: OAuthAuthorizationRequest = {
  client_id: consentClient.client_id,
  redirect_uri: consentClient.redirect_uri,
  response_type: 'code',
  scope: 'openid profile',
  state: 'test state & value',
  nonce: 'test-nonce',
  code_challenge: 'test-challenge',
  code_challenge_method: 'S256',
}

export const authorizationDetails: OAuthAuthorizationDetails = {
  client: consentClient,
  redirect_uri: consentClient.redirect_uri,
  state: authorizationRequest.state,
  scopes: [],
  oidc_scopes: ['openid', 'profile'],
}

export const authorizationPath =
  '/oauth/authorize?' +
  new URLSearchParams(authorizationRequest as Record<string, string>).toString()

export const approval = {
  code: 'test-authorization-code',
  redirect_url: 'https://client.example/callback?existing=1&code=test-authorization-code',
}

export const deniedURL =
  'https://client.example/callback?existing=1&error=access_denied&state=test+state+%26+value'

export const userCode = 'ABCD-1234'
export const nextUserCode = 'EFGH-5678'
export const deviceDetails: DeviceAuthorizationDetails = {
  client: consentClient,
  scopes: [],
  status: 'pending',
  expires_at: 4102444800000,
}

export const knownFailure = { message: 'test failure', response: { status: 400 } }
