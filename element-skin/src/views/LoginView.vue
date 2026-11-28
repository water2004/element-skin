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
          欢迎回来
        </h1>
        <p class="m-0 text-sm text-[var(--color-text-light)]">登录您的账号</p>
      </div>

      <el-form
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
            @keyup.enter="login"
          />
        </el-form-item>

        <el-form-item label="密码" prop="password">
          <el-input
            v-model="form.password"
            :validate-event="!blocked"
            type="password"
            placeholder="请输入密码"
            :prefix-icon="Lock"
            show-password
            @keyup.enter="login"
          />
        </el-form-item>

        <el-form-item>
          <UiButton
            hover-effect
            variant="primary"
            :icon="Right"
            size="large"
            @click="login"
            :loading="loading"
            :disabled="blocked"
            class="w-full"
          >
            {{ loading ? '登录中...' : '登录' }}
          </UiButton>
        </el-form-item>
      </el-form>

      <div class="text-right -mt-3 mb-5" v-if="emailVerifyEnabled">
        <el-button link type="info" :disabled="busy" @click="$router.push('/reset-password')">
          忘记密码？
        </el-button>
      </div>

      <template v-if="loginProviders.length">
        <el-divider class="external-login-divider">或使用外部身份登录</el-divider>
        <div class="external-login-buttons grid gap-3">
          <UiButton
            hover-effect
            variant="secondary"
            v-for="provider in loginProviders"
            :key="provider.id"
            class="external-login-button"
            size="large"
            :loading="authorizingProviderId === provider.id"
            :disabled="blocked"
            @click="loginWithProvider(provider.id)"
          >
            <span class="external-login-content">
              <img
                v-if="provider.icon_url"
                :src="provider.icon_url"
                alt=""
                class="h-5 w-5 shrink-0 rounded-sm object-contain"
              />
              <el-icon v-else class="shrink-0"><Connection /></el-icon>
              <span>使用 {{ provider.name }} 登录</span>
            </span>
          </UiButton>
        </div>
      </template>

      <div class="text-center mt-6 text-[var(--color-text)] text-sm transition-colors">
        <span>还没有账号？</span>
        <el-button link type="primary" :disabled="busy" @click="$router.push('/register')">
          立即注册
        </el-button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import UiButton from '@/components/ui/UiButton.vue'
import { computed, reactive, ref, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, type FormInstance, type FormRules } from 'element-plus'
import { Message, Lock, Right, Connection } from '@element-plus/icons-vue'
import { getPublicSettings } from '@/api/public'
import { siteLogin } from '@/api/auth'
import { getMe } from '@/api/me'
import { getIdentityProviders, startIdentityAuthorization } from '@/api/identity'
import type { IdentityProvider } from '@/api/types'
import { useSessionStore } from '@/stores/session'
import { getErrorMessage, getApiErrorMessage } from '@/utils/error'
import { validateForm } from '@/utils/formValidation'
import { internalRedirectTarget } from '@/utils/internalRedirect'
import { useCredentialFlow } from '@/composables/useCredentialFlow'

const router = useRouter()
const route = useRoute()
const session = useSessionStore()
const formRef = ref<FormInstance | null>(null)

const form = reactive({
  email: '',
  password: '',
})

const emailVerifyEnabled = ref(false)
const loginProviders = ref<IdentityProvider[]>([])
const authorizingProviderId = ref('')
const flow = useCredentialFlow(
  // This flow intentionally changes the user on successful login, but not the session generation.
  computed(() => JSON.stringify([session.generation, route.path])),
  () => {
    form.email = ''
    form.password = ''
    authorizingProviderId.value = ''
    formRef.value?.clearValidate()
  },
)
const { busy, blocked, loading } = flow

