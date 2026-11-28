<template>
  <div class="flex-1 px-4 py-10">
    <UiCard class="mx-auto max-w-3xl [--el-card-padding:1rem] sm:[--el-card-padding:2rem]">
      <PageHeader
        title="授权第三方应用"
        subtitle="请确认该应用请求的站点能力，授权后应用可代表你调用对应接口。"
      >
        <template #actions>
          <UiButton
            loading-mode="icon"
            :icon="Refresh"
            :loading="loading"
            :disabled="busy || completed"
            @click="loadDetails"
            >刷新</UiButton
          >
        </template>
      </PageHeader>

      <el-alert
        v-if="message"
        class="mb-5"
        :type="messageType"
        :closable="false"
        :title="message"
      />

      <div
        v-if="loading && !details"
        class="py-12 text-center text-sm text-[var(--color-text-light)]"
      >
        正在读取授权请求...
      </div>

      <OAuthConsentPanel
        v-else-if="details"
        :client="details.client"
        :scopes="details.scopes"
        :oidc-scopes="details.oidc_scopes"
        :request-details="authorizationDetails"
        :deciding="deciding"
        :disabled="!canDecide"
        @approve="approve"
        @deny="deny"
      />

      <div v-else class="rounded-lg border border-[var(--color-border)] p-6 text-center">
        <el-icon class="text-[var(--color-text-light)]" :size="32"><Warning /></el-icon>
        <p class="mt-3 mb-0 text-sm text-[var(--color-text-light)]">
          授权请求不可用，请从第三方应用重新发起授权。
        </p>
      </div>
    </UiCard>
  </div>
</template>

<script setup lang="ts">
import PageHeader from '@/components/common/PageHeader.vue'
import UiButton from '@/components/ui/UiButton.vue'
import { Refresh } from '@element-plus/icons-vue'
import { computed } from 'vue'
import { Warning } from '@element-plus/icons-vue'
import OAuthConsentPanel from '@/components/oauth/OAuthConsentPanel.vue'
import { useAuthorizationConsent } from '@/components/oauth/useOAuthConsent'
import UiCard from '@/components/ui/UiCard.vue'

interface OAuthConsentDetail {
  label: string
  value: string
}

const {
  details,
  loading,
  deciding,
  busy,
  completed,
  message,
  messageType,
  canDecide,
  loadDetails,
  approve,
  deny,
} = useAuthorizationConsent()

const authorizationDetails = computed<OAuthConsentDetail[]>(() => {
  if (!details.value) return []
  return [
    { label: '回调地址', value: details.value.redirect_uri },
    { label: '请求状态', value: details.value.state || '未提供' },
  ]
})
</script>
