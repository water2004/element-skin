<template>
  <UiDialog
    :model-value="modelValue"
    :title="step === 'settings' ? '发布设置' : createMode ? '新建公告' : '编辑公告'"
    variant="wide-form"
    class="notice-editor-dialog"
    align-center
    :dirty="dirty"
    :busy="saving"
    @update:model-value="emit('update:modelValue', $event)"
    @closed="emit('closed')"
  >
    <NoticeContentForm
      v-if="step === 'content'"
      :form="form"
      :preview-html="previewHtml"
      :saving="saving"
      @update:form="emit('update:form', $event)"
    />
    <NoticeSettingsForm
      v-else
      :form="form"
      :saving="saving"
      @update:form="emit('update:form', $event)"
    />
    <template #footer="{ requestClose }">
      <ActionBar align="end" mobile-align="end" class="px-6 pb-4">
        <el-button v-if="step === 'settings'" :disabled="saving" @click="emit('back')">
          返回编辑
        </el-button>
        <el-button :disabled="saving" @click="requestClose">取消</el-button>
        <el-button
          v-if="step === 'content'"
          type="primary"
          :disabled="saving"
          @click="emit('continue')"
          >下一步：发布设置</el-button
        >
        <el-button v-else type="primary" :loading="saving" @click="emit('save')">
          {{ createMode ? '创建公告' : '保存' }}
        </el-button>
      </ActionBar>
    </template>
  </UiDialog>
</template>

<script setup lang="ts">
import ActionBar from '@/components/common/ActionBar.vue'
import UiDialog from '@/components/ui/UiDialog.vue'
import type { NoticeDraft } from '@/api/admin/notices'
import NoticeContentForm from './NoticeContentForm.vue'
import NoticeSettingsForm from './NoticeSettingsForm.vue'

defineProps<{
  modelValue: boolean
  step: 'content' | 'settings'
  createMode: boolean
  form: NoticeDraft
  previewHtml: string
  dirty: boolean
  saving: boolean
}>()
const emit = defineEmits<{
  'update:modelValue': [value: boolean]
  'update:form': [value: NoticeDraft]
  continue: []
  back: []
  save: []
  closed: []
}>()
</script>

<style>
/* 两步共用同一个定位、滚动和遮罩容器；短视口只滚动表单正文。 */
.notice-editor-dialog {
  display: flex;
  flex-direction: column;
  max-height: calc(100dvh - 2 * var(--space-content-padding));
}

.notice-editor-dialog .el-dialog__header,
.notice-editor-dialog .el-dialog__footer {
  flex-shrink: 0;
}

.notice-editor-dialog .el-dialog__body {
  min-height: 0;
  overflow-y: auto;
}
</style>
