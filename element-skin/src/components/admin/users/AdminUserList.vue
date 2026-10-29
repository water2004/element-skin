<template>
  <PageContainer variant="wide" class="animate-fade-in">
    <PageHeader title="用户管理" subtitle="管理站内所有用户及其角色的状态与权限">
      <template #icon><UserFilled /></template>
      <template #actions>
        <UiButton
          loading-mode="icon"
          :icon="Refresh"
          :loading="loading"
          @click="refreshUsersFromFirst"
        >
          刷新
        </UiButton>
      </template>
    </PageHeader>

    <SearchBar
      v-model="searchQuery"
      :loading="loading"
      placeholder="搜索用户名 / 邮箱 / 角色名"
      class="mb-6"
      @clear="handleClearSearch"
      @search="handleSearch"
    />

    <UiCard shadow="never">
      <AdminUserTable
        :users="users"
        :disabled="blocked"
        :loading="loading"
        :user-avatars="userAvatars"
        @manage="showUserDetailDialog"
      />

      <div class="pagination-container">
        <CursorPager
          v-if="users.length > 0"
          :count="users.length"
          :loading="loading"
          :disabled-prev="loading || !usersPagination.canGoPrev.value"
          :disabled-next="loading || !usersPagination.canGoNext.value"
          :page-size="usersPagination.limit.value"
          @prev="handleUsersPrevPage"
          @next="handleUsersNextPage"
          @page-size-change="handleUsersPageSizeChange"
        />
      </div>
    </UiCard>

    <UserDetailDialog
      v-model:visible="userDetailDialogVisible"
      :user="currentUser"
      :busy="detail.busy.value || resetPasswordDialogVisible || banDialogVisible"
      :loading="detailLoading"
      :profiles="userProfiles"
      :user-avatars="userAvatars"
      :profiles-loading="profilesLoading"
      :profiles-prev-disabled="blocked || !profilesPagination.canGoPrev.value"
      :profiles-next-disabled="blocked || !profilesPagination.canGoNext.value"
      :profiles-page-size="profilesPagination.limit.value"
      :is-banned="currentUser ? isUserBanned(currentUser) : false"
      :ban-remaining="formatBanRemaining(currentUser?.banned_until)"
      :is-self="currentUser ? isCurrentUserSelf(currentUser) : false"
      :permission-state="currentPermissionState"
      :permissions-loading="permissionsLoading"
      :permissions-error="permissionsError"
      :current-permissions="loggedInUser?.permissions || []"
      :current-user-protected="Boolean(loggedInUser?.protected)"
      @profiles-prev="handleProfilesPrevPage"
      @profiles-next="handleProfilesNextPage"
      @profiles-page-size-change="handleProfilesPageSizeChange"
      @grant-role="grantRole"
      @revoke-role="revokeRole"
      @transfer-protected-subject="transferProtected"
      @set-permission="setPermission"
      @clear-permission="clearPermission"
      @show-ban="showBanDialog"
      @unban="unbanUser"
      @show-reset-password="showResetPasswordDialog"
      @delete-user="deleteUser"
    />

    <ResetPasswordDialog
      v-model:visible="resetPasswordDialogVisible"
      v-model:new-password="resetPasswordForm.new_password"
      v-model:confirm-password="resetPasswordForm.confirm_password"
      :resetting="resetting"
      @confirm="confirmResetPassword"
    />

    <BanUserDialog
      v-model:visible="banDialogVisible"
      v-model:duration-type="banDurationType"
      v-model:preset-duration="banPresetDuration"
      v-model:custom-hours="banCustomHours"
      v-model:reason="banReason"
      :presets="presetDurations"
      :until-label="formatBanUntilTime()"
      :banning="banning"
      @confirm="confirmBanUser"
    />
  </PageContainer>
</template>

