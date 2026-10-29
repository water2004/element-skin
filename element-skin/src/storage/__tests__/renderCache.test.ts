import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { indexedDbCache } from '../indexedDbCache'
import { capeSnapshotCacheKey, skinSnapshotCacheKey } from '../renderCache'
import {
  capeSnapshotOptions,
  legacyCapeKey,
  skinSnapshotOptions,
  unchangedSkinKey,
} from './fixtures/snapshotKeys'

beforeEach(() => indexedDbCache.clearForTests())

describe('viewer snapshot cache versions', () => {
  it('does not reuse an old cape snapshot after the camera framing correction', async () => {
    const oldSnapshot = new Blob(['clipped cape'], { type: 'image/png' })
    await indexedDbCache.set('viewer-snapshot', legacyCapeKey, oldSnapshot, 1024)
    const key = capeSnapshotCacheKey(capeSnapshotOptions)
    expect(await indexedDbCache.get('viewer-snapshot', key)).toBeNull()
    expect(await indexedDbCache.get('viewer-snapshot', legacyCapeKey)).toEqual(oldSnapshot)
    const correctedSnapshot = new Blob(['complete cape'], { type: 'image/png' })
    await indexedDbCache.set('viewer-snapshot', key, correctedSnapshot, 1024)
    expect(await indexedDbCache.get('viewer-snapshot', key)).toEqual(correctedSnapshot)
  })

  it('retains existing skin snapshot keys', () => {
    expect(skinSnapshotCacheKey(skinSnapshotOptions)).toBe(unchangedSkinKey)
  })
})
