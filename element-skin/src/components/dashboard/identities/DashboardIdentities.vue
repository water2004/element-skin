<template>
  <PageContainer variant="editor" class="identity-section animate-fade-in">
    <PageHeader title="身份管理" subtitle="连接并管理用于第三方登录和外部能力的账号"
      ><template #actions
        ><UiButton
          v-if="canCreateIdentity"
          size="large"
          variant="primary"
          hover-effect
          :icon="Plus"
          :disabled="blocked || !linkProviders.length"
          @click="openAddIdentity"
        >
          添加身份
        </UiButton></template
      ></PageHeader
    >

    <div v-if="readError" class="mb-5 space-y-3">
      <el-alert
        title="无法加载完整身份信息"
        :description="readError"
        type="error"
        :closable="false"
        show-icon
      />
      <UiButton :disabled="busy || loading" @click="reload">重新加载</UiButton>
    </div>

    <div v-loading="loading" class="min-h-[280px]">
      <div v-if="identityGroups.length" class="grid gap-5">
        <div
          class="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-[var(--color-text-light)]"
        >
          <span>已连接 {{ identities.length }} 个身份</span>
          <span>来自 {{ identityGroups.length }} 个提供方</span>
          <span v-if="reauthorizationCount" class="text-[var(--el-color-danger)]">
            {{ reauthorizationCount }} 个需要重新连接
          </span>
        </div>

        <IdentityProviderSection
          v-for="group in identityGroups"
          :key="group.id"
          :group="group"
          :bindings="bindings"
          :can-add="canCreateIdentity"
          :can-update="canUpdateIdentity"
          :can-delete="canDeleteIdentity"
          :authorizing-provider-id="authorizingProviderId"
          :reconnecting-identity-id="reconnectingIdentityId"
          :busy="blocked"
          @add="connectProvider"
          @reconnect="reconnectIdentity"
          @rename="renameIdentity"
          @remove="removeIdentity"
          @manage-roles="goToRoles"
        />
      </div>

      <el-empty v-else-if="!loading && !readError" description="尚未连接外部身份">
        <UiButton
          hover-effect
          variant="primary"
          v-if="canCreateIdentity && linkProviders.length"
          :disabled="blocked"
          @click="openAddIdentity"
        >
          添加第一个身份
        </UiButton>
      </el-empty>
    </div>

    <AddIdentityDialog
      v-model="showAddIdentityDialog"
      :providers="linkProviders"
      :identities="identities"
      :authorizing-provider-id="authorizingProviderId"
      :busy="busy"
      @connect="connectProvider"
    />
  </PageContainer>
</template>

<script setup lang="ts">
import PageContainer from '@/components/common/PageContainer.vue'
import PageHeader from '@/components/common/PageHeader.vue'
import { computed, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { Plus } from '@element-plus/icons-vue'
import UiButton from '@/components/ui/UiButton.vue'
import AddIdentityDialog from './AddIdentityDialog.vue'
import IdentityProviderSection from './IdentityProviderSection.vue'
import type { IdentityProviderGroup } from './viewTypes'
import { useIdentityManagement } from './useIdentityManagement'
import { getApiErrorMessage, type ApiErrorDescriptor } from '@/utils/error'

const route = useRoute()
const router = useRouter()
const {
  providers,
  identities,
  bindings,
  loading,
  readError,
  busy,
  blocked,
  showAddIdentityDialog,
  authorizingProviderId,
  reconnectingIdentityId,
  linkProviders,
  canCreateIdentity,
  canUpdateIdentity,
  canDeleteIdentity,
  openAddIdentity,
  connectProvider,
  reconnectIdentity,
  renameIdentity,
  removeIdentity,
  reload,
} = useIdentityManagement((url) => window.location.assign(url))
const reauthorizationCount = computed(
  () =>
    identities.value.filter(
      (identity) => identity.authorization_status === 'reauthorization_required',
    ).length,
)

const identityGroups = computed<IdentityProviderGroup[]>(() => {
  const grouped = new Map<string, IdentityProviderGroup>()
  for (const identity of identities.value) {
    const current = grouped.get(identity.provider_id)
    if (current) {
      current.identities.push(identity)
      continue
    }
    grouped.set(identity.provider_id, {
      id: identity.provider_id,
      name: identity.provider_name,
      adapter: identity.provider_adapter,
      icon_url: identity.provider_icon_url,
      enabled: identity.provider_enabled,
      link_enabled: identity.provider_link_enabled,
      identities: [identity],
    })
  }
  const order = new Map(providers.value.map((provider, index) => [provider.id, index]))
  return [...grouped.values()].sort((left, right) => {
    const leftOrder = order.get(left.id) ?? Number.MAX_SAFE_INTEGER
    const rightOrder = order.get(right.id) ?? Number.MAX_SAFE_INTEGER
    return leftOrder - rightOrder || left.name.localeCompare(right.name)
  })
})

function goToRoles() {
  if (busy.value) return
  void router.push('/dashboard/roles')
}

onMounted(async () => {
  const redirectedError = identityRedirectError()
  if (redirectedError?.reason === 'incomplete') {
    ElMessage.info(getApiErrorMessage(redirectedError))
  } else if (redirectedError) {
    ElMessage.error(getApiErrorMessage(redirectedError, '身份连接失败'))
  } else if (typeof route.query.linked_identity_id === 'string') {
    ElMessage.success('身份连接已更新')
  }
  if (redirectedError || typeof route.query.linked_identity_id === 'string') {
    const query = { ...route.query }
    delete query.error_object
    delete query.error_operation
    delete query.error_reason
    delete query.linked_identity_id
    await router.replace({ query })
  }
})

function identityRedirectError(): ApiErrorDescriptor | null {
  const object = route.query.error_object
  const operation = route.query.error_operation
  const reason = route.query.error_reason
  if (typeof object !== 'string' || typeof operation !== 'string' || typeof reason !== 'string') {
    return null
  }
  return { object, operation, reason }
}
</script>
