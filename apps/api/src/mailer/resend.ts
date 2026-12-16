import type { Mailer } from './types.js';

const RESEND_URL = 'https://api.resend.com/emails';
const SEND_TIMEOUT_MS = 10_000;

export interface ResendOptions {
  apiKey: string;
  /** `trPlanner <noreply@your-domain>`: the domain must be verified in Resend. */
  from: string;
  /** How long the code stays valid, quoted in the mail. */
  expiryMinutes: number;
  // Injectable so tests never touch the network.
  fetchImpl?: typeof fetch;
}

export function resetMessage(
  code: string,
  expiryMinutes: number,
): { subject: string; text: string; html: string } {
  const subject = 'trPlanner şifre sıfırlama kodun';
  const text = [
    `Şifre sıfırlama kodun: ${code}`,
    '',
    `Kod ${expiryMinutes} dakika geçerli. Uygulamada bu kodu ve yeni şifreni gir.`,
    'Bu isteği sen yapmadıysan bu e-postayı yok sayabilirsin; şifren değişmez.',
  ].join('\n');
  // The code is digits only, so it needs no escaping in HTML.
  const html = `<p>Şifre sıfırlama kodun:</p><p style="font-size:28px;font-weight:700;letter-spacing:6px">${code}</p><p>Kod ${expiryMinutes} dakika geçerli. Uygulamada bu kodu ve yeni şifreni gir.</p><p style="color:#666">Bu isteği sen yapmadıysan bu e-postayı yok sayabilirsin; şifren değişmez.</p>`;
  return { subject, text, html };
}

/**
 * Production transport (ADR 0005). Errors carry the HTTP status only: never the recipient, the
 * code or the response body, because the caller logs them.
 */
export function createResendMailer(options: ResendOptions): Mailer {
  const send = options.fetchImpl ?? fetch;
  return {
    async sendPasswordResetCode(email, code) {
      const message = resetMessage(code, options.expiryMinutes);
      const response = await send(RESEND_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${options.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ from: options.from, to: [email], ...message }),
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      });
      if (!response.ok) {
        throw new Error(`Resend rejected the password reset mail (HTTP ${response.status})`);
      }
    },
  };
}
