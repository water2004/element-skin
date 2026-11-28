export const viewerActor = {
  id: 'viewer-user',
  email: 'viewer@example.test',
  permissions: ['profile.read.owned', 'profile.update.owned'],
}

export const viewerInvalidations = ['generation', 'account', 'permission'] as const
