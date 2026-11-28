<template>
  <div
    class="pointer-events-none absolute inset-x-0 top-0 z-10 flex h-[var(--el-collapse-header-height)] items-center gap-2 pr-9"
  >
    <span
      class="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-md bg-[var(--el-color-primary)] px-1 text-[11px] font-bold text-[color:var(--color-on-accent)]"
      >{{ index + 1 }}</span
    >
    <el-input
      v-if="editing && canEdit"
      ref="input"
      v-model="note"
      size="small"
      aria-label="服务备注"
      placeholder="未命名端点"
      class="pointer-events-auto min-w-0 max-w-64"
      @blur="editing = false"
      @keydown.enter="finish"
    />
    <button
      v-else-if="canEdit"
      type="button"
      ref="trigger"
      class="pointer-events-auto min-w-0 cursor-text truncate text-left"
      :aria-label="'编辑服务备注：' + displayNote"
      @click="start"
    >
      {{ displayNote }}
    </button>
    <span v-else class="min-w-0 truncate">{{ displayNote }}</span>
    <span class="pointer-events-auto flex shrink-0 items-center gap-2"><slot /></span>
    <div class="pointer-events-auto ml-auto flex shrink-0 items-center">
      <el-button
        :icon="ArrowUp"
        size="small"
        circle
        aria-label="上移"
        title="上移"
        :disabled="!canEdit || index === 0"
        @click="$emit('moveUp')"
      />
      <el-button
        :icon="ArrowDown"
        size="small"
        circle
        aria-label="下移"
        title="下移"
        :disabled="!canEdit || index === count - 1"
        @click="$emit('moveDown')"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { ArrowUp, ArrowDown } from '@element-plus/icons-vue'
import type { InputInstance } from 'element-plus'

defineProps<{ index: number; count: number; canEdit: boolean }>()
defineEmits<{ moveUp: []; moveDown: [] }>()
const note = defineModel<string>('note', { required: true })
const displayNote = computed(() => note.value.trim() || '未命名端点')
const editing = ref(false)
const input = ref<InputInstance>()
const trigger = ref<HTMLButtonElement>()

async function start() {
  editing.value = true
  await nextTick()
  input.value?.focus()
}

async function finish(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) return
  editing.value = false
  await nextTick()
  trigger.value?.focus()
}
</script>
