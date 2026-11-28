<template>
  <PageContainer variant="wide" class="animate-fade-in">
    <PageHeader
      title="Fallback 服务配置"
      subtitle="管理外部 Yggdrasil 或 Mojang API 的回退逻辑与白名单"
    >
      <template #icon><Connection /></template>
      <template #actions>
        <DirtyTag :visible="dirty" :spaced="false" />
        <el-button
          type="primary"
          :icon="Check"
          @click="saveSettings"
          :loading="saving"
          :disabled="!ready || !dirty || !!readingRows.size"
        >
          保存更改
        </el-button>
      </template>
    </PageHeader>

    <p v-if="readFailed" role="alert">
      配置读取失败。<el-button link @click="fetchSettings">重试加载</el-button>
    </p>
    <!-- Global Strategy Card -->
    <UiCard class="mb-6" shadow="never">
      <template #header>
        <div class="flex flex-wrap justify-between items-center gap-3">
          <div
            class="flex min-w-0 flex-wrap items-center gap-2 font-semibold text-[var(--color-heading)]"
          >
            <el-icon><Setting /></el-icon>
            <span>全局调度策略</span>
          </div>
        </div>
      </template>
      <el-form label-position="top" :disabled="!canEdit" @submit.prevent>
        <el-form-item label="调度方式">
          <div class="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
            <el-radio-group v-model="settings.fallback_strategy">
              <el-radio-button value="serial">顺序重试</el-radio-button>
              <el-radio-button value="parallel">并发请求</el-radio-button>
            </el-radio-group>
            <span class="text-xs leading-normal text-[var(--color-text-light)]">
              {{
                settings.fallback_strategy === 'serial'
                  ? '按列表顺序逐个尝试端点，直到获得有效响应或所有端点均已尝试。'
                  : '同时请求所有启用的端点，采用最先返回的有效响应。'
              }}
            </span>
          </div>
        </el-form-item>
        <el-form-item label="健康探测周期（秒）" class="mb-0">
          <div class="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
            <el-input-number
              v-model="settings.fallback_probe_interval"
              :min="60"
              :max="86400"
              :step="60"
              controls-position="right"
            />
            <span class="text-xs leading-normal text-[var(--color-text-light)]">
              按此周期探测所有端点，结果保留 24 小时。
            </span>
          </div>
        </el-form-item>
      </el-form>
    </UiCard>

    <!-- Endpoints List -->
    <UiCard shadow="never">
      <template #header>
        <div class="flex flex-wrap justify-between items-center gap-3">
          <div
            class="flex min-w-0 flex-wrap items-center gap-2 font-semibold text-[var(--color-heading)]"
          >
            <el-icon><List /></el-icon>
            <span>Fallback 服务链</span>
          </div>
          <el-button size="small" :icon="Plus" :disabled="!canEdit" @click="addFallback" plain
            >添加端点</el-button
          >
        </div>
      </template>

      <el-collapse v-if="fallbacks.length" v-model="expandedRows">
        <div v-for="(row, index) in fallbacks" :key="row.rowKey" class="relative">
          <FallbackEndpointHeader
            v-model:note="row.note"
            :index="index"
            :count="fallbacks.length"
            :can-edit="canEdit"
            @move-up="moveUp(index)"
            @move-down="moveDown(index)"
          >
            <el-tooltip v-if="row.enable_profile" content="Profile 转发"
              ><el-icon aria-label="Profile 转发" color="var(--el-color-success)"><User /></el-icon
            ></el-tooltip>
            <el-tooltip v-if="row.enable_hasjoined" content="Auth 认证"
              ><el-icon aria-label="Auth 认证" color="var(--el-color-primary)"><Lock /></el-icon
            ></el-tooltip>
            <el-tooltip v-if="row.enable_whitelist" content="白名单保护"
              ><el-icon aria-label="白名单保护" color="var(--el-color-warning)"
                ><ShieldCheck /></el-icon
            ></el-tooltip>
          </FallbackEndpointHeader>
          <el-collapse-item :name="row.rowKey">
            <template #title
              ><span class="sr-only"
                >端点 {{ index + 1 }}：{{ row.note || '未命名端点' }}</span
              ></template
            >
            <FallbackEndpointEditor
              :row="row"
              :can-edit="canEdit"
              :can-read="actor.can('official_whitelist.read.any')"
              :can-add="!saving && actor.can('official_whitelist.add.any')"
              :can-remove="!saving && actor.can('official_whitelist.remove.any')"
              @load-whitelist="fetchWhitelist"
              @add-user="addUser"
              @remove-user="removeUser"
            />
            <el-button
              class="mt-4"
              :icon="Delete"
              size="small"
              type="danger"
              plain
              :disabled="!canEdit"
              @click="removeFallback(index)"
              >删除</el-button
            >
          </el-collapse-item>
        </div>
      </el-collapse>
      <el-empty v-else-if="ready" description="暂无端点" />
    </UiCard>
  </PageContainer>
