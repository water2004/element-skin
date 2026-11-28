<template>
  <UiDialog
    v-model="visible"
    title="重设邮箱"
    :busy="loading || codeLoading"
    :dirty="!!form.email || !!form.code"
  >
    <p class="mt-0 mb-6 text-sm leading-6 text-[var(--color-text-light)]">
      验证码将发送至新邮箱，验证成功后将立即替换当前账号邮箱。
    </p>

    <el-skeleton v-if="policyLoading" :rows="2" animated />

    <div v-else-if="policyError" class="space-y-3">
      <el-alert
        type="error"
        title="无法加载邮箱后缀策略"
        description="策略加载成功前不能发送验证码或修改邮箱。"
        :closable="false"
        show-icon
      />
      <UiButton
        loading-mode="icon"
        :icon="Refresh"
        :loading="policyLoading"
        tone="primary"
        class="w-full"
        @click="loadPolicy"
        >重新加载</UiButton
      >
    </div>

    <el-form
      v-else
      ref="formRef"
      :model="form"
      :rules="rules"
      :disabled="loading || codeLoading"
      label-position="top"
      size="large"
    >
      <el-form-item label="新邮箱地址" prop="email">
        <EmailSuffixInput
          v-model="form.email"
          :policy="emailSuffixPolicy"
          placeholder="请输入新邮箱地址"
        />
      </el-form-item>

      <el-form-item label="验证码" prop="code">
        <div class="flex w-full gap-3">
          <el-input
            v-model="form.code"
            :maxlength="8"
            placeholder="请输入验证码"
            :prefix-icon="Ticket"
          />
          <el-button
            type="primary"
            plain
            :disabled="countdown > 0 || loading"
            :loading="codeLoading"
            class="min-w-[120px]"
            @click="sendCode"
          >
            {{ countdown > 0 ? `${countdown}s` : '发送验证码' }}
          </el-button>
        </div>
      </el-form-item>
    </el-form>

    <template #footer="{ requestClose }">
      <el-button :disabled="loading || codeLoading" @click="requestClose">取消</el-button>
      <UiButton
        hover-effect
        variant="primary"
        :loading="loading"
        :disabled="policyLoading || policyError || codeLoading"
        @click="submit"
      >
        确认重设
      </UiButton>
    </template>
  </UiDialog>
</template>

<script setup lang="ts">
import UiButton from '@/components/ui/UiButton.vue'
import { Refresh } from '@element-plus/icons-vue'
import { computed, reactive, ref, watch } from 'vue'
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import { Ticket } from '@element-plus/icons-vue'
import { changeEmail, sendEmailChangeCode } from '@/api/me'
import { getPublicSettings } from '@/api/public'
import type { PublicEmailSuffixPolicy } from '@/api/types'
import EmailSuffixInput from '@/components/common/EmailSuffixInput.vue'
import UiDialog from '@/components/ui/UiDialog.vue'
import { getErrorMessage, getErrorStatus } from '@/utils/error'
import { validateForm } from '@/utils/formValidation'
import { disabledEmailSuffixPolicy, emailSuffixPolicyError } from '@/utils/emailSuffixPolicy'
import { useVerificationCooldown } from '@/composables/useVerificationCooldown'
import { useDialogFlow } from '@/composables/useDialogFlow'
import { useSessionStore } from '@/stores/session'

const visible = defineModel<boolean>({ required: true })
const emit = defineEmits<{
  changed: []
  'busy-change': [busy: boolean]
}>()

const formRef = ref<FormInstance | null>(null)
const operation = ref<'' | 'submit' | 'code'>('')
const { countdown, start: startCountdown, reset: resetCountdown } = useVerificationCooldown()
const policyLoading = ref(false)
const policyError = ref(false)
const emailSuffixPolicy = ref<PublicEmailSuffixPolicy>({ ...disabledEmailSuffixPolicy })
let policyRequest = 0

const form = reactive({
  email: '',
  code: '',
})

