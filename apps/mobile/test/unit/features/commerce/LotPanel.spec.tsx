/**
 * @vitest-environment jsdom
 */
import { act, createElement, forwardRef, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { blackColorMap, lightColorMap } from '@bidplace/design-tokens';
import type { PublicLot } from '@bidplace/contracts';

import { ThemeProvider } from '../../../../src/providers/theme-provider';
import { LotPanel } from '../../../../src/features/commerce/LotPanel';
import type { LotAction } from '../../../../src/features/commerce/lot-view';
import type { LotRead } from '../../../../src/features/commerce/use-lot';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

vi.mock('expo-router', () => ({
  DefaultTheme: {
    colors: {
      background: '',
      card: '',
      primary: '',
      border: '',
      text: '',
      notification: '',
    },
  },
  ThemeProvider: ({ children }: { children?: ReactNode }) => children,
  Link: ({ children }: { children?: ReactNode }) => children,
}));

vi.mock('react-native', () => ({
  Platform: { OS: 'web', select: (options: { web?: unknown }) => options.web },
  StyleSheet: {
    create: <T,>(styles: T) => styles,
    flatten: (style: unknown) => style,
    absoluteFill: {},
    hairlineWidth: 1,
  },
  AccessibilityInfo: {
    isReduceMotionEnabled: async () => false,
    addEventListener: () => ({ remove() {} }),
  },
  View: forwardRef(function View(
    props: { children?: ReactNode; testID?: string; style?: unknown },
    ref,
  ) {
    return createElement(
      'div',
      {
        ref,
        'data-testid': props.testID,
        'data-style': JSON.stringify(props.style ?? {}),
      },
      props.children,
    );
  }),
  Text: ({ children, style }: { children?: ReactNode; style?: unknown }) =>
    createElement(
      'span',
      { 'data-style': JSON.stringify(style ?? {}) },
      children,
    ),
  Pressable: forwardRef(function Pressable(
    props: {
      children?:
        | ReactNode
        | ((state: {
            pressed: boolean;
            hovered: boolean;
            focused: boolean;
          }) => ReactNode);
      onPress?: () => void;
      accessibilityLabel?: string;
      disabled?: boolean;
    },
    ref,
  ) {
    const children =
      typeof props.children === 'function'
        ? props.children({ pressed: false, hovered: false, focused: false })
        : props.children;
    return createElement(
      'button',
      {
        ref,
        type: 'button',
        disabled: props.disabled,
        'aria-label': props.accessibilityLabel,
        onClick: () => {
          if (!props.disabled) props.onPress?.();
        },
      },
      children,
    );
  }),
  ActivityIndicator: () => null,
}));

vi.mock('react-native-svg', () => ({
  Svg: ({ children }: { children?: ReactNode }) =>
    createElement('svg', null, children),
  Defs: ({ children }: { children?: ReactNode }) =>
    createElement('defs', null, children),
  LinearGradient: () => null,
  Rect: () => null,
  Stop: () => null,
  Circle: () => null,
  Ellipse: () => null,
  Path: () => null,
}));

vi.mock('@hugeicons/react-native', () => ({
  HugeiconsIcon: () => null,
}));

function lot(patch: Partial<PublicLot> = {}): PublicLot {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    type: 'AUCTION',
    effectiveStatus: 'LIVE',
    currency: 'BYN',
    priceMinor: 125000,
    bidStepMinor: 1000,
    minimumBidMinor: 126000,
    bidCount: 2,
    startsAt: '2026-11-01T09:00:00.000Z',
    endsAt: '2026-11-01T12:00:30.000Z',
    contactWindowHours: 24,
    mark: 'AUCTION',
    serverNow: '2026-11-01T10:00:00.000Z',
    viewer: {
      role: 'buyer',
      canCancel: false,
      isLeading: false,
      blockedReason: null,
    },
    ...patch,
  };
}

function read(
  patch: Partial<LotRead> & { lot?: PublicLot | null } = {},
): LotRead {
  return {
    status: 'ready',
    lot: lot(),
    extensionUntil: null,
    active: false,
    dataUpdatedAt: Date.now(),
    refetch: vi.fn(async () => ({}) as never),
    ...patch,
  };
}

