<template>
  <PageContainer variant="wide" class="animate-fade-in">
    <PageHeader title="第三方应用" subtitle="查看、审核和停用全站已注册的第三方应用">
      <template #icon><Link /></template>
      <template #actions>
        <UiButton
          loading-mode="icon"
          :icon="Refresh"
          :loading="loading || grantsLoading"
          @click="loadData"
        >
          刷新
        </UiButton>
      </template>
    </PageHeader>

    <UiCard v-if="canReadApps" shadow="never">
      <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
        <UiSegmented v-model="status" @change="changeStatus">
          <el-radio-button
            v-for="option in statusOptions"
            :key="option.value"
            :value="option.value"
          >
            {{ option.label }}
          </el-radio-button>
        </UiSegmented>
        <span class="text-sm text-[var(--color-text-light)]"> 当前 {{ apps.length }} 个应用 </span>
      </div>

      <el-table
        :data="apps"
        class="modern-table w-full"
        v-loading="loading && !appRead.confirmed.value"
        @row-click="openDetails"
      >
        <el-table-column label="应用" min-width="280">
          <template #default="{ row }">
            <div class="flex min-w-0 flex-col">
              <span class="font-semibold text-[var(--color-heading)]">{{ row.name }}</span>
              <span class="mt-1 truncate text-sm text-[var(--color-text-light)]">
                {{ row.description || '开发者未填写说明' }}
              </span>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="所有者" min-width="180">
          <template #default="{ row }">
            <span class="font-mono text-xs text-[var(--color-text-light)]">
              {{ row.owner_user_id }}
            </span>
          </template>
        </el-table-column>
        <el-table-column label="类型" width="120" align="center">
          <template #default="{ row }">
            <el-tag size="small">{{ clientTypeLabel(row.client_type) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="110" align="center">
          <template #default="{ row }">
            <el-tag size="small" :type="statusType(row.status)">
              {{ statusLabel(row.status) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="更新时间" width="160">
          <template #default="{ row }">
            <span class="text-xs text-[var(--color-text-light)]">
              {{ formatDate(row.updated_at) }}
            </span>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="100" fixed="right" align="center">
          <template #default="{ row }">
            <el-button
              link
              type="primary"
              :disabled="detail.busy.value"
              @click.stop="openDetails(row)"
              >详情</el-button
            >
          </template>
        </el-table-column>
        <template #empty
          ><span v-if="appRead.failed.value">读取失败，请重试</span
          ><el-empty v-else-if="appRead.confirmed.value" description="暂无第三方应用" /><span v-else
            >读取中</span
          ></template
        >
      </el-table>
    </UiCard>

    <UiCard v-if="canReadGrants" shadow="never" class="mt-6">
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div class="font-semibold text-[var(--color-heading)]">用户授权</div>
            <div class="mt-1 text-xs text-[var(--color-text-light)]">
              撤销后，该授权关联的访问令牌、刷新令牌和未使用授权码立即失效。
            </div>
          </div>
          <el-tag effect="plain">{{ grants.length }} 条</el-tag>
        </div>
      </template>

      <el-table
        :data="grants"
        class="modern-table w-full"
        v-loading="grantsLoading && !grantRead.confirmed.value"
      >
        <el-table-column label="应用" min-width="220">
          <template #default="{ row }">
            <div class="flex min-w-0 flex-col">
              <span class="font-medium text-[var(--color-heading)]">
                {{ appName(row.client_id) }}
              </span>
              <span class="truncate font-mono text-xs text-[var(--color-text-light)]">
                {{ row.client_id }}
              </span>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="用户" min-width="190">
          <template #default="{ row }">
            <span class="font-mono text-xs text-[var(--color-text-light)]">{{ row.user_id }}</span>
          </template>
        </el-table-column>
        <el-table-column label="授权范围" min-width="280">
          <template #default="{ row }">
            <div class="flex flex-wrap gap-1.5">
              <el-tag v-for="scope in grantScopes(row)" :key="scope" size="small" effect="plain">
                {{ scope }}
              </el-tag>
              <span
                v-if="grantScopes(row).length === 0"
                class="text-xs text-[var(--color-text-light)]"
                >-</span
              >
            </div>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="100" align="center">
          <template #default="{ row }">
            <el-tag size="small" :type="row.status === 'active' ? 'success' : 'info'">
              {{ row.status === 'active' ? '有效' : '已撤销' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="授权时间" width="160">
          <template #default="{ row }">
            <span class="text-xs text-[var(--color-text-light)]">{{
              formatDate(row.created_at)
            }}</span>
          </template>
        </el-table-column>
        <el-table-column
          v-if="canRevokeGrants"
          label="操作"
          width="100"
          fixed="right"
          align="center"
        >
          <template #default="{ row }">
            <el-button
              v-if="row.status === 'active'"
              link
              type="danger"
              :loading="revokingGrantId === row.id"
              :disabled="grantFlow.busy.value"
              @click="revokeGrant(row)"
            >
              撤销
            </el-button>
          </template>
        </el-table-column>
        <template #empty
          ><span v-if="grantRead.failed.value">读取失败，请重试</span
          ><el-empty v-else-if="grantRead.confirmed.value" description="暂无用户授权" /><span v-else
            >读取中</span
          ></template
        >
      </el-table>
    </UiCard>

    <AdminOAuthAppDetailDialog
      v-model:visible="detailVisible"
      :app="selectedApp"
      :catalog="catalog"
      :loading="detailLoading"
      :reviewing="detail.busy.value"
      :can-review="canReviewApps"
      @review="review"
    />
  </PageContainer>
</template>

<script setup lang="ts">
import { useReadState } from '@/composables/useReadState'
import PageContainer from '@/components/common/PageContainer.vue'
import UiButton from '@/components/ui/UiButton.vue'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Link, Refresh } from '@element-plus/icons-vue'
import {
  getAdminOAuthApp,
  getPermissionCatalog,
  listAdminOAuthApps,
  listAdminOAuthGrants,
  revokeAdminOAuthGrant,
  reviewAdminOAuthApp,
  type OAuthClient,
  type OAuthClientSummary,
  type OAuthClientStatus,
  type OAuthGrant,
} from '@/api/oauth'
import type { PermissionDefinition } from '@/api/types'
import { useSessionStore } from '@/stores/session'
import { storeToRefs } from 'pinia'
import UiCard from '@/components/ui/UiCard.vue'
import UiSegmented from '@/components/ui/UiSegmented.vue'
import PageHeader from '@/components/common/PageHeader.vue'
import AdminOAuthAppDetailDialog from '@/components/admin/oauth/AdminOAuthAppDetailDialog.vue'
import { getErrorMessage, getErrorStatus } from '@/utils/error'
import { useDialogFlow } from '@/composables/useDialogFlow'

const status = ref<OAuthClientStatus | 'all'>('all')
const sessionStore = useSessionStore()
const { user } = storeToRefs(sessionStore)
const actorKey = computed(() => (user.value ? `${sessionStore.generation}:${user.value.id}` : null))
const permissionSet = computed(() => new Set(user.value?.permissions || []))
const canReadApps = computed(() => permissionSet.value.has('oauth_app.read.any'))
const canReviewApps = computed(() => permissionSet.value.has('oauth_app.review.any'))
const canReadGrants = computed(() => permissionSet.value.has('oauth_grant.read.any'))
const canRevokeGrants = computed(() => permissionSet.value.has('oauth_grant.revoke.any'))
const canReadPermissionCatalog = computed(() => permissionSet.value.has('permission.read.any'))
const apps = ref<OAuthClientSummary[]>([])
const grants = ref<OAuthGrant[]>([])
const catalog = ref<PermissionDefinition[]>([])
const appRead = useReadState()
const loading = appRead.loading
const detailLoading = ref(false)
const reviewingId = ref('')
const grantRead = useReadState()
const grantsLoading = grantRead.loading
const revokingGrantId = ref('')
const selectedApp = ref<OAuthClient | null>(null)
const statusOptions: Array<{
  label: string
  value: OAuthClientStatus | 'all'
}> = [
  { label: '全部应用', value: 'all' },
  { label: '待审核', value: 'pending' },
  { label: '已通过', value: 'active' },
  { label: '已驳回', value: 'rejected' },
  { label: '已停用', value: 'disabled' },
]

const targetId = ref('')
const grantTargetId = ref('')
let detailPromptOwner: symbol | null = null
let grantPromptOwner: symbol | null = null
let disposed = false
let catalogRead = 0
const detail = useDialogFlow({
  actorKey: computed(() => (actorKey.value ? `${actorKey.value}:${targetId.value}` : null)),
  allowed: canReadApps,
  dirty: computed(() => false),
  reset: () => {
    selectedApp.value = null
    detailLoading.value = false
    reviewingId.value = ''
    if (detailPromptOwner) {
      detailPromptOwner = null
      ElMessageBox.close()
    }
  },
})
const detailVisible = detail.open
const grantFlow = useDialogFlow({
  actorKey: computed(() => (actorKey.value ? `${actorKey.value}:${grantTargetId.value}` : null)),
  allowed: computed(() => canReadGrants.value && canRevokeGrants.value),
  dirty: computed(() => false),
  reset: () => {
    revokingGrantId.value = ''
    if (grantPromptOwner) {
      grantPromptOwner = null
      ElMessageBox.close()
    }
  },
})
watch(
  canReviewApps,
  (allowed) => {
    if (!allowed && detail.busy.value) detail.open.value = false
  },
  { flush: 'sync' },
)
watch(
  [actorKey, canReadApps, canReadGrants, canReadPermissionCatalog],
  () => {
    appRead.reset()
    grantRead.reset()
    catalogRead++
    apps.value = []
    grants.value = []
    catalog.value = []
    loading.value = false
    grantsLoading.value = false
    if (actorKey.value) void loadData()
  },
  { immediate: true, flush: 'sync' },
)
onBeforeUnmount(() => {
  disposed = true
})

async function loadData() {
  await Promise.all([
    canReadPermissionCatalog.value ? loadCatalog() : Promise.resolve(),
    canReadApps.value ? loadApps() : Promise.resolve(),
    canReadGrants.value ? loadGrants() : Promise.resolve(),
  ])
}

async function loadCatalog() {
  const actor = actorKey.value
  const request = ++catalogRead
  const current = () =>
    !disposed &&
    actor === actorKey.value &&
    request === catalogRead &&
    canReadPermissionCatalog.value
  try {
    const res = await getPermissionCatalog()
    if (current()) catalog.value = res.data.permissions
  } catch (error) {
    if (current()) ElMessage.error(getErrorMessage(error, '加载权限目录失败'))
  }
}

async function loadApps() {
  if (!canReadApps.value) return
  await appRead.load(
    () => listAdminOAuthApps(status.value),
    (res) => {
      apps.value = res.data.items
    },
    (error) => ElMessage.error(getErrorMessage(error, '加载第三方应用失败')),
    true,
  )
}

function changeStatus() {
  appRead.reset()
  apps.value = []
  void loadApps()
}

async function review(clientId: string, nextStatus: Exclude<OAuthClientStatus, 'pending'>) {
  const app = selectedApp.value
  if (
    !canReviewApps.value ||
    detail.busy.value ||
    detailLoading.value ||
    !app ||
    app.client_id !== clientId ||
    app.status === nextStatus
  )
    return
  const originalStatus = app.status
  const updatedAt = app.updated_at
  const current = detail.start()
  if (!current) return
  reviewingId.value = clientId
  try {
    const reason = await reviewReason(nextStatus)
    if (
      reason === null ||
      !current() ||
      !canReviewApps.value ||
      selectedApp.value?.status !== originalStatus ||
      selectedApp.value?.updated_at !== updatedAt
    )
      return
    const res = await reviewAdminOAuthApp(clientId, nextStatus, reason)
    if (!current()) return
    appRead.invalidate()
    apps.value = apps.value.map((item) =>
      item.client_id === clientId ? summaryFromClient(res.data) : item,
    )
    selectedApp.value = res.data
    ElMessage.success('应用状态已更新')
  } catch (error) {
    if (current())
      ElMessage.error(
        getErrorMessage(error, '更新应用状态失败') +
          (!getErrorStatus(error) ? '；未能确认写入结果，请核对后再重试' : ''),
      )
  } finally {
    if (current()) reviewingId.value = ''
    detail.finish(current)
  }
}

async function loadGrants() {
  if (!canReadGrants.value) return
  await grantRead.load(
    listAdminOAuthGrants,
    (res) => {
      grants.value = res.data.items
    },
    (error) => ElMessage.error(getErrorMessage(error, '加载用户授权失败')),
    true,
  )
}

async function revokeGrant(grant: OAuthGrant) {
  if (!canRevokeGrants.value || grantFlow.busy.value || grant.status !== 'active') return
  grantTargetId.value = grant.id
  grantFlow.open.value = true
  const current = grantFlow.start()
  if (!current) return
  const id = grant.id
  revokingGrantId.value = id
  try {
    const owner = Symbol('grant confirmation')
    grantPromptOwner = owner
    try {
      await ElMessageBox.confirm(
        '撤销后，该授权下的访问令牌、刷新令牌和未使用授权码都会立即失效。',
        '撤销用户授权',
        { type: 'warning', confirmButtonText: '撤销', cancelButtonText: '取消' },
      )
    } finally {
      if (grantPromptOwner === owner) grantPromptOwner = null
    }
    if (
      !current() ||
      !canRevokeGrants.value ||
      !grants.value.some((item) => item.id === id && item.status === 'active')
    )
      return
    await revokeAdminOAuthGrant(id)
    if (!current()) return
    grantRead.invalidate()
    grants.value = grants.value.map((item) =>
      item.id === id ? { ...item, status: 'revoked' as const, revoked_at: Date.now() } : item,
    )
    ElMessage.success('用户授权已撤销')
  } catch (error) {
    if (current() && error !== 'cancel' && error !== 'close')
      ElMessage.error(
        getErrorMessage(error, '撤销用户授权失败') +
          (!getErrorStatus(error) ? '；未能确认写入结果，请核对后再重试' : ''),
      )
  } finally {
    if (current()) grantFlow.open.value = false
    grantFlow.finish(current)
  }
}

async function reviewReason(nextStatus: Exclude<OAuthClientStatus, 'pending'>) {
  if (nextStatus === 'active') return ''
  const owner = Symbol('review reason')
  detailPromptOwner = owner
  try {
    const promptResult = (await ElMessageBox.prompt(
      nextStatus === 'rejected' ? '请填写驳回原因' : '请填写停用原因',
      nextStatus === 'rejected' ? '驳回第三方应用' : '停用第三方应用',
      {
        confirmButtonText: nextStatus === 'rejected' ? '确认驳回' : '确认停用',
        cancelButtonText: '取消',
        inputType: 'textarea',
        inputPlaceholder: '原因会发送给应用开发者',
        inputValidator: (value) => {
          const trimmed = value.trim()
          if (!trimmed) return '原因不能为空'
          if ([...trimmed].length > 500) return '原因不能超过 500 个字符'
          return true
        },
      },
    )) as { value: string }
    return promptResult.value.trim()
  } catch {
    return null
  } finally {
    if (detailPromptOwner === owner) detailPromptOwner = null
  }
}

async function openDetails(app: OAuthClientSummary) {
  if (detail.busy.value || !canReadApps.value) return
  detailVisible.value = false
  targetId.value = app.client_id
  detailVisible.value = true
  const current = detail.snapshot()
  detailLoading.value = true
  try {
    const res = await getAdminOAuthApp(app.client_id)
    if (current()) selectedApp.value = res.data
  } catch (error) {
    if (current()) {
      detailVisible.value = false
      ElMessage.error(getErrorMessage(error, '加载应用详情失败'))
    }
  } finally {
    if (current()) detailLoading.value = false
  }
}

function statusLabel(appStatus: OAuthClientStatus) {
  const labels: Record<OAuthClientStatus, string> = {
    pending: '待审核',
    active: '已通过',
    rejected: '已驳回',
    disabled: '已停用',
  }
  return labels[appStatus]
}

function statusType(appStatus: OAuthClientStatus) {
  if (appStatus === 'active') return 'success'
  if (appStatus === 'rejected') return 'danger'
  if (appStatus === 'pending') return 'warning'
  return 'info'
}

function clientTypeLabel(clientType: OAuthClient['client_type']) {
  return clientType === 'confidential' ? '机密应用' : '公开应用'
}

function appName(clientId: string) {
  return apps.value.find((app) => app.client_id === clientId)?.name || '未知应用'
}

function grantScopes(grant: OAuthGrant) {
  return [...grant.oidc_scopes, ...grant.permissions]
}

function summaryFromClient(app: OAuthClient): OAuthClientSummary {
  return {
    client_id: app.client_id,
    owner_user_id: app.owner_user_id,
    name: app.name,
    description: app.description,
    client_type: app.client_type,
    status: app.status,
    created_at: app.created_at,
    updated_at: app.updated_at,
  }
}

function formatDate(value?: number) {
  if (!value) return '-'
  return new Date(value).toLocaleString('zh-CN', { hour12: false })
}
</script>
