<template>
  <UiButton
    variant="tertiary"
    :tone="tone"
    class="h-auto! max-w-full text-left"
    :aria-label="`复制完整${label}`"
    @click.stop="copy"
  >
    <span class="flex min-w-0 flex-col items-start gap-1">
      <code class="whitespace-normal break-all font-mono select-text">{{ value }}</code>
      <span v-if="hint" class="text-xs text-[var(--color-text-light)]">{{ hint }}</span>
    </span>
  </UiButton>
</template>

<script setup lang="ts">
import { onScopeDispose } from 'vue'
import { ElMessage } from 'element-plus'
import UiButton from '@/components/ui/UiButton.vue'

const props = withDefaults(
  defineProps<{
    label: string
    value: string
    tone?: 'neutral' | 'success'
    hint?: string
  }>(),
  { tone: 'neutral', hint: '' },
)

let disposed = false
onScopeDispose(() => {
  disposed = true
})

async function copy() {
  const value = props.value
  if (!value) return
  try {
    await navigator.clipboard.writeText(value)
    if (!disposed && props.value === value) ElMessage.success('已复制')
  } catch {
    if (!disposed && props.value === value) ElMessage.error('复制失败，请选择完整值手动复制')
  }
}
</script>