describe('LotPanel', () => {
  let root: Root | undefined;
  const host = document.createElement('div');
  document.body.append(host);

  afterEach(() => {
    act(() => root?.unmount());
    root = undefined;
    host.replaceChildren();
    vi.useRealTimers();
  });

  function render(
    value: LotRead,
    theme: 'light' | 'black' = 'light',
    handlers: {
      tradeEnabled?: boolean;
      onAction?: (action: LotAction) => void;
      onHistory?: () => void;
    } = {},
  ) {
    act(() => {
      root ??= createRoot(host);
      root.render(
        createElement(ThemeProvider, {
          theme,
          children: createElement(LotPanel, { read: value, ...handlers }),
        }),
      );
    });
  }

  function shown() {
    return (host.textContent ?? '').replace(/[\u00a0\u202f]/g, ' ');
  }

  it('shows a loading line before the sale is known', () => {
    render(read({ status: 'loading', lot: null }));
    expect(shown()).toContain('Проверяем, есть ли продажа');
    expect(host.querySelector('button')).toBeNull();
  });

  it('shows an error and retry instead of an empty portfolio', () => {
    const refetch = vi.fn(async () => ({}) as never);
    render(read({ status: 'error', lot: null, refetch }));
    expect(shown()).toContain('Не удалось загрузить продажу.');
    expect(shown()).not.toContain('нет');
    const button = host.querySelector('button');
    expect(button?.textContent).toContain('Повторить');
    act(() => button?.click());
    expect(refetch).toHaveBeenCalledOnce();
  });

  it('renders nothing for a successful empty lot', () => {
    render(read({ status: 'empty', lot: null }));
    expect(shown()).toBe('');
  });

  it('marks a background failure without hiding the last lot', () => {
    const refetch = vi.fn(async () => ({}) as never);
    render(read({ status: 'stale', refetch }));
    expect(shown()).toContain('Данные продажи устарели');
    expect(shown()).toContain('1 250 BYN');
    expect(shown()).not.toContain('Обновляем');
    act(() => host.querySelector('button')?.click());
    expect(refetch).toHaveBeenCalledOnce();
  });

  it('keeps accepted bids visible without inviting another bid when trading is paused', () => {
    const onHistory = vi.fn();
    render(read(), 'light', {
      tradeEnabled: false,
      onAction: vi.fn(),
      onHistory,
    });
    expect(shown()).toContain('1 250 BYN');
    expect(shown()).toContain('Новые ставки и покупки временно недоступны');
    expect(shown()).not.toContain('Сделать ставку');
    act(() =>
      Array.from(host.querySelectorAll('button'))
        .find((b) => b.textContent === 'История ставок')
        ?.click(),
    );
    expect(onHistory).toHaveBeenCalledOnce();
  });

  it('offers retry when an empty lot fails in the background', () => {
    render(read({ status: 'empty-stale', lot: null }));
    expect(shown()).toContain('Данные продажи устарели');
    expect(host.querySelector('button')?.textContent).toContain('Повторить');
  });

  it.each(['CANCELLED', 'ENDED'] as const)(
    'keeps retry when a %s lot fails in the background and clears it after a fresh read',
    (effectiveStatus) => {
      const refetch = vi.fn(async () => ({}) as never);
      const closed = lot({
        effectiveStatus,
        mark: null,
        priceMinor: 125000,
        endsAt: '2026-11-01T09:00:00.000Z',
      });
      render(read({ status: 'ready', lot: closed }));
      expect(shown()).toBe('');
      expect(host.querySelector('button')).toBeNull();

      render(read({ status: 'stale', lot: closed, refetch }));
      expect(shown()).toContain('Данные продажи устарели.');
      expect(shown()).not.toContain('Обновляем');
      expect(shown()).not.toContain('1 250 BYN');
      expect(shown()).not.toContain('Купить');
      expect(shown()).not.toContain('Сделать ставку');
      expect(host.querySelectorAll('button')).toHaveLength(1);
      act(() => host.querySelector('button')?.click());
      expect(refetch).toHaveBeenCalledOnce();

      render(read({ status: 'ready', lot: closed }));
      expect(shown()).toBe('');

      render(read({ status: 'stale', lot: closed, refetch }));
      expect(shown()).toContain('Данные продажи устарели.');
      expect(host.querySelector('button')?.textContent).toContain('Повторить');
    },
  );

  it('keeps a leading bid disabled and sends sign-in through the same label', () => {
    const onAction = vi.fn();
    render(
      read({
        lot: lot({
          viewer: {
            role: 'buyer',
            canCancel: false,
            isLeading: true,
            blockedReason: 'BID_ALREADY_LEADING' as const,
          },
        }),
      }),
      'light',
      { onAction },
    );
    const bid = [...host.querySelectorAll('button')].find((button) =>
      button.textContent?.includes('Сделать ставку'),
    ) as HTMLButtonElement | undefined;
    expect(bid?.disabled).toBe(true);
    expect(shown()).toContain('Ваша ставка уже лидирует.');
    act(() => bid?.click());
    expect(onAction).not.toHaveBeenCalled();

    render(read({ lot: lot({ viewer: null }) }), 'light', { onAction });
    const signIn = [...host.querySelectorAll('button')].find((button) =>
      button.textContent?.includes('Сделать ставку'),
    ) as HTMLButtonElement | undefined;
    act(() => signIn?.click());
    expect(onAction).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'sign-in', enabled: true }),
    );
  });

  it('opens a bid from the live auction and keeps history beside it', () => {
    const onAction = vi.fn();
    const onHistory = vi.fn();
    render(read(), 'light', { onAction, onHistory });
    expect(shown()).toContain('Текущая цена');
    expect(shown()).toContain('1 250 BYN');
    expect(shown()).toContain('2 ставки');
    expect(shown()).toContain('2 ч 0 мин');
    const bid = [...host.querySelectorAll('button')].find((button) =>
      button.textContent?.includes('Сделать ставку'),
    );
    const history = [...host.querySelectorAll('button')].find((button) =>
      button.textContent?.includes('История ставок'),
    );
    expect(bid).toBeTruthy();
    expect(history).toBeTruthy();
    act(() => (bid as HTMLButtonElement).click());
    expect(onAction).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'bid', enabled: true }),
    );
    act(() => (history as HTMLButtonElement).click());
    expect(onHistory).toHaveBeenCalledOnce();
  });

  it('uses the theme ink for the price in light and black', () => {
    for (const theme of ['light', 'black'] as const) {
      render(read(), theme);
      const price = [...host.querySelectorAll('span')].find((node) =>
        (node.textContent ?? '').includes('BYN'),
      );
      const raw = JSON.parse(price?.getAttribute('data-style') ?? 'null') as
        | { color?: string }
        | Array<{ color?: string } | null>;
      const style = Array.isArray(raw)
        ? Object.assign(
            {},
            ...raw.filter((item) => item && typeof item === 'object'),
          )
        : raw;
      const palette = theme === 'light' ? lightColorMap : blackColorMap;
      expect(style.color).toBe(palette.ink);
    }
  });

  it.each([
    ['reserved', { mark: 'RESERVED' as const }, 'Забронировано'],
    [
      'sold',
      { mark: 'SOLD' as const, effectiveStatus: 'ENDED' as const },
      'Продано',
    ],
  ])('hides buy and bid actions for %s', (_name, patch, label) => {
    render(read({ lot: lot(patch) }));
    expect(shown()).toContain(label);
    expect(host.querySelector('button')).toBeNull();
    expect(shown()).not.toContain('Купить');
    expect(shown()).not.toContain('Сделать ставку');
  });

  it('offers to withdraw a scheduled lot the author can remove', () => {
    const onAction = vi.fn();
    render(
      read({
        lot: lot({
          effectiveStatus: 'SCHEDULED',
          mark: 'SCHEDULED',
          bidCount: 0,
          priceMinor: 50000,
          minimumBidMinor: 50000,
          endsAt: null,
          viewer: {
            role: 'seller',
            canCancel: true,
            isLeading: false,
            blockedReason: 'LISTING_NOT_OPEN' as const,
          },
        }),
      }),
      'light',
      { onAction },
    );
    expect(shown()).toContain('Снять с продажи');
    expect(shown()).not.toContain('Купить');
    expect(shown()).not.toContain('Сделать ставку');
    act(() => {
      (host.querySelector('button') as HTMLButtonElement | null)?.click();
    });
    expect(onAction).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'cancel-lot', enabled: true }),
    );
  });

  it('shows the author lock as text', () => {
    render(
      read({
        lot: lot({
          viewer: {
            role: 'seller',
            canCancel: false,
            isLeading: false,
            blockedReason: 'SELF_BID_FORBIDDEN' as const,
          },
        }),
      }),
    );
    expect(shown()).toContain('После первой ставки аукцион снять нельзя.');
    expect(host.querySelector('button')).toBeNull();
  });
});
