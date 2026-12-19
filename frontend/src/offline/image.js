/** Shrink a camera photo to a small JPEG data URL so it can sit in IndexedDB and in a sync request. */
export const MAX_PHOTO_BYTES = 1_500_000 // ~1.5 MB of base64 after compression

export async function compressImage(file, { maxDim = 1280, quality = 0.72 } = {}) {
  if (!file || !file.type?.startsWith('image/')) throw new Error('Please choose an image file.')
  const bitmap = await loadBitmap(file)
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  let q = quality
  let url = canvas.toDataURL('image/jpeg', q)
  while (url.length > MAX_PHOTO_BYTES && q > 0.35) { q -= 0.1; url = canvas.toDataURL('image/jpeg', q) }
  if (url.length > MAX_PHOTO_BYTES) throw new Error('Photo is too large even after shrinking. Try a closer shot.')
  return url
}

async function loadBitmap(file) {
  if ('createImageBitmap' in window) {
    try { return await createImageBitmap(file) } catch { /* fall through to <img> */ }
  }
  const url = URL.createObjectURL(file)
  try {
    return await new Promise((resolve, reject) => {
      const img = new Image()
      img.onload = () => resolve(img)
      img.onerror = () => reject(new Error('That image could not be read.'))
      img.src = url
    })
  } finally { URL.revokeObjectURL(url) }
}
