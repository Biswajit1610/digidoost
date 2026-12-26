import dotenv from 'dotenv';
import path from 'path';
import { z } from 'zod';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config({ path: path.resolve(process.cwd(), '..', '.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  APP_NAME: z.string().default('Digidoost'),
  FRONTEND_URL: z.string().default('http://localhost:5174'),
  API_BASE_URL: z.string().default('http://localhost:4000'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL (MySQL) is required'),
  JWT_ACCESS_SECRET: z.string().min(32).default('dev_digidoost_access_secret_minimum_32_characters_required'),
  JWT_REFRESH_SECRET: z.string().min(32).default('dev_digidoost_refresh_secret_minimum_32_characters_required'),
  JWT_ADMIN_SECRET: z.string().min(32).default('dev_digidoost_admin_secret_minimum_32_characters_required_9x'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('30d'),
  ENCRYPTION_MASTER_KEY: z.string().length(64).default('0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'),
  REDIS_URL: z.string().optional().default(''),
  ENABLE_LOCAL_TICKER: z.string().optional().default('true'),
  PYTHON_AI_ENGINE_URL: z.string().optional().default('http://127.0.0.1:8001'),

  OPENAI_API_KEY: z.string().optional().default(''),
  OPENAI_MODEL: z.string().default('gpt-4o-mini'),
  ANTHROPIC_API_KEY: z.string().optional().default(''),
  ANTHROPIC_MODEL: z.string().default('claude-3-5-sonnet-20241022'),
  GEMINI_API_KEY: z.string().optional().default(''),
  GEMINI_MODEL: z.string().default('gemini-2.0-flash'),
  OLLAMA_BASE_URL: z.string().default('http://127.0.0.1:11434'),
  OLLAMA_MODEL: z.string().default('llama3.2'),

  VAPID_PUBLIC_KEY: z.string().optional().default(''),
  VAPID_PRIVATE_KEY: z.string().optional().default(''),
  VAPID_SUBJECT: z.string().default('mailto:alerts@digidoost.app'),

  SMTP_HOST: z.string().optional().default(''),
  SMTP_PORT: z.coerce.number().int().default(587),
  SMTP_SECURE: z.string().optional().default('false'),
  SMTP_USER: z.string().optional().default(''),
  SMTP_PASS: z.string().optional().default(''),
  SMTP_FROM: z.string().default('Digidoost Companion <no-reply@digidoost.app>'),

  WHATSAPP_API_URL: z.string().default('https://graph.facebook.com/v21.0'),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional().default(''),
  WHATSAPP_ACCESS_TOKEN: z.string().optional().default(''),

  SMS_PROVIDER: z.enum(['twilio', 'webhook']).default('twilio'),
  TWILIO_ACCOUNT_SID: z.string().optional().default(''),
  TWILIO_AUTH_TOKEN: z.string().optional().default(''),
  TWILIO_FROM_NUMBER: z.string().optional().default(''),
  SMS_WEBHOOK_URL: z.string().optional().default(''),
  SMS_WEBHOOK_TOKEN: z.string().optional().default(''),
});

export const env = envSchema.parse(process.env);
