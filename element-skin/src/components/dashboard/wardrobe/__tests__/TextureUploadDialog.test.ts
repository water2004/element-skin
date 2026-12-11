import { createApp, defineComponent, getCurrentInstance, h, nextTick, reactive } from 'vue'
import ElementPlus from 'element-plus'
import { describe, expect, it, vi } from 'vitest'
import {
  createDefaultUploadForm,
  type TextureUploadForm,
} from '@/components/dashboard/wardrobe/uploadForm'
import TextureUploadDialog from '../TextureUploadDialog.vue'
import { selectedFile } from './fixtures/uploadFlowCases'

const previewErrors = vi.hoisted(() => [] as Array<() => void>)

vi.mock('@/components/SkinViewer.vue', () => ({
  default: defineComponent({
    props: { skinUrl: { type: String, default: '' }, model: { type: String, default: '' } },
    emits: ['error'],
    setup() {
      previewErrors.push(getCurrentInstance()!.vnode.props!.onError as () => void)
    },
    render() {
      const self = this as unknown as {
        skinUrl: string
        model: string
        $emit: (event: string, payload: unknown) => void
      }
      return h('div', { 'data-testid': 'viewer-skin' }, [
        h('span', { 'data-testid': 'viewer-skin-url' }, self.skinUrl),
        h('span', { 'data-testid': 'viewer-skin-model' }, self.model),
        h(
          'button',
          {
            'data-testid': 'viewer-skin-fail',
            onClick: () => self.$emit('error', new Error('Bad skin size')),
          },
          'fail',
        ),
      ])
    },
  }),
}))

vi.mock('@/components/CapeViewer.vue', () => ({
  default: defineComponent({
    props: { capeUrl: { type: String, default: '' } },
    emits: ['error'],
    render() {
      const self = this as unknown as {
        capeUrl: string
        $emit: (event: string, payload: unknown) => void
      }
      return h('div', { 'data-testid': 'viewer-cape' }, [
        h('span', { 'data-testid': 'viewer-cape-url' }, self.capeUrl),
        h(
          'button',
          {
            'data-testid': 'viewer-cape-fail',
            onClick: () => self.$emit('error', new Error('Bad cape size')),
          },
          'fail',
        ),
      ])
    },
  }),
}))

const baseForm = createDefaultUploadForm()

