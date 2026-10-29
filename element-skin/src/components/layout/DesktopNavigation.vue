<template>
  <el-menu
    ref="menuRef"
    mode="horizontal"
    menu-trigger="click"
    :default-active="activeRoute"
    router
    :ellipsis="false"
    close-on-click-outside
    @open="openedGroups.add($event)"
    @close="openedGroups.delete($event)"
    @select="closeGroups()"
  >
    <template v-for="(item, index) in links" :key="item.path || item.index">
      <el-sub-menu
        v-if="item.type === 'group'"
        :index="item.index!"
        tabindex="0"
        :data-nav-group="item.index"
        :class="['nav-menu-entry', 'nav-priority-' + (index + 1)]"
        @keydown="handleGroupKeydown($event, item.index!)"
      >
        <template #title>
          <span>{{ item.title }}</span>
        </template>
        <el-menu-item
          v-for="child in item.children"
          :key="child.path"
          :index="child.path!"
          :data-nav-child-of="item.index"
          @keydown="handleItemKeydown($event, item.index!)"
        >
          <el-icon v-if="child.icon"><component :is="child.icon" /></el-icon>
          <span>{{ child.title }}</span>
          <span v-if="showNotificationBadge(child)" class="notification-nav-dot" />
        </el-menu-item>
      </el-sub-menu>
      <el-menu-item
        v-else
        :index="item.path!"
        :class="['nav-menu-entry', 'nav-priority-' + (index + 1)]"
      >
        <el-icon v-if="item.icon"><component :is="item.icon" /></el-icon>
        <span>{{ item.title }}</span>
        <span v-if="showNotificationBadge(item)" class="notification-nav-dot" />
      </el-menu-item>
    </template>
  </el-menu>
</template>

<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import type { MenuInstance } from 'element-plus'
import type { NavLink } from './appNavigation'

const props = defineProps<{
  links: readonly NavLink[]
  activeRoute: string
  visible: boolean
  showNotificationBadge: (item: NavLink) => boolean
}>()

const route = useRoute()
const menuRef = ref<MenuInstance>()
const openedGroups = new Set<string>()

function closeGroups(restoreFocusTo?: string) {
  for (const index of openedGroups) menuRef.value?.close(index)
  openedGroups.clear()
  if (restoreFocusTo) {
    const groups = menuRef.value?.$el.querySelectorAll('[data-nav-group]') as
      | NodeListOf<HTMLElement>
      | undefined
    Array.from(groups || [])
      .find((group) => group.dataset.navGroup === restoreFocusTo)
      ?.focus()
  }
}

function handleGroupKeydown(event: KeyboardEvent, index: string) {
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopImmediatePropagation()
    closeGroups(index)
  } else if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    event.stopImmediatePropagation()
    if (openedGroups.has(index)) {
      menuRef.value?.close(index)
      openedGroups.delete(index)
    } else menuRef.value?.open(index)
  } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    event.stopImmediatePropagation()
    menuRef.value?.open(index)
    void nextTick(() => {
      const items = groupItems(index)
      items[event.key === 'ArrowDown' ? 0 : items.length - 1]?.focus()
    })
  }
}

function groupItems(index: string) {
  return Array.from(document.querySelectorAll<HTMLElement>('[data-nav-child-of]')).filter(
    (item) => item.dataset.navChildOf === index && !item.classList.contains('is-disabled'),
  )
}

function handleItemKeydown(event: KeyboardEvent, index: string) {
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopImmediatePropagation()
    closeGroups(index)
  } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    event.stopImmediatePropagation()
    const items = groupItems(index)
    const current = items.indexOf(event.currentTarget as HTMLElement)
    const offset = event.key === 'ArrowDown' ? 1 : -1
    items[(current + offset + items.length) % items.length]?.focus()
  }
}

// 路由只决定高亮；展开状态由用户操作持有，成功进入另一地址后清理。
watch(
  () => route.fullPath,
  () => closeGroups(),
)
watch(
  () => props.links,
  () => closeGroups(),
)
watch(
  () => props.visible,
  (visible) => {
    if (!visible) closeGroups()
  },
)
</script>
