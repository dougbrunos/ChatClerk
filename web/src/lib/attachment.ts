/** What is waiting to be sent. `url` is only for the preview. */
export type Attachment = { url: string } & ({ image: string; thumbnail: string; width: number; height: number } | { recording: string })

async function base64(blob: Blob) {
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
  return url.slice(url.indexOf(',') + 1)
}

async function jpeg(bitmap: ImageBitmap, longest: number, quality: number) {
  const scale = Math.min(1, longest / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const context = canvas.getContext('2d')!
  context.fillStyle = '#fff' // JPEG has no transparency
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => b ? resolve(b) : reject(new Error('Could not open the image')), 'image/jpeg', quality))
  return { blob, width: canvas.width, height: canvas.height }
}

/** Redrawing the image makes it smaller and leaves out hidden data, such as where the photo was taken. */
export async function fromImage(file: Blob): Promise<Attachment> {
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('Could not open the image') })
  const { blob, width, height } = await jpeg(bitmap, 2048, 0.85)
  const thumbnail = await base64((await jpeg(bitmap, 72, 0.6)).blob)
  bitmap.close()
  return { url: URL.createObjectURL(blob), image: await base64(blob), thumbnail, width, height }
}

export const fromRecording = async (blob: Blob): Promise<Attachment> => ({ url: URL.createObjectURL(blob), recording: await base64(blob) })
