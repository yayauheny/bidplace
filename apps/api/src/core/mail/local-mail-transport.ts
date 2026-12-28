import { appendFile } from 'node:fs/promises';

import { type ServerEnv, isExplicitLocalTestProfile, requiresProductionSecurity } from '../config';
import type { MailMessage } from './mail-message';
import { MailTransport } from './mail-transport';

function extractOtpCode(text: string): string | undefined {
  return text.match(/(?:verification code is|Код подтверждения почты bidplace:|Код для входа в bidplace:) (\d{6})\b/)?.[1];
}

function extractPasswordResetToken(text: string): string | undefined {
  try {
    const urlMatch = text.match(/https?:\/\/[^\s]+/);
    if (!urlMatch) {
      return undefined;
    }

    return new URL(urlMatch[0]).searchParams.get('token') ?? undefined;
  } catch {
    return undefined;
  }
}

export class LocalMailTransport extends MailTransport {
  constructor(private readonly env: ServerEnv) {
    super();
  }

  async send(message: MailMessage): Promise<void> {
    const env = this.env;

    if (requiresProductionSecurity(env)) {
      throw new Error('Local mail transport cannot run in production');
    }

    if (!env.TEST_EMAIL_FILE) {
      return;
    }

    if (!isExplicitLocalTestProfile(env)) {
      throw new Error('Local test mailbox requires NODE_ENV=test and APP_ENV=local');
    }

    const payload: Record<string, string> = {
      to: message.to,
      subject: message.subject,
      text: message.text,
    };

    if (message.subject.includes('verification') || message.subject.includes('Код подтверждения') || message.subject.includes('Код для входа')) {
      const code = extractOtpCode(message.text);
      if (code) {
        payload.email = message.to;
        payload.code = code;
      }
    }

    if (message.subject.includes('password reset')) {
      const token = extractPasswordResetToken(message.text);
      payload.type = 'password_reset';
      payload.email = message.to;
      if (token) {
        payload.token = token;
      }
    }

    await appendFile(env.TEST_EMAIL_FILE, `${JSON.stringify(payload)}\n`, { mode: 0o600 });
  }
}
