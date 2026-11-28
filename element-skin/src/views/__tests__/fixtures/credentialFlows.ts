import type { IdentityProvider, User } from '@/api/types'

export const credentialFields = {
  username: 'ExampleUser',
  email: 'test@example.com',
  password: 'ExamplePassword!123',
  confirmPassword: 'ExamplePassword!123',
  invite: ' Test Invite ',
  code: '123456',
}

export const registrationPayload = {
  username: credentialFields.username,
  email: credentialFields.email,
  password: credentialFields.password,
  invite: credentialFields.invite,
  code: credentialFields.code,
}

export const resetPayload = {
  email: credentialFields.email,
  password: credentialFields.password,
  code: credentialFields.code,
}

export const loginPayload = {
  email: credentialFields.email,
  password: credentialFields.password,
}

export const registrationSettings = {
  allow_register: true,
  require_invite: true,
  email_verify_enabled: true,
  email_suffix_policy: { mode: 'disabled', suffixes: [] },
}

export const loginProvider: IdentityProvider = {
  id: 'test-provider',
  name: 'Test Provider',
  adapter: 'oidc',
  icon_url: '',
  login_enabled: true,
  link_enabled: true,
}

export const signedInUser = {
  id: 'user-1',
  username: 'ExampleUser',
  email: credentialFields.email,
  permissions: ['account.read.self'],
} as unknown as User

export const credentialFailure = { message: 'request failed', response: { status: 400 } }
