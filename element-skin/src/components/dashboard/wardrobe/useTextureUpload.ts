import { computed, onScopeDispose, ref, watch, type Ref } from 'vue'
import { ElMessage, type UploadFile } from 'element-plus'
import { uploadTexture } from '@/api/textures'
import { useUnsavedChangesGuard } from '@/composables/useUnsavedChangesGuard'
import { getErrorMessage, getErrorStatus } from '@/utils/error'
import {
  createDefaultUploadForm,
  disposeLocalTextureUrl,
  isTextureUploadDirty,
  replaceLocalTextureUrl,
} from './uploadForm'

interface TextureUploadOptions {
  actorKey: Readonly<Ref<string | null>>
  allowed: Readonly<Ref<boolean>>
  onUploaded: () => Promise<void>
}

export function useTextureUpload({ actorKey, allowed, onUploaded }: TextureUploadOptions) {
  const open = ref(false)
  const uploading = ref(false)
  const form = ref(createDefaultUploadForm())
  const previewUrl = ref<string | null>(null)
  const dirty = computed(() => open.value && isTextureUploadDirty(form.value))
  let revision = 0
  let disposed = false

  useUnsavedChangesGuard({
    context: computed(() => [open.value, actorKey.value, allowed.value]),
    dirty,
    busy: uploading,
  })

  function reset() {
    form.value = createDefaultUploadForm()
    disposeLocalTextureUrl(previewUrl.value)
    previewUrl.value = null
  }

  watch(
    [open, actorKey, allowed],
    ([visible, actor, permitted], previous) => {
      revision++
      if (visible && (!actor || !permitted || actor !== previous[1])) {
        open.value = false
        return
      }
      if (!visible) {
        uploading.value = false
        reset()
      }
    },
    { flush: 'sync' },
  )

  onScopeDispose(() => {
    disposed = true
    revision++
    uploading.value = false
    reset()
  })

  function canEdit() {
    return !disposed && open.value && !!actorKey.value && allowed.value && !uploading.value
  }

  function handleFileChange(file: UploadFile) {
    if (!canEdit()) return
    form.value.file = file.raw ?? null
    previewUrl.value = replaceLocalTextureUrl(previewUrl.value, form.value.file)
  }

  function handleFileRemove() {
    if (!canEdit()) return
    form.value.file = null
    previewUrl.value = replaceLocalTextureUrl(previewUrl.value, null)
  }

  function handleFileExceed() {
    if (canEdit()) ElMessage.warning('最多只能上传 1 个文件，请先移除已选文件')
  }

  async function submit() {
    if (!canEdit()) return
    const draft = { ...form.value }
    if (!draft.file) return void ElMessage.error('请选择文件')
    if (draft.texture_type !== 'skin' && draft.texture_type !== 'cape') {
      return void ElMessage.error('请选择纹理类型')
    }

    const payload = new FormData()
    payload.append('file', draft.file)
    payload.append('texture_type', draft.texture_type)
    if (draft.texture_type === 'skin') payload.append('model', draft.model || 'default')
    payload.append('note', draft.note || '')
    payload.append('is_public', draft.is_public ? 'true' : 'false')

    const version = revision
    const actor = actorKey.value
    const current = () =>
      !disposed && revision === version && actorKey.value === actor && allowed.value && open.value
    uploading.value = true
    try {
      await uploadTexture(payload)
    } catch (error) {
      if (current()) {
        const uncertain = !getErrorStatus(error)
        ElMessage.error(
          '上传失败: ' +
            getErrorMessage(error, '上传失败') +
            (uncertain ? '；未能确认写入结果，请核对后再重试' : ''),
        )
      }
      return
    } finally {
      // A late result must not release a newer session's write lock.
      if (current()) uploading.value = false
    }

    if (!current()) return
    ElMessage.success('上传成功')
    open.value = false
    const completedVersion = revision
    try {
      await onUploaded()
    } catch {
      if (!disposed && revision === completedVersion && actorKey.value === actor) {
        ElMessage.warning('上传已完成，但衣柜列表刷新失败')
      }
    }
  }

  return {
    open,
    uploading,
    form,
    previewUrl,
    handleFileChange,
    handleFileRemove,
    handleFileExceed,
    submit,
  }
}
