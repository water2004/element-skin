import type { UploadFile, UploadRawFile } from 'element-plus'
import type { TextureUploadForm } from '../../uploadForm'

export function selectedFile(name = 'texture.png'): UploadFile {
  return {
    name,
    uid: 1,
    status: 'ready',
    raw: Object.assign(new File(['texture'], name, { type: 'image/png' }), {
      uid: 1,
    }) as UploadRawFile,
  }
}

export const uploadRequests: Array<{
  name: string
  changes: Partial<TextureUploadForm>
  expected: Record<string, string>
}> = [
  {
    name: 'private Steve skin by default',
    changes: {},
    expected: { texture_type: 'skin', model: 'default', note: '', is_public: 'false' },
  },
  {
    name: 'explicitly public Alex skin with a note',
    changes: { model: 'slim', note: 'Shared skin', is_public: true },
    expected: { texture_type: 'skin', model: 'slim', note: 'Shared skin', is_public: 'true' },
  },
  {
    name: 'private cape without a skin model',
    changes: { texture_type: 'cape', model: 'slim' },
    expected: { texture_type: 'cape', note: '', is_public: 'false' },
  },
]

export const rejectedUpload = {
  response: {
    status: 413,
    data: { error: { object: 'texture', operation: 'upload', reason: 'too_large' } },
  },
}

export const sessionChanges = [
  'another account',
  'new session for same account',
  'permission lost',
] as const
