import nodemailer from 'nodemailer';
import { env } from '../../config/env';

export interface EmailSendResult {
  status: 'SENT' | 'FAILED' | 'SKIPPED_UNCONFIGURED';
  providerMessageId?: string;
  errorMessage?: string;
}

export function isSmtpConfigured(): boolean {
  return Boolean(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS);
}

export async function sendEmailNotification(params: {
  to: string;
  subject: string;
  text: string;
  html?: string;
}): Promise<EmailSendResult> {
  if (!isSmtpConfigured()) {
    return {
      status: 'SKIPPED_UNCONFIGURED',
      errorMessage: 'SMTP is not configured (set SMTP_HOST, SMTP_USER, SMTP_PASS in .env).',
    };
  }

  try {
    const transporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE === 'true',
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
    });

    const info = await transporter.sendMail({
      from: env.SMTP_FROM,
      to: params.to,
      subject: params.subject,
      text: params.text,
      html: params.html || `<div style="font-family:sans-serif;line-height:1.6;"><h3>${params.subject}</h3><p>${params.text}</p></div>`,
    });

    return { status: 'SENT', providerMessageId: info.messageId };
  } catch (err) {
    return { status: 'FAILED', errorMessage: (err as Error).message };
  }
}
