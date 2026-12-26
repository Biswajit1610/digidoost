import crypto from 'crypto';
import fs from 'fs';
import multer from 'multer';
import path from 'path';
import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { prisma } from '../../config/prisma';
import { requireAuth } from '../../middleware/auth';
import { aiChatLimiter } from '../../middleware/rateLimit';
import { validateRequest } from '../../middleware/validate';
import { asyncHandler } from '../../utils/asyncHandler';
import { encryptSecret } from '../../utils/crypto';
import { ForbiddenError, NotFoundError, UnauthorizedError } from '../../utils/errors';
import { paramStr } from '../../utils/request';
import {
  confirmPendingAction,
  processChatTurn,
  streamChatTurn,
  summarizeConversationToMemory,
} from '../../ai/orchestrator';
import { checkPythonAiHealth, synthesizeNeuralTtsViaPython } from '../../ai/pythonBridge';
import { getPublicActiveAiProviders } from '../admin/siteConfig.service';
import { parseAndExecuteQuickCommand } from './quickParse.service';
import { streamRegistry } from '../../ai/streamRegistry';

const router = Router();
router.use(requireAuth);

const UPLOAD_DIR = path.resolve(process.cwd(), 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
    filename: (_req, file, cb) => cb(null, `${Date.now()}-${uuidv4()}-${file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_')}`),
  }),
  limits: { fileSize: 10 * 1024 * 1024 },
});

const chatSchema = z.object({
  conversationId: z.string().uuid().optional(),
  message: z.string().trim().min(1).max(8000),
  channel: z.enum(['WEB', 'VOICE', 'QUICK_ASK']).default('WEB'),
  preferredProvider: z.enum(['OPENAI', 'ANTHROPIC', 'GEMINI', 'OLLAMA', 'CUSTOM_OPENAI']).optional(),
  webSearchEnabled: z.boolean().optional().default(false),
  attachmentIds: z.array(z.string().uuid()).max(5).optional(),
});

const personaSchema = z.object({
  name: z.string().trim().min(1).max(80),
  style: z.enum(['FRIENDLY', 'PROFESSIONAL', 'CONCISE']).default('FRIENDLY'),
  avatarStyle: z.string().max(48).default('orb-indigo'),
  voiceName: z.string().max(80).default('default'),
  voiceRate: z.number().min(0.5).max(2.0).default(1.0),
  voicePitch: z.number().min(0.5).max(2.0).default(1.0),
  customInstructions: z.string().max(2000).nullable().optional(),
});

const providerConfigSchema = z.object({
  provider: z.enum(['OPENAI', 'ANTHROPIC', 'GEMINI', 'OLLAMA', 'CUSTOM_OPENAI']),
  label: z.string().trim().min(1).max(80),
  apiKey: z.string().max(500).optional(),
  baseUrl: z.string().url().max(512).nullable().optional(),
  modelName: z.string().trim().min(1).max(120),
  priority: z.number().int().min(1).max(20).default(1),
  isEnabled: z.boolean().default(true),
  isDefault: z.boolean().default(false),
});

router.get(
  '/engine-status',
  asyncHandler(async (_req, res) => {
    const [py, aiStatus] = await Promise.all([checkPythonAiHealth(), getPublicActiveAiProviders()]);
    res.json({ success: true, data: { pythonEngine: { online: py.online }, aiStatus } });
  })
);

router.get(
  '/active-providers',
  asyncHandler(async (_req, res) => {
    const aiStatus = await getPublicActiveAiProviders();
    res.json({ success: true, data: aiStatus });
  })
);

const ttsCache = new Map<string, { buf: Buffer; voice: string; engine: string }>();

