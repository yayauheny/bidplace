/** @vitest-environment jsdom */
import {
  act,
  createElement,
  forwardRef,
  useImperativeHandle,
  type ReactNode,
} from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

vi.mock('expo-router', () => ({
  DefaultTheme: { colors: {} },
  ThemeProvider: ({ children }: { children?: ReactNode }) => children,
}));
type ScrollEvent = {
  nativeEvent: {
    contentOffset: { x: number };
    layoutMeasurement: { width: number };
  };
};
const scrollHarness = vi.hoisted(() => ({
  os: 'web' as 'web' | 'ios',
  layout: undefined as
    | ((event: { nativeEvent: { layout: { width: number } } }) => void)
    | undefined,
  onScroll: undefined as ((event: ScrollEvent) => void) | undefined,
  onMomentumScrollEnd: undefined as ((event: ScrollEvent) => void) | undefined,
}));
vi.mock('react-native', () => ({
  Platform: {
    get OS() {
      return scrollHarness.os;
    },
  },
  View: ({
    children,
    testID,
    accessibilityLabel,
    onLayout,
  }: {
    children?: ReactNode;
    testID?: string;
    accessibilityLabel?: string;
    onLayout?: typeof scrollHarness.layout;
  }) => {
    if (testID === 'work-gallery') scrollHarness.layout = onLayout;
    return createElement(
      'div',
      { 'data-testid': testID, 'aria-label': accessibilityLabel },
      children,
    );
  },
  ScrollView: forwardRef<
    { scrollTo: () => void },
    {
      children?: ReactNode;
      onScroll?: typeof scrollHarness.onScroll;
      onMomentumScrollEnd?: typeof scrollHarness.onMomentumScrollEnd;
    }
  >(({ children, onScroll, onMomentumScrollEnd }, ref) => {
    scrollHarness.onScroll = onScroll;
    scrollHarness.onMomentumScrollEnd = onMomentumScrollEnd;
    useImperativeHandle(ref, () => ({ scrollTo: () => {} }), []);
    return createElement('div', null, children);
  }),
}));
vi.mock('../../../../src/lib/environment', () => ({
  getApiAssetUrl: (url: string) => url,
}));
vi.mock('../../../../src/lib/reduced-motion', () => ({
  useReducedMotion: () => true,
}));
vi.mock('../../../../src/components/figma/FigmaGlassSurface', () => ({
  FigmaGlassSurface: ({ children }: { children?: ReactNode }) => children,
}));
vi.mock('../../../../src/components/figma/FigmaIconButton', () => ({
  FigmaIconButton: () => null,
}));
vi.mock('../../../../src/components/ui', () => ({
  ResilientRemoteImage: ({ uri }: { uri: string }) =>
    createElement('img', { src: uri }),
  MotionPressable: ({
    children,
    accessibilityLabel,
    onPress,
  }: {
    children?: ReactNode;
    accessibilityLabel: string;
    onPress: () => void;
  }) =>
    createElement(
      'button',
      { 'aria-label': accessibilityLabel, onClick: onPress },
      children,
    ),
  SecondaryButton: ({
    label,
    onPress,
    disabled,
  }: {
    label: string;
    onPress: () => void;
    disabled?: boolean;
  }) => createElement('button', { onClick: onPress, disabled }, label),
  AppDialog: ({
    children,
    onClose,
  }: {
    children?: ReactNode;
    onClose: () => void;
  }) =>
    createElement(
      'div',
      { role: 'dialog' },
      children,
      createElement('button', { onClick: onClose }, 'Закрыть'),
    ),
}));
import { WorkGallery } from '../../../../src/components/figma/WorkGallery';

it('mounts only PREVIEW before opening, then the selected FULL, and unmounts FULL when closed', () => {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const images = [
    {
      id: 'one',
      url: '/preview-one',
      full: { url: '/full-one', width: 200, height: 100 },
    },
    {
      id: 'two',
      url: '/preview-two',
      full: { url: '/full-two', width: 200, height: 100 },
    },
  ] as const;
  act(() => root.render(createElement(WorkGallery, { images, label: 'Work' })));
  const urls = () =>
    [...container.querySelectorAll('img')].map((image) =>
      image.getAttribute('src'),
    );
  expect(urls()).toEqual(['/preview-one', '/preview-two']);
  act(() =>
    container
      .querySelector<HTMLButtonElement>('[aria-label="Открыть фото 1"]')
      ?.click(),
  );
  expect(urls()).toEqual(['/preview-one', '/preview-two', '/full-one']);
  act(() =>
    [...container.querySelectorAll('button')]
      .find((button) => button.textContent === 'Следующее фото в просмотре')
      ?.click(),
  );
  expect(urls()).toEqual(['/preview-one', '/preview-two', '/full-two']);
  act(() =>
    [...container.querySelectorAll('button')]
      .find((button) => button.textContent === 'Закрыть')
      ?.click(),
  );
  expect(urls()).toEqual(['/preview-one', '/preview-two']);
  act(() => root.unmount());
  container.remove();
});

it.each(['web', 'ios'] as const)(
  'synchronizes the visible page using the %s scroll owner',
  (os) => {
    scrollHarness.os = os;
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    const images = [
      { id: 'one', url: '/preview-one' },
      { id: 'two', url: '/preview-two' },
      { id: 'three', url: '/preview-three' },
    ] as const;
    const dots = () =>
      container
        .querySelector('[data-testid="work-gallery-dots"]')
        ?.getAttribute('aria-label');
    try {
      act(() =>
        root.render(createElement(WorkGallery, { images, label: 'Work' })),
      );
      expect(scrollHarness.layout).toBeTypeOf('function');
      act(() =>
        scrollHarness.layout?.({ nativeEvent: { layout: { width: 390 } } }),
      );
      expect(dots()).toBe('Фото 1 из 3');
      if (os === 'web') expect(scrollHarness.onScroll).toBeTypeOf('function');
      else expect(scrollHarness.onScroll).toBeUndefined();
      const event = (x: number): ScrollEvent => ({
        nativeEvent: {
          contentOffset: { x },
          // Web follows its actual resized scrollport, not an earlier layout width.
          layoutMeasurement: { width: os === 'web' ? 700 : 390 },
        },
      });
      const publish = (x: number) => {
        const handler =
          os === 'web'
            ? scrollHarness.onScroll
            : scrollHarness.onMomentumScrollEnd;
        expect(handler).toBeTypeOf('function');
        act(() => handler?.(event(x)));
      };
      publish(os === 'web' ? 700 : 390);
      expect(dots()).toBe('Фото 2 из 3');
      publish(os === 'web' ? 700 : 390);
      expect(dots()).toBe('Фото 2 из 3');
      publish(99_999);
      expect(dots()).toBe('Фото 3 из 3');
      publish(-90);
      expect(dots()).toBe('Фото 1 из 3');
    } finally {
      act(() => root.unmount());
      container.remove();
      scrollHarness.os = 'web';
    }
  },
);
