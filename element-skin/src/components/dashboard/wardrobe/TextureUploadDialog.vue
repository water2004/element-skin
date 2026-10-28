<template>
  <UiDialog
    v-model="open"
    destroy-on-close
    variant="viewer"
    class="texture-upload-panel"
    :dirty="hasChanges"
    :busy="uploading"
  >
    <template #default="{ requestClose }">
      <UiViewerLayout>
        <template #stage>
          <el-empty
            v-if="!previewUrl"
            description="选择文件后即可在此预览"
            class="preview-placeholder"
          />
          <div v-else-if="previewFailed" class="preview-fallback">
            <el-empty description="无法渲染此纹理，仍可尝试上传" />
          </div>
          <SkinViewer
            v-else-if="form.texture_type === 'skin'"
            :key="previewRevision"
            :skin-url="previewUrl"
            :model="form.model"
            :width="320"
            :height="430"
            @error="onPreviewError"
          />
          <CapeViewer
            v-else
            :key="previewRevision"
            :cape-url="previewUrl"
            :width="320"
            :height="430"
            @error="onPreviewError"
          />
        </template>

        <el-form :disabled="uploading" class="flex min-h-0 flex-1 flex-col" @submit.prevent>
          <section class="border-b border-[var(--color-border)] py-3.5">
            <div
              class="mb-2.5 text-xs font-bold uppercase tracking-[0.5px] text-[var(--color-text-light)]"
            >
              选择文件
            </div>
            <el-upload
              ref="uploadRef"
              :auto-upload="false"
              :disabled="uploading"
              :limit="1"
              accept=".png"
              :on-change="handleFileChange"
              :on-remove="handleFileRemove"
              :on-exceed="handleFileExceed"
              drag
              class="upload-wrapper"
              :class="{ 'upload-wrapper--selected': hasFile }"
            >
              <el-icon class="el-icon--upload"><UploadFilled /></el-icon>
              <div class="el-upload__text">将 PNG 文件拖到此处，或<em>点击上传</em></div>
              <template v-if="!hasFile" #tip>
                <div class="el-upload__tip">仅支持 PNG 格式的皮肤或披风文件，宽高最大 1024px</div>
              </template>
            </el-upload>
          </section>

          <div v-if="hasFile" class="el-upload__tip">请查看预览并选择正确的类型或模型</div>

          <section class="py-3.5">
            <div
              class="mb-2.5 text-xs font-bold uppercase tracking-[0.5px] text-[var(--color-text-light)]"
            >
              纹理名称
            </div>
            <el-input v-model="form.note" placeholder="请输入纹理名称" />
          </section>

          <section v-if="hasFile" class="py-3.5">
            <div
              class="mb-2.5 text-xs font-bold uppercase tracking-[0.5px] text-[var(--color-text-light)]"
            >
              纹理类型
            </div>
            <UiSegmented v-model="form.texture_type">
              <el-radio-button value="skin">皮肤 (Skin)</el-radio-button>
              <el-radio-button value="cape">披风 (Cape)</el-radio-button>
            </UiSegmented>
          </section>

          <section class="py-3.5" v-if="hasFile && form.texture_type === 'skin'">
            <div
              class="mb-2.5 text-xs font-bold uppercase tracking-[0.5px] text-[var(--color-text-light)]"
            >
              皮肤模型
            </div>
            <TextureModelSelect
              :model="form.model"
              :busy="uploading"
              :disabled="uploading"
              @change="form.model = $event"
            />
          </section>

          <section v-if="hasFile" class="py-3.5">
            <div
              class="mb-2.5 text-xs font-bold uppercase tracking-[0.5px] text-[var(--color-text-light)]"
            >
              公开状态
            </div>
            <div class="flex items-center gap-3">
              <el-switch v-model="form.is_public" />
              <span class="text-[13px] text-[var(--el-text-color-secondary)]">
                公开后其他用户可以在皮肤库中看到并使用
              </span>
            </div>
          </section>

          <section class="mt-auto flex gap-2 pt-3.5">
            <UiButton class="flex-1 rounded-lg" :disabled="uploading" @click="requestClose"
              >取消</UiButton
            >
            <UiButton
              v-if="hasFile"
              hover-effect
              variant="primary"
              :icon="Upload"
              class="flex-1 rounded-lg"
              :loading="uploading"
              @click="submit"
            >
              确认上传
            </UiButton>
          </section>
        </el-form>
      </UiViewerLayout>
    </template>
  </UiDialog>
</template>

<script setup lang="ts">
import UiButton from '@/components/ui/UiButton.vue'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Upload, UploadFilled } from '@element-plus/icons-vue'
import type { UploadFile, UploadInstance } from 'element-plus'

import CapeViewer from '@/components/CapeViewer.vue'
import SkinViewer from '@/components/SkinViewer.vue'
import UiDialog from '@/components/ui/UiDialog.vue'
import UiSegmented from '@/components/ui/UiSegmented.vue'
import UiViewerLayout from '@/components/ui/UiViewerLayout.vue'
import TextureModelSelect from '@/components/textures/TextureModelSelect.vue'
import {
  isTextureUploadDirty,
  type TextureUploadForm,
} from '@/components/dashboard/wardrobe/uploadForm'

const open = defineModel<boolean>({ required: true })
const form = defineModel<TextureUploadForm>('form', { required: true })

const props = defineProps<{
  previewUrl: string | null
  uploading: boolean
}>()

const emit = defineEmits<{
  fileChange: [file: UploadFile]
  fileRemove: []
  fileExceed: []
  submit: []
}>()

const uploadRef = ref<UploadInstance | null>(null)
const previewFailed = ref(false)
const previewRevision = ref(0)
const hasFile = computed(() => form.value.file !== null)
const hasChanges = computed(() => isTextureUploadDirty(form.value))

function submit() {
  if (hasFile.value && !props.uploading) emit('submit')
}

watch(
  () => [props.previewUrl, form.value.texture_type, form.value.model],
  () => {
    previewRevision.value++
    previewFailed.value = false
  },
  { flush: 'sync' },
)

watch(
  open,
  (visible) => {
    if (!visible) uploadRef.value?.clearFiles()
  },
  { flush: 'sync' },
)

onBeforeUnmount(() => {
  previewRevision.value++
})

const onPreviewError = computed(() => {
  const version = previewRevision.value
  return () => {
    if (version === previewRevision.value && open.value) previewFailed.value = true
  }
})

function handleFileChange(file: UploadFile) {
  if (props.uploading) return
  emit('fileChange', file)
}

function handleFileRemove() {
  if (props.uploading) return
  emit('fileRemove')
}

function handleFileExceed() {
  if (!props.uploading) emit('fileExceed')
}
</script>

<style scoped>
.texture-upload-panel :deep(.el-upload-dragger) {
  width: 100%;
}

.upload-wrapper {
  width: 100%;
}

.upload-wrapper--selected :deep(.el-upload) {
  display: none;
}

.preview-fallback {
  padding: 24px;
}
</style>
