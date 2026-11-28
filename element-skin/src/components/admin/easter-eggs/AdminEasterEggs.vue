<template>
  <PageContainer variant="form" class="animate-fade-in">
    <PageHeader title="彩蛋列表" subtitle="配置服务端允许启用的节日彩蛋">
      <template #icon><MagicStick /></template>
      <template #actions>
        <DirtyTag :visible="hasChanges" :spaced="false" />
        <UiButton
          loading-mode="icon"
          :loading="loading"
          :icon="Refresh"
          :disabled="loading || saving"
          @click="reloadSettings"
        >
          重新加载
        </UiButton>
        <el-button
          type="primary"
          :loading="saving"
          :disabled="loading || !canEdit"
          @click="saveSettings"
        >
          保存
        </el-button>
      </template>
    </PageHeader>

    <el-alert
      class="mb-6"
      type="info"
      :closable="false"
      show-icon
      title="彩蛋启用规则"
      description="这里配置的是服务端允许启用的彩蛋。客户端还会结合本地日期和用户个人设置，三者都满足时才会 lazy import 对应效果。"
    />

    <div class="mt-6 grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] max-sm:grid-cols-1 gap-4">
      <UiCard
        v-for="egg in easterEggOptions"
        :key="egg.id"
        class="easter-egg-card"
        :class="{ active: enabledIds.includes(egg.id) }"
        shadow="never"
      >
        <div class="flex items-start max-sm:items-center gap-3 p-5">
          <div class="easter-egg-icon">
            <el-icon><MagicStick /></el-icon>
          </div>
          <div class="flex-1 min-w-0">
            <h3 class="m-0 mb-2 text-[17px] font-bold text-[var(--color-heading)]">
              {{ egg.name }}
            </h3>
            <p class="m-0 mb-3 text-[var(--color-text-light)] leading-normal">
              {{ egg.description }}
            </p>
            <div class="font-mono text-xs text-[var(--color-text-light)]">ID: {{ egg.id }}</div>
          </div>
          <el-switch
            :disabled="loading || saving || !canEdit"
            :model-value="enabledIds.includes(egg.id)"
            @change="toggleEasterEgg(egg.id, Boolean($event))"
          />
        </div>
      </UiCard>
    </div>
  </PageContainer>
</template>

<script setup lang="ts">
import PageContainer from '@/components/common/PageContainer.vue'
import UiButton from '@/components/ui/UiButton.vue'
import { onMounted, ref, computed, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { MagicStick, Refresh } from '@element-plus/icons-vue'
import { getAdminSettingsGroup, saveAdminSettingsGroup } from '@/api/admin/settings'
import PageHeader from '@/components/common/PageHeader.vue'
import { availableEasterEggs } from '@/easter-eggs'
import UiCard from '@/components/ui/UiCard.vue'
import DirtyTag from '@/components/common/DirtyTag.vue'
import { useDirtySnapshot } from '@/composables/useDirtySnapshot'
import { useUnsavedChangesGuard } from '@/composables/useUnsavedChangesGuard'

import { useActorScope } from '@/composables/useActorScope'
const actor = useActorScope()
const ready = ref(false)
const canEdit = computed(() => actor.can('site_settings.update.any') && ready.value)
const easterEggOptions = availableEasterEggs()
const enabledIds = ref<string[]>([])
const saving = ref(false)
const loading = ref(false)
const { hasChanges, capture } = useDirtySnapshot(computed(() => enabledIds.value))
const { confirmReload } = useUnsavedChangesGuard({
  context: actor.key,
  dirty: hasChanges,
  busy: saving,
})

async function reloadSettings() {
  const current = actor.capture()
  if (!loading.value && (await confirmReload()) && current()) await loadSettings()
}

async function loadSettings() {
  if (loading.value || saving.value || !actor.can('site_settings.read.any')) return
  const current = actor.capture()
  loading.value = true
  try {
    const res = await getAdminSettingsGroup('easter_eggs')
    if (!current()) return
    ready.value = true
    const enabled = res.data.easter_eggs_enabled
    enabledIds.value = Array.isArray(enabled)
      ? enabled.filter((item): item is string => typeof item === 'string')
      : []
    capture()
  } catch {
    if (current()) ElMessage.error('加载彩蛋设置失败')
  } finally {
    if (current()) loading.value = false
  }
}

function toggleEasterEgg(id: string, enabled: boolean) {
  if (!canEdit.value || loading.value || saving.value) return
  const exists = enabledIds.value.includes(id)
  if (enabled && !exists) {
    enabledIds.value = [...enabledIds.value, id]
  } else if (!enabled && exists) {
    enabledIds.value = enabledIds.value.filter((item) => item !== id)
  }
}

async function saveSettings() {
  if (!canEdit.value || loading.value || saving.value) return
  const current = actor.capture()
  saving.value = true
  try {
    await saveAdminSettingsGroup('easter_eggs', {
      easter_eggs_enabled: [...enabledIds.value],
    })
    if (!current()) return
    ElMessage.success('彩蛋设置已更新')
    capture()
  } catch {
    if (current()) ElMessage.error('保存彩蛋设置失败')
  } finally {
    if (current()) saving.value = false
  }
}

watch(
  actor.key,
  () => {
    enabledIds.value = []
    loading.value = saving.value = ready.value = false
    capture()
    void loadSettings()
  },
  { flush: 'sync' },
)
onMounted(loadSettings)
</script>

<style scoped>
.easter-egg-card {
  transition:
    border-color var(--motion-duration-fast) ease,
    box-shadow var(--motion-duration-fast) ease;
}

.easter-egg-card.active {
  border-color: rgba(64, 158, 255, 0.45);
  box-shadow: 0 10px 26px rgba(64, 158, 255, 0.08);
}

.easter-egg-icon {
  width: 42px;
  height: 42px;
  border-radius: 14px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  background: linear-gradient(135deg, #409eff, #8553cf);
  flex-shrink: 0;
}
</style>
