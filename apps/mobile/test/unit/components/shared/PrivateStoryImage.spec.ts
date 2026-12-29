/**
 * @vitest-environment jsdom
 */
import { act, createElement, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const api = vi.hoisted(() => ({ getImage: vi.fn() }));

vi.mock('../../../../src/providers/api-provider', () => ({
  useApiClient: () => ({ images: api }),
}));
vi.mock('react-native', () => ({
  Platform: { OS: 'web' },
  View: ({ children }: { children?: ReactNode }) =>
    createElement('div', null, children),
}));
vi.mock('expo-image', () => ({
  Image: ({ source }: { source: { uri: string } }) =>
    createElement('img', { src: source.uri, alt: 'story image' }),
}));
vi.mock('../../../../src/components/ui', () => ({
  AppText: ({ children }: { children?: ReactNode }) =>
    createElement('span', null, children),
  SecondaryButton: ({
    label,
    onPress,
  }: {
    label: string;
    onPress: () => void;
  }) => createElement('button', { type: 'button', onClick: onPress }, label),
}));

import { PrivateStoryImage } from '../../../../src/components/shared/PrivateStoryImage';

describe('private Work Story preview', () => {
  it('lets the user retry a pending media derivative without exposing an unauthenticated URL', async () => {
    api.getImage
      .mockReset()
      .mockRejectedValueOnce(new Error('preview not delivered'))
      .mockResolvedValueOnce(new Blob(['preview'], { type: 'image/webp' }));
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:private-preview');
    URL.revokeObjectURL = vi.fn();
    const container = document.createElement('div');
    const root = createRoot(container);
    try {
      await act(async () => {
        root.render(
          createElement(PrivateStoryImage, {
            mediaAssetId: 'asset-id',
            authEpoch: 1,
            label: 'Фото',
            style: { width: 120, height: 90 },
          }),
        );
        await Promise.resolve();
      });
      expect(container.textContent).toContain('Фото недоступно');
      await act(async () => {
        container.querySelector('button')?.click();
        await Promise.resolve();
      });
      expect(api.getImage).toHaveBeenCalledTimes(2);
      expect(container.querySelector('img')?.getAttribute('src')).toBe(
        'blob:private-preview',
      );
    } finally {
      act(() => root.unmount());
      URL.createObjectURL = originalCreate;
      URL.revokeObjectURL = originalRevoke;
    }
  });
});
