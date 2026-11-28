import type { User } from '@/api/types'

export const profileAccount: User = {
  id: 'profile-user',
  email: 'profile@example.com',
  display_name: 'ProfileUser',
  protected: false,
  permissions: ['account.update.self', 'account_password.update.self', 'account.delete.self'],
}

export const changedProfile = {
  display_name: 'RenamedUser',
  old_password: 'old-example-password',
  new_password: 'new-example-password',
  confirm_password: 'new-example-password',
}

export const invalidProfilePasswords = [
  { field: 'old_password', value: '', message: '请输入旧密码' },
  { field: 'new_password', value: '', message: '请输入新密码' },
  { field: 'confirm_password', value: 'different', message: '两次输入的新密码不一致' },
] as const

export const profilePermissionCases = [
  { permissions: ['account.update.self'], update: true, password: false, deletion: false },
  { permissions: ['account_password.update.self'], update: false, password: true, deletion: false },
  {
    permissions: ['account.delete.self', 'account.delete.any'],
    update: false,
    password: false,
    deletion: true,
  },
  {
    permissions: ['account.update.any', 'account_password.update.any', 'account.delete.any'],
    update: false,
    password: false,
    deletion: false,
  },
]
