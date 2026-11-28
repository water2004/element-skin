<template>
  <PageContainer variant="wide" class="animate-fade-in">
    <PageHeader title="邀请码管理" subtitle="创建并管理用于限制新用户注册的邀请码">
      <template #icon><Ticket /></template>
      <template #actions>
        <UiButton
          loading-mode="icon"
          :loading="loading"
          :icon="Refresh"
          :disabled="busy"
          @click="list.read('current')"
          >刷新</UiButton
        >
        <el-button
          type="primary"
          :icon="Plus"
          v-if="can('invite.create.any')"
          :disabled="busy"
          @click="showInviteDialog"
          >创建邀请码</el-button
        >
      </template>
    </PageHeader>

    <p v-if="list.readFailed.value" role="alert">邀请码列表读取失败，请点击刷新重试。</p>
    <UiCard shadow="never">
      <el-table :data="invites" class="modern-table w-full">
        <template #empty>
          <span v-if="!can('invite.read.any')">当前权限不能读取邀请码列表</span>
          <span v-else-if="list.readFailed.value">读取失败</span>
          <span v-else-if="list.confirmed.value">暂无邀请码</span>
          <span v-else>读取中</span>
        </template>
        <el-table-column prop="code" label="邀请码" min-width="180">
          <template #default="{ row }">
            <el-text copyable class="code-text">{{ row.code }}</el-text>
          </template>
        </el-table-column>
        <el-table-column label="可用次数" width="120" align="center">
          <template #default="{ row }">
            <div class="usage-tag" :class="`usage-tag--${remainingTone(row)}`">
              {{ row.used_count || 0 }} / {{ row.total_uses || '∞' }}
            </div>
          </template>
        </el-table-column>
        <el-table-column prop="used_by" label="最后使用者" min-width="150">
          <template #default="{ row }">
            {{ row.used_by || '-' }}
          </template>
        </el-table-column>
        <el-table-column prop="note" label="备注说明" min-width="180">
          <template #default="{ row }">
            <span class="note-text">{{ row.note || '无' }}</span>
          </template>
        </el-table-column>
        <el-table-column label="创建时间" min-width="160">
          <template #default="{ row }">
            <span class="time-text">{{ formatDate(row.created_at) }}</span>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="80" fixed="right" align="center">
          <template #default="{ row }">
            <el-button
              size="small"
              type="danger"
              :icon="Delete"
              v-if="can('invite.delete.any')"
              :disabled="busy || loading || list.readFailed.value"
              @click="deleteInvite(row)"
              link
            />
          </template>
        </el-table-column>
      </el-table>

      <div class="pagination-container">
        <CursorPager
          v-if="invites.length > 0"
          :count="invites.length"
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

    <!-- Create Invite Dialog -->
    <UiDialog v-model="inviteDialogVisible" title="创建新邀请码" :busy="creating">
      <div class="p-6">
        <el-form label-position="top" :disabled="creating">
          <el-form-item label="生成模式">
            <UiSegmented v-model="inviteMode">
              <el-radio-button value="auto">自动随机</el-radio-button>
              <el-radio-button value="manual">手动指定</el-radio-button>
            </UiSegmented>
          </el-form-item>

          <el-form-item v-if="inviteMode === 'manual'" label="邀请码文本" required>
            <div class="w-full">
              <el-input v-model="customInviteCode" placeholder="请输入邀请码，支持任意字符" />
              <p class="mt-1.5 mb-0 text-xs text-[var(--color-text-light)]">
                支持空格、引号、斜杠、反斜杠和 Unicode 字符；提交时会安全编码，邀请码原文不会改变。
              </p>
            </div>
          </el-form-item>

          <el-form-item v-else label="随机预览">
            <div
              class="flex items-center justify-between bg-[var(--color-background-soft)] py-3 px-4 rounded-lg border border-dashed border-[var(--el-color-primary)]"
            >
              <span class="font-mono text-lg font-bold text-[var(--el-color-primary)]">{{
                previewInviteCode
              }}</span>
              <el-button link :icon="Refresh" :disabled="creating" @click="refreshPreview"
                >换一个</el-button
              >
            </div>
          </el-form-item>

          <el-divider />

          <el-form-item label="使用限制">
            <el-radio-group v-model="inviteUsesMode" class="mb-2">
              <el-radio value="limited">次数限制</el-radio>
              <el-radio value="unlimited">无限使用</el-radio>
            </el-radio-group>
          </el-form-item>
          <el-form-item v-if="inviteUsesMode === 'limited'" label="次数">
            <el-input-number v-model="inviteUses" :min="1" :max="1000" />
          </el-form-item>

          <el-form-item label="备注 (可选)">
            <el-input
              v-model="inviteNote"
              type="textarea"
              :rows="2"
              placeholder="填写该邀请码的用途..."
            />
          </el-form-item>
        </el-form>
      </div>

      <template #footer="{ requestClose }">
        <div class="px-6 pb-6">
          <el-button :disabled="creating" @click="requestClose">取消</el-button>
          <el-button type="primary" @click="confirmCreateInvite" :loading="creating"
            >确认创建</el-button
          >
        </div>
      </template>
    </UiDialog>
  </PageContainer>
