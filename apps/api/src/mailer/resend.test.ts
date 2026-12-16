import { describe, expect, it, vi } from 'vitest';

import { createResendMailer, resetMessage } from './resend.js';

const options = { apiKey: 'key-123', from: 'trPlanner <noreply@example.com>', expiryMinutes: 15 };

describe('resend mailer', () => {
  it('posts the code to Resend with the bearer key', async () => {
    const fetchImpl = vi.fn(async () => new Response('{}', { status: 200 }));
    await createResendMailer({ ...options, fetchImpl }).sendPasswordResetCode(
      'ada@example.com',
      '123456',
    );
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer key-123');
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body.to).toEqual(['ada@example.com']);
    expect(body.from).toBe(options.from);
    expect(String(body.text)).toContain('123456');
    expect(String(body.html)).toContain('123456');
  });

  it('throws on a rejected send without leaking the address or the code', async () => {
    const fetchImpl = vi.fn(
      async () => new Response('bad ada@example.com 123456', { status: 422 }),
    );
    const send = createResendMailer({ ...options, fetchImpl }).sendPasswordResetCode(
      'ada@example.com',
      '123456',
    );
    await expect(send).rejects.toThrow('HTTP 422');
    await send.catch((error: Error) => {
      expect(error.message).not.toContain('ada@example.com');
      expect(error.message).not.toContain('123456');
    });
  });

  it('mentions how long the code is valid', () => {
    expect(resetMessage('654321', 15).text).toContain('15 dakika');
  });
});
