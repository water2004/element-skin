<template>
  <PageContainer variant="form" class="animate-fade-in">
    <PageHeader title="邮件服务设置" subtitle="配置 SMTP 服务器以启用注册验证、找回密码等通知功能">
      <template #icon><Message /></template>
      <template #actions>
        <UiButton
          loading-mode="icon"
          :loading="loading"
          :icon="Refresh"
          :disabled="loading || isSaving"
          @click="reloadSettings"
        >
          重新加载
        </UiButton>
      </template>
    </PageHeader>

    <UiCard shadow="never">
      <template #header>
        <div class="flex flex-wrap justify-between items-center gap-3">
          <div
            class="flex min-w-0 flex-wrap items-center gap-2 font-semibold text-[var(--color-heading)]"
          >
            <el-icon><Postcard /></el-icon>
            <span>SMTP 与验证配置</span>
          </div>
          <el-button
            type="primary"
            size="small"
            @click="saveSettings"
            :loading="saving"
            :disabled="loading || !smtpReady || !canEdit"
            >保存配置</el-button
          >
        </div>
      </template>

      <el-form
        label-position="top"
        :model="emailSettings"
        :disabled="loading || saving || !smtpReady || !canEdit"
      >
        <div class="py-2">
          <SettingsSectionTitle>验证功能</SettingsSectionTitle>
          <el-row :gutter="40">
            <el-col :xs="24" :sm="12">
              <DirtyFormItem
                label="启用邮件验证"
                :dirty="settingsDirty.hasFieldChanges('email_verify_enabled')"
              >
                <el-switch v-model="emailSettings.email_verify_enabled" />
                <p class="text-xs text-[var(--color-text-light)] leading-normal mt-1">
                  开启后，注册需验证邮箱，并可发送换绑邮箱和找回密码的验证码。关闭后，注册仍须填写邮箱。
                </p>
              </DirtyFormItem>
            </el-col>
            <el-col :xs="24" :sm="12" v-if="emailSettings.email_verify_enabled">
              <DirtyFormItem
                label="验证码有效期 (秒)"
                :dirty="settingsDirty.hasFieldChanges('email_verify_ttl')"
              >
                <el-input-number v-model="emailSettings.email_verify_ttl" :min="60" :step="60" />
              </DirtyFormItem>
            </el-col>
          </el-row>
        </div>

        <el-divider v-if="emailSettings.email_verify_enabled" />

        <div v-show="emailSettings.email_verify_enabled" class="py-2">
          <SettingsSectionTitle>SMTP 服务器</SettingsSectionTitle>
          <el-row :gutter="20">
            <el-col :xs="24" :sm="18">
              <DirtyFormItem label="服务器地址" :dirty="settingsDirty.hasFieldChanges('smtp_host')">
                <el-input v-model="emailSettings.smtp_host" placeholder="smtp.example.com" />
              </DirtyFormItem>
            </el-col>
            <el-col :xs="24" :sm="6">
              <DirtyFormItem label="端口" :dirty="settingsDirty.hasFieldChanges('smtp_port')">
                <el-input v-model="emailSettings.smtp_port" placeholder="465" />
              </DirtyFormItem>
            </el-col>
          </el-row>

          <el-row :gutter="20">
            <el-col :xs="24" :sm="12">
              <DirtyFormItem
                label="用户名 (通常为邮箱地址)"
                :dirty="settingsDirty.hasFieldChanges('smtp_user')"
              >
                <el-input v-model="emailSettings.smtp_user" placeholder="user@example.com" />
              </DirtyFormItem>
            </el-col>
            <el-col :xs="24" :sm="12">
              <DirtyFormItem
                label="密码 / 授权码"
                :dirty="settingsDirty.hasFieldChanges('smtp_password')"
              >
                <el-input
                  v-model="emailSettings.smtp_password"
                  type="password"
                  show-password
                  placeholder="留空则不修改原有密码"
                />
              </DirtyFormItem>
            </el-col>
          </el-row>

          <el-row :gutter="20">
            <el-col :xs="24" :sm="12">
              <DirtyFormItem
                label="使用 SSL/TLS 加密"
                :dirty="settingsDirty.hasFieldChanges('smtp_ssl')"
              >
                <el-switch v-model="emailSettings.smtp_ssl" />
              </DirtyFormItem>
            </el-col>
            <el-col :xs="24" :sm="12">
              <DirtyFormItem
                label="发件人显示名称"
                :dirty="settingsDirty.hasFieldChanges('smtp_sender')"
              >
                <el-input
                  v-model="emailSettings.smtp_sender"
                  placeholder="SkinServer <no-reply@example.com>"
                />
                <p class="text-xs text-[var(--color-text-light)] leading-normal mt-1">
                  发件人在邮件客户端中显示的名称及回复地址。
                </p>
              </DirtyFormItem>
            </el-col>
          </el-row>
        </div>
      </el-form>
    </UiCard>

    <UiCard class="mt-6" shadow="never">
      <template #header>
        <div class="flex flex-wrap justify-between items-center gap-3">
          <div
            class="flex min-w-0 flex-wrap items-center gap-2 font-semibold text-[var(--color-heading)]"
          >
            <el-icon><Filter /></el-icon>
            <span>账户邮箱后缀策略</span>
            <DirtyTag :visible="hasPolicyChanges" />
          </div>
          <el-button
            type="primary"
            size="small"
            :loading="policySaving"
            :disabled="loading || !policyReady || !canEdit"
            @click="saveEmailSuffixPolicy"
          >
            保存策略
          </el-button>
        </div>
      </template>

      <el-form label-position="top" :disabled="loading || policySaving || !policyReady || !canEdit">
        <el-form-item label="名单模式">
          <el-radio-group v-model="emailSuffixPolicy.mode">
            <el-radio-button value="disabled">关闭名单过滤</el-radio-button>
            <el-radio-button value="allowlist">仅允许白名单</el-radio-button>
            <el-radio-button value="denylist">拒绝黑名单</el-radio-button>
          </el-radio-group>
          <p class="text-xs text-[var(--color-text-light)] leading-normal mt-2">
            名单独立于邮件验证，用于检查注册和换绑时填写的新邮箱。找回密码不受名单限制。
          </p>
        </el-form-item>

        <el-divider v-if="emailSuffixPolicy.mode !== 'disabled'" />

        <div
          v-if="emailSuffixPolicy.mode !== 'disabled'"
          class="grid grid-cols-1 gap-6 md:grid-cols-2"
        >
          <div>
            <div class="mb-3 font-medium text-[var(--color-heading)]">白名单后缀</div>
            <div class="flex gap-2 mb-3">
              <el-input
                v-model="allowlistDraft"
                placeholder="例如 @qq.com"
                @keyup.enter="addSuffix('allowlist')"
              />
              <el-button @click="addSuffix('allowlist')">添加</el-button>
            </div>
            <div class="flex flex-wrap gap-2 min-h-8">
              <el-tag
                v-for="suffix in emailSuffixPolicy.allowlist"
                :key="suffix"
                closable
                @close="removeSuffix('allowlist', suffix)"
              >
                {{ suffix }}
              </el-tag>
              <span
                v-if="emailSuffixPolicy.allowlist.length === 0"
                class="text-sm text-[var(--color-text-light)]"
              >
                尚未添加白名单后缀
              </span>
            </div>
          </div>

          <div>
            <div class="mb-3 font-medium text-[var(--color-heading)]">黑名单后缀</div>
            <div class="flex gap-2 mb-3">
              <el-input
                v-model="denylistDraft"
                placeholder="例如 @example.com"
                @keyup.enter="addSuffix('denylist')"
              />
              <el-button @click="addSuffix('denylist')">添加</el-button>
            </div>
            <div class="flex flex-wrap gap-2 min-h-8">
              <el-tag
                v-for="suffix in emailSuffixPolicy.denylist"
                :key="suffix"
                closable
                type="danger"
                @close="removeSuffix('denylist', suffix)"
              >
                {{ suffix }}
              </el-tag>
              <span
                v-if="emailSuffixPolicy.denylist.length === 0"
                class="text-sm text-[var(--color-text-light)]"
              >
                尚未添加黑名单后缀
              </span>
            </div>
          </div>
        </div>
      </el-form>
    </UiCard>
  </PageContainer>
