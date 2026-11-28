<template>
  <div
    class="flex items-center justify-center flex-1 p-5 bg-[var(--color-background-hero-light)] dark:bg-[var(--color-background-hero-dark)] transition-colors"
  >
    <div
      class="w-full max-w-[var(--auth-card-width)] bg-[var(--color-card-background)] rounded-[var(--radius-card)] p-10 shadow-[var(--shadow-auth-card)] animate-fade-in border border-[var(--color-border)] transition-colors"
    >
      <div class="text-center mb-8">
        <h1
          class="m-0 mb-2 text-[length:var(--font-size-auth-title)] font-semibold text-[var(--color-heading)]"
        >
          注册账号
        </h1>
        <p class="m-0 text-sm text-[var(--color-text-light)]">创建一个新账号来开始使用</p>
      </div>

      <el-skeleton v-if="settingsLoading" :rows="6" animated />

      <div v-else-if="settingsError" class="space-y-4">
        <el-alert
          type="error"
          title="无法加载注册配置"
          description="为避免遗漏验证码、邀请码或邮箱后缀要求，配置加载成功前不能提交注册。"
          :closable="false"
          show-icon
        />
        <UiButton
          loading-mode="icon"
          :icon="Refresh"
          :loading="settingsLoading"
          tone="primary"
          class="w-full"
          @click="loadRegistrationSettings"
        >
          重新加载
        </UiButton>
      </div>

      <el-alert
        v-else-if="!allowRegister"
        type="warning"
        title="本站当前已关闭新用户注册"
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
        <el-form-item label="用户名" prop="username">
          <el-input
            v-model="form.username"
            :validate-event="!blocked"
            name="display_name"
            autocomplete="nickname"
            placeholder="请输入用户名"
            :prefix-icon="User"
            @keyup.enter="register"
          />
        </el-form-item>

        <el-form-item label="邮箱地址" prop="email">
          <EmailSuffixInput
            v-model="form.email"
            :policy="emailSuffixPolicy"
            name="email"
            type="email"
            autocomplete="username"
            placeholder="请输入邮箱地址"
            @enter="register"
          />
        </el-form-item>

        <el-form-item v-if="emailVerifyEnabled" label="验证码" prop="code">
          <div class="flex gap-3 w-full">
            <el-input
              v-model="form.code"
              :validate-event="!blocked"
              name="verification_code"
              autocomplete="one-time-code"
              placeholder="请输入验证码"
              :prefix-icon="Ticket"
              @keyup.enter="register"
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

        <el-form-item label="密码" prop="password">
          <el-input
            v-model="form.password"
            :validate-event="!blocked"
            type="password"
            name="password"
            autocomplete="new-password"
            placeholder="请输入密码"
            :prefix-icon="Lock"
            show-password
            @keyup.enter="register"
          />
        </el-form-item>

        <el-form-item label="确认密码" prop="confirmPassword">
          <el-input
            v-model="form.confirmPassword"
            :validate-event="!blocked"
            type="password"
            name="password_confirmation"
            autocomplete="new-password"
            placeholder="请再次输入密码"
            :prefix-icon="Lock"
            show-password
            @keyup.enter="register"
          />
        </el-form-item>

        <el-form-item v-if="requireInvite" label="邀请码" prop="invite" required>
          <div class="w-full">
            <el-input
              v-model="form.invite"
              :validate-event="!blocked"
              name="invite_code"
              autocomplete="off"
              placeholder="请输入管理员提供的邀请码"
              :prefix-icon="Ticket"
              @keyup.enter="register"
            />
            <p class="mt-1.5 mb-0 text-xs text-[var(--color-text-light)]">
              邀请码会按原文校验，请保留其中的空格、大小写和符号。
            </p>
          </div>
        </el-form-item>

        <el-form-item>
          <UiButton
            hover-effect
            variant="primary"
            :icon="UserFilled"
            size="large"
            @click="register"
            :loading="loading"
            :disabled="blocked"
            class="w-full"
          >
            {{ loading ? '注册中...' : '注册' }}
          </UiButton>
        </el-form-item>
      </el-form>

      <div class="text-center mt-6 text-[var(--color-text)] text-sm transition-colors">
        <span>已有账号？</span>
        <el-button link type="primary" :disabled="busy" @click="$router.push('/login')">
          立即登录
        </el-button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import UiButton from '@/components/ui/UiButton.vue'
import { Refresh } from '@element-plus/icons-vue'
import { computed, reactive, ref, onMounted, watch } from 'vue'
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import { Lock, Ticket, UserFilled, User } from '@element-plus/icons-vue'
import { getPublicSettings } from '@/api/public'
import type { PublicEmailSuffixPolicy } from '@/api/types'
import { sendVerificationCode, register as apiRegister } from '@/api/auth'
import { getErrorMessage } from '@/utils/error'
import { validateForm } from '@/utils/formValidation'
import EmailSuffixInput from '@/components/common/EmailSuffixInput.vue'
import { disabledEmailSuffixPolicy, emailSuffixPolicyError } from '@/utils/emailSuffixPolicy'
import { useSessionStore } from '@/stores/session'
import { useCredentialFlow } from '@/composables/useCredentialFlow'
import { useVerificationCooldown } from '@/composables/useVerificationCooldown'

