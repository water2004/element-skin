<template>
  <PageContainer variant="editor" class="space-y-6 animate-fade-in">
    <PageHeader
      :title="clientId ? '修改第三方应用' : '申请第三方应用'"
      :subtitle="
        app
          ? '在完整页面中维护授权方式、API 权限和可选的 Webhook endpoint。'
          : '填写应用能力并提交审核；不需要事件通知时无需配置 Webhook。'
      "
    >
      <template #leading>
        <el-button circle plain aria-label="返回第三方应用" :disabled="busy" @click="backToList">
          <el-icon><ArrowLeft /></el-icon>
        </el-button>
      </template>
      <template v-if="app" #meta>
        <el-tag size="small" :type="statusType(app.status)">
          {{ statusLabel(app.status) }}
        </el-tag>
        <CopyValue label="Client ID" :value="app.client_id" size="small" />
      </template>
    </PageHeader>

    <el-skeleton v-if="loading" :rows="10" animated />
    <el-alert
      v-else-if="!allowed"
      type="warning"
      :closable="false"
      show-icon
      title="当前账号无权访问此应用表单"
    />
    <el-alert v-else-if="loadError" type="error" :closable="false" show-icon :title="loadError">
      <el-button @click="load">重试加载</el-button>
    </el-alert>

    <template v-else-if="ready">
      <el-alert
        v-if="clientSecret"
        class="!mb-6"
        type="success"
        :closable="false"
        show-icon
        title="Client Secret 只显示一次"
      >
        <CopyValue label="Client Secret" :value="clientSecret" tone="success" />
      </el-alert>

      <el-alert
        v-for="item in visibleEndpointSecrets"
        :key="item.id"
        class="!mb-6"
        type="success"
        :closable="false"
        show-icon
        title="Webhook 签名密钥只显示一次"
      >
        <span class="block break-all">{{ item.url }}</span>
        <CopyValue label="Webhook 签名密钥" :value="item.secret" tone="success" />
      </el-alert>

      <UiCard v-if="deleted || (app && !clientId)">
        <el-result icon="success" :title="deleted ? '应用已删除' : '应用已提交审核'">
          <template #extra>
            <el-button v-if="!deleted && canEditCreated" type="primary" @click="openCreated">
              管理应用
            </el-button>
          </template>
        </el-result>
      </UiCard>

      <template v-else>
        <el-alert
          v-if="app && app.status !== 'active'"
          class="!mb-6"
          type="info"
          :closable="false"
          show-icon
          title="应用状态"
          :description="statusHint(app.status)"
        />

        <UiCard class="p-6">
          <div class="mb-5">
            <h2 class="m-0 text-lg font-semibold text-[var(--color-heading)]">基本信息</h2>
            <p class="mt-1 mb-0 text-sm text-[var(--color-text-light)]">
              OAuth 回调地址与 Webhook endpoint 相互独立，均可按实际授权方式选择配置。
            </p>
          </div>
          <el-form label-position="top" :disabled="!canEditFields || busy">
            <div class="grid gap-4 md:grid-cols-2">
              <el-form-item label="应用名称" required>
                <el-input v-model="form.name" maxlength="80" show-word-limit />
              </el-form-item>
              <el-form-item label="应用类型">
                <el-select v-model="form.client_type" class="w-full">
                  <el-option label="机密应用（Confidential）" value="confidential" />
                  <el-option label="公开应用（Public）" value="public" />
                </el-select>
              </el-form-item>
            </div>
            <el-form-item label="OAuth 回调地址（可选）">
              <el-input
                v-model="form.redirect_uri"
                placeholder="https://app.example/oauth/callback"
              />
              <div class="form-tip">
                Authorization Code 流程需要配置；Client Credentials 或 Device Code 可以留空。
              </div>
            </el-form-item>
            <el-form-item label="应用网站（可选）">
              <el-input v-model="form.website_url" placeholder="https://app.example" />
            </el-form-item>
            <el-form-item label="应用说明">
              <el-input
                v-model="form.description"
                type="textarea"
                :rows="4"
                maxlength="160"
                show-word-limit
              />
            </el-form-item>
          </el-form>
        </UiCard>

        <UiCard class="p-6">
          <div class="mb-5">
            <h2 class="m-0 text-lg font-semibold text-[var(--color-heading)]">申请 API 权限</h2>
            <p class="mt-1 mb-0 text-sm text-[var(--color-text-light)]">
              Webhook 可监听事件会根据这里申请的权限实时收窄；移除权限时，对应事件也会被移除。
            </p>
          </div>
          <PermissionTagPicker
            v-model="form.permissions"
            :permissions="delegablePermissions"
            :disabled="!canEditFields || busy"
          />
          <div class="form-tip mt-3">
            只使用 OIDC 登录的应用可以不选择 API 权限；openid、profile、email 和 offline_access
            仍由授权请求的 scope 参数声明。
          </div>
        </UiCard>

        <OAuthWebhookEndpointEditor
          :endpoints="form.webhook_endpoints"
          :events="availableWebhookEvents"
          :disabled="!canEditFields || busy"
          @add="addEndpoint"
          @remove="removeEndpoint"
          @update-endpoint="updateEndpoint"
        />

        <UiCard class="p-5">
          <div class="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <ActionBar align="start">
              <el-button
                v-if="app?.client_type === 'confidential' && canUpdateApps"
                :loading="rotating"
                :disabled="busy || hasChanges"
                @click="rotateSecret"
              >
                <el-icon><Key /></el-icon>
                轮换 Client Secret
              </el-button>
              <el-button
                v-if="app && canDeleteApps"
                type="danger"
                plain
                :loading="deleting"
                :disabled="busy || hasChanges"
                @click="deleteApp"
              >
                <el-icon><Delete /></el-icon>
                删除应用
              </el-button>
            </ActionBar>
            <ActionBar>
              <DirtyTag :visible="hasChanges" :spaced="false" />
              <el-button :disabled="busy" @click="cancel">取消</el-button>
              <el-button
                v-if="app && canUpdateApps && app.status !== 'pending'"
                :loading="saving"
                :disabled="busy || !hasChanges"
                @click="save(false)"
              >
                仅保存
              </el-button>
              <UiButton
                hover-effect
                variant="primary"
                :icon="app ? Upload : Plus"
                v-if="canEditFields"
                :loading="saving"
                :disabled="busy || (!!app && app.status === 'pending' && !hasChanges)"
                @click="save(app?.status !== 'pending')"
              >
                {{ primaryLabel }}
              </UiButton>
            </ActionBar>
          </div>
        </UiCard>
      </template>
    </template>
  </PageContainer>
