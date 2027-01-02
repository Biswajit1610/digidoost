import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import fs from 'fs';
import helmet from 'helmet';
import path from 'path';
import swaggerUi from 'swagger-ui-express';
import { checkPythonAiHealth } from './ai/pythonBridge';
import { env } from './config/env';
import { prisma } from './config/prisma';
import { openApiSpec } from './config/swagger';
import { errorHandler } from './middleware/errorHandler';
import { getLatencyStats, requestMetricsMiddleware } from './middleware/metrics';
import { requireAuth } from './middleware/auth';
import { generalApiLimiter } from './middleware/rateLimit';
import { enforceWritableSubscription } from './middleware/subscriptionGuard';
import adminRoutes from './modules/admin/admin.routes';
import publicConfigRoutes from './modules/admin/publicConfig.routes';
import aiRoutes from './modules/ai/ai.routes';
import attachmentsRoutes from './modules/attachments/attachments.routes';
import authRoutes from './modules/auth/auth.routes';
import calendarRoutes from './modules/calendar/calendar.routes';
import circleRoutes from './modules/circle/circle.routes';
import dashboardRoutes from './modules/dashboard/dashboard.routes';
import debtsRoutes from './modules/debts/debts.routes';
import careTapRoutes from './modules/family/careTap.routes';
import familyRoutes from './modules/family/family.routes';
import financeRoutes from './modules/finance/finance.routes';
import notesRoutes from './modules/notes/notes.routes';
import notificationsRoutes from './modules/notifications/notifications.routes';
import whatsappTemplatesRoutes from './modules/notifications/whatsappTemplates.routes';
import remindersRoutes from './modules/reminders/reminders.routes';
import routinesRoutes from './modules/routines/routines.routes';
import tasksRoutes from './modules/tasks/tasks.routes';
import usersRoutes from './modules/users/users.routes';
import wellnessRoutes from './modules/wellness/wellness.routes';
import { isRedisAvailable } from './queues/redis';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-inline'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
          imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
          mediaSrc: ["'self'", 'data:', 'blob:', 'https:'],
          connectSrc: ["'self'", 'https:', 'http:'],
          workerSrc: ["'self'", 'blob:'],
          manifestSrc: ["'self'"],
          upgradeInsecureRequests: null,
        },
      },
    })
  );

  const allowedOrigins = Array.from(
    new Set([
      ...env.FRONTEND_URL.split(',').map((o) => o.trim()).filter(Boolean),
      'https://localhost',
      'http://localhost',
      'capacitor://localhost',
    ])
  );
  app.use(
    cors({
      origin: (origin, cb) => {
        if (!origin) return cb(null, true);
        if (allowedOrigins.includes(origin) || env.NODE_ENV === 'development') return cb(null, true);
        return cb(new Error('Origin not allowed by CORS'));
      },
      credentials: true,
    })
  );

  app.use(express.json({ limit: '10mb' }));
  app.use(cookieParser());
  app.use(requestMetricsMiddleware);
  app.use('/api', generalApiLimiter);

  app.get('/api/v1/health', async (_req, res) => {
    let mysqlOk = false;
    try {
      await prisma.$queryRaw`SELECT 1`;
      mysqlOk = true;
    } catch {
      mysqlOk = false;
    }
    const pythonStatus = await checkPythonAiHealth();
    res.status(mysqlOk ? 200 : 503).json({
      success: mysqlOk,
      data: {
        service: 'digidoost-api',
        database: mysqlOk ? 'mysql-connected' : 'mysql-unavailable',
        redis: isRedisAvailable() ? 'connected' : 'mysql-fallback-ticker',
        pythonAiEngine: pythonStatus.online ? 'connected' : 'standby',
        latency: getLatencyStats(),
        timestamp: new Date().toISOString(),
      },
    });
  });

  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));

  // Public CMS/plans config & isolated Admin Backoffice (MUST stay before notesRoutes which applies requireAuth!)
  app.use('/api/v1/public', publicConfigRoutes);
  app.use('/api/v1/admin', adminRoutes);
  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/care-tap', careTapRoutes);
  app.use('/api/v1/users', usersRoutes);
  app.use('/api/v1/dashboard', dashboardRoutes);
  app.use('/api/v1/reminders', requireAuth, enforceWritableSubscription, remindersRoutes);
  app.use('/api/v1/tasks', requireAuth, enforceWritableSubscription, tasksRoutes);
  app.use('/api/v1/calendar', requireAuth, enforceWritableSubscription, calendarRoutes);
  app.use('/api/v1/finance', requireAuth, enforceWritableSubscription, financeRoutes);
  app.use('/api/v1/debts', requireAuth, enforceWritableSubscription, debtsRoutes);
  app.use('/api/v1/routines', requireAuth, enforceWritableSubscription, routinesRoutes);
  app.use('/api/v1', notesRoutes);
  app.use('/api/v1/notifications', notificationsRoutes);
  app.use('/api/v1/whatsapp-templates', whatsappTemplatesRoutes);
  app.use('/api/v1/attachments', attachmentsRoutes);
  app.use('/api/v1/family-care', requireAuth, enforceWritableSubscription, familyRoutes);
  app.use('/api/v1/circle', requireAuth, enforceWritableSubscription, circleRoutes);
  app.use('/api/v1/wellness', requireAuth, enforceWritableSubscription, wellnessRoutes);
  app.use('/api/v1/ai', aiRoutes);

  // Direct 1-tap Android APK download hosted from persistent uploads volume (no login required)
  app.get('/downloads/digidoost.apk', (_req, res) => {
    const apkPath = path.resolve(process.cwd(), 'uploads', 'digidoost.apk');
    if (!fs.existsSync(apkPath)) {
      return res.status(404).json({
        success: false,
        message: 'Android APK is being built. Please try again shortly or download from GitHub Releases.',
      });
    }
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', 'attachment; filename="Digidoost.apk"');
    res.setHeader('Cache-Control', 'no-cache');
    return res.sendFile(apkPath);
  });

  // Live OTA web bundle for Capacitor Android v1.4+ in-app auto-updates (no uninstall needed)
  app.get('/downloads/web-bundle.zip', (_req, res) => {
    const bundlePath = path.resolve(process.cwd(), 'ota', 'web-bundle.zip');
    if (!fs.existsSync(bundlePath)) {
      return res.status(404).json({
        success: false,
        message: 'OTA web bundle is not available on this build.',
      });
    }
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="web-bundle.zip"');
    res.setHeader('Cache-Control', 'no-store');
    return res.sendFile(bundlePath);
  });

  // Unified Single-Server Hosting: serve separate Admin Panel bundle at /admin/ and Viewer App at /
  // Zero links or references to /admin exist inside the Viewer App bundle.
  const adminDist = path.resolve(__dirname, '..', '..', 'admin-panel', 'dist');
  const frontendDist = path.resolve(__dirname, '..', '..', 'frontend', 'dist');

  if (fs.existsSync(adminDist)) {
    app.use('/admin', (req, res, next) => {
      const cleanUrl = req.originalUrl.split('?')[0];
      if (cleanUrl === '/admin') {
        const qs = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
        return res.redirect(302, `/admin/${qs}`);
      }
      return next();
    });
    app.use(
      '/admin',
      express.static(adminDist, {
        index: 'index.html',
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('index.html')) res.setHeader('Cache-Control', 'no-store');
        },
      })
    );
    app.use('/admin', (req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/assets/')) return next();
      res.setHeader('Cache-Control', 'no-store');
      res.sendFile(path.join(adminDist, 'index.html'));
    });
  }

  if (fs.existsSync(frontendDist)) {
    app.use(
      express.static(frontendDist, {
        index: 'index.html',
        setHeaders: (res, filePath) => {
          if (
            filePath.endsWith('sw.js') ||
            filePath.endsWith('registerSW.js') ||
            filePath.endsWith('index.html') ||
            filePath.endsWith('manifest.webmanifest') ||
            filePath.endsWith('web-version.json')
          ) {
            res.setHeader('Cache-Control', 'no-store');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (/\.(webp|png|svg|ico|woff2)$/i.test(filePath)) {
            res.setHeader('Cache-Control', 'public, max-age=604800');
          }
        },
      })
    );
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path === '/admin' || req.path.startsWith('/admin/')) {
        return next();
      }
      res.setHeader('Cache-Control', 'no-store');
      res.sendFile(path.join(frontendDist, 'index.html'));
    });
  }

  app.use(errorHandler);
  return app;
}
