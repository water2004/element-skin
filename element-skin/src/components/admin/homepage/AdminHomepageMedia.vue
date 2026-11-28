<template>
  <PageContainer variant="wide" class="animate-fade-in">
    <PageHeader
      title="首页图片"
      subtitle="管理静态图与 Panorama 的播放顺序、时长和镜头轨迹"
      actions-full
    >
      <template #icon><PictureFilled /></template>
      <template #actions>
        <el-upload
          v-if="actor.can('homepage_media.create.any')"
          action="#"
          :http-request="uploadImage"
          :show-file-list="false"
          accept=".png,.jpg,.jpeg,.webp"
          :disabled="busy"
        >
          <el-button :icon="Upload" size="large" :disabled="busy">上传图片</el-button>
        </el-upload>
        <el-upload
          v-if="actor.can('homepage_media.create.any')"
          action="#"
          :http-request="uploadPanorama"
          :show-file-list="false"
          accept=".zip"
          :disabled="busy"
        >
          <el-button :icon="Box" size="large" :disabled="busy">上传 Panorama</el-button>
        </el-upload>
        <ActionBar v-if="canEdit" align="start" label="配置更改">
          <el-button size="large" :disabled="busy || !hasChanges" @click="discardChanges">
            放弃更改
          </el-button>
          <el-button
            type="primary"
            :icon="Check"
            size="large"
            :loading="saving"
            :disabled="busy || !hasChanges"
            @click="saveChanges"
          >
            保存配置
          </el-button>
          <span role="status" class="inline-grid">
            <DirtyTag
              :visible="true"
              :spaced="false"
              disable-transitions
              aria-hidden="true"
              class="invisible col-start-1 row-start-1"
            />
            <DirtyTag :visible="hasChanges" :spaced="false" class="col-start-1 row-start-1" />
          </span>
        </ActionBar>
      </template>
    </PageHeader>

    <p class="mt-0 mb-5 text-sm text-[var(--color-text-light)]">
      编辑、启用和排序需保存配置后生效；上传与删除立即生效。有未保存更改时，请先保存或放弃，再上传或删除。
    </p>
    <p v-if="saveIncomplete" role="status" class="mb-5 text-sm text-[var(--el-color-warning)]">
      保存未完成，已成功的部分不会回滚。可重试剩余更改；“放弃更改”只丢弃未保存部分。
    </p>

    <p v-if="readFailed" role="alert">
      首页媒体读取失败。<el-button link @click="fetchItems()">重试加载</el-button>
    </p>
    <TransitionGroup name="media-grid" tag="div" class="media-list" v-loading="loading">
      <HomepageMediaCard
        v-for="item in items"
        :key="item.id"
        :item="item"
        :preview-url="previewUrl(item)"
        :dirty="isItemDirty(item.id)"
        :can-edit="canEdit"
        :can-remove="actor.can('homepage_media.delete.any')"
        :disabled="busy"
        :dragging="draggingId === item.id"
        :drag-over="dragOverId === item.id && draggingId !== item.id"
        @open="openDetails(item)"
        @toggle-enabled="toggleEnabled(item)"
        @remove="remove(item)"
        @pressstart="startLongPress(item.id, $event)"
        @dragstart="startDrag(item.id, $event)"
        @dragenter="setDragOver(item.id)"
        @dragover="moveDraggedTo(item.id, $event)"
        @drop="endDrag"
        @dragend="endDrag"
      />

      <div
        v-if="items.length === 0 && !loading && !readFailed && actor.can('homepage_media.read.any')"
        class="py-10"
      >
        <el-empty description="暂无首页媒体" />
      </div>
    </TransitionGroup>

    <HomepageMediaDialog
      v-model:visible="detailVisible"
      :item="selectedItem"
      :busy="busy"
      :preview-url="selectedItem ? previewUrl(selectedItem) : ''"
      @update:item="updateSelectedItem"
    />
  </PageContainer>
</template>