const session = useSessionStore()
const actorKey = computed(() => (session.user ? `${session.generation}:${session.user.id}` : null))
const allowed = computed(() => !!session.user?.permissions?.includes('account.update.self'))
const flow = useDialogFlow({
  open: visible,
  actorKey,
  allowed,
  dirty: computed(() => !!form.email || !!form.code),
  reset() {
    policyRequest++
    policyLoading.value = false
    policyError.value = false
    operation.value = ''
    resetForm()
  },
})
const loading = computed(() => flow.busy.value && operation.value === 'submit')
const codeLoading = computed(() => flow.busy.value && operation.value === 'code')
watch(flow.busy, (busy) => emit('busy-change', busy), { immediate: true, flush: 'sync' })
watch([actorKey, allowed], resetCountdown, { flush: 'sync' })

const rules: FormRules = {
  email: [
    { required: true, message: '请输入新邮箱地址', trigger: 'blur' },
    { type: 'email', message: '请输入有效的邮箱地址', trigger: 'blur' },
    {
      validator: (_rule, value, callback) => {
        const message = emailSuffixPolicyError(String(value || ''), emailSuffixPolicy.value)
        if (message) {
          callback(new Error(message))
          return
        }
        callback()
      },
      trigger: ['blur', 'change'],
    },
  ],
  code: [{ required: true, message: '请输入验证码', trigger: 'blur' }],
}

async function loadPolicy() {
  if (!visible.value || !allowed.value || flow.busy.value) return
  const current = flow.snapshot()
  const request = ++policyRequest
  policyLoading.value = true
  policyError.value = false
  try {
    const response = await getPublicSettings()
    if (!current() || request !== policyRequest || !visible.value) return
    if (!response.data.email_suffix_policy) throw new Error('email suffix policy is missing')
    emailSuffixPolicy.value = response.data.email_suffix_policy
  } catch (error) {
    if (!current() || request !== policyRequest || !visible.value) return
    console.error('Failed to load email suffix policy', error)
    policyError.value = true
  } finally {
    if (current() && request === policyRequest) policyLoading.value = false
  }
}

async function sendCode() {
  if (
    codeLoading.value ||
    loading.value ||
    countdown.value > 0 ||
    policyLoading.value ||
    policyError.value
  )
    return
  if (!formRef.value) return
  const current = flow.start()
  if (!current) return
  operation.value = 'code'
  const email = form.email
  try {
    try {
      await formRef.value.validateField('email')
    } catch {
      if (current()) ElMessage.warning('请先输入有效的新邮箱地址')
      return
    }
    if (!current()) return
    const response = await sendEmailChangeCode({ email })
    if (!current()) return
    ElMessage.success('验证码已发送到新邮箱')
    startCountdown(Math.min(response.data.ttl, 60))
  } catch (error: unknown) {
    if (current()) ElMessage.error('发送失败: ' + getErrorMessage(error, '请稍后再试'))
  } finally {
    flow.finish(current)
  }
}

async function submit() {
  if (loading.value || codeLoading.value || policyLoading.value || policyError.value) return
  const current = flow.start()
  if (!current) return
  operation.value = 'submit'
  const payload = { email: form.email, code: form.code }
  try {
    if (!(await validateForm(formRef.value))) return
    if (!current()) return
    await changeEmail(payload)
    if (!current()) return
    ElMessage.success('邮箱重设成功')
    visible.value = false
    emit('changed')
  } catch (error: unknown) {
    if (current()) {
      ElMessage.error(
        '重设失败: ' +
          getErrorMessage(error, '请稍后再试') +
          (!getErrorStatus(error) ? '；未能确认写入结果，请核对后再重试' : ''),
      )
    }
  } finally {
    flow.finish(current)
  }
}

function resetForm() {
  form.email = ''
  form.code = ''
  formRef.value?.clearValidate()
}

watch(
  [visible, actorKey, allowed],
  ([open, actor, permitted]) => {
    if (open && (!actor || !permitted)) visible.value = false
    else if (open) void loadPolicy()
  },
  { immediate: true },
)
</script>