</template>

<script setup lang="ts">
import PageContainer from '@/components/common/PageContainer.vue'
import UiButton from '@/components/ui/UiButton.vue'
import { ref, onMounted, reactive, computed, watch, onBeforeUnmount } from 'vue'
import { ElMessage } from 'element-plus'
import { Refresh, Message, Postcard, Filter } from '@element-plus/icons-vue'
import {
  getAdminEmailSuffixPolicy,
  getAdminSettingsGroup,
  putAdminEmailSuffixPolicy,
  saveAdminSettingsGroup,
} from '@/api/admin/settings'
import type { EmailSuffixPolicy } from '@/api/types'
import PageHeader from '@/components/common/PageHeader.vue'
import SettingsSectionTitle from './SettingsSectionTitle.vue'
import UiCard from '@/components/ui/UiCard.vue'
import DirtyTag from '@/components/common/DirtyTag.vue'
import DirtyFormItem from '@/components/common/DirtyFormItem.vue'
import { useDirtySnapshot } from '@/composables/useDirtySnapshot'
import { useUnsavedChangesGuard } from '@/composables/useUnsavedChangesGuard'

import { useActorScope } from '@/composables/useActorScope'
const actor = useActorScope()
const canEdit = computed(() => actor.can('site_settings.update.any'))
const smtpReady = ref(false)
const policyReady = ref(false)
const defaultEmail = () => ({
  email_verify_enabled: false,
  email_verify_ttl: 300,
  smtp_host: '',
  smtp_port: '465',
  smtp_user: '',
  smtp_password: '',
  smtp_ssl: true,
  smtp_sender: '',
})

