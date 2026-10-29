export const navigationFlowUser = {
  id: 'navigation-user',
  email: 'navigation@example.com',
  display_name: 'Navigation User',
  permissions: [
    'user.read.any',
    'texture.read.any',
    'oauth_app.read.any',
    'site_settings.read.any',
  ],
}

export const navigationGroups = [
  { title: '用户与内容', entry: '/admin/users', target: '/admin/textures' },
  { title: '更多设置', entry: '/admin/oauth-apps', target: '/admin/email' },
]

export const navigationPaths = navigationGroups.flatMap(({ entry, target }) => [entry, target])