</template>

<script setup lang="ts">
import UiButton from '@/components/ui/UiButton.vue'
import PageHeader from '@/components/common/PageHeader.vue'
import PageContainer from '@/components/common/PageContainer.vue'
import DirtyTag from '@/components/common/DirtyTag.vue'
import CopyValue from '@/components/common/CopyValue.vue'
import ActionBar from '@/components/common/ActionBar.vue'
import PermissionTagPicker from '@/components/permissions/PermissionTagPicker.vue'
import UiCard from '@/components/ui/UiCard.vue'
import { ArrowLeft, Delete, Key, Plus, Upload } from '@element-plus/icons-vue'
import type { OAuthClientStatus } from '@/api/oauth'
import OAuthWebhookEndpointEditor from './OAuthWebhookEndpointEditor.vue'
import { useOAuthAppForm } from './useOAuthAppForm'

const {
  clientId,
  app,
  form,
  loading,
  ready,
  allowed,
  loadError,
  deleted,
  busy,
  saving,
  rotating,
  deleting,
  clientSecret,
  visibleEndpointSecrets,
  canEditFields,
  canUpdateApps,
  canDeleteApps,
  canEditCreated,
  primaryLabel,
  delegablePermissions,
  availableWebhookEvents,
  hasChanges,
  load,
  addEndpoint,
  removeEndpoint,
  updateEndpoint,
  save,
  rotateSecret,
  deleteApp,
  openCreated,
  cancel,
  backToList,
} = useOAuthAppForm({
  onSecretRotated: () => window.scrollTo({ top: 0, behavior: 'auto' }),
})

function statusLabel(status: OAuthClientStatus) {
  const labels: Record<OAuthClientStatus, string> = {
    pending: '待审核',
    active: '已通过',
    rejected: '已驳回',
    disabled: '已停用',
  }
  return labels[status]
}

function statusType(status: OAuthClientStatus) {
  if (status === 'active') return 'success'
  if (status === 'rejected') return 'danger'
  if (status === 'pending') return 'warning'
  return 'info'
}

function statusHint(status: OAuthClientStatus) {
  if (status === 'pending') return '应用正在等待管理员审核，审核通过前不会产生 Webhook 投递。'
  if (status === 'rejected') return '应用审核未通过，可以调整信息后重新提交。'
  return '应用已被管理员停用，OAuth 授权和 Webhook 投递均不可用。'
}
</script>
