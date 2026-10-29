<template>
  <UiDialog v-model="visible" :busy="busy" destroy-on-close align-center variant="wide-form">
    <div v-if="!user" v-loading="loading" class="min-h-40" />
    <div v-else v-loading="loading" class="p-6">
      <el-alert
        v-if="permissionsError"
        :title="permissionsError"
        type="warning"
        :closable="false"
        class="mb-4"
      />
      <UserDetailHeader
        :user="user"
        :user-avatars="userAvatars"
        :permission-state="permissionState"
        :is-banned="isBanned"
        :ban-remaining="banRemaining"
      />

      <el-tabs type="border-card">
        <el-tab-pane label="角色列表">
          <UserProfilesPane
            :profiles="profiles"
            :loading="profilesLoading"
            :disabled-prev="profilesPrevDisabled"
            :disabled-next="profilesNextDisabled"
            :page-size="profilesPageSize"
            @prev="$emit('profiles-prev')"
            @next="$emit('profiles-next')"
            @page-size-change="$emit('profiles-page-size-change', $event)"
          />
        </el-tab-pane>

        <el-tab-pane label="权限">
          <UserPermissionPane
            :user="user"
            :visible="visible"
            :is-self="isSelf"
            :permission-state="permissionState"
            :permissions-loading="permissionsLoading"
            :disabled="busy || !!permissionsError"
            :current-permissions="currentPermissions"
            :current-user-protected="currentUserProtected"
            @grant-role="(roleId) => $emit('grant-role', roleId)"
            @revoke-role="(roleId) => $emit('revoke-role', roleId)"
            @transfer-protected-subject="$emit('transfer-protected-subject')"
            @set-permission="
              (permissionCode, effect) => $emit('set-permission', permissionCode, effect)
            "
            @clear-permission="(permissionCode) => $emit('clear-permission', permissionCode)"
          />
        </el-tab-pane>

        <el-tab-pane label="账号操作">
          <UserAccountActionsPane
            :disabled="busy || !!permissionsError"
            :user="user"
            :is-banned="isBanned"
            :is-self="isSelf"
            :permission-state="permissionState"
            :current-permissions="currentPermissions"
            :current-user-protected="currentUserProtected"
            @show-ban="$emit('show-ban')"
            @unban="(targetUser) => $emit('unban', targetUser)"
            @show-reset-password="$emit('show-reset-password')"
            @delete-user="(targetUser) => $emit('delete-user', targetUser)"
          />
        </el-tab-pane>
      </el-tabs>
    </div>
  </UiDialog>
</template>

<script setup lang="ts">
import type { PermissionOverrideEffect, Profile, User, UserPermissionsResponse } from '@/api/types'
import UiDialog from '@/components/ui/UiDialog.vue'
import UserAccountActionsPane from '@/components/admin/users/UserAccountActionsPane.vue'
import UserDetailHeader from '@/components/admin/users/UserDetailHeader.vue'
import UserPermissionPane from '@/components/admin/users/UserPermissionPane.vue'
import UserProfilesPane from '@/components/admin/users/UserProfilesPane.vue'

const visible = defineModel<boolean>('visible', { required: true })

defineProps<{
  user: User | null
  busy: boolean
  loading: boolean
  profiles: Profile[]
  userAvatars: Record<string, string>
  profilesLoading: boolean
  profilesPrevDisabled: boolean
  profilesNextDisabled: boolean
  profilesPageSize: number
  isBanned: boolean
  banRemaining: string
  isSelf: boolean
  permissionState: UserPermissionsResponse | null
  permissionsLoading: boolean
  permissionsError: string
  currentPermissions: string[]
  currentUserProtected: boolean
}>()

defineEmits<{
  'profiles-prev': []
  'profiles-next': []
  'profiles-page-size-change': [value: number]
  'grant-role': [roleId: string]
  'revoke-role': [roleId: string]
  'transfer-protected-subject': []
  'set-permission': [permissionCode: string, effect: PermissionOverrideEffect]
  'clear-permission': [permissionCode: string]
  'show-ban': []
  unban: [user: User]
  'show-reset-password': []
  'delete-user': [user: User]
}>()
</script>
