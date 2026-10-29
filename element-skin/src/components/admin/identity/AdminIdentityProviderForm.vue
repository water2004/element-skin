<template>
  <PageContainer variant="editor" class="space-y-6 animate-fade-in">
    <PageHeader
      :title="providerId ? '编辑 OIDC 身份提供方' : '添加 OIDC 身份提供方'"
      subtitle="配置 Discovery、客户端凭据以及站点开放的身份能力"
    >
      <template #icon><Connection /></template>
      <template #actions>
        <el-button :icon="ArrowLeft" :disabled="saving" @click="backToList">
          {{ canRead ? '返回列表' : '返回' }}
        </el-button>
      </template>
    </PageHeader>

    <OidcRedirectUriNotice v-if="redirectUri" :uri="redirectUri" />

    <el-alert v-if="!allowed" type="warning" :closable="false" title="当前账号无权编辑此提供方" />
    <UiCard v-else-if="createdProviderId">
      <el-result icon="success" title="提供方已添加">
        <template #extra>
          <el-button v-if="canEditCreated" type="primary" @click="openCreated">
            编辑提供方
          </el-button>
        </template>
      </el-result>
    </UiCard>

    <div v-else v-loading="loading" class="min-h-[360px] space-y-6">
      <el-alert v-if="loadError" type="error" :closable="false" :title="loadError">
        <el-button @click="load">重试加载</el-button>
      </el-alert>
      <el-form v-if="ready" label-position="top" :model="form" :disabled="saving" class="space-y-6">
        <UiCard class="p-6">
          <div class="mb-5">
            <h2 class="m-0 text-lg font-semibold text-[var(--color-heading)]">连接配置</h2>
            <p class="mt-1 mb-0 text-sm text-[var(--color-text-light)]">
              保存时后端会读取并验证 Issuer 的 OIDC Discovery 文档。
            </p>
          </div>

          <div class="grid gap-x-4 md:grid-cols-2">
            <el-form-item label="显示名称" required>
              <el-input v-model="form.name" placeholder="例如 Microsoft" />
            </el-form-item>
            <el-form-item label="适配器" required>
              <el-select v-model="form.adapter" class="w-full" @change="applyAdapterDefaults">
                <el-option label="通用 OIDC" value="generic_oidc" />
                <el-option label="Microsoft（启用正版能力）" value="microsoft" />
              </el-select>
            </el-form-item>
          </div>

          <el-form-item label="Issuer URL" required>
            <el-input v-model="form.issuer_url" placeholder="https://issuer.example" />
          </el-form-item>

          <el-alert
            v-if="form.adapter === 'microsoft'"
            class="mb-5"
            type="info"
            :closable="false"
            show-icon
            title="Microsoft 正版登录使用个人账户租户"
            description="Entra 应用必须允许个人 Microsoft 账户；推荐的 Supported account types 是“任何组织目录中的帐户和个人 Microsoft 帐户”。"
          />

          <div class="grid gap-x-4 md:grid-cols-2">
            <el-form-item label="Client ID" required>
              <el-input v-model="form.client_id" />
            </el-form-item>
            <el-form-item
              :label="providerId ? 'Client Secret（留空保持不变）' : 'Client Secret'"
              :required="!providerId"
            >
              <el-input v-model="form.client_secret" type="password" show-password />
            </el-form-item>
          </div>

          <el-form-item label="Scopes" required>
            <el-input
              v-model="form.scopes"
              type="textarea"
              :rows="3"
              placeholder="openid profile email"
            />
            <div class="form-tip">
              使用空格或换行分隔。Microsoft 适配器必须包含 XboxLive.signin 和 offline_access。
            </div>
          </el-form-item>

          <div class="grid gap-x-4 md:grid-cols-2">
            <el-form-item label="图标 URL">
              <el-input v-model="form.icon_url" placeholder="https://example.com/icon.svg" />
            </el-form-item>
            <el-form-item label="显示顺序">
              <el-input-number
                v-model="form.display_order"
                class="!w-full"
                :min="-10000"
                :max="10000"
              />
            </el-form-item>
          </div>
        </UiCard>

        <UiCard class="p-6">
          <div class="mb-5">
            <h2 class="m-0 text-lg font-semibold text-[var(--color-heading)]">开放能力</h2>
            <p class="mt-1 mb-0 text-sm text-[var(--color-text-light)]">
              登录只面向已绑定的外部身份；未绑定的外部登录会引导用户先账号密码登录，再到控制台绑定。
            </p>
          </div>
          <div class="grid gap-4 md:grid-cols-3">
            <UiOptionCard as="label">
              <div class="w-full">
                <div class="flex items-center justify-between gap-3">
                  <span class="font-medium text-[var(--color-heading)]">提供方状态</span>
                  <el-switch v-model="form.enabled" />
                </div>
                <div class="mt-2 text-xs text-[var(--color-text-light)]">
                  关闭后不再展示或接受授权。
                </div>
              </div>
            </UiOptionCard>
            <UiOptionCard as="label">
              <div class="w-full">
                <div class="flex items-center justify-between gap-3">
                  <span class="font-medium text-[var(--color-heading)]">允许登录</span>
                  <el-switch v-model="form.login_enabled" />
                </div>
                <div class="mt-2 text-xs text-[var(--color-text-light)]">
                  允许已绑定的外部身份登录本站。
                </div>
              </div>
            </UiOptionCard>
            <UiOptionCard as="label">
              <div class="w-full">
                <div class="flex items-center justify-between gap-3">
                  <span class="font-medium text-[var(--color-heading)]">允许绑定</span>
                  <el-switch v-model="form.link_enabled" />
                </div>
                <div class="mt-2 text-xs text-[var(--color-text-light)]">
                  允许已有用户连接或重连身份。
                </div>
              </div>
            </UiOptionCard>
          </div>
        </UiCard>

        <UiCard class="p-5">
          <ActionBar>
            <DirtyTag :visible="hasChanges" :spaced="false" />
            <el-button :disabled="saving" @click="cancel">取消</el-button>
            <el-button
              type="primary"
              :loading="saving"
              :disabled="!hasChanges"
              @click="saveProvider"
            >
              {{ providerId ? '保存修改' : '添加提供方' }}
            </el-button>
          </ActionBar>
        </UiCard>
      </el-form>
    </div>
  </PageContainer>
</template>

<script setup lang="ts">
import PageContainer from '@/components/common/PageContainer.vue'
import { ArrowLeft, Connection } from '@element-plus/icons-vue'
import ActionBar from '@/components/common/ActionBar.vue'
import DirtyTag from '@/components/common/DirtyTag.vue'
import PageHeader from '@/components/common/PageHeader.vue'
import UiCard from '@/components/ui/UiCard.vue'
import UiOptionCard from '@/components/ui/UiOptionCard.vue'
import { useIdentityProviderForm } from './useIdentityProviderForm'
import OidcRedirectUriNotice from './OidcRedirectUriNotice.vue'

const {
  providerId,
  canRead,
  allowed,
  loading,
  ready,
  saving,
  loadError,
  redirectUri,
  createdProviderId,
  canEditCreated,
  form,
  hasChanges,
  load,
  applyAdapterDefaults,
  saveProvider,
  openCreated,
  backToList,
  cancel,
} = useIdentityProviderForm()
</script>