const formRef = ref<FormInstance | null>(null)
const session = useSessionStore()
const settingsLoading = ref(true)
const settingsError = ref(false)
const allowRegister = ref(false)

const form = reactive({
  username: '',
  email: '',
  password: '',
  confirmPassword: '',
  invite: '',
  code: '',
})

const emailVerifyEnabled = ref(false)
const requireInvite = ref(false)
const emailSuffixPolicy = ref<PublicEmailSuffixPolicy>({
  ...disabledEmailSuffixPolicy,
})
const cooldown = useVerificationCooldown()
const { countdown } = cooldown
const context = computed(() => JSON.stringify([session.generation, session.user?.id]))
const flow = useCredentialFlow(context, () => {
  Object.assign(form, {
    username: '',
    email: '',
    password: '',
    confirmPassword: '',
    invite: '',
    code: '',
  })
  cooldown.reset()
  formRef.value?.clearValidate()
})
const { busy, blocked, loading, codeLoading } = flow
let settingsRequest = 0

const rules = computed<FormRules>(() => ({
  username: [
    { required: true, message: '请输入用户名', trigger: 'blur' },
    { min: 3, message: '用户名至少需要3个字符', trigger: 'blur' },
    { max: 20, message: '用户名长度不能超过20个字符', trigger: 'blur' },
    {
      pattern: /^[a-zA-Z0-9_\u4e00-\u9fa5]+$/,
      message: '用户名仅支持中英文、数字和下划线',
      trigger: 'blur',
    },
  ],
  email: [
    { required: true, message: '请输入邮箱地址', trigger: 'blur' },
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
  code: [{ required: true, message: '请输入验证码' }],
  invite: requireInvite.value
    ? [{ required: true, message: '请输入邀请码', trigger: ['blur', 'change'] }]
    : [],
  password: [{ required: true, message: '请输入密码', trigger: 'blur' }],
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
}))

async function loadRegistrationSettings() {
  if (blocked.value) return
  const current = flow.snapshot()
  const request = ++settingsRequest
  settingsLoading.value = true
  settingsError.value = false
  try {
    const res = await getPublicSettings()
    if (!current() || request !== settingsRequest) return
    if (
      typeof res.data.allow_register !== 'boolean' ||
      typeof res.data.require_invite !== 'boolean' ||
      typeof res.data.email_verify_enabled !== 'boolean' ||
      !res.data.email_suffix_policy
    ) {
      throw new Error('registration settings response is incomplete')
    }
    allowRegister.value = res.data.allow_register
    emailVerifyEnabled.value = res.data.email_verify_enabled
    requireInvite.value = res.data.require_invite
    emailSuffixPolicy.value = res.data.email_suffix_policy
    if (!requireInvite.value) {
      form.invite = ''
      formRef.value?.clearValidate('invite')
    }
  } catch (e) {
    if (!current() || request !== settingsRequest) return
    console.error('Failed to fetch settings', e)
    settingsError.value = true
  } finally {
    if (current() && request === settingsRequest) settingsLoading.value = false
  }
}

onMounted(async () => {
  await loadRegistrationSettings()
})
watch(context, () => void loadRegistrationSettings())

async function sendCode() {
  if (
    settingsLoading.value ||
    settingsError.value ||
    !allowRegister.value ||
    !emailVerifyEnabled.value ||
    countdown.value > 0
  )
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
      type: 'register',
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

async function register() {
  if (settingsLoading.value || settingsError.value || !allowRegister.value) return
  const current = flow.start('submit')
  if (!current) return
  const payload = {
    username: form.username,
    email: form.email,
    password: form.password,
    code: form.code,
    ...(requireInvite.value ? { invite: form.invite } : {}),
  }
  try {
    if (!(await validateForm(formRef.value)) || !current()) return
    await apiRegister(payload)
    if (!current()) return
    flow.completed.value = true
    form.password = ''
    form.confirmPassword = ''
    form.code = ''
    form.invite = ''
    cooldown.reset()
    formRef.value?.clearValidate()
    ElMessage.success('注册成功！即将跳转到登录页面...')
    await flow.navigateAfterSuccess('/login', '注册已成功，但页面跳转失败，请手动前往登录页', {
      delay: 1500,
    })
  } catch (e: unknown) {
    if (current()) ElMessage.error('注册失败: ' + flow.writeFailure(e, '注册失败'))
  } finally {
    flow.finish(current)
  }
}
</script>

<style scoped>
:deep(.el-form-item__label) {
  font-weight: 500;
  color: var(--color-text);
  transition: color var(--motion-duration-base) ease;
}

:deep(.el-input__wrapper),
:deep(.el-select__wrapper) {
  height: 48px;
}
</style>
