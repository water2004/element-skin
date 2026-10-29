import type { User, UserPermissionsResponse } from '@/api/types'

export const operator: User = {
  id: 'operator',
  email: 'operator@example.com',
  protected: true,
  permissions: [
    'user.read.any',
    'account.update.any',
    'account.ban.any',
    'account.unban.any',
    'account.delete.any',
    'permission.grant.any',
    'permission.revoke.any',
    'permission_protected.manage.any',
    'oauth_app.read.any',
    'oauth_app.review.any',
    'oauth_grant.read.any',
    'oauth_grant.revoke.any',
  ],
}
export const firstUser: User = { id: 'first', email: 'first@example.com', display_name: 'First' }
export const secondUser: User = {
  id: 'second',
  email: 'second@example.com',
  display_name: 'Second',
}
export const permissionState: UserPermissionsResponse = {
  roles: ['moderator'],
  protected: false,
  effective_permissions: [],
  overrides: [{ permission_code: 'profile.read.any', effect: 'allow', created_at: 1 }],
  catalog: { roles: [], permissions: [] },
}
export const knownFailure = { response: { status: 403 }, message: 'Denied by server' }
export const passwords = {
  new_password: 'Test-password-123',
  confirm_password: 'Test-password-123',
}
export const clock = 1793232000000
export const userInvalidations = [
  'close',
  'account',
  'generation',
  'readPermission',
  'writePermission',
  'unmount',
] as const
