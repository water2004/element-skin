<template>
  <PageContainer variant="wide" class="flex flex-col animate-fade-in">
    <PageHeader
      title="通知中心"
      subtitle="查看与你相关的站内消息和公告"
      actions-label="通知筛选与操作"
    >
      <template #actions>
        <UiSegmented v-model="readScope" aria-label="通知范围">
          <el-radio-button value="all">全部</el-radio-button>
          <el-radio-button value="unread">未读</el-radio-button>
        </UiSegmented>
        <el-tag size="large" type="info">全部通知</el-tag>
        <UiButton loading-mode="icon" :icon="Refresh" :loading="loading" @click="refreshFirstPage">
          更新通知
        </UiButton>
      </template>
    </PageHeader>

    <div
      class="grid min-w-0 grid-cols-1 gap-5 lg:grid-cols-[minmax(0,360px)_minmax(0,1fr)] xl:grid-cols-[minmax(0,420px)_minmax(0,1fr)]"
    >
      <UiCard shadow="never" padding="none" class="overflow-hidden">
        <div
          ref="listScrollRef"
          class="flex max-h-[calc(100vh-190px)] min-h-[560px] flex-col overflow-auto lg:max-h-[calc(100vh-210px)]"
          v-loading="loading && !listRead.confirmed.value"
          element-loading-background="transparent"
        >
          <div
            v-for="notice in notices"
            :key="notice.id"
            class="notification-item w-full cursor-pointer border-b border-[var(--color-border)] px-4 py-3 text-left transition-colors last:border-b-0"
            :class="
              selectedId === notice.id
                ? 'bg-[var(--color-selection-background)]'
                : 'bg-transparent hover:bg-[var(--color-background-soft)]'
            "
            @click="selectNoticeFromRow($event, notice.id)"
          >
            <div class="flex items-start gap-3">
              <span
                class="mt-2 h-2 w-2 shrink-0 rounded-full"
                role="img"
                :aria-label="notice.read ? '已读' : '未读'"
                :class="notice.read ? 'bg-[var(--color-border)]' : 'bg-[var(--el-color-primary)]'"
              />
              <div class="min-w-0 flex-1">
                <div class="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    class="min-w-0 truncate text-left font-semibold text-[var(--color-heading)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-primary)]"
                    :aria-current="selectedId === notice.id ? 'true' : undefined"
                    @click.stop="selectNotice(notice.id)"
                  >
                    {{ notice.title }}
                  </button>
                  <span class="shrink-0 text-xs text-[var(--color-text-light)]">
                    {{ formatShortDate(notice.created_at) }}
                  </span>
                </div>
                <div
                  class="mt-1 text-sm leading-6 text-[var(--color-text-light)] line-clamp-2 [&_img]:max-w-full [&_img]:h-auto [&_table]:block [&_table]:max-w-full [&_table]:overflow-x-auto [&_a]:text-[var(--el-color-primary)] [&_p]:m-0"
                  v-html="noticePreview(notice)"
                />
                <div class="mt-2 flex items-center justify-between gap-3">
                  <div class="flex min-w-0 flex-wrap items-center gap-2">
                    <el-tag v-if="notice.pinned" size="small" type="warning">置顶</el-tag>
                    <el-tag size="small" type="info">{{ noticeTypeLabel(notice.type) }}</el-tag>
                    <el-tag size="small" :type="levelTagType(notice.level)">
                      {{ levelLabel(notice.level) }}
                    </el-tag>
                  </div>
                  <UiButton
                    v-if="notice.dismissible && canDismissNotice"
                    size="small"
                    variant="tertiary"
                    @click.stop="dismiss(notice.id)"
                  >
                    忽略
                  </UiButton>
                </div>
              </div>
            </div>
          </div>

          <p v-if="!actor.can('notice.read.owned')" role="status">当前权限不能读取通知</p>
          <p v-if="listRead.failed.value" role="alert">通知列表读取失败，请点击更新通知重试。</p>
          <el-empty
            v-if="!notices.length && listRead.confirmed.value"
            class="my-auto"
            description="暂无通知"
          />

          <div
            v-if="notices.length > 0"
            ref="loadMoreRef"
            class="flex min-h-12 items-center justify-center text-xs text-[var(--color-text-light)]"
          >
            <span v-if="loadingMore">加载中...</span>
            <span v-else-if="hasNext">继续向下滚动加载更多</span>
            <span v-else>没有更多通知了</span>
          </div>
        </div>
      </UiCard>

      <UiCard
        shadow="never"
        padding="spacious"
        class="min-h-[560px]"
        v-loading="detailLoading && !selectedNotice"
        element-loading-background="transparent"
      >
        <article v-if="selectedNotice" class="min-w-0 break-words">
          <div class="mb-4 flex flex-wrap items-center gap-2">
            <el-tag v-if="selectedNotice.pinned" size="small" type="warning">置顶</el-tag>
            <el-tag size="small" type="info">{{ noticeTypeLabel(selectedNotice.type) }}</el-tag>
            <el-tag size="small" :type="levelTagType(selectedNotice.level)">
              {{ levelLabel(selectedNotice.level) }}
            </el-tag>
            <span class="text-xs text-[var(--color-text-light)]">
              {{ selectedNotice.read ? '已读' : '未读' }}
            </span>
            <span class="text-xs text-[var(--color-text-light)]">
              {{ formatLongDate(selectedNotice.created_at) }}
            </span>
          </div>

          <h2 class="m-0 break-words text-3xl font-semibold text-[var(--color-heading)]">
            {{ selectedNotice.title }}
          </h2>
          <p
            v-if="selectedNotice.summary"
            class="mt-4 mb-0 text-[var(--color-text-light)] leading-7"
          >
            {{ selectedNotice.summary }}
          </p>

          <div
            v-if="selectedNotice.display_mode === 'detail'"
            class="mt-6 border-t border-[var(--color-border)] pt-6"
          >
            <div
              class="text-[var(--color-text)] leading-8 [&_p]:my-4 [&_h1]:text-2xl [&_h1]:font-semibold [&_h2]:text-xl [&_h2]:font-semibold [&_h3]:text-lg [&_h3]:font-semibold [&_ul]:pl-6 [&_ol]:pl-6 [&_li]:my-1 [&_blockquote]:border-l-4 [&_blockquote]:border-[var(--el-color-primary)] [&_blockquote]:pl-4 [&_blockquote]:text-[var(--color-text-light)] [&_code]:rounded [&_code]:bg-[var(--color-background-soft)] [&_code]:px-1.5 [&_code]:py-0.5 [&_pre]:max-w-full [&_pre]:overflow-auto [&_pre]:rounded-xl [&_pre]:bg-[var(--color-background-soft)] [&_pre]:p-4 [&_img]:max-w-full [&_img]:h-auto [&_table]:block [&_table]:max-w-full [&_table]:overflow-x-auto [&_a]:text-[var(--el-color-primary)]"
              v-html="renderedSelectedContent"
            />
          </div>

          <div v-if="selectedNotice.link_url && selectedNotice.link_text" class="mt-8">
            <UiButton
              variant="primary"
              class="h-auto! min-h-8 max-w-full whitespace-normal! [&_.ui-button-content]:max-w-full [&_.ui-button-content]:break-all"
              tag="a"
              :href="selectedNotice.link_url"
              target="_blank"
              rel="noreferrer"
            >
              {{ selectedNotice.link_text }}
            </UiButton>
          </div>
        </article>

        <div v-else class="flex min-h-[520px] items-center justify-center">
          <span v-if="detailFailed" role="alert">通知详情读取失败</span>
          <el-empty v-else-if="!detailRouteId" description="选择一条通知查看详情" />
        </div>
      </UiCard>
    </div>
  </PageContainer>
