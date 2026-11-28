<template>
  <div
    class="flex items-center justify-center flex-1 p-5 bg-[var(--color-background-hero-light)] dark:bg-[var(--color-background-hero-dark)] transition-colors"
  >
    <div
      class="w-full max-w-[var(--auth-card-width)] bg-[var(--color-card-background)] rounded-[var(--radius-card)] p-6 sm:p-10 shadow-[var(--shadow-auth-card)] animate-fade-in border border-[var(--color-border)]"
    >
      <div class="text-center mb-8">
        <h1
          class="m-0 mb-2 text-[length:var(--font-size-auth-title)] font-semibold text-[var(--color-heading)]"
        >
          重置密码
        </h1>
        <p class="m-0 text-sm text-[var(--color-text-light)]">输入您的邮箱并获取验证码以重置密码</p>
      </div>

      <el-skeleton v-if="settingsLoading" :rows="5" animated />
      <div v-else-if="settingsError" class="space-y-4">
        <el-alert
          type="error"
          title="无法加载密码重置配置"
          description="配置加载成功前不能发送验证码或重置密码。"
          :closable="false"
          show-icon
        />
        <UiButton
          :icon="Refresh"
          loading-mode="icon"
          :loading="settingsLoading"
          class="w-full"
          @click="loadSettings"
          >重新加载</UiButton
        >
      </div>
      <el-alert
        v-else-if="!resetEnabled"
        type="warning"
        title="密码重置功能未开启"
        :closable="false"
        show-icon
      />
      <el-form
        v-else
        :model="form"
        :rules="rules"
        ref="formRef"
        :disabled="blocked"
        label-position="top"
        size="large"
      >
        <el-form-item label="邮箱地址" prop="email">
          <el-input
            v-model="form.email"
            :validate-event="!blocked"
            placeholder="请输入邮箱地址"
            :prefix-icon="Message"
          />
        </el-form-item>

        <el-form-item label="验证码" prop="code">
          <div class="flex flex-col gap-3 w-full sm:flex-row">
            <el-input
              v-model="form.code"
              :validate-event="!blocked"
              placeholder="请输入验证码"
              :prefix-icon="Ticket"
            />
            <el-button
              type="primary"
              plain
              :disabled="blocked || countdown > 0"
              :loading="codeLoading"
              @click="sendCode"
              class="h-12 min-w-[120px]"
            >
              {{ countdown > 0 ? `${countdown}s` : '发送验证码' }}
            </el-button>
          </div>
        </el-form-item>

        <el-form-item label="新密码" prop="password">
          <el-input
            v-model="form.password"
            :validate-event="!blocked"
            type="password"
            placeholder="请输入新密码"
            :prefix-icon="Lock"
            show-password
          />
        </el-form-item>

        <el-form-item label="确认新密码" prop="confirmPassword">
          <el-input
            v-model="form.confirmPassword"
            :validate-event="!blocked"
            type="password"
            placeholder="请再次输入新密码"
            :prefix-icon="Lock"
            show-password
          />
        </el-form-item>

        <el-form-item>
          <UiButton
            hover-effect
            variant="primary"
            size="large"
            @click="resetPassword"
            :loading="loading"
            :disabled="blocked"
            class="w-full"
          >
            {{ loading ? '提交中...' : '重置密码' }}
          </UiButton>
        </el-form-item>
      </el-form>

      <div class="text-center mt-6">
        <el-button link type="primary" :disabled="busy" @click="$router.push('/login')">
          返回登录
        </el-button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import UiButton from '@/components/ui/UiButton.vue'
import { computed, reactive, ref, onMounted, watch } from 'vue'
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import { Message, Lock, Ticket, Refresh } from '@element-plus/icons-vue'
import { getPublicSettings } from '@/api/public'
import { sendVerificationCode, resetPassword as apiResetPassword } from '@/api/auth'
import { getErrorMessage } from '@/utils/error'
import { validateForm } from '@/utils/formValidation'
import { useSessionStore } from '@/stores/session'
import { useCredentialFlow } from '@/composables/useCredentialFlow'
import { useVerificationCooldown } from '@/composables/useVerificationCooldown'

