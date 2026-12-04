import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { isBlockedRecipient, postToResend } from './resend';

const mocks = vi.hoisted(() => ({ env: { RESEND_API_KEY: 're_test' as string | undefined } }));
vi.mock('@/server/env', () => ({ env: mocks.env }));

let sent: MockInstance<typeof fetch>;
const payload = () => JSON.parse(String(sent.mock.calls[0]?.[1]?.body));

beforeEach(() => {
  sent = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}'));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('isBlockedRecipient', () => {
  it.each([
    'riemann.poincare@nouchka.com',
    'RIEMANN@NOUCHKA.COM',
    ' riemann@nouchka.com ',
    'Riemann <riemann.poincare@nouchka.com>',
    'riemann@nouchka.com.',
    'riemann@mail.nouchka.com',
    'grace@thehalden.example',
    'x@sub.domain.example',
    'x@example',
    'x@thehalden.example.',
    '"Julie <julie@acme.test>" <riemann@nouchka.com>',
  ])('bloque %s', (address) => {
    expect(isBlockedRecipient(address)).toBe(true);
  });

  it.each([
    'julie@example.com',
    'julie@gmail.com',
    'julie@nouchka.com.fr',
    'julie@notnouchka.com',
    'julie@example.org',
    'Julie <julie@acme.test>',
    '"Riemann <riemann@nouchka.com>" <julie@acme.test>',
  ])('laisse passer %s', (address) => {
    expect(isBlockedRecipient(address)).toBe(false);
  });
});

describe('postToResend', () => {
  const mail = { from: 'Leon <test@leon.test>', subject: 'Salut', html: '<p>Salut</p>' };

  it('envoie un message à une adresse permise, avec la clé et un délai', async () => {
    await postToResend('/emails', { ...mail, to: ['julie@acme.test'] });

    expect(sent.mock.calls[0]?.[0]).toBe('https://api.resend.com/emails');
    expect(sent.mock.calls[0]?.[1]?.headers).toMatchObject({ Authorization: 'Bearer re_test' });
    expect(sent.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
    expect(payload()).toEqual({ ...mail, to: ['julie@acme.test'] });
  });

  it('un message vers une adresse bloquée ne part pas, sans erreur', async () => {
    await expect(
      postToResend('/emails', { ...mail, to: ['riemann@nouchka.com'] }),
    ).resolves.toBeUndefined();

    expect(sent).not.toHaveBeenCalled();
  });

  it('retire seulement les adresses bloquées de « to », « cc » et « bcc »', async () => {
    await postToResend('/emails', {
      ...mail,
      to: ['riemann@nouchka.com', 'julie@acme.test'],
      cc: ['grace@thehalden.example', 'paul@acme.test'],
      bcc: ['x@nouchka.com'],
    });

    expect(payload()).toEqual({ ...mail, to: ['julie@acme.test'], cc: ['paul@acme.test'] });
  });

  it('un message dont seule la copie est permise ne part pas', async () => {
    await postToResend('/emails', {
      ...mail,
      to: ['riemann@nouchka.com'],
      cc: ['paul@acme.test'],
    });

    expect(sent).not.toHaveBeenCalled();
  });

  it('un lot perd les messages bloqués et garde les autres', async () => {
    await postToResend('/emails/batch', [
      { ...mail, to: ['riemann@nouchka.com'] },
      { ...mail, to: ['julie@acme.test'] },
    ]);

    expect(sent.mock.calls[0]?.[0]).toBe('https://api.resend.com/emails/batch');
    expect(payload()).toEqual([{ ...mail, to: ['julie@acme.test'] }]);
  });

  it('un lot sans aucun message permis ne part pas', async () => {
    await postToResend('/emails/batch', [
      { ...mail, to: ['riemann@nouchka.com'] },
      { ...mail, to: ['grace@thehalden.example'] },
    ]);

    expect(sent).not.toHaveBeenCalled();
  });

  it('lève quand Resend refuse', async () => {
    sent.mockResolvedValue(new Response('{}', { status: 422 }));

    await expect(postToResend('/emails', { ...mail, to: ['julie@acme.test'] })).rejects.toThrow(
      '422',
    );
  });
});
