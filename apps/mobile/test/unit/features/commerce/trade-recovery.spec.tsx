/** @vitest-environment jsdom */
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { ApiClientError } from '@bidplace/api-client';
import type { PublicLot } from '@bidplace/contracts';
import { authKeys } from '../../../../src/lib/query-cache';
import { LotCommerce } from '../../../../src/features/commerce/LotCommerce';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const api = vi.hoisted(() => ({ placeBid: vi.fn(), purchase: vi.fn() }));
vi.mock('../../../../src/providers/auth-provider', () => ({
  useAuth: () => ({ user: { id: 'buyer' } }),
}));
vi.mock('../../../../src/providers/api-provider', () => ({
  useApiClient: () => ({ commerce: api }),
}));
vi.mock('../../../../src/features/commerce/BidHistorySheet', () => ({
  BidHistorySheet: () => null,
}));
vi.mock('expo-image', () => ({ Image: () => null }));
vi.mock('react-native', () => ({
  View: ({ children }: { children?: ReactNode }) => <div>{children}</div>,
}));
vi.mock('../../../../src/components/ui/AppDialog', () => ({
  AppDialog: ({ open, children }: { open: boolean; children: ReactNode }) =>
    open ? <div role="dialog">{children}</div> : null,
}));
vi.mock('../../../../src/components/ui/AppText', () => ({
  AppText: ({ children }: { children: ReactNode }) => <span>{children}</span>,
}));
vi.mock('../../../../src/components/ui/TextField', () => ({
  TextField: ({ value }: { value: string }) => <input readOnly value={value} />,
}));
vi.mock('../../../../src/components/ui/Button', () => {
  const Button = ({
    label,
    onPress,
    disabled,
  }: {
    label: string;
    onPress: () => void;
    disabled: boolean;
  }) => (
    <button disabled={disabled} onClick={onPress}>
      {label}
    </button>
  );
  return { PrimaryButton: Button, SecondaryButton: Button };
});
vi.mock('../../../../src/components/ui', async () => ({
  ...(await import('../../../../src/components/ui/Button')),
  ...(await import('../../../../src/components/ui/AppText')),
}));

const baseline: PublicLot = {
  id: '11111111-1111-4111-8111-111111111111',
  type: 'AUCTION',
  effectiveStatus: 'LIVE',
  currency: 'BYN',
  priceMinor: 900,
  bidStepMinor: 100,
  minimumBidMinor: 1000,
  bidCount: 2,
  startsAt: '2026-11-01T10:00:00Z',
  endsAt: '2026-11-01T12:00:00Z',
  contactWindowHours: 24,
  mark: 'AUCTION',
  serverNow: '2026-11-01T10:00:00Z',
  viewer: {
    role: 'buyer',
    canCancel: false,
    isLeading: false,
    blockedReason: null,
  },
};
describe('unanswered trade', () => {
  it.each(['bid', 'buy'] as const)(
    'replays exact confirmed %s payload after a lost response and refreshed lot, even if the sheet closed',
    async (mode) => {
      const client = new QueryClient({
        defaultOptions: { mutations: { retry: false } },
      });
      client.setQueryData(authKeys.session, { id: 'buyer' });
      const host = document.createElement('div');
      document.body.append(host);
      const root = createRoot(host);
      const send = mode === 'bid' ? api.placeBid : api.purchase;
      send.mockReset();
      send.mockRejectedValueOnce(
        new ApiClientError('Response lost', { kind: 'network', status: 0 }),
      );
      const original: PublicLot =
        mode === 'bid'
          ? baseline
          : {
              ...baseline,
              type: 'FIXED',
              mark: 'BUY',
              priceMinor: 1000,
              bidStepMinor: null,
              minimumBidMinor: null,
              endsAt: null,
            };
      const latest =
        mode === 'bid'
          ? { ...original, priceMinor: 3000, minimumBidMinor: 3100 }
          : original;
      send.mockResolvedValue({
        lot: latest,
        order: { publicId: 'order12345', dealCode: '123456' },
      });
      const render = (lot: PublicLot, open: boolean, canStartTrade = true) =>
        act(() =>
          root.render(
            <QueryClientProvider client={client}>
              <LotCommerce
                publicId="work123456"
                lot={lot}
                title="Работа"
                imageUrl={null}
                mode={open ? mode : null}
                canStartTrade={canStartTrade}
                onClose={() => {}}
              />
            </QueryClientProvider>,
          ),
        );
      const press = async (label: string) => {
        const button = Array.from(host.querySelectorAll('button')).find(
          (b) => b.textContent === label,
        );
        expect(button?.disabled).toBe(false);
        await act(async () => {
          button!.click();
          await Promise.resolve();
        });
      };
      try {
        render(original, true, false);
        expect(host.querySelector('button')).toBeNull();
        render(original, true);
        await press(
          mode === 'bid' ? 'Сделать ставку 10 BYN' : 'Купить за 10 BYN',
        );
        expect(send).toHaveBeenCalledOnce();
        render(latest, false);
        render(latest, true);
        expect(host.textContent).toContain('Ответ не получен');
        expect(host.querySelector('input')).toBeNull();
        expect(host.textContent).not.toContain('31 BYN');
        // A poll can now show this buyer leading or the work already reserved.
        // Only the original receipt is recoverable; never enable a new promise.
        render(latest, true, false);
        expect(host.textContent).not.toContain(
          mode === 'bid' ? 'Ввести новую ставку' : 'Вернуться к оформлению',
        );
        await press('Повторить за 10 BYN');
        expect(host.querySelector('button')).toBeNull();
        expect(send).toHaveBeenCalledTimes(2);
        expect(send.mock.calls[0]![1]).toMatchObject({
          amountMinor: 1000,
          confirmed: true,
          idempotencyKey: expect.any(String),
        });
        expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
      } finally {
        act(() => root.unmount());
        client.clear();
        host.remove();
      }
    },
  );
});