function cleanSpeechText(raw: string): string {
  return raw
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[*#`_~>|•]+/g, ' ')
    .replace(/[\u{1F300}-\u{1FAFF}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 900);
}

function splitForGoogleTts(text: string, maxLen = 175): string[] {
  const chunks: string[] = [];
  let rem = text;
  while (rem.length > 0) {
    if (rem.length <= maxLen) {
      chunks.push(rem);
      break;
    }
    let cut = Math.max(rem.lastIndexOf('।', maxLen), rem.lastIndexOf('.', maxLen), rem.lastIndexOf(',', maxLen), rem.lastIndexOf(' ', maxLen));
    if (cut < 30) cut = maxLen;
    chunks.push(rem.slice(0, cut + 1).trim());
    rem = rem.slice(cut + 1).trim();
  }
  return chunks.slice(0, 6);
}

async function synthesizeGoogleTtsFallback(text: string, lang: 'bn' | 'hi' | 'en'): Promise<Buffer | null> {
  try {
    const parts = splitForGoogleTts(text);
    const bufs: Buffer[] = [];
    for (const part of parts) {
      const url = `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${lang}&q=${encodeURIComponent(part)}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 7000);
      const resp = await fetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!resp.ok) return null;
      bufs.push(Buffer.from(await resp.arrayBuffer()));
    }
    return Buffer.concat(bufs);
  } catch {
    return null;
  }
}

router.post(
  '/tts',
  validateRequest({
    body: z.object({
      text: z.string().trim().min(1).max(2000),
      lang: z.string().max(16).optional(),
      gender: z.enum(['female', 'male']).optional().default('female'),
      rate: z.number().min(0.7).max(1.35).optional().default(1.0),
    }),
  }),
  asyncHandler(async (req, res) => {
    const cleaned = cleanSpeechText(req.body.text);
    if (!cleaned) {
      res.status(400).json({ success: false, error: { message: 'No speakable text provided.' } });
      return;
    }

    const scriptLang: 'bn' | 'hi' | 'en' = /[\u0980-\u09FF]/.test(cleaned)
      ? 'bn'
      : /[\u0900-\u097F]/.test(cleaned)
      ? 'hi'
      : (req.body.lang || 'en').slice(0, 2) === 'bn'
      ? 'bn'
      : (req.body.lang || 'en').slice(0, 2) === 'hi'
      ? 'hi'
      : 'en';

    const cacheKey = `${scriptLang}:${req.body.gender}:${req.body.rate}:${cleaned}`;
    const cached = ttsCache.get(cacheKey);
    if (cached) {
      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('X-TTS-Engine', cached.engine);
      res.setHeader('X-Neural-Voice', cached.voice);
      res.send(cached.buf);
      return;
    }

    const neural = await synthesizeNeuralTtsViaPython({
      text: cleaned,
      lang: scriptLang,
      gender: req.body.gender,
      rate: req.body.rate,
    });

    if (neural) {
      if (ttsCache.size >= 60) {
        const firstKey = ttsCache.keys().next().value;
        if (firstKey) ttsCache.delete(firstKey);
      }
      ttsCache.set(cacheKey, { buf: neural.buffer, voice: neural.voice, engine: 'neural' });
      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('X-TTS-Engine', 'neural');
      res.setHeader('X-Neural-Voice', neural.voice);
      res.send(neural.buffer);
      return;
    }

    const gFallback = await synthesizeGoogleTtsFallback(cleaned, scriptLang);
    if (gFallback && gFallback.byteLength > 128) {
      ttsCache.set(cacheKey, { buf: gFallback, voice: `google-${scriptLang}`, engine: 'google-fallback' });
      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('X-TTS-Engine', 'google-fallback');
      res.send(gFallback);
      return;
    }

    res.status(503).json({ success: false, error: { message: 'Speech synthesis temporarily unavailable.' } });
  })
);

router.post(
  '/quick-parse',
  aiChatLimiter,
  validateRequest({
    body: z.object({ text: z.string().trim().min(1).max(2000) }),
  }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const result = await parseAndExecuteQuickCommand({
      userId: req.user.id,
      text: req.body.text,
    });
    res.status(201).json({ success: true, data: result });
  })
);

router.post(
  '/chat',
  aiChatLimiter,
  validateRequest({ body: chatSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const result = await processChatTurn({
      userId: req.user.id,
      conversationId: req.body.conversationId,
      message: req.body.message,
      channel: req.body.channel,
      preferredProvider: req.body.preferredProvider,
      webSearchEnabled: req.body.webSearchEnabled,
      attachmentIds: req.body.attachmentIds,
    });
    res.json({ success: true, data: result });
  })
);

router.post(
  '/chat/stream',
  aiChatLimiter,
  validateRequest({ body: chatSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) {
      res.status(401).json({ success: false, error: { message: 'Authentication required' } });
      return;
    }

    const requestId = uuidv4();
    const controller = streamRegistry.register(requestId);
    req.on('close', () => controller.abort());

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const send = (event: string, data: unknown) => {
      if (res.writableEnded) return;
      res.write(`event: ${event}\n`);
      res.write(`data: ${JSON.stringify(data)}\n\n`);
    };

    try {
      send('ready', { requestId, status: 'started' });
      await streamChatTurn({
        userId: req.user.id,
        conversationId: req.body.conversationId,
        message: req.body.message,
        channel: req.body.channel,
        preferredProvider: req.body.preferredProvider,
        webSearchEnabled: req.body.webSearchEnabled,
        attachmentIds: req.body.attachmentIds,
        sse: { send },
        signal: controller.signal,
      });
    } catch (err) {
      send('error', { message: (err as Error).message });
    } finally {
      streamRegistry.cleanup(requestId);
      if (!res.writableEnded) res.end();
    }
  })
);

router.post(
  '/chat/stop',
  validateRequest({ body: z.object({ requestId: z.string().min(4) }) }),
  asyncHandler(async (req, res) => {
    const stopped = streamRegistry.abort(req.body.requestId);
    res.json({ success: true, data: { stopped } });
  })
);

router.get(
  '/conversations',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const items = await prisma.conversation.findMany({
      where: { userId: req.user.id, isArchived: false },
      orderBy: [{ lastMessageAt: 'desc' }, { updatedAt: 'desc' }],
      take: 40,
    });
    res.json({ success: true, data: { items } });
  })
);

router.get(
  '/conversations/:id/messages',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const conv = await prisma.conversation.findUnique({ where: { id: paramStr(req) } });
    if (!conv) throw new NotFoundError('Conversation not found');
    if (conv.userId !== req.user.id) throw new ForbiddenError();

    const messages = await prisma.message.findMany({
      where: { conversationId: conv.id },
      orderBy: { createdAt: 'asc' },
    });
    res.json({ success: true, data: { conversation: conv, messages } });
  })
);

router.delete(
  '/conversations/:id',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const conv = await prisma.conversation.findUnique({ where: { id: paramStr(req) } });
    if (!conv) throw new NotFoundError('Conversation not found');
    if (conv.userId !== req.user.id) throw new ForbiddenError();

    await prisma.conversation.delete({ where: { id: conv.id } });
    res.json({ success: true, data: { deleted: true } });
  })
);

router.post(
  '/conversations/:id/summarize',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const memory = await summarizeConversationToMemory({ userId: req.user.id, conversationId: paramStr(req) });
    res.json({ success: true, data: { memory } });
  })
);

router.post(
  '/messages/:id/confirm',
  validateRequest({ body: z.object({ approved: z.boolean() }) }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const out = await confirmPendingAction({
      userId: req.user.id,
      messageId: paramStr(req),
      approved: req.body.approved,
    });
    res.json({ success: true, data: out });
  })
);

router.post(
  '/messages/:id/feedback',
  validateRequest({ body: z.object({ rating: z.union([z.literal(1), z.literal(-1)]) }) }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const msg = await prisma.message.findUnique({
      where: { id: paramStr(req) },
      include: { conversation: true },
    });
    if (!msg || msg.conversation.userId !== req.user.id) throw new ForbiddenError();
    const curMeta = (msg.metadata as Record<string, unknown> | null) || {};
    const updated = await prisma.message.update({
      where: { id: msg.id },
      data: { metadata: { ...curMeta, feedbackRating: req.body.rating } as object },
    });
    res.json({ success: true, data: { message: updated } });
  })
);

router.patch(
  '/messages/:id',
  validateRequest({ body: z.object({ content: z.string().trim().min(1).max(8000) }) }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const msg = await prisma.message.findUnique({
      where: { id: paramStr(req) },
      include: { conversation: true },
    });
    if (!msg || msg.conversation.userId !== req.user.id) throw new ForbiddenError();
    const updated = await prisma.message.update({ where: { id: msg.id }, data: { content: req.body.content } });
    res.json({ success: true, data: { message: updated } });
  })
);

router.post(
  '/attachments',
  upload.array('files', 5),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const files = (req.files as Express.Multer.File[]) || [];
    const created = await Promise.all(
      files.map(async (f) => {
        const buf = fs.readFileSync(f.path);
        const sha = crypto.createHash('sha256').update(buf).digest('hex');
        return prisma.attachment.create({
          data: {
            userId: req.user!.id,
            entityType: 'CHAT',
            entityId: req.user!.id,
            originalName: f.originalname,
            storedName: f.filename,
            mimeType: f.mimetype,
            sizeBytes: f.size,
            sha256: sha,
            storagePath: f.path,
          },
        });
      })
    );
    res.status(201).json({ success: true, data: { attachments: created } });
  })
);

router.get(
  '/persona',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const persona = await prisma.aiPersona.findFirst({ where: { userId: req.user.id, isActive: true } });
    res.json({ success: true, data: { persona } });
  })
);

router.put(
  '/persona',
  validateRequest({ body: personaSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const existing = await prisma.aiPersona.findFirst({ where: { userId: req.user.id, isActive: true } });
    const persona = existing
      ? await prisma.aiPersona.update({ where: { id: existing.id }, data: req.body })
      : await prisma.aiPersona.create({ data: { userId: req.user.id, ...req.body, isActive: true } });
    res.json({ success: true, data: { persona } });
  })
);

router.get(
  '/providers',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const items = await prisma.aiProviderConfig.findMany({
      where: { userId: req.user.id },
      orderBy: [{ isDefault: 'desc' }, { priority: 'asc' }],
    });
    res.json({
      success: true,
      data: {
        items: items.map((p) => ({
          id: p.id,
          provider: p.provider,
          label: p.label,
          baseUrl: p.baseUrl,
          modelName: p.modelName,
          priority: p.priority,
          isEnabled: p.isEnabled,
          isDefault: p.isDefault,
          hasApiKey: Boolean(p.encryptedApiKey),
        })),
      },
    });
  })
);

router.post(
  '/providers',
  validateRequest({ body: providerConfigSchema }),
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    if (req.body.isDefault) {
      await prisma.aiProviderConfig.updateMany({ where: { userId: req.user.id }, data: { isDefault: false } });
    }
    const encryptedApiKey = req.body.apiKey ? encryptSecret(req.body.apiKey) : null;
    const provider = await prisma.aiProviderConfig.create({
      data: {
        userId: req.user.id,
        provider: req.body.provider,
        label: req.body.label,
        encryptedApiKey,
        baseUrl: req.body.baseUrl ?? null,
        modelName: req.body.modelName,
        priority: req.body.priority,
        isEnabled: req.body.isEnabled,
        isDefault: req.body.isDefault,
      },
    });
    res.status(201).json({
      success: true,
      data: { provider: { id: provider.id, label: provider.label, hasApiKey: Boolean(encryptedApiKey) } },
    });
  })
);

router.delete(
  '/providers/:id',
  asyncHandler(async (req, res) => {
    if (!req.user) throw new UnauthorizedError();
    const existing = await prisma.aiProviderConfig.findUnique({ where: { id: paramStr(req) } });
    if (!existing) throw new NotFoundError('Provider config not found');
    if (existing.userId !== req.user.id) throw new ForbiddenError();

    await prisma.aiProviderConfig.delete({ where: { id: existing.id } });
    res.json({ success: true, data: { deleted: true } });
  })
);

export default router;
