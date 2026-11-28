<template>
  <PageContainer variant="wide" class="animate-fade-in">
    <PageHeader title="通知公告" subtitle="发布公告并控制可见人群、展示方式和生命周期">
      <template #icon><Bell /></template>
      <template #actions>
        <el-select v-model="status" class="w-[140px]" :disabled="busy" @change="changeStatus">
          <el-option label="全部状态" value="all" />
          <el-option label="已启用" value="enabled" />
          <el-option label="已停用" value="disabled" />
          <el-option label="定时发布" value="scheduled" />
          <el-option label="已过期" value="expired" />
        </el-select>
        <UiButton
          loading-mode="icon"
          :loading="loading"
          :icon="Refresh"
          :disabled="busy"
          @click="list.read('first')"
          >刷新</UiButton
        >
        <el-button
          type="primary"
          :icon="Plus"
          v-if="can('notice.create.any')"
          :disabled="busy"
          @click="openCreateDialog"
        >
          新建公告
        </el-button>
      </template>
    </PageHeader>

    <p v-if="list.readFailed.value" role="alert">公告列表读取失败，请点击刷新重试。</p>
    <UiCard shadow="never">
      <el-table :data="notices" class="modern-table w-full">
        <template #empty>
          <span v-if="!can('notice.read.any')">当前权限不能读取公告列表</span>
          <span v-else-if="list.readFailed.value">读取失败</span>
          <span v-else-if="list.confirmed.value">暂无公告</span>
          <span v-else>读取中</span>
        </template>
        <el-table-column label="标题" min-width="260">
          <template #default="{ row }">
            <div class="font-semibold text-[var(--color-heading)]">{{ row.title }}</div>
            <div class="mt-1 text-xs text-[var(--color-text-light)] line-clamp-1">
              {{ row.summary || row.content_markdown }}
            </div>
          </template>
        </el-table-column>
        <el-table-column label="展示" width="110" align="center">
          <template #default="{ row }">
            <el-tag size="small" :type="row.display_mode === 'detail' ? 'primary' : 'info'">
              {{ row.display_mode === 'detail' ? '长公告' : '短公告' }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column label="级别" width="90" align="center">
          <template #default="{ row }">
            <el-tag size="small" :type="levelTagType(row.level)">{{
              levelLabel(row.level)
            }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="人群" width="100" align="center">
          <template #default="{ row }">
            {{ row.audience === 'admins' ? '管理员' : '用户' }}
          </template>
        </el-table-column>
        <el-table-column label="状态" width="140" align="center">
          <template #default="{ row }">
            <div class="flex flex-col items-center gap-1">
              <el-switch
                :model-value="row.enabled"
                :disabled="busy || loading || list.readFailed.value || !can('notice.update.any')"
                @change="toggleEnabled(row)"
              />
              <span class="text-xs text-[var(--color-text-light)]">{{ lifecycleLabel(row) }}</span>
            </div>
          </template>
        </el-table-column>
        <el-table-column label="置顶" width="80" align="center">
          <template #default="{ row }">
            <el-tag v-if="row.pinned" size="small" type="warning">置顶</el-tag>
            <span v-else class="text-xs text-[var(--color-text-light)]">否</span>
          </template>
        </el-table-column>
        <el-table-column label="有效期" min-width="180">
          <template #default="{ row }">
            <span class="text-xs text-[var(--color-text-light)]">
              {{ formatDate(row.starts_at) }} -
              {{ row.ends_at ? formatDate(row.ends_at) : '无期限' }}
            </span>
          </template>
        </el-table-column>
        <el-table-column label="发布时间" width="160">
          <template #default="{ row }">
            <span class="text-xs text-[var(--color-text-light)]">{{
              formatDate(row.created_at)
            }}</span>
          </template>
        </el-table-column>
        <el-table-column label="更新时间" width="160">
          <template #default="{ row }">
            <span class="text-xs text-[var(--color-text-light)]">{{
              formatDate(row.updated_at)
            }}</span>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="170" fixed="right" align="center">
          <template #default="{ row }">
            <el-button
              size="small"
              :icon="Edit"
              v-if="can('notice.update.any')"
              :disabled="busy || list.readFailed.value"
              link
              @click="openEditDialog(row)"
              >编辑</el-button
            >
            <el-button
              size="small"
              :icon="Setting"
              v-if="can('notice.update.any')"
              :disabled="busy || list.readFailed.value"
              link
              @click="openSettingsDialog(row)"
            >
              设置
            </el-button>
            <el-button
              size="small"
              type="danger"
              :icon="Delete"
              v-if="can('notice.delete.any')"
              :disabled="busy || loading || list.readFailed.value"
              link
              @click="deleteNotice(row)"
            />
          </template>
        </el-table-column>
      </el-table>

      <div class="pagination-container">
        <CursorPager
          v-if="notices.length > 0"
          :count="notices.length"
          :loading="loading"
          :disabled-prev="busy || !pagination.canGoPrev.value"
          :disabled-next="busy || !pagination.canGoNext.value"
          :page-size="pagination.limit.value"
          @prev="list.read('prev')"
          @next="list.read('next')"
          @page-size-change="list.changeLimit"
        />
      </div>
    </UiCard>

    <NoticeEditorDialog
      v-model="editorVisible"
      :step="editorStep"
      :create-mode="createMode"
      :form="form"
      :preview-html="previewHtml"
      :dirty="hasChanges"
      :saving="saving"
      @update:form="replaceForm"
      @continue="continueToSettings"
      @back="backToContent"
      @save="saveNotice"
      @closed="handleEditorClosed"
    />
  </PageContainer>
</template>

<script setup lang="ts">
import PageContainer from '@/components/common/PageContainer.vue'
import UiButton from '@/components/ui/UiButton.vue'
import { computed, reactive, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { Bell, Delete, Edit, Plus, Refresh, Setting } from '@element-plus/icons-vue'
import CursorPager from '@/components/common/CursorPager.vue'
import PageHeader from '@/components/common/PageHeader.vue'
import UiCard from '@/components/ui/UiCard.vue'
import NoticeEditorDialog from '@/components/admin/notices/NoticeEditorDialog.vue'
import {
  createAdminNotice,
  deleteAdminNotice,
  getAdminNotices,
  patchAdminNotice,
  type NoticeDraft,
} from '@/api/admin/notices'
import type { Notice, NoticeStatus } from '@/api/types'
import { useAdminList } from '@/components/admin/useAdminList'
import { useDirtySnapshot } from '@/composables/useDirtySnapshot'
import { renderMarkdown } from '@/utils/markdown'
import {
  defaultNoticeDraft,
  draftFromNotice,
  normalizedNoticeDraft,
  noticeLevelLabel,
  noticeLevelTagType,
  noticeLifecycleLabel,
  validateNoticeContent,
  validateNoticeSettings,
} from './noticeForm'

const status = ref<NoticeStatus>('all')
const editorVisible = ref(false)
const editorStep = ref<'content' | 'settings'>('content')
const editingNotice = ref<Notice | null>(null)
const createMode = ref(false)
const form = reactive<NoticeDraft>(defaultNoticeDraft())
const { hasChanges, capture, reset: resetSnapshot } = useDirtySnapshot(computed(() => form))
const previewHtml = computed(() => renderMarkdown(form.content_markdown || ''))

const list = useAdminList<Notice>({
  readPermission: 'notice.read.any',
  dirty: computed(() => editorVisible.value && hasChanges.value),
  readError: '加载公告失败',
  fetch: async (cursor, limit) =>
    (await getAdminNotices({ cursor, limit, type: 'announcement', status: status.value })).data,
  closeEditor: () => {
    editorVisible.value = false
    handleEditorClosed()
  },
})
const { pagination, loading, busy, can } = list
const notices = pagination.items
const saving = computed(() => list.command.value === 'save')
const levelLabel = noticeLevelLabel
const levelTagType = noticeLevelTagType

function changeStatus() {
  pagination.reset()
  list.confirmed.value = false
  list.readFailed.value = false
  void list.read('first')
}

function resetForm() {
  Object.assign(form, defaultNoticeDraft())
}

function replaceForm(next: NoticeDraft) {
  if (saving.value) return
  Object.assign(form, next)
}

function formatDate(ts: number | null | undefined) {
  return ts
    ? new Date(ts).toLocaleString('zh-CN', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '-'
}

function lifecycleLabel(notice: Notice) {
  return noticeLifecycleLabel(notice)
}

function openCreateDialog() {
  if (busy.value || !can('notice.create.any')) return
  editingNotice.value = null
  createMode.value = true
  resetForm()
  capture()
  editorStep.value = 'content'
  editorVisible.value = true
}

function fillForm(notice: Notice) {
  editingNotice.value = notice
  createMode.value = false
  Object.assign(form, draftFromNotice(notice))
  capture()
}

function handleEditorClosed() {
  if (editorVisible.value) return
  resetForm()
  resetSnapshot()
  editingNotice.value = null
}

function openEditDialog(notice: Notice) {
  if (busy.value || list.readFailed.value || !can('notice.update.any')) return
  fillForm(notice)
  editorStep.value = 'content'
  editorVisible.value = true
}

function openSettingsDialog(notice: Notice) {
  if (busy.value || list.readFailed.value || !can('notice.update.any')) return
  fillForm(notice)
  editorStep.value = 'settings'
  editorVisible.value = true
}

function validateContent() {
  return validateNoticeContent(form)
}

function validateSettings() {
  return validateNoticeSettings(form)
}

function normalizedForm(): NoticeDraft {
  return normalizedNoticeDraft(form)
}

function continueToSettings() {
  if (saving.value) return
  const error = validateContent()
  if (error) {
    ElMessage.warning(error)
    return
  }
  editorStep.value = 'settings'
}

function backToContent() {
  if (saving.value) return
  editorStep.value = 'content'
}

async function saveNotice() {
  if (saving.value || (!createMode.value && list.readFailed.value)) return
  const contentError = validateContent()
  if (contentError) {
    editorStep.value = 'content'
    ElMessage.warning(contentError)
    return
  }
  const settingsError = validateSettings()
  if (settingsError) {
    ElMessage.warning(settingsError)
    return
  }
  const creating = createMode.value
  const id = editingNotice.value?.id
  if (!editorVisible.value || (!creating && !id)) return
  const draft = normalizedForm()
  await list.run(
    'save',
    creating ? 'notice.create.any' : 'notice.update.any',
    creating ? '创建失败' : '保存失败',
    async (current) => {
      if (creating) await createAdminNotice(draft)
      else await patchAdminNotice(id!, draft)
      if (!current()) return
      ElMessage.success(creating ? '已创建' : '已保存')
      editorVisible.value = false
      await list.read('first', true)
    },
  )
}

async function toggleEnabled(notice: Notice) {
  if (!notices.value.includes(notice)) return
  await list.run('toggle', 'notice.update.any', '状态更新失败', async (current) => {
    const res = await patchAdminNotice(notice.id, { enabled: !notice.enabled })
    if (!current()) return
    Object.assign(notice, res.data)
    ElMessage.success(notice.enabled ? '已启用' : '已停用')
  })
}

async function deleteNotice(notice: Notice) {
  await list.run('delete', 'notice.delete.any', '删除公告失败', async (current) => {
    if (
      !(await list.confirmDelete(`确定删除公告「${notice.title}」吗？`, '确认删除')) ||
      !current() ||
      !notices.value.includes(notice)
    )
      return
    await deleteAdminNotice(notice.id)
    if (!current()) return
    notices.value = notices.value.filter((item) => item.id !== notice.id)
    ElMessage.success('已删除')
    await list.read('first', true)
  })
}
</script>
