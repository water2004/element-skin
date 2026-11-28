<template>
  <div class="flex-1 px-4 py-10">
    <UiCard class="mx-auto max-w-3xl [--el-card-padding:1rem] sm:[--el-card-padding:2rem]">
      <PageHeader
        title="设备授权"
        subtitle="输入设备上显示的用户代码，确认第三方应用可访问的站点能力。"
      />

      <div class="flex gap-3">
        <el-input
          v-model="userCode"
          :disabled="deciding"
          maxlength="9"
          placeholder="ABCD-1234"
          @keyup.enter="loadDetails"
        />
        <el-button
          type="primary"
          :loading="loading"
          :disabled="busy || completed"
          @click="loadDetails"
          >查询</el-button
        >
      </div>

      <el-alert
        v-if="message"
        class="mt-5"
        :type="messageType"
        :closable="false"
        :title="message"
      />

      <OAuthConsentPanel
        v-if="details"
        class="mt-6"
        :client="details.client"
        :scopes="details.scopes"
        :request-details="deviceDetails"
        :deciding="deciding"
        :disabled="!canDecide"
        approve-label="批准"
        @approve="decide(true)"
        @deny="decide(false)"
      />
    </UiCard>
  </div>
</template>

<script setup lang="ts">
import PageHeader from '@/components/common/PageHeader.vue'
import { computed } from 'vue'
import OAuthConsentPanel from '@/components/oauth/OAuthConsentPanel.vue'
import { useDeviceConsent } from '@/components/oauth/useOAuthConsent'
import UiCard from '@/components/ui/UiCard.vue'

interface OAuthConsentDetail {
  label: string
  value: string
}

const {
  userCode,
  normalizedUserCode,
  details,
  loading,
  deciding,
  busy,
  completed,
  message,
  messageType,
  canDecide,
  loadDetails,
  decide,
} = useDeviceConsent()
const deviceDetails = computed<OAuthConsentDetail[]>(() => {
  if (!details.value) return []
  return [
    { label: '设备代码', value: normalizedUserCode.value },
    { label: '授权状态', value: details.value.status },
    { label: '过期时间', value: formatTime(details.value.expires_at) },
  ]
})

function formatTime(value: number) {
  return new Date(value).toLocaleString('zh-CN')
}
</script>