const formRef = ref<FormInstance | null>(null)
const session = useSessionStore()
const settingsLoading = ref(true)
const settingsError = ref(false)
const resetEnabled = ref(false)
const cooldown = useVerificationCooldown()
const { countdown } = cooldown

const form = reactive({
  email: '',
  code: '',
  password: '',
  confirmPassword: '',
})
const context = computed(() => JSON.stringify([session.generation, session.user?.id]))
const flow = useCredentialFlow(context, () => {
  Object.assign(form, { email: '', code: '', password: '', confirmPassword: '' })
  cooldown.reset()
  formRef.value?.clearValidate()
})
const { busy, blocked, loading, codeLoading } = flow
let settingsRequest = 0

const rules: FormRules = {
  email: [
    { required: true, message: '请输入邮箱地址', trigger: 'blur' },
    { type: 'email', message: '请输入有效的邮箱地址', trigger: 'blur' },
  ],
  code: [{ required: true, message: '请输入验证码' }],
  password: [{ required: true, message: '请输入新密码', trigger: 'blur' }],
  confirmPassword: [
    { required: true, message: '请再次输入密码', trigger: 'blur' },
    {
      validator: (_rule, value, callback) => {
        if (value !== form.password) {
          callback(new Error('两次输入的密码不一致'))
        } else {
          callback()
        }
      },
      trigger: 'blur',
    },
  ],
}

async function loadSettings() {
  if (blocked.value) return
  const current = flow.snapshot()
  const request = ++settingsRequest
  settingsLoading.value = true
  settingsError.value = false
  try {
    const res = await getPublicSettings()
    if (!current() || request !== settingsRequest) return
    if (typeof res.data.email_verify_enabled !== 'boolean')
      throw new Error('reset settings response is incomplete')
    resetEnabled.value = res.data.email_verify_enabled
  } catch (e) {
    if (!current() || request !== settingsRequest) return
    console.error('Failed to fetch settings', e)
    settingsError.value = true
  } finally {
    if (current() && request === settingsRequest) settingsLoading.value = false
  }
}
onMounted(() => void loadSettings())
watch(context, () => void loadSettings())

async function sendCode() {
  if (settingsLoading.value || settingsError.value || !resetEnabled.value || countdown.value > 0)
    return
  const current = flow.start('code')
  if (!current) return
  const email = form.email
  try {
    if (!formRef.value) return
    try {
      await formRef.value.validateField('email')
    } catch {
      if (current()) ElMessage.warning('请先输入有效的邮箱地址')
      return
    }
    if (!current()) return
    await sendVerificationCode({
      email,
      type: 'reset',
    })
    if (!current()) return
    ElMessage.success('验证码已发送到您的邮箱')
    cooldown.start(60)
  } catch (e: unknown) {
    if (current()) ElMessage.error('发送失败: ' + getErrorMessage(e, '请稍后再试'))
  } finally {
    flow.finish(current)
  }
}

async function resetPassword() {
  if (settingsLoading.value || settingsError.value || !resetEnabled.value) return
  const current = flow.start('submit')
  if (!current) return
  const payload = { email: form.email, password: form.password, code: form.code }
  try {
    if (!(await validateForm(formRef.value)) || !current()) return
    await apiResetPassword(payload)
    if (!current()) return
    flow.completed.value = true
    form.password = ''
    form.confirmPassword = ''
    form.code = ''
    cooldown.reset()
    formRef.value?.clearValidate()
    ElMessage.success('密码重置成功！请使用新密码登录。')
    await flow.navigateAfterSuccess('/login', '密码已重置，但页面跳转失败，请手动前往登录页', {
      delay: 1500,
    })
  } catch (e: unknown) {
    if (current()) ElMessage.error('重置失败: ' + flow.writeFailure(e, '重置失败'))
  } finally {
    flow.finish(current)
  }
}
</script>

<style scoped>
:deep(.el-form-item__label) {
  font-weight: 500;
  color: var(--color-text);
}

:deep(.el-input__wrapper) {
  height: 48px;
}
</style>
