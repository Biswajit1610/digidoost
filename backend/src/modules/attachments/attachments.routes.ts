import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { Router } from 'express';
import multer from 'multer';
import { prisma } from '../../config/prisma';
import { requireAuth } from '../../middleware/auth';
import { asyncHandler } from '../../utils/asyncHandler';
import { BadRequestError, ForbiddenError, NotFoundError, UnauthorizedError } from '../../utils/errors';
import { paramStr } from '../../utils/request';
import { getEffectiveEntitlements } from '../admin/siteConfig.service';

const ALLOWED_MIMES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'application/pdf': 'pdf',
  'audio/webm': 'webm',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
};

function normalizeMime(raw: string | undefined): string {
  return (raw || '').split(';')[0].trim().toLowerCase();
}

const UPLOAD_ROOT = path.resolve(process.cwd(), 'uploads');

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const baseMime = normalizeMime(file.mimetype);
    if (ALLOWED_MIMES[baseMime]) cb(null, true);
    else cb(new BadRequestError('Only JPG, PNG, WebP, GIF, PDF, or audio voice notes (WebM, MP3, M4A, OGG, WAV) up to 5 MB are supported.'));
  },
});

const router = Router();
router.use(requireAuth);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const entityType = typeof req.query.entityType === 'string' ? req.query.entityType : undefined;
    const items = await prisma.attachment.findMany({
      where: {
        userId: req.user.id,
        ...(entityType ? { entityType } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 60,
    });
    res.json({
      success: true,
      data: {
        items: items.map((a) => ({
          ...a,
          url: `/api/v1/attachments/${a.id}/file`,
        })),
      },
    });
  })
);

router.post(
  '/',
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const file = req.file;
    if (!file) throw new BadRequestError('No file uploaded');

    const entityType = typeof req.body?.entityType === 'string' ? req.body.entityType.slice(0, 40) : 'RECEIPT';
    if (entityType !== 'PAYMENT_PROOF' && entityType !== 'DIARY_AUDIO') {
      const ent = await getEffectiveEntitlements(req.user.id);
      if (!ent.features.receiptUpload) {
        throw new ForbiddenError('Receipt uploads are not included in your current plan.');
      }
      const existingCount = await prisma.attachment.count({
        where: { userId: req.user.id, entityType: { notIn: ['PAYMENT_PROOF', 'DIARY_AUDIO'] } },
      });
      if (existingCount >= ent.maxReceipts) {
        throw new ForbiddenError(
          `Your current plan allows up to ${ent.maxReceipts} uploaded receipts/documents. Please upgrade your plan.`
        );
      }
    }

    const baseMime = normalizeMime(file.mimetype);
    const ext = ALLOWED_MIMES[baseMime] || 'bin';
    const userDir = path.join(UPLOAD_ROOT, req.user.id);
    await fs.mkdir(userDir, { recursive: true });

    const id = crypto.randomUUID();
    const storedName = `${id}.${ext}`;
    const fullPath = path.join(userDir, storedName);
    const sha256 = crypto.createHash('sha256').update(file.buffer).digest('hex');

    await fs.writeFile(fullPath, file.buffer);

    const entityId = typeof req.body?.entityId === 'string' ? req.body.entityId.slice(0, 36) : id;

    const attachment = await prisma.attachment.create({
      data: {
        id,
        userId: req.user.id,
        entityType,
        entityId,
        originalName: (file.originalname || storedName).slice(0, 255),
        storedName,
        mimeType: baseMime || file.mimetype,
        sizeBytes: file.size,
        sha256,
        storagePath: fullPath,
      },
    });

    res.status(201).json({
      success: true,
      data: {
        attachment: {
          ...attachment,
          url: `/api/v1/attachments/${attachment.id}/file`,
        },
      },
    });
  })
);

router.get(
  '/:id/file',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const att = await prisma.attachment.findUnique({ where: { id: paramStr(req) } });
    if (!att) throw new NotFoundError('Attachment not found');
    if (att.userId !== req.user.id) throw new ForbiddenError();

    const buffer = await fs.readFile(att.storagePath).catch(() => null);
    if (!buffer) throw new NotFoundError('Stored attachment file missing');

    res.setHeader('Content-Type', att.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(att.originalName)}"`);
    res.send(buffer);
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const att = await prisma.attachment.findUnique({ where: { id: paramStr(req) } });
    if (!att) throw new NotFoundError('Attachment not found');
    if (att.userId !== req.user.id) throw new ForbiddenError();

    await fs.unlink(att.storagePath).catch(() => undefined);
    await prisma.attachment.delete({ where: { id: att.id } });
    res.json({ success: true, data: { deleted: true } });
  })
);

export default router;