</template>

<script setup lang="ts">
import PageContainer from '@/components/common/PageContainer.vue'
import { ref, onMounted, reactive, computed, watch, onBeforeUnmount } from 'vue'
import { ElMessage, ElLoading } from 'element-plus'
import {
  Plus,
  Delete,
  Connection,
  Check,
  Setting,
  List,
  User,
  Lock,
  Ticket as ShieldCheck,
} from '@element-plus/icons-vue'
import { getAdminSettingsGroup } from '@/api/admin/settings'
import { getWhitelist } from '@/api/admin/whitelist'
import PageHeader from '@/components/common/PageHeader.vue'
import FallbackEndpointHeader from './FallbackEndpointHeader.vue'
import FallbackEndpointEditor from '@/components/admin/mojang/FallbackEndpointEditor.vue'
import type { FallbackRow } from '@/components/admin/mojang/types'
import {
  createEmptyFallbackRow,
  defaultFallbackSettings,
  moveFallback,
  normalizeFallbackSettings,
  removeFallbackAt,
  toFallbackSettingsPayload,
  type FallbackSettingsForm,
} from '@/components/admin/mojang/fallbackSettings'
import {
  createWhitelistEntryDraft,
  hasWhitelistChanges,
  getWhitelistChanges,
  setLoadedWhitelist,
} from '@/components/admin/mojang/whitelist'
import { saveFallbackConfiguration } from '@/components/admin/mojang/fallbackSave'
import UiCard from '@/components/ui/UiCard.vue'
import DirtyTag from '@/components/common/DirtyTag.vue'
import { getErrorMessage } from '@/utils/error'
import { useDirtySnapshot } from '@/composables/useDirtySnapshot'
import { useUnsavedChangesGuard } from '@/composables/useUnsavedChangesGuard'

import { useActorScope } from '@/composables/useActorScope'
const actor = useActorScope()
const ready = ref(false)
const readFailed = ref(false)
const canEdit = computed(
  () => actor.can('site_settings.update.any') && ready.value && !saving.value,
)
const readingRows = reactive(new Set<FallbackRow['rowKey']>())
const settings = ref<FallbackSettingsForm>({ ...defaultFallbackSettings })
let acknowledgedPayload = ''
let closeLoading: (() => void) | undefined
const fallbacks = ref<FallbackRow[]>([])
const expandedRows = ref<FallbackRow['rowKey'][]>([])
const saving = ref(false)
const { hasChanges, capture } = useDirtySnapshot(
  computed(() => toFallbackSettingsPayload(settings.value, fallbacks.value)),
)
const dirty = computed(() => hasChanges.value || fallbacks.value.some(hasWhitelistChanges))
useUnsavedChangesGuard({ context: actor.key, dirty, busy: saving })

async function fetchSettings() {
  if (!actor.can('site_settings.read.any')) return
  const current = actor.capture()
  try {
    const res = await getAdminSettingsGroup('fallback')
    if (!current()) return
    ready.value = true
    readFailed.value = false
    const normalized = normalizeFallbackSettings(res.data, fallbacks.value)
    settings.value = normalized.settings
    fallbacks.value = normalized.rows.map((row) => reactive(row))
    capture()
  } catch {
    if (!current()) return
    readFailed.value = true
    ElMessage.error('加载 Fallback 配置失败')
  }
}

