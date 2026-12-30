import { PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { createS3Client, getBucketConfig } from './aws-config'

function shouldServeInline(contentType: string): boolean {
  // image/svg+xml exclu : un SVG peut exécuter des scripts (XSS)
  return (contentType.startsWith('image/') && contentType !== 'image/svg+xml') || contentType.startsWith('video/') || contentType.startsWith('audio/')
}

const s3 = createS3Client()

/** Envoie un contenu généré côté serveur (ex. vidéo) et renvoie son cloud_storage_path. */
export async function uploadBuffer(relativeKey: string, body: Uint8Array, contentType: string, isPublic = false): Promise<string> {
  const { bucketName, folderPrefix } = getBucketConfig()
  const cloud_storage_path = `${folderPrefix}${isPublic ? 'public/' : ''}${relativeKey}`
  await s3.send(new PutObjectCommand({ Bucket: bucketName, Key: cloud_storage_path, Body: body, ContentType: contentType }))
  return cloud_storage_path
}

/** URL publique ou signée (1 h). `download` force le téléchargement au lieu de l'affichage. */
export async function getFileUrl(cloud_storage_path: string, contentType: string, isPublic: boolean, download?: string): Promise<string> {
  const { bucketName } = getBucketConfig()
  if (isPublic && !download) {
    const region = process.env.AWS_REGION ?? 'us-east-1'
    return `https://${bucketName}.s3.${region}.amazonaws.com/${cloud_storage_path.split('/').map(encodeURIComponent).join('/')}`
  }
  const disposition = download ? `attachment; filename="${download.replace(/[^\w.\-]/g, '_')}"` : shouldServeInline(contentType) ? 'inline' : 'attachment'
  return getSignedUrl(s3, new GetObjectCommand({ Bucket: bucketName, Key: cloud_storage_path, ResponseContentDisposition: disposition, ResponseContentType: contentType }), { expiresIn: 3600 })
}

export async function deleteFile(cloud_storage_path: string): Promise<void> {
  const { bucketName } = getBucketConfig()
  await s3.send(new DeleteObjectCommand({ Bucket: bucketName, Key: cloud_storage_path }))
}
