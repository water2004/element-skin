import type { OAuthClient, OAuthGrant } from '@/api/oauth'
import type { PermissionDefinition } from '@/api/types'

export const client: OAuthClient = {
  client_id: 'client-1',
  owner_user_id: 'user-1',
  name: 'Coverage app',
  description: 'Coverage description',
  redirect_uri: '',
  website_url: '',
  client_type: 'confidential',
  status: 'pending',
  created_at: 1000,
  updated_at: 1000,
  permissions: [],
  webhook_endpoints: [],
}

export const activeGrant: OAuthGrant = {
  id: 'grant-1',
  user_id: 'user-1',
  subject_id: 'user:user-1',
  client_id: client.client_id,
  status: 'active',
  created_at: 1000,
  revoked_at: null,
  permissions: ['profile.read.owned'],
  oidc_scopes: [],
}

export const profileReadPermission: PermissionDefinition = {
  id: 1,
  code: 'profile.read.owned',
  description: '读取自己的角色',
  bit_index: 1,
  resource: 'profile',
  resource_description: '角色',
  action: 'read',
  action_description: '读取',
  scope: 'user',
  scope_description: '用户',
}

export const appEditorPermissions = [
  'oauth_app.read.owned',
  'oauth_app.update.owned',
  'oauth_app.delete.owned',
  'oauth_app.create.owned',
  'profile.read.owned',
]

export const editableClient: OAuthClient = {
  ...client,
  status: 'rejected',
  permissions: ['profile.read.owned'],
  webhook_endpoints: [
    {
      id: 'wh_1',
      url: 'https://hooks.example/events',
      status: 'active',
      enabled: true,
      events: ['profile.updated'],
      created_at: 1000,
      updated_at: 1000,
    },
  ],
}

export const updatedAppPayload = {
  name: 'Updated app',
  description: 'Coverage description',
  redirect_uri: '',
  website_url: '',
  client_type: 'confidential',
  permissions: ['profile.read.owned'],
  webhook_endpoints: [
    { id: 'wh_1', url: 'https://hooks.example/events', enabled: true, events: ['profile.updated'] },
  ],
}

export const createdAppPayload = {
  name: 'Created app',
  description: '',
  redirect_uri: '',
  website_url: '',
  client_type: 'confidential',
  permissions: [],
  webhook_endpoints: [],
}

export const profileEvent = {
  type: 'profile.updated',
  description: '角色更新',
  required_permissions: ['profile.read.owned'],
  delegated_permission: 'profile.read.owned',
}

export function knownWriteFailure(message: string) {
  return { message, response: { status: 400 } }
}