onMounted(async () => {
  await handleRedirectedIdentityError()
  const current = flow.snapshot()
  if (!current()) return
  try {
    const res = await getPublicSettings()
    if (!current()) return
    emailVerifyEnabled.value = res.data.email_verify_enabled ?? false
  } catch (e) {
    if (current()) console.error('Failed to fetch settings', e)
  }
  if (!current()) return
  try {
    const res = await getIdentityProviders()
    if (!current()) return
    loginProviders.value = res.data.items.filter((provider) => provider.login_enabled)
  } catch (e) {
    if (current()) console.error('Failed to fetch identity providers', e)
  }
})

async function handleRedirectedIdentityError() {
  const object = route.query.error_object
  const operation = route.query.error_operation
  const reason = route.query.error_reason
  if (typeof object !== 'string' || typeof operation !== 'string' || typeof reason !== 'string') {
    return
  }
  ElMessage.warning(getApiErrorMessage({ object, operation, reason }, '外部身份登录失败'))
  const query = { ...route.query }
  delete query.error_object
  delete query.error_operation
  delete query.error_reason
  await router.replace({ query }).catch(() => undefined)
}

const rules: FormRules = {
  email: [
    { required: true, message: '请输入邮箱地址', trigger: 'blur' },
    { type: 'email', message: '请输入有效的邮箱地址', trigger: 'blur' },
  ],
  password: [{ required: true, message: '请输入密码', trigger: 'blur' }],
}

async function login() {
  const current = flow.start('submit')
  if (!current) return
  const payload = { ...form }
  const target = loginReturnTarget()
  try {
    if (!(await validateForm(formRef.value)) || !current()) return
    // 使用站点登录接口（token 自动存入 HttpOnly Cookie）
    await siteLogin(payload)
    if (!current()) return
    flow.completed.value = true
    form.password = ''
    formRef.value?.clearValidate()
    session.user = null
    session.authReady = false
    // Login is already confirmed; a failed profile read must not become a login failure.
    try {
      const response = await getMe()
      if (!current()) return
      session.user = response.data
      session.authReady = true
    } catch {
      if (current()) {
        session.authReady = true
        ElMessage.error('登录已成功，但无法读取账号信息，请刷新后确认登录状态')
      }
      return
    }
    ElMessage.success('登录成功！')
    await flow.navigateAfterSuccess(target, '登录已成功，但页面跳转失败，请手动前往目标页面', {
      replace: true,
    })
  } catch (e: unknown) {
    if (current()) ElMessage.error('登录失败: ' + flow.writeFailure(e, '登录失败'))
  } finally {
    flow.finish(current)
  }
}

async function loginWithProvider(providerId: string) {
  if (
    !loginProviders.value.some((provider) => provider.id === providerId && provider.login_enabled)
  )
    return
  const current = flow.start('provider')
  if (!current) return
  const target = loginReturnTarget()
  try {
    authorizingProviderId.value = providerId
    const res = await startIdentityAuthorization({
      provider_id: providerId,
      intent: 'login',
      return_to: target,
    })
    if (!current()) return
    form.password = ''
    flow.handingOff.value = true
    window.location.assign(res.data.authorization_url)
  } catch (e: unknown) {
    if (current()) {
      flow.handingOff.value = false
      authorizingProviderId.value = ''
      ElMessage.error('外部登录失败: ' + getErrorMessage(e, '无法开始登录'))
    }
  } finally {
    flow.finish(current)
  }
}

function loginReturnTarget() {
  return internalRedirectTarget(route.query.redirect)
}
</script>

<style scoped>
:deep(.el-form-item__label) {
  font-weight: 500;
  color: var(--color-text);
  transition: color var(--motion-duration-base) ease;
}

:deep(.el-input__wrapper) {
  height: 48px;
}

.external-login-buttons :deep(.el-button) {
  width: 100%;
  margin-left: 0 !important;
}

.external-login-divider :deep(.el-divider__text) {
  background: var(--color-card-background);
}

.external-login-content {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
}

.external-login-content :deep(.el-icon + span) {
  margin-left: 0;
}
</style>