describe('texture upload dialog preview stage', () => {
  it('shows an empty stage until a file is selected', async () => {
    const mounted = mountDialog({ previewUrl: () => null })
    await flushUI()

    const dialog = document.body.querySelector<HTMLElement>('.ui-dialog--viewer')
    expect(dialog?.textContent).toContain('选择文件后即可在此预览')
    expect(dialog?.querySelector('[data-testid="viewer-skin"]')).toBeNull()
    expect(dialog?.querySelector('[data-testid="viewer-cape"]')).toBeNull()
    mounted.unmount()
  })

  it('renders the selected file as an interactive skin or cape preview', async () => {
    const form = reactive({ ...baseForm })
    const state = reactive({ previewUrl: 'blob:first-preview' })
    const mounted = mountDialog({ form, previewUrl: () => state.previewUrl })
    await flushUI()

    let dialog = document.body.querySelector<HTMLElement>('.ui-dialog--viewer')!
    expect(dialog.querySelector('[data-testid="viewer-skin"]')).not.toBeNull()
    expect(text(dialog, 'viewer-skin-url')).toBe('blob:first-preview')
    expect(text(dialog, 'viewer-skin-model')).toBe('default')
    expect(dialog.querySelector('[data-testid="viewer-cape"]')).toBeNull()

    form.texture_type = 'cape'
    await flushUI()
    dialog = document.body.querySelector<HTMLElement>('.ui-dialog--viewer')!
    expect(dialog.querySelector('[data-testid="viewer-cape"]')).not.toBeNull()
    expect(text(dialog, 'viewer-cape-url')).toBe('blob:first-preview')
    expect(dialog.querySelector('[data-testid="viewer-skin"]')).toBeNull()
    mounted.unmount()
  })

  it('falls back when rendering fails and recovers when the preview url changes', async () => {
    const form = reactive({ ...baseForm })
    const state = reactive({ previewUrl: 'blob:first-preview' })
    const mounted = mountDialog({ form, previewUrl: () => state.previewUrl })
    await flushUI()

    let dialog = document.body.querySelector<HTMLElement>('.ui-dialog--viewer')!
    button(dialog, 'viewer-skin-fail').click()
    await flushUI()
    expect(document.body.textContent).toContain('无法渲染此纹理，仍可尝试上传')
    expect(dialog.querySelector('[data-testid="viewer-skin"]')).toBeNull()

    state.previewUrl = 'blob:second-preview'
    await flushUI()
    dialog = document.body.querySelector<HTMLElement>('.ui-dialog--viewer')!
    expect(dialog.textContent).not.toContain('无法渲染此纹理')
    expect(text(dialog, 'viewer-skin-url')).toBe('blob:second-preview')
    mounted.unmount()
  })

  it('emits submit and closes on cancel', async () => {
    const submitted: number[] = []
    const openState = reactive({ value: true })
    const mounted = mountDialog({
      form: reactive({ ...baseForm, file: selectedFile().raw! }),
      previewUrl: () => 'blob:preview',
      open: () => openState.value,
      onSubmit: () => submitted.push(1),
      'onUpdate:modelValue': (value: boolean) => {
        openState.value = value
      },
    })
    await flushUI()

    const dialog = document.body.querySelector<HTMLElement>('.ui-dialog--viewer')!
    findButton(dialog, '确认上传').click()
    await flushUI()
    expect(submitted).toEqual([1])

    findButton(dialog, '取消').click()
    await flushUI()
    expect(openState.value).toBe(false)
    mounted.unmount()
  })

  it('defaults to private and retains the skin model across texture types', async () => {
    const form = reactive({ ...createDefaultUploadForm(), file: selectedFile().raw! })
    const mounted = mountDialog({ form })
    try {
      await flushUI()
      const dialog = document.body.querySelector<HTMLElement>('.ui-dialog--viewer')!
      expect(dialog.querySelector<HTMLInputElement>('.el-switch__input')?.checked).toBe(false)
      expect(dialog.textContent).toContain('Steve')
      expect(dialog.textContent).toContain('Alex')
      expect(dialog.textContent).not.toContain('4px 手臂')
      const alex = [...dialog.querySelectorAll<HTMLElement>('.el-radio-button')].find(
        (item) => item.textContent === 'Alex',
      )!
      alex.click()
      await flushUI()
      expect(form.model).toBe('slim')
      form.texture_type = 'cape'
      await flushUI()
      expect(dialog.textContent).not.toContain('皮肤模型')
      form.texture_type = 'skin'
      await flushUI()
      expect(dialog.querySelector('.el-radio-button.is-active:last-child')?.textContent).toBe(
        'Alex',
      )
      expect(form.model).toBe('slim')
    } finally {
      mounted.unmount()
    }
  })

  it('reveals the ordered form after selection and restores the picker on removal without clearing the draft', async () => {
    const form = reactive(createDefaultUploadForm())
    const mounted = mountDialog({
      form,
      previewUrl: () => (form.file ? `blob:${form.file.name}` : null),
    })
    try {
      await flushUI()
      const dialog = document.body.querySelector<HTMLElement>('.ui-dialog--viewer')!
      const headings = () =>
        [...dialog.querySelectorAll('section > div:first-child')]
          .filter((element) => !element.classList.contains('el-input'))
          .map((element) => element.textContent?.trim())
      expect(headings()).toEqual(['选择文件', '纹理名称'])
      expect(dialog.querySelector('.upload-wrapper--selected')).toBeNull()
      expect(dialog.querySelector('.el-upload__tip')?.textContent?.trim()).toBe(
        '仅支持 PNG 格式的皮肤或披风文件，宽高最大 1024px',
      )
      expect(dialog.textContent).not.toContain('请查看预览')
      expect(dialog.textContent).not.toContain('确认上传')
      expect(dialog.textContent).not.toContain('可选')
      const name = dialog.querySelector<HTMLInputElement>('input[placeholder="请输入纹理名称"]')!
      name.value = 'Keep this name'
      name.dispatchEvent(new Event('input', { bubbles: true }))
      await nextTick()
      const picker = dialog.querySelector<HTMLInputElement>('input[type="file"]')!
      const file = selectedFile().raw!
      Object.defineProperty(picker, 'files', { configurable: true, value: [file] })
      picker.dispatchEvent(new Event('change'))
      await flushUI()
      expect(headings()).toEqual(['选择文件', '纹理名称', '纹理类型', '皮肤模型', '公开状态'])
      expect(
        dialog
          .querySelector('.upload-wrapper--selected .el-upload-list__item-file-name')
          ?.textContent?.trim(),
      ).toBe(file.name)
      expect(dialog.querySelector('.upload-wrapper .el-upload__tip')).toBeNull()
      expect(dialog.querySelector('.el-upload__tip')?.textContent?.trim()).toBe(
        '请查看预览并选择正确的类型或模型',
      )
      expect(findButton(dialog, '确认上传').disabled).toBe(false)
      expect(name.value).toBe('Keep this name')
      expect(form.file).toBe(file)
      form.model = 'slim'
      form.texture_type = 'cape'
      dialog.querySelector<HTMLElement>('.el-switch')!.click()
      await flushUI()
      expect(headings()).toEqual(['选择文件', '纹理名称', '纹理类型', '公开状态'])
      dialog.querySelector<HTMLElement>('.el-upload-list__item .el-icon--close')!.click()
      await settle()
      expect(headings()).toEqual(['选择文件', '纹理名称'])
      expect(dialog.querySelector('.upload-wrapper--selected')).toBeNull()
      expect(dialog.querySelector('.el-upload-list__item')).toBeNull()
      expect(dialog.querySelector('.el-upload__tip')?.textContent?.trim()).toBe(
        '仅支持 PNG 格式的皮肤或披风文件，宽高最大 1024px',
      )
      expect(text(dialog, 'viewer-skin-url')).toBe('')
      expect(dialog.textContent).toContain('选择文件后即可在此预览')
      expect(form).toEqual({
        ...createDefaultUploadForm(),
        note: 'Keep this name',
        model: 'slim',
        texture_type: 'cape',
        is_public: true,
      })
      const secondFile = selectedFile('another.png').raw!
      Object.defineProperty(picker, 'files', { configurable: true, value: [secondFile] })
      picker.dispatchEvent(new Event('change'))
      await flushUI()
      expect(
        dialog
          .querySelector('.upload-wrapper--selected .el-upload-list__item-file-name')
          ?.textContent?.trim(),
      ).toBe('another.png')
      expect(form.note).toBe('Keep this name')
      expect(form.is_public).toBe(true)
      expect(text(dialog, 'viewer-cape-url')).toBe('blob:another.png')
    } finally {
      mounted.unmount()
    }
  })

  it('ignores a previous preview error after changing file or model', async () => {
    const form = reactive(createDefaultUploadForm())
    const state = reactive({ previewUrl: 'blob:first-preview' })
    const mounted = mountDialog({ form, previewUrl: () => state.previewUrl })
    try {
      await flushUI()
      const oldError = previewErrors.at(-1)!
      state.previewUrl = 'blob:second-preview'
      await flushUI()
      oldError()
      await flushUI()
      let dialog = document.body.querySelector<HTMLElement>('.ui-dialog--viewer')!
      expect(text(dialog, 'viewer-skin-url')).toBe('blob:second-preview')
      const previousModelError = previewErrors.at(-1)!
      form.model = 'slim'
      await flushUI()
      previousModelError()
      await flushUI()
      expect(text(dialog, 'viewer-skin-model')).toBe('slim')
      previewErrors.at(-1)!()
      await flushUI()
      dialog = document.body.querySelector<HTMLElement>('.ui-dialog--viewer')!
      expect(dialog.textContent).toContain('无法渲染此纹理，仍可尝试上传')
    } finally {
      mounted.unmount()
    }
  })

  it('disables all fields and suppresses file, submit and close actions while uploading', async () => {
    const state = reactive({ uploading: false, open: true })
    const submitted = vi.fn()
    const removed = vi.fn()
    const exceeded = vi.fn()
    const mounted = mountDialog({
      uploading: () => state.uploading,
      open: () => state.open,
      'onUpdate:modelValue': (value) => {
        state.open = value
      },
      onSubmit: submitted,
      onFileRemove: removed,
      onFileExceed: exceeded,
    })
    try {
      await flushUI()
      const dialog = document.body.querySelector<HTMLElement>('.ui-dialog--viewer')!
      const input = dialog.querySelector<HTMLInputElement>('input[type="file"]')!
      let selectedFiles = [new File(['a'], 'a.png', { type: 'image/png' })]
      Object.defineProperty(input, 'files', { configurable: true, get: () => selectedFiles })
      input.dispatchEvent(new Event('change'))
      await flushUI()
      state.uploading = true
      await flushUI()
      expect([...dialog.querySelectorAll('input')].every((field) => field.disabled)).toBe(true)
      selectedFiles = [new File(['b'], 'b.png', { type: 'image/png' })]
      input.dispatchEvent(new Event('change'))
      dialog.querySelector<HTMLElement>('.el-upload-list__item .el-icon--close')?.click()
      findButton(dialog, '确认上传').click()
      findButton(dialog, '取消').click()
      dialog.querySelector<HTMLButtonElement>('.el-dialog__headerbtn')!.click()
      await flushUI()
      expect(state.open).toBe(true)
      expect(submitted).not.toHaveBeenCalled()
      expect(removed).not.toHaveBeenCalled()
      expect(exceeded).not.toHaveBeenCalled()
      expect(dialog.querySelector('.el-upload-list__item-file-name')?.textContent?.trim()).toBe(
        'a.png',
      )
    } finally {
      mounted.unmount()
    }
  })

  it('emits fileRemove when the selected file is removed from the list', async () => {
    const removed: number[] = []
    const mounted = mountDialog({
      form: reactive({ ...baseForm }),
      previewUrl: () => 'blob:preview',
      onFileRemove: () => removed.push(1),
    })
    try {
      await flushUI()
      const dialog = document.body.querySelector<HTMLElement>('.ui-dialog--viewer')!
      const input = dialog.querySelector<HTMLInputElement>('input[type="file"]')
      expect(input).not.toBeNull()
      const selectedFiles: File[] = [new File(['a'], 'a.png', { type: 'image/png' })]
      Object.defineProperty(input!, 'files', { configurable: true, get: () => selectedFiles })
      input!.dispatchEvent(new Event('change'))
      await flushUI()
      expect(dialog.querySelector('.el-upload-list__item')).not.toBeNull()

      dialog.querySelector<HTMLElement>('.el-upload-list__item .el-icon--close')!.click()
      await settle()
      expect(removed).toEqual([1])
      expect(dialog.querySelector('.el-upload-list__item')).toBeNull()
    } finally {
      mounted.unmount()
    }
  })

  it('emits fileExceed and keeps the first file when the limit is reached', async () => {
    const exceeded: number[] = []
    const mounted = mountDialog({
      form: reactive({ ...baseForm }),
      previewUrl: () => 'blob:preview',
      onFileExceed: () => exceeded.push(1),
    })
    try {
      await flushUI()
      const dialog = document.body.querySelector<HTMLElement>('.ui-dialog--viewer')!
      const input = dialog.querySelector<HTMLInputElement>('input[type="file"]')!
      let selectedFiles: File[] = [new File(['a'], 'a.png', { type: 'image/png' })]
      Object.defineProperty(input, 'files', { configurable: true, get: () => selectedFiles })
      input.dispatchEvent(new Event('change'))
      await flushUI()
      expect(dialog.querySelectorAll('.el-upload-list__item')).toHaveLength(1)

      selectedFiles = [new File(['b'], 'b.png', { type: 'image/png' })]
      input.dispatchEvent(new Event('change'))
      await flushUI()

      expect(exceeded).toEqual([1])
      expect(dialog.querySelectorAll('.el-upload-list__item')).toHaveLength(1)
      expect(dialog.querySelector('.el-upload-list__item-file-name')?.textContent?.trim()).toBe(
        'a.png',
      )
    } finally {
      mounted.unmount()
    }
  })
})