<script setup lang="ts">
import PageContainer from '@/components/common/PageContainer.vue'
import UiButton from '@/components/ui/UiButton.vue'
import { computed, ref, reactive, onBeforeUnmount, onMounted, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { Refresh, UserFilled } from '@element-plus/icons-vue'
import CursorPager from '@/components/common/CursorPager.vue'
import UiCard from '@/components/ui/UiCard.vue'
import SearchBar from '@/components/common/SearchBar.vue'
import AdminUserTable from '@/components/admin/users/AdminUserTable.vue'
import UserDetailDialog from '@/components/admin/users/UserDetailDialog.vue'
import ResetPasswordDialog from '@/components/admin/users/ResetPasswordDialog.vue'
import BanUserDialog from '@/components/admin/users/BanUserDialog.vue'
import { getAvatarForHash } from '@/composables/useAvatar'
import { useCursorPagination } from '@/composables/useCursorPagination'
import { useSessionStore } from '@/stores/session'
import { storeToRefs } from 'pinia'
import { getUsers } from '@/api/admin/users'
import type { User } from '@/api/types'
import { useAdminUserDetail } from './useAdminUserDetail'
import PageHeader from '@/components/common/PageHeader.vue'
import {
  banDurationPresets,
  buildUserSearchParams,
  formatBanRemaining,
  formatBanUntilTime as formatBanUntilTimeLabel,
  isUserBanned,
  type UserQueryParams,
} from '@/components/admin/users/userListDisplay'

const users = ref<User[]>([])
const usersPagination = useCursorPagination<User>(20)
const limit = usersPagination.limit
const loading = ref(false)
const searchQuery = ref('')
const activeSearchQuery = ref('') // 当前生效的搜索词（点击搜索按钮后才同步）
const userAvatars = reactive<Record<string, string>>({}) // hash -> base64 avatar image cache
const sessionStore = useSessionStore()
const { user: loggedInUser } = storeToRefs(sessionStore)
const canReadUsers = computed(() => !!loggedInUser.value?.permissions?.includes('user.read.any'))
const actorKey = computed(() =>
  loggedInUser.value ? `${sessionStore.generation}:${loggedInUser.value.id}` : null,
)
let usersRead = 0
const staleUserPage = Symbol('stale user page')
const {
  flow: detail,
  blocked,
  detailLoading,
  currentUser,
  currentPermissionState,
  permissionsLoading,
  permissionsError,
  userProfiles,
  profilesPagination,
  profilesLoading,
  resetPasswordDialogVisible,
  resetPasswordForm,
  resetting,
  banDialogVisible,
  banDurationType,
  banPresetDuration,
  banCustomHours,
  banReason,
  banning,
  showUserDetailDialog,
  handleProfilesPageSizeChange,
  handleProfilesNextPage,
  handleProfilesPrevPage,
  grantRole,
  revokeRole,
  transferProtected,
  setPermission,
  clearPermission,
  deleteUser,
  showResetPasswordDialog,
  confirmResetPassword,
  showBanDialog,
  confirmBanUser,
  unbanUser,
} = useAdminUserDetail({
  actorKey,
  actor: loggedInUser,
  refreshUsers: async () => {
    if (!(await refreshUsers(true))) throw new Error('User list refresh failed')
  },
  refreshActor: () => sessionStore.fetchMe(),
})
const userDetailDialogVisible = detail.open
const isCurrentUserSelf = (user: User) => loggedInUser.value?.id === user.id

const presetDurations = banDurationPresets

function buildSearchParams(extraParams: UserQueryParams = {}): UserQueryParams {
  return buildUserSearchParams(activeSearchQuery.value, limit.value, extraParams)
}

async function readUsersPage(params: UserQueryParams, silent = false) {
  if (!actorKey.value || !canReadUsers.value) return null
  const actor = actorKey.value
  const request = ++usersRead
  const current = () => request === usersRead && actor === actorKey.value && canReadUsers.value
  loading.value = true
  usersPagination.isLoading.value = true
  try {
    const res = await getUsers(params)
    if (!current()) return null
    users.value = res.data.items
    return res.data
  } catch {
    if (current() && !silent) ElMessage.error('加载用户列表失败')
    return null
  } finally {
    if (current()) {
      loading.value = false
      usersPagination.isLoading.value = false
    }
  }
}

async function refreshUsers(silent = false) {
  const page = await readUsersPage(
    buildSearchParams({ cursor: usersPagination.currentCursor.value }),
    silent,
  )
  if (!page) return false
  usersPagination.setPageData(page)
  return true
}

async function refreshUsersFromFirst() {
  usersPagination.reset()
  await refreshUsers()
}

/** Load avatars for all users on the current page (sequentially, one WebGL at a time) */
async function loadAvatarsForUsers(userList: User[]) {
  for (const u of userList) {
    if (u.avatar_hash && !userAvatars[u.avatar_hash]) {
      const img = await getAvatarForHash(u.avatar_hash)
      if (img) userAvatars[u.avatar_hash] = img
    }
  }
}

async function changeUsersPage(direction: 'prev' | 'next') {
  if (loading.value) return
  const read = async (cursor: string | null, pageLimit: number) => {
    const page = await readUsersPage(buildSearchParams({ cursor, limit: pageLimit }))
    if (!page) throw staleUserPage
    return page
  }
  try {
    if (direction === 'next') await usersPagination.goToNextPage(read)
    else await usersPagination.goToPrevPage(read)
  } catch (error) {
    if (error !== staleUserPage) ElMessage.error('加载用户列表失败')
  }
}
const handleUsersNextPage = () => changeUsersPage('next')
const handleUsersPrevPage = () => changeUsersPage('prev')

async function handleUsersPageSizeChange(value: number) {
  if (!usersPagination.setLimit(value)) return
  await refreshUsersFromFirst()
}

function handleSearch() {
  activeSearchQuery.value = searchQuery.value.trim()
  usersPagination.reset()
  refreshUsers()
}

function handleClearSearch() {
  searchQuery.value = ''
  activeSearchQuery.value = ''
  usersPagination.reset()
  refreshUsers()
}

const formatBanUntilTime = () =>
  formatBanUntilTimeLabel(banDurationType.value, banPresetDuration.value, banCustomHours.value)

onMounted(refreshUsersFromFirst)
onBeforeUnmount(() => {
  usersRead++
})
watch([actorKey, canReadUsers], () => {
  usersRead++
  users.value = []
  usersPagination.reset()
  loading.value = false
  if (actorKey.value) void refreshUsersFromFirst()
})

// Watch users list changes to load avatars
watch(users, (newUsers) => {
  if (newUsers?.length) loadAvatarsForUsers(newUsers)
})

// When dialog opens and user has avatar_hash, ensure it's loaded
watch(currentUser, async (u) => {
  if (u?.avatar_hash && !userAvatars[u.avatar_hash]) {
    const img = await getAvatarForHash(u.avatar_hash)
    if (img) userAvatars[u.avatar_hash] = img
  }
})
</script>