<script setup lang="ts">
import PageContainer from '@/components/common/PageContainer.vue'
import ActionBar from '@/components/common/ActionBar.vue'
import { computed, onMounted, ref, watch, onBeforeUnmount } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { UploadRequestOptions } from 'element-plus'
import { Box, Check, PictureFilled, Upload } from '@element-plus/icons-vue'
import type { HomepageMedia } from '@/api/types'
import {
  deleteHomepageMedia,
  listHomepageMedia,
  uploadHomepageImage,
  uploadHomepagePanorama,
} from '@/api/admin/homepage-media'
import HomepageMediaCard from '@/components/admin/homepage/HomepageMediaCard.vue'
import HomepageMediaDialog from '@/components/admin/homepage/HomepageMediaDialog.vue'
import {
  cloneHomepageMediaItems,
  homepageMediaPreviewUrl,
  homepageMediaSnapshot,
  isHomepageMediaDirty,
  normalizeHomepageMedia,
} from '@/components/admin/homepage/homepageMediaState'
import { saveHomepageMediaChanges } from '@/components/admin/homepage/homepageMediaSave'
import { useHomepageMediaDrag } from '@/components/admin/homepage/useHomepageMediaDrag'
import PageHeader from '@/components/common/PageHeader.vue'
import DirtyTag from '@/components/common/DirtyTag.vue'
import { useUnsavedChangesGuard } from '@/composables/useUnsavedChangesGuard'
import { getErrorMessage } from '@/utils/error'

import { useActorScope } from '@/composables/useActorScope'

const actor = useActorScope()
const canEdit = computed(() => actor.can('homepage_media.update.any'))
const readFailed = ref(false)
let confirming = false
const items = ref<HomepageMedia[]>([])
const savedItems = ref<HomepageMedia[]>([])
const loading = ref(false)
const saving = ref(false)
const resourceBusy = ref(false)
const saveIncomplete = ref(false)
const writeBusy = computed(() => saving.value || resourceBusy.value)
const busy = computed(() => loading.value || writeBusy.value || readFailed.value)
const detailVisible = ref(false)
const selectedId = ref<string | null>(null)
const {
  draggingId,
  dragOverId,
  consumeSuppressedClick,
  endDrag,
  moveDraggedTo,
  setDragOver,
  startDrag,
  startLongPress,
} = useHomepageMediaDrag(items)

const selectedItem = computed(() => items.value.find((item) => item.id === selectedId.value))
const hasChanges = computed(
  () => homepageMediaSnapshot(items.value) !== homepageMediaSnapshot(savedItems.value),
)
const savedById = computed(() => new Map(savedItems.value.map((item) => [item.id, item])))
useUnsavedChangesGuard({ context: actor.key, dirty: hasChanges, busy: writeBusy })

function discardChanges() {
  if (busy.value) return
  endDrag()
  items.value = cloneHomepageMediaItems(savedItems.value)
  saveIncomplete.value = false
}

function toggleEnabled(item: HomepageMedia) {
  if (canEdit.value && !busy.value) item.enabled = !item.enabled
}

function previewUrl(item: HomepageMedia) {
  return homepageMediaPreviewUrl(item, import.meta.env.BASE_URL)
}

async function fetchItems(afterWrite = false) {
  if (!actor.can('homepage_media.read.any') || loading.value) return
  const current = actor.capture()
  loading.value = true
  try {
    const res = await listHomepageMedia()
    if (!current()) return
    readFailed.value = false
    const normalized = res.data.items.map(normalizeHomepageMedia)
    items.value = cloneHomepageMediaItems(normalized)
    savedItems.value = cloneHomepageMediaItems(normalized)
  } catch {
    if (!current()) return
    readFailed.value = true
    if (afterWrite) ElMessage.warning('操作已成功，首页媒体刷新失败')
    else ElMessage.error('获取首页媒体失败')
  } finally {
    if (current()) loading.value = false
  }
}

function isItemDirty(id: string) {
  const current = items.value.find((item) => item.id === id)
  const saved = savedById.value.get(id)
  return isHomepageMediaDirty(current, saved)
}

function openDetails(item: HomepageMedia) {
  if (!canEdit.value || busy.value || consumeSuppressedClick()) return
  selectedId.value = item.id
  detailVisible.value = true
}

