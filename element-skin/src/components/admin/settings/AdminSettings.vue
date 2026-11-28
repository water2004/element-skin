<template>
  <PageContainer variant="form" class="animate-fade-in">
    <PageHeader title="站点设置" subtitle="管理站点基础配置、安全策略及第三方集成">
      <template #icon><Setting /></template>
      <template #actions>
        <UiButton
          loading-mode="icon"
          :loading="loading"
          :icon="Refresh"
          :disabled="isSaving || loading"
          @click="reloadSettings"
        >
          重新加载
        </UiButton>
      </template>
    </PageHeader>

    <!-- Site Config -->
    <UiCard class="mb-6" shadow="never">
      <template #header>
        <div class="flex flex-wrap justify-between items-center gap-3">
          <div
            class="flex min-w-0 flex-wrap items-center gap-2 font-semibold text-[var(--color-heading)]"
          >
            <el-icon><Monitor /></el-icon>
            <span>基础设置</span>
          </div>
          <el-button
            type="primary"
            size="small"
            @click="saveGroup('site')"
            :loading="saving.site"
            :disabled="loading || !ready.site || !canEdit"
            >保存</el-button
          >
        </div>
      </template>
      <el-form
        label-position="top"
        :model="settings.site"
        :disabled="loading || saving.site || !ready.site || !canEdit"
      >
        <el-row :gutter="20">
          <el-col :xs="24" :sm="8">
            <DirtyFormItem
              :dirty="siteDirty.hasFieldChanges('allow_register')"
              label="允许新用户注册"
            >
              <el-switch v-model="settings.site.allow_register" />
            </DirtyFormItem>
          </el-col>
          <el-col :xs="24" :sm="8">
            <DirtyFormItem :dirty="siteDirty.hasFieldChanges('require_invite')" label="强制邀请码">
              <el-switch v-model="settings.site.require_invite" />
            </DirtyFormItem>
          </el-col>
          <el-col :xs="24" :sm="8">
            <DirtyFormItem
              :dirty="siteDirty.hasFieldChanges('enable_skin_library')"
              label="启用公共皮肤库"
            >
              <el-switch v-model="settings.site.enable_skin_library" />
            </DirtyFormItem>
          </el-col>
        </el-row>
        <DirtyFormItem
          :dirty="siteDirty.hasFieldChanges('profile_uuid_mode')"
          label="新建角色 UUID 生成方式"
        >
          <el-radio-group
            v-model="settings.site.profile_uuid_mode"
            class="inline-flex flex-wrap gap-2"
          >
            <el-radio-button value="random">随机 UUID</el-radio-button>
            <el-radio-button value="offline">离线 UUID</el-radio-button>
          </el-radio-group>
          <span class="text-xs text-[var(--color-text-light)] leading-normal mt-1 block ml-4"
            >默认使用随机 UUID（uuid4）；启用后按角色名生成离线 UUID。</span
          >
        </DirtyFormItem>
        <DirtyFormItem
          :dirty="siteDirty.hasFieldChanges('max_texture_size')"
          label="最大纹理大小 (KB)"
        >
          <el-input-number v-model="settings.site.max_texture_size" :min="64" :step="128" />
        </DirtyFormItem>
        <el-divider />
        <el-row :gutter="20">
          <el-col :span="24">
            <DirtyFormItem :dirty="siteDirty.hasFieldChanges('site_name')" label="站点名称">
              <el-input v-model="settings.site.site_name" placeholder="皮肤站" />
            </DirtyFormItem>
          </el-col>
        </el-row>
        <el-row :gutter="20">
          <el-col :span="24">
            <DirtyFormItem :dirty="siteDirty.hasFieldChanges('site_subtitle')" label="站点副标题">
              <el-input
                v-model="settings.site.site_subtitle"
                placeholder="简洁、高效、现代的 Minecraft 皮肤管理站"
              />
            </DirtyFormItem>
          </el-col>
        </el-row>
        <el-row :gutter="20">
          <el-col :span="24">
            <DirtyFormItem :dirty="siteDirty.hasFieldChanges('footer_text')" label="页脚附加信息">
              <el-input
                v-model="settings.site.footer_text"
                placeholder="Copyright © 2026 Element Skin"
              />
            </DirtyFormItem>
          </el-col>
        </el-row>
        <el-row :gutter="20">
          <el-col :span="24">
            <el-collapse class="regulatory-section" v-model="regulatoryCollapse">
              <el-collapse-item title="监管信息" name="regulatory-info">
                <el-row :gutter="20">
                  <el-col :xs="24" :sm="12">
                    <DirtyFormItem
                      :dirty="siteDirty.hasFieldChanges('filing_icp')"
                      label="ICP 备案信息"
                    >
                      <el-input v-model="settings.site.filing_icp" placeholder="留空则不展示" />
                    </DirtyFormItem>
                  </el-col>
                  <el-col :xs="24" :sm="12">
                    <DirtyFormItem
                      :dirty="siteDirty.hasFieldChanges('filing_icp_link')"
                      label="ICP 备案链接"
                    >
                      <el-input
                        v-model="settings.site.filing_icp_link"
                        placeholder="留空则不展示"
                      />
                    </DirtyFormItem>
                  </el-col>
                </el-row>
                <el-row :gutter="20">
                  <el-col :xs="24" :sm="12">
                    <DirtyFormItem
                      :dirty="siteDirty.hasFieldChanges('filing_mps')"
                      label="公安备案信息"
                    >
                      <el-input v-model="settings.site.filing_mps" placeholder="留空则不展示" />
                    </DirtyFormItem>
                  </el-col>
                  <el-col :xs="24" :sm="12">
                    <DirtyFormItem
                      :dirty="siteDirty.hasFieldChanges('filing_mps_link')"
                      label="公安备案链接"
                    >
                      <el-input
                        v-model="settings.site.filing_mps_link"
                        placeholder="留空则不展示"
                      />
                    </DirtyFormItem>
                  </el-col>
                </el-row>
              </el-collapse-item>
            </el-collapse>
          </el-col>
        </el-row>
      </el-form>
    </UiCard>

    <!-- Security Config -->
    <UiCard class="mb-6" shadow="never">
      <template #header>
        <div class="flex flex-wrap justify-between items-center gap-3">
          <div
            class="flex min-w-0 flex-wrap items-center gap-2 font-semibold text-[var(--color-heading)]"
          >
            <el-icon><Lock /></el-icon>
            <span>安全与速率限制</span>
          </div>
          <el-button
            type="primary"
            size="small"
            @click="saveGroup('security')"
            :loading="saving.security"
            :disabled="loading || !ready.security || !canEdit"
            >保存</el-button
          >
        </div>
      </template>
      <el-form
        label-position="top"
        :model="settings.security"
        :disabled="loading || saving.security || !ready.security || !canEdit"
      >
        <DirtyFormItem
          :dirty="securityDirty.hasFieldChanges('enable_strong_password_check')"
          label="强密码检查"
        >
          <el-switch v-model="settings.security.enable_strong_password_check" />
          <span class="text-xs text-[var(--color-text-light)] leading-normal mt-1 block ml-4"
            >启用后，用户注册或修改密码将执行严格的复杂度检查。</span
          >
        </DirtyFormItem>
        <el-divider />
        <DirtyFormItem
          :dirty="securityDirty.hasFieldChanges('rate_limit_enabled')"
          label="身份验证速率限制"
        >
          <el-switch v-model="settings.security.rate_limit_enabled" />
          <span class="text-xs text-[var(--color-text-light)] leading-normal mt-1 block ml-4"
            >启用后将限制登录、重置密码等接口的尝试频率。</span
          >
        </DirtyFormItem>
        <el-row :gutter="20" v-if="settings.security.rate_limit_enabled">
          <el-col :xs="24" :sm="12">
            <DirtyFormItem
              :dirty="securityDirty.hasFieldChanges('rate_limit_auth_attempts')"
              label="尝试次数上限"
            >
              <el-input-number v-model="settings.security.rate_limit_auth_attempts" :min="1" />
            </DirtyFormItem>
          </el-col>
          <el-col :xs="24" :sm="12">
            <DirtyFormItem
              :dirty="securityDirty.hasFieldChanges('rate_limit_auth_window')"
              label="时间窗口 (分钟)"
            >
              <el-input-number v-model="settings.security.rate_limit_auth_window" :min="1" />
            </DirtyFormItem>
          </el-col>
        </el-row>
      </el-form>
    </UiCard>

    <!-- Auth / JWT Config -->
    <UiCard class="mb-6" shadow="never">
      <template #header>
        <div class="flex flex-wrap justify-between items-center gap-3">
          <div
            class="flex min-w-0 flex-wrap items-center gap-2 font-semibold text-[var(--color-heading)]"
          >
            <el-icon><Key /></el-icon>
            <span>令牌与认证 (JWT)</span>
          </div>
          <el-button
            type="primary"
            size="small"
            @click="saveGroup('auth')"
            :loading="saving.auth"
            :disabled="loading || !ready.auth || !canEdit"
            >保存</el-button
          >
        </div>
      </template>
      <el-form
        label-position="top"
        :model="settings.auth"
        :disabled="loading || saving.auth || !ready.auth || !canEdit"
      >
        <DirtyFormItem
          :dirty="authDirty.hasFieldChanges('jwt_expire_days')"
          label="令牌有效期 (天)"
        >
          <el-input-number v-model="settings.auth.jwt_expire_days" :min="1" :max="365" />
          <p class="text-xs text-[var(--color-text-light)] leading-normal mt-1 block">
            用户登录后，其身份令牌将在该天数后失效。
          </p>
        </DirtyFormItem>
      </el-form>
    </UiCard>
  </PageContainer>