</template>

<script setup lang="ts">
import { useActorScope } from '@/composables/useActorScope'
import { useReadState } from '@/composables/useReadState'
import PageContainer from '@/components/common/PageContainer.vue'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { Refresh } from '@element-plus/icons-vue'
import UiCard from '@/components/ui/UiCard.vue'
import UiSegmented from '@/components/ui/UiSegmented.vue'
import UiButton from '@/components/ui/UiButton.vue'
import PageHeader from '@/components/common/PageHeader.vue'
import { dismissNotice, getNotice, getNotices } from '@/api/notices'
import type { NoticeLevel, NoticeView } from '@/api/types'
import { useNotificationIndicator } from '@/composables/useNotificationIndicator'
import { useSessionStore } from '@/stores/session'
import { storeToRefs } from 'pinia'
import { renderMarkdown } from '@/utils/markdown'

const route = useRoute()
const router = useRouter()
const { user, generation: sessionGeneration } = storeToRefs(useSessionStore())
const canDismissNotice = computed(() =>
  (user.value?.permissions ?? []).includes('notice.dismiss.owned'),
)
const notices = ref<NoticeView[]>([])
const selectedNotice = ref<NoticeView | null>(null)
const detailRouteId = computed(() => (typeof route.params.id === 'string' ? route.params.id : ''))
const selectedId = computed(() => detailRouteId.value)
const actor = useActorScope()
const listRead = useReadState()
const loading = listRead.loading
let listRevision = 0
const dismissing = new Map<string, () => boolean>()
const detailLoading = ref(false)
const detailFailed = ref(false)
const loadingMore = ref(false)
const hasNext = ref(false)
const nextCursor = ref<string | null>(null)
const listScrollRef = ref<HTMLElement | null>(null)
const loadMoreRef = ref<HTMLElement | null>(null)
const readScope = ref<'all' | 'unread'>('all')
const limit = 20
const { refreshUnreadNotifications } = useNotificationIndicator()
let loadObserver: IntersectionObserver | null = null
let detailRequest = 0
let disposed = false
const noticeTypeLabels: Record<string, string> = {
  announcement: '公告',
  system: '系统',
}