function updateSelectedItem(updated: HomepageMedia) {
  if (!canEdit.value || busy.value) return
  const item = items.value.find((candidate) => candidate.id === updated.id)
  if (item) Object.assign(item, normalizeHomepageMedia(updated))
}

function uploadImage(options: UploadRequestOptions) {
  return upload(options, uploadHomepageImage, '图片已上传')
}

function uploadPanorama(options: UploadRequestOptions) {
  return upload(options, uploadHomepagePanorama, 'Panorama 已上传')
}

async function upload(
  { file }: UploadRequestOptions,
  send: typeof uploadHomepageImage,
  success: string,
) {
  if (!actor.can('homepage_media.create.any') || !canRunResourceAction()) return
  const current = actor.capture()
  resourceBusy.value = true
  const formData = new FormData()
  formData.append('file', file)
  try {
    await send(formData)
    if (!current()) return
    ElMessage.success(success)
    await fetchItems(true)
  } catch (error) {
    if (current()) ElMessage.error(getErrorMessage(error, '上传失败'))
  } finally {
    if (current()) resourceBusy.value = false
  }
}

function canRunResourceAction() {
  if (busy.value) return false
  if (!hasChanges.value) return true
  ElMessage.warning('请先保存或放弃当前配置，再上传或删除媒体')
  return false
}

async function saveChanges() {
  if (!canEdit.value || busy.value || !hasChanges.value) return
  const current = actor.capture()
  endDrag()
  saving.value = true
  try {
    const saved = await saveHomepageMediaChanges(items.value, savedItems.value, {
      current,
      onProgress: (acknowledged) => {
        savedItems.value = acknowledged
      },
    })
    if (!current()) return
    savedItems.value = saved
    saveIncomplete.value = false
    ElMessage.success('配置已保存')
  } catch (e: unknown) {
    if (!current()) return
    saveIncomplete.value = true
    ElMessage.error('保存未完成：' + getErrorMessage(e, '请重试'))
  } finally {
    if (current()) saving.value = false
  }
}

async function remove(item: HomepageMedia) {
  if (!actor.can('homepage_media.delete.any') || !canRunResourceAction()) return
  const current = actor.capture()
  resourceBusy.value = true
  try {
    try {
      confirming = true
      await ElMessageBox.confirm(
        `确定删除首页媒体“${item.title}”吗？此操作立即生效，无法通过放弃配置恢复。`,
        '删除媒体',
        {
          type: 'warning',
          confirmButtonText: '删除媒体',
          cancelButtonText: '取消',
          closeOnClickModal: false,
        },
      )
    } catch {
      return
    }
    if (!current() || !items.value.some((row) => row.id === item.id)) return
    confirming = false
    await deleteHomepageMedia(item.id)
    if (!current()) return
    ElMessage.success('已删除')
    await fetchItems(true)
  } catch (error: unknown) {
    if (current()) ElMessage.error(getErrorMessage(error, '删除媒体失败'))
  } finally {
    if (current()) {
      confirming = false
      resourceBusy.value = false
    }
  }
}

function clearPage() {
  if (confirming) ElMessageBox.close()
  confirming = false
  endDrag()
  detailVisible.value = false
  selectedId.value = null
  items.value = []
  savedItems.value = []
  readFailed.value =
    loading.value =
    saving.value =
    resourceBusy.value =
    saveIncomplete.value =
      false
}
watch(
  actor.key,
  () => {
    clearPage()
    void fetchItems()
  },
  { flush: 'sync' },
)
onBeforeUnmount(clearPage)
onMounted(() => fetchItems())
</script>

<style scoped>
.media-list {
  display: grid;
  grid-template-columns: repeat(auto-fill, 240px);
  gap: var(--space-panel-padding);
  justify-content: center;
}
.media-grid-move,
:deep(.media-grid-move) {
  transition: transform var(--motion-duration-base) var(--motion-easing-standard);
}
.empty-placeholder {
  padding: 40px 0;
}

@media (max-width: 768px) {
  .media-list {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