const emailSettings = reactive(defaultEmail())
const saving = ref(false)
const policySaving = ref(false)
const loading = ref(false)
const isSaving = computed(() => saving.value || policySaving.value)
const allowlistDraft = ref('')
const denylistDraft = ref('')
const emailSuffixPolicy = reactive<EmailSuffixPolicy>({
  mode: 'disabled',
  allowlist: [],
  denylist: [],
})

const settingsDirty = useDirtySnapshot(computed(() => emailSettings))
const policyDirty = useDirtySnapshot(computed(() => emailSuffixPolicy))
const hasSettingsChanges = settingsDirty.hasChanges
const hasPolicyChanges = policyDirty.hasChanges
const { confirmReload } = useUnsavedChangesGuard({
  context: actor.key,
  dirty: computed(
    () =>
      hasSettingsChanges.value ||
      hasPolicyChanges.value ||
      !!allowlistDraft.value ||
      !!denylistDraft.value,
  ),
  busy: isSaving,
})

async function reloadSettings() {
  const current = actor.capture()
  if (!loading.value && (await confirmReload()) && current()) await loadSettings()
}

async function loadSettings() {
  if (loading.value || isSaving.value || !actor.can('site_settings.read.any')) return
  const current = actor.capture()
  loading.value = true
  const [smtp, policy] = await Promise.allSettled([
    getAdminSettingsGroup('email'),
    getAdminEmailSuffixPolicy(),
  ])
  if (!current()) return
  if (smtp.status === 'fulfilled') {
    Object.assign(emailSettings, smtp.value.data, { smtp_password: '' })
    smtpReady.value = true
    settingsDirty.capture()
  } else ElMessage.error('加载邮件设置失败')
  if (policy.status === 'fulfilled') {
    Object.assign(emailSuffixPolicy, policy.value.data)
    allowlistDraft.value = denylistDraft.value = ''
    policyReady.value = true
    policyDirty.capture()
  } else ElMessage.error('加载邮箱后缀策略失败')
  loading.value = false
}