const renderedSelectedContent = computed(() =>
  renderMarkdown(
    selectedNotice.value?.display_mode === 'detail' ? selectedNotice.value.content_markdown : '',
  ),
)

function levelLabel(level: NoticeLevel) {
  return (
    {
      info: '普通',
      success: '成功',
      warning: '重要',
      danger: '紧急',
    } satisfies Record<NoticeLevel, string>
  )[level]
}

function levelTagType(level: NoticeLevel) {
  return level === 'danger'
    ? 'danger'
    : level === 'warning'
      ? 'warning'
      : level === 'success'
        ? 'success'
        : 'info'
}

function noticeTypeLabel(type: string) {
  return noticeTypeLabels[type] || type
}

function noticePreview(notice: NoticeView) {
  return renderMarkdown(notice.summary || '')
}

function formatShortDate(ts: number) {
  return new Date(ts).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function formatLongDate(ts: number) {
  return new Date(ts).toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function clearDetail() {
  detailRequest++
  detailFailed.value = false
  selectedNotice.value = null
  detailLoading.value = false
}

async function loadDetail(id: string) {
  if (!id) {
    clearDetail()
    return
  }
  const request = ++detailRequest
  const isCurrent = () => !disposed && request === detailRequest && detailRouteId.value === id
  detailLoading.value = true
  try {
    const res = await getNotice(id)
    if (!isCurrent()) return
    detailFailed.value = false
    selectedNotice.value = res.data
    notices.value = notices.value.map((item) =>
      item.id === id ? { ...item, read: true, read_at: res.data.read_at } : item,
    )
    void refreshUnreadNotifications()
  } catch {
    if (!isCurrent()) return
    detailFailed.value = true
    ElMessage.error('加载通知详情失败')
  } finally {
    if (isCurrent()) detailLoading.value = false
  }
}

function selectNotice(id: string) {
  router.push(`/notifications/${id}`)
}

function selectNoticeFromRow(event: MouseEvent, id: string) {
  if (event.target instanceof Element && event.target.closest('a')) return
  selectNotice(id)
}

async function loadNotices() {
  if (loading.value || !actor.can('notice.read.owned')) return
  listRevision++
  loadingMore.value = false
  await listRead.load(
    () => getNotices({ cursor: null, limit, include_read: readScope.value === 'all' }),
    (res) => {
      notices.value = res.data.items.map((item) =>
        item.id === selectedNotice.value?.id
          ? { ...item, read: selectedNotice.value.read, read_at: selectedNotice.value.read_at }
          : item,
      )
      hasNext.value = res.data.has_next
      nextCursor.value = res.data.next_cursor
    },
    () => ElMessage.error('加载通知失败'),
  )
  await nextTick()
  ensureLoadObserver()
}

async function loadMoreNotices() {
  if (!hasNext.value || !nextCursor.value || loadingMore.value || loading.value) return
  const owner = listRevision
  const current = () => !disposed && owner === listRevision
  loadingMore.value = true
  try {
    const res = await getNotices({
      cursor: nextCursor.value,
      limit,
      include_read: readScope.value === 'all',
    })
    if (!current()) return
    const existing = new Set(notices.value.map((notice) => notice.id))
    notices.value = notices.value.concat(
      res.data.items.filter((notice) => !existing.has(notice.id)),
    )
    hasNext.value = res.data.has_next
    nextCursor.value = res.data.next_cursor
  } catch {
    if (current()) ElMessage.error('加载更多通知失败')
  } finally {
    if (current()) loadingMore.value = false
  }
}

function ensureLoadObserver() {
  if (disposed) return
  if (loadObserver) loadObserver.disconnect()
  if (!loadMoreRef.value || !listScrollRef.value) return
  loadObserver = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        void loadMoreNotices()
      }
    },
    {
      root: listScrollRef.value,
      rootMargin: '120px',
    },
  )
  loadObserver.observe(loadMoreRef.value)
}

