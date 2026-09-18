import { vi, it, expect, describe, afterEach, beforeEach } from 'vitest';

import { ClientEventType } from 'src/lib/swissknife';
import { client } from 'src/lib/swissknife/client.gen';

import { addWebhook, changeWebhook, removeWebhook } from './webhooks';

vi.mock('src/contexts/account', () => ({ useAccountContext: vi.fn() }));

const original = client.getConfig();
const fetcher = vi.fn<typeof fetch>();
const target = { id: 'subscription', wallet_id: 'wallet' };
const fields = { url: 'https://receiver.test', event_types: [ClientEventType.INVOICE_PAID] };

beforeEach(() => {
  fetcher.mockReset();
  client.setConfig({ baseUrl: 'https://api.test', fetch: fetcher, throwOnError: false });
});

afterEach(() => {
  client.setConfig(original);
});

describe('webhook management', () => {
  it.each([
    { admin: false, path: '/v1/me/wallets/wallet/webhooks' },
    { admin: true, path: '/v1/webhooks' },
  ])('uses $path for creation and editing', async ({ admin, path }) => {
    const subscription = { ...fields, ...target, active: true, created_at: '2026-01-01T00:00:00Z' };
    fetcher.mockResolvedValueOnce(Response.json({ ...subscription, signing_secret: 'one-time' }));
    fetcher.mockResolvedValueOnce(Response.json(subscription));

    const created = await addWebhook(admin, target.wallet_id, fields);
    expect(created.signing_secret).toBe('one-time');
    await changeWebhook(admin, target, fields);

    const [create, edit] = fetcher.mock.calls.map(([request]) => request as Request);
    expect(create.method).toBe('POST');
    expect(new URL(create.url).pathname).toBe(path);
    expect(await create.json()).toEqual(
      admin ? { ...fields, wallet_id: target.wallet_id } : fields
    );
    expect(edit.method).toBe('PUT');
    expect(new URL(edit.url).pathname).toBe(`${path}/${target.id}`);
    expect(await edit.json()).toEqual(fields);
  });

  it('propagates a denied deletion even when the SDK defaults to returning errors', async () => {
    fetcher.mockResolvedValueOnce(Response.json({ reason: 'Forbidden' }, { status: 403 }));
    await expect(removeWebhook(true, target)).rejects.toMatchObject({ reason: 'Forbidden' });
  });
});