</template>

<script setup lang="ts">
import PageContainer from '@/components/common/PageContainer.vue'
import UiButton from '@/components/ui/UiButton.vue'
import { computed, ref, watch, onBeforeUnmount } from 'vue'
import { ElMessage } from 'element-plus'
import { Refresh, Plus, Delete, Ticket } from '@element-plus/icons-vue'
import CursorPager from '@/components/common/CursorPager.vue'
import { useAdminList } from '@/components/admin/useAdminList'
import { getAdminInvites, createAdminInvite, deleteAdminInvite } from '@/api/admin/invites'
import type { Invite } from '@/api/types'
import PageHeader from '@/components/common/PageHeader.vue'
import UiCard from '@/components/ui/UiCard.vue'
import UiDialog from '@/components/ui/UiDialog.vue'
import UiSegmented from '@/components/ui/UiSegmented.vue'

const inviteDialogVisible = ref(false)
const inviteMode = ref('auto')
const customInviteCode = ref('')
const previewInviteCode = ref('')
const inviteUsesMode = ref('limited')
const inviteUses = ref(1)
const inviteNote = ref('')
watch(
  inviteDialogVisible,
  (visible) => {
    if (!visible) resetInviteForm()
  },
  { flush: 'sync' },
)
onBeforeUnmount(resetInviteForm)

const list = useAdminList<Invite>({
  readPermission: 'invite.read.any',
  readError: '加载列表失败',
  fetch: async (cursor, limit) => (await getAdminInvites({ cursor, limit })).data,
  closeEditor: () => {
    inviteDialogVisible.value = false
    resetInviteForm()
  },
})
const { pagination, loading, busy, can } = list
const invites = pagination.items
const creating = computed(() => list.command.value === 'create')
function formatDate(ts: number | undefined) {
  return ts
    ? new Date(ts).toLocaleString('zh-CN', {
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '-'
}

function generateRandomCode() {
  return (
    Math.random().toString(36).substring(2, 10).toUpperCase() +
    Math.random().toString(36).substring(2, 10).toUpperCase()
  )
}

function resetInviteForm() {
  inviteMode.value = 'auto'
  customInviteCode.value = ''
  previewInviteCode.value = ''
  inviteUsesMode.value = 'limited'
  inviteUses.value = 1
  inviteNote.value = ''
}

function showInviteDialog() {
  if (busy.value || !can('invite.create.any')) return
  resetInviteForm()
  refreshPreview()
  inviteDialogVisible.value = true
}

function refreshPreview() {
  previewInviteCode.value = generateRandomCode()
}

function remainingTone(row: Invite) {
  if (!row.total_uses) return 'success'
  const remaining = row.total_uses - (row.used_count || 0)
  if (remaining <= 0) return 'danger'
  return remaining <= row.total_uses * 0.2 ? 'warning' : 'primary'
}

async function confirmCreateInvite() {
  if (creating.value) return
  const code = inviteMode.value === 'auto' ? previewInviteCode.value : customInviteCode.value
  if (code.length === 0) return ElMessage.warning('请输入邀请码')

  if (!inviteDialogVisible.value) return
  await list.run('create', 'invite.create.any', '创建失败', async (current) => {
    await createAdminInvite({
      code,
      note: inviteNote.value,
      total_uses: inviteUsesMode.value === 'unlimited' ? null : inviteUses.value,
    })
    if (!current()) return
    ElMessage.success('创建成功')
    inviteDialogVisible.value = false
    await list.read('first', true)
  })
}

async function deleteInvite(invite: Invite) {
  await list.run('delete', 'invite.delete.any', '删除邀请码失败', async (current) => {
    if (
      !(await list.confirmDelete('确定删除该邀请码吗？', '确认')) ||
      !current() ||
      !invites.value.includes(invite)
    )
      return
    await deleteAdminInvite(invite.code)
    if (!current()) return
    invites.value = invites.value.filter((item) => item.code !== invite.code)
    ElMessage.success('已删除')
    await list.read('first', true)
  })
}
</script>

<style scoped>
.code-text {
  font-family: ui-monospace, SFMono-Regular, Consolas, monospace;
  font-weight: 600;
  color: var(--color-heading);
}
.usage-tag {
  display: inline-block;
  padding: 2px 10px;
  border-radius: 20px;
  font-size: 12px;
  font-weight: 600;
}
.usage-tag--success {
  color: var(--el-color-success);
  background: var(--el-color-success-light-9);
}
.usage-tag--danger {
  color: var(--el-color-danger);
  background: var(--el-color-danger-light-9);
}
.usage-tag--warning {
  color: var(--el-color-warning);
  background: var(--el-color-warning-light-9);
}
.usage-tag--primary {
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}
.note-text {
  color: var(--color-text-light);
  font-size: 13px;
}
.time-text {
  color: var(--color-text-light);
  font-size: 12px;
}
</style>