async function refreshFirstPage() {
  if (!actor.can('notice.read.owned')) return
  await Promise.all([loadNotices(), loadDetail(detailRouteId.value)])
}

async function dismiss(id: string) {
  if (!canDismissNotice.value || dismissing.has(id)) return
  const current = actor.capture()
  dismissing.set(id, current)
  try {
    await dismissNotice(id)
    if (!current()) return
    listRead.invalidate()
    listRevision++
    loadingMore.value = false
    notices.value = notices.value.filter((item) => item.id !== id)
    if (detailRouteId.value === id) {
      clearDetail()
      const next = notices.value[0]
      void router.replace(next ? `/notifications/${next.id}` : '/notifications')
    }
    void refreshUnreadNotifications()
    ElMessage.success('已忽略')
  } catch {
    if (current()) ElMessage.error('忽略通知失败')
  } finally {
    if (dismissing.get(id) === current) dismissing.delete(id)
  }
}

watch(
  detailRouteId,
  (id) => {
    clearDetail()
    if (id && actor.can('notice.read.owned')) void loadDetail(id)
  },
  { flush: 'sync' },
)

function resetList() {
  listRevision++
  listRead.reset()
  loadingMore.value = false
  nextCursor.value = null
  hasNext.value = false
  notices.value = []
}
watch(
  readScope,
  () => {
    resetList()
    void loadNotices()
  },
  { flush: 'sync' },
)
watch(
  [sessionGeneration, () => user.value?.id, () => actor.can('notice.read.owned')],
  () => {
    resetList()
    clearDetail()
    dismissing.clear()
    if (actor.can('notice.read.owned')) void refreshFirstPage()
  },
  { flush: 'sync' },
)
onMounted(refreshFirstPage)

onBeforeUnmount(() => {
  disposed = true
  clearDetail()
  if (loadObserver) {
    loadObserver.disconnect()
    loadObserver = null
  }
})
</script>