async function saveSettings() {
  if (saving.value || !ready.value || !dirty.value || readingRows.size) return
  const current = actor.capture()
  const payload = JSON.stringify(toFallbackSettingsPayload(settings.value, fallbacks.value))
  const writeSettings = hasChanges.value && payload !== acknowledgedPayload
  if (writeSettings && !canEdit.value) return
  for (const row of fallbacks.value) {
    const changes = getWhitelistChanges(row)
    if (changes.toAdd.length && !actor.can('official_whitelist.add.any')) return
    if (changes.toRemove.length && !actor.can('official_whitelist.remove.any')) return
  }
  const loading = ElLoading.service({
    text: '正在同步配置与白名单...',
    background: 'rgba(0, 0, 0, 0.7)',
  })
  closeLoading = () => loading.close()
  saving.value = true
  try {
    const savedSettings = await saveFallbackConfiguration(
      settings.value,
      fallbacks.value,
      undefined,
      {
        current,
        writeSettings,
        onSettingsSaved: () => {
          acknowledgedPayload = payload
        },
      },
    )
    if (!current()) return
    acknowledgedPayload = ''
    expandedRows.value = fallbacks.value
      .filter((row) => expandedRows.value.includes(row.rowKey))
      .map((row) => row.id ?? row.rowKey)
    const normalized = normalizeFallbackSettings(savedSettings, fallbacks.value)
    settings.value = normalized.settings
    fallbacks.value = normalized.rows.map((row) => reactive(row))
    capture()

    ElMessage.success('所有配置及白名单已成功同步')
  } catch (e: unknown) {
    if (!current()) return
    if (acknowledgedPayload === payload)
      acknowledgedPayload = JSON.stringify(
        toFallbackSettingsPayload(settings.value, fallbacks.value),
      )
    ElMessage.error(
      (acknowledgedPayload ? '配置已保存，后续同步未完成：' : '同步未完成：') +
        getErrorMessage(e, '请重试'),
    )
  } finally {
    if (current()) {
      saving.value = false
      closeLoading?.()
      closeLoading = undefined
    }
  }
}

function addFallback() {
  const row = createEmptyFallbackRow(fallbacks.value.length)
  fallbacks.value.push(row)
  expandedRows.value = [...expandedRows.value, row.rowKey]
}

function removeFallback(index: number) {
  expandedRows.value = expandedRows.value.filter((key) => key !== fallbacks.value[index]?.rowKey)
  fallbacks.value = removeFallbackAt(fallbacks.value, index)
}

function moveUp(index: number) {
  fallbacks.value = moveFallback(fallbacks.value, index, -1)
}

function moveDown(index: number) {
  fallbacks.value = moveFallback(fallbacks.value, index, 1)
}

watch(expandedRows, (keys, previous) => {
  for (const key of keys) {
    if (previous.includes(key)) continue
    const row = fallbacks.value.find((item) => item.rowKey === key)
    if (row?.enable_whitelist) void fetchWhitelist(row)
  }
})

async function fetchWhitelist(row: FallbackRow) {
  if (
    !row.id ||
    row._loaded ||
    readingRows.has(row.rowKey) ||
    !actor.can('official_whitelist.read.any')
  )
    return
  const current = actor.capture()
  readingRows.add(row.rowKey)
  try {
    const res = await getWhitelist(row.id)
    if (!current() || !fallbacks.value.includes(row)) return
    setLoadedWhitelist(row, res.data.items)
  } catch {
    if (current()) ElMessage.error(`白名单加载失败: ${row.note || '未命名端点'}`)
  } finally {
    if (current()) readingRows.delete(row.rowKey)
  }
}

function addUser(row: FallbackRow) {
  if (saving.value || !row._loaded || !actor.can('official_whitelist.add.any')) return
  const draft = createWhitelistEntryDraft(row, row._new_user)
  if (!draft.ok) {
    if (draft.reason === 'duplicate') {
      ElMessage.warning('用户已在列表中')
    }
    return
  }
  row._whitelist.unshift(draft.entry)
  row._new_user = ''
}

function removeUser(row: FallbackRow, username: string) {
  if (saving.value || !row._loaded || !actor.can('official_whitelist.remove.any')) return
  row._whitelist = row._whitelist.filter((u) => u.username !== username)
}

watch(
  actor.key,
  () => {
    closeLoading?.()
    closeLoading = undefined
    acknowledgedPayload = ''
    ready.value = readFailed.value = saving.value = false
    readingRows.clear()
    settings.value = { ...defaultFallbackSettings }
    expandedRows.value = []
    fallbacks.value = []
    capture()
    void fetchSettings()
  },
  { flush: 'sync' },
)
onBeforeUnmount(() => closeLoading?.())
onMounted(fetchSettings)
</script>