function normalizeSuffix(value: string) {
  const trimmed = value.trim().toLowerCase()
  return trimmed.startsWith('@') ? trimmed : `@${trimmed}`
}

function addSuffix(list: 'allowlist' | 'denylist') {
  if (!canEdit.value || !policyReady.value || loading.value || policySaving.value) return
  const draft = list === 'allowlist' ? allowlistDraft : denylistDraft
  const suffix = normalizeSuffix(draft.value)
  if (!/^@[^\s@]+\.[^\s@]+$/.test(suffix)) {
    ElMessage.warning('请输入有效的邮箱后缀，例如 @qq.com')
    return
  }
  if (emailSuffixPolicy[list].includes(suffix)) {
    ElMessage.warning('该邮箱后缀已经存在')
    return
  }
  emailSuffixPolicy[list].push(suffix)
  emailSuffixPolicy[list].sort()
  draft.value = ''
}

function removeSuffix(list: 'allowlist' | 'denylist', suffix: string) {
  if (!canEdit.value || !policyReady.value || loading.value || policySaving.value) return
  emailSuffixPolicy[list] = emailSuffixPolicy[list].filter((item) => item !== suffix)
}

async function saveEmailSuffixPolicy() {
  if (!canEdit.value || !policyReady.value || loading.value || policySaving.value) return
  if (emailSuffixPolicy.mode === 'allowlist' && emailSuffixPolicy.allowlist.length === 0) {
    ElMessage.warning('启用白名单前至少需要添加一个邮箱后缀')
    return
  }
  const current = actor.capture()
  policySaving.value = true
  try {
    await putAdminEmailSuffixPolicy({
      mode: emailSuffixPolicy.mode,
      allowlist: [...emailSuffixPolicy.allowlist],
      denylist: [...emailSuffixPolicy.denylist],
    })
    if (!current()) return
    policyDirty.capture()
    ElMessage.success('邮箱后缀策略已保存')
    try {
      const response = await getAdminEmailSuffixPolicy()
      if (!current()) return
      Object.assign(emailSuffixPolicy, response.data)
      policyDirty.capture()
    } catch {
      if (current()) {
        policyReady.value = false
        ElMessage.warning('策略已保存，读取最新策略失败，请重新加载')
      }
    }
  } catch {
    if (current()) ElMessage.error('保存邮箱后缀策略失败')
  } finally {
    if (current()) policySaving.value = false
  }
}

async function saveSettings() {
  if (!canEdit.value || !smtpReady.value || loading.value || saving.value) return
  const current = actor.capture()
  saving.value = true
  try {
    await saveAdminSettingsGroup('email', { ...emailSettings })
    if (!current()) return
    ElMessage.success('设置已保存')
    emailSettings.smtp_password = '' // Clear password field after save
    settingsDirty.capture()
  } catch {
    if (current()) ElMessage.error('保存失败')
  } finally {
    if (current()) saving.value = false
  }
}

watch(
  actor.key,
  () => {
    Object.assign(emailSettings, defaultEmail())
    Object.assign(emailSuffixPolicy, { mode: 'disabled', allowlist: [], denylist: [] })
    allowlistDraft.value = denylistDraft.value = ''
    settingsDirty.reset()
    policyDirty.reset()
    loading.value = saving.value = policySaving.value = smtpReady.value = policyReady.value = false
    void loadSettings()
  },
  { flush: 'sync' },
)
onBeforeUnmount(() => {
  emailSettings.smtp_password = ''
})
onMounted(loadSettings)
</script>