interface MountOptions {
  form?: TextureUploadForm
  previewUrl?: () => string | null
  open?: () => boolean
  uploading?: () => boolean
  onSubmit?: () => void
  onFileRemove?: () => void
  onFileExceed?: () => void
  'onUpdate:modelValue'?: (value: boolean) => void
}

function mountDialog(options: MountOptions) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const form = options.form ?? reactive(createDefaultUploadForm())

  const app = createApp({
    render: () =>
      h(TextureUploadDialog, {
        key: 'upload-dialog-under-test',
        modelValue: options.open ? options.open() : true,
        uploading: options.uploading ? options.uploading() : false,
        form,
        previewUrl: options.previewUrl ? options.previewUrl() : null,
        onSubmit: options.onSubmit,
        onFileChange: (file: { raw?: File }) => {
          form.file = file.raw ?? null
        },
        onFileRemove: () => {
          form.file = null
          options.onFileRemove?.()
        },
        onFileExceed: options.onFileExceed,
        'onUpdate:modelValue': options['onUpdate:modelValue'],
      }),
  })
  app.use(ElementPlus)
  app.mount(host)
  return {
    host,
    unmount: () => {
      app.unmount()
      host.remove()
    },
  }
}

function button(root: HTMLElement, testId: string): HTMLButtonElement {
  const result = root.querySelector<HTMLButtonElement>(`[data-testid="${testId}"]`)
  if (!result) throw new Error(`button not found: ${testId}`)
  return result
}

function text(root: HTMLElement, testId: string): string {
  return root.querySelector(`[data-testid="${testId}"]`)?.textContent?.trim() || ''
}

function findButton(root: HTMLElement, label: string) {
  const button = [...root.querySelectorAll('button')].find((item) =>
    item.textContent?.includes(label),
  )
  if (!button) throw new Error(`button not found: ${label}`)
  return button
}

async function flushUI() {
  await Promise.resolve()
  await new Promise((resolve) => setTimeout(resolve, 0))
  await nextTick()
}

// transition-group 的离场动画依赖双 requestAnimationFrame，直接断言 DOM 消失前需要等待。
async function settle() {
  await flushUI()
  await new Promise((resolve) => setTimeout(resolve, 60))
  await flushUI()
}