</template>

<script setup lang="ts">
import PageContainer from '@/components/common/PageContainer.vue'
import UiButton from '@/components/ui/UiButton.vue'
import { ref, onMounted, reactive, computed, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { Refresh, Setting, Monitor, Lock, Key } from '@element-plus/icons-vue'
import { getAdminSettingsGroup, saveAdminSettingsGroup } from '@/api/admin/settings'
import PageHeader from '@/components/common/PageHeader.vue'
import UiCard from '@/components/ui/UiCard.vue'
import DirtyFormItem from '@/components/common/DirtyFormItem.vue'
import { useDirtySnapshot } from '@/composables/useDirtySnapshot'
import { useUnsavedChangesGuard } from '@/composables/useUnsavedChangesGuard'

import { useActorScope } from '@/composables/useActorScope'
const actor = useActorScope()
const canEdit = computed(() => actor.can('site_settings.update.any'))
const initialSettings = () => ({
  site: {
    site_name: '',
    site_subtitle: '',
    require_invite: false,
    allow_register: true,
    enable_skin_library: true,
    profile_uuid_mode: 'random',
    max_texture_size: 1024,
    footer_text: '',
    filing_icp: '',
    filing_icp_link: '',
    filing_mps: '',
    filing_mps_link: '',
  },
  security: {
    rate_limit_enabled: true,
    rate_limit_auth_attempts: 5,
    rate_limit_auth_window: 15,
    enable_strong_password_check: false,
  },
  auth: {
    jwt_expire_days: 7,
  },
})

const settings = reactive(initialSettings())
const ready = reactive({ site: false, security: false, auth: false })
const saving = reactive({
  site: false,
  security: false,
  auth: false,
})

const regulatoryCollapse = ref<string[]>([])
const loading = ref(false)

type SettingsGroup = 'site' | 'security' | 'auth'

const siteDirty = useDirtySnapshot(computed(() => settings.site))
const securityDirty = useDirtySnapshot(computed(() => settings.security))
const authDirty = useDirtySnapshot(computed(() => settings.auth))
const isSaving = computed(() => Object.values(saving).some(Boolean))
const { confirmReload } = useUnsavedChangesGuard({
  context: actor.key,
  dirty: computed(
    () =>
      siteDirty.hasChanges.value || securityDirty.hasChanges.value || authDirty.hasChanges.value,
  ),
  busy: isSaving,
})

async function reloadSettings() {
  if (loading.value) return
  const current = actor.capture()
  if ((await confirmReload()) && current()) await loadAllSettings()
}

function captureGroup(group: SettingsGroup) {
  if (group === 'site') siteDirty.capture()
  else if (group === 'security') securityDirty.capture()
  else authDirty.capture()
}

async function loadGroup(group: SettingsGroup) {
  const current = actor.capture()
  try {
    const res = await getAdminSettingsGroup(group)
    if (!current()) return
    ready[group] = true
    Object.assign(settings[group], res.data)
    captureGroup(group)
  } catch {
    if (current()) ElMessage.error(`加载 ${group} 设置失败`)
  }
}

async function loadAllSettings() {
  if (loading.value || isSaving.value || !actor.can('site_settings.read.any')) return
  const current = actor.capture()
  loading.value = true
  try {
    await Promise.all([loadGroup('site'), loadGroup('security'), loadGroup('auth')])
  } finally {
    if (current()) loading.value = false
  }
}

async function saveGroup(group: SettingsGroup) {
  if (!canEdit.value || !ready[group] || loading.value || saving[group]) return
  const current = actor.capture()
  saving[group] = true
  try {
    await saveAdminSettingsGroup(group, { ...settings[group] })
    if (!current()) return
    captureGroup(group)
    ElMessage.success('设置已更新')
  } catch {
    if (current()) ElMessage.error('保存失败')
  } finally {
    if (current()) saving[group] = false
  }
}

watch(
  actor.key,
  () => {
    Object.assign(settings, initialSettings())
    Object.assign(ready, { site: false, security: false, auth: false })
    Object.assign(saving, { site: false, security: false, auth: false })
    siteDirty.reset()
    securityDirty.reset()
    authDirty.reset()
    loading.value = false
    void loadAllSettings()
  },
  { flush: 'sync' },
)
onMounted(loadAllSettings)
</script>
