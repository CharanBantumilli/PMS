import { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { publicError, publicOk } from '@/lib/public-api';
import { encryptFile } from '@/lib/crypto';
import crypto from 'crypto';

const MAX_BYTES = 10 * 1024 * 1024; // 10MB
const ALLOWED = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

async function loadDoc(token: string) {
  if (!token) return null;
  return prisma.guestDocument.findFirst({
    where: { uploadToken: token },
    include: { booking: { select: { confirmationCode: true, status: true } } },
  });
}

/** Public status of an Aadhar upload request. */
export async function GET(_req: NextRequest, { params }: { params: { token: string } }) {
  const doc = await loadDoc(params.token);
  if (!doc) return publicError('Invalid or unknown upload link', 404);
  const expired = !!doc.tokenExpiresAt && doc.tokenExpiresAt.getTime() < Date.now();
  return publicOk({
    status: expired && doc.status === 'PENDING' ? 'EXPIRED' : doc.status,
    docType: doc.docType,
    confirmationCode: doc.booking?.confirmationCode ?? null,
    expiresAt: doc.tokenExpiresAt,
    uploadedAt: doc.uploadedAt,
    expired,
  });
}

/** Accept the Aadhar file, encrypt it, and store it privately. */
export async function POST(req: NextRequest, { params }: { params: { token: string } }) {
  const doc = await loadDoc(params.token);
  if (!doc) return publicError('Invalid or unknown upload link', 404);
  if (doc.status !== 'PENDING') return publicError('This upload has already been completed', 409);
  if (doc.tokenExpiresAt && doc.tokenExpiresAt.getTime() < Date.now()) {
    return publicError('This upload link has expired', 410);
  }

  let formData: FormData;
  try {
    formData = await req.formData();
  } catch {
    return publicError('Expected multipart form data', 400);
  }
  const file = formData.get('file') as File | null;
  if (!file) return publicError('No file provided', 400);
  if (file.size > MAX_BYTES) return publicError('File too large (max 10MB)', 400);
  if (!ALLOWED.includes(file.type)) return publicError('File type not allowed (JPEG, PNG, WebP, PDF)', 400);

  const plaintext = Buffer.from(await file.arrayBuffer());

  // Envelope-encrypt before touching any storage
  let enc;
  try {
    enc = encryptFile(plaintext);
  } catch (e: any) {
    console.error('encrypt failed', e?.message);
    return publicError('Server encryption is not configured', 500);
  }

  const ext = (file.name.split('.').pop() || 'bin').toLowerCase();
  const safeExt = ['jpg', 'jpeg', 'png', 'webp', 'pdf'].includes(ext) ? ext : 'bin';
  const storageKey = `${doc.organizationId}/docs/${crypto.randomUUID()}.${safeExt}`;

  const s3Bucket = process.env.S3_BUCKET;
  const s3AccessKey = process.env.S3_ACCESS_KEY;
  const s3SecretKey = process.env.S3_SECRET_KEY;

  let storageProvider = 'local';
  try {
    if (s3Bucket && s3AccessKey && s3SecretKey) {
      // Private S3/R2 object (no public ACL, no public URL issued).
      // Non-literal specifier so the optional SDK isn't statically resolved.
      const s3spec = '@aws-sdk/client-s3';
      const s3mod = await import(s3spec);
      const region = process.env.S3_REGION || 'auto';
      const endpoint = process.env.S3_ENDPOINT;
      const client = new s3mod.S3Client({
        region,
        ...(endpoint ? { endpoint } : {}),
        credentials: { accessKeyId: s3AccessKey, secretAccessKey: s3SecretKey },
      });
      await client.send(
        new s3mod.PutObjectCommand({
          Bucket: s3Bucket,
          Key: storageKey,
          Body: enc.ciphertext, // ciphertext only
          ContentType: 'application/octet-stream',
          Metadata: { organizationId: doc.organizationId, iv: enc.iv },
          ...(endpoint ? {} : { ServerSideEncryption: 'AES256' }),
        })
      );
      storageProvider = 's3';
    } else {
      // Private local dir OUTSIDE /public so it is never statically served
      const fs = await import('fs/promises');
      const path = await import('path');
      const dir = path.join(process.cwd(), '.data', 'guest-docs', doc.organizationId, 'docs');
      await fs.mkdir(dir, { recursive: true });
      const filename = `${crypto.randomUUID()}.${safeExt}`;
      await fs.writeFile(path.join(dir, filename), enc.ciphertext);
    }
  } catch (e: any) {
    console.error('document store failed', e?.message);
    return publicError('Could not store your document', 500);
  }

  await prisma.guestDocument.update({
    where: { id: doc.id },
    data: {
      status: 'UPLOADED',
      storageProvider,
      storageKey,
      iv: enc.iv,
      encFileKey: enc.encFileKey,
      fileHash: enc.fileHash,
      originalName: file.name,
      mimeType: file.type,
      fileSize: file.size,
      uploadedAt: new Date(),
    },
  });

  return publicOk({ status: 'UPLOADED' });
}
