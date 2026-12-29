import { describe, expect, it } from 'vitest';

import {
  presentEnum,
  productStatusLabels,
  sellerStatusLabels,
} from '../../../src/lib/presentation';

describe('presentation adapters', () => {
  it('shows the localized label for a known status', () => {
    expect(
      presentEnum('DRAFT', sellerStatusLabels, 'Неизвестный статус продавца'),
    ).toBe('Черновик');
  });

  it.each([
    ['Неизвестный статус продавца', sellerStatusLabels],
    ['Неизвестный статус предмета', productStatusLabels],
  ] as const)(
    'shows the caller-provided fallback %s instead of a raw enum',
    (fallback, labels) => {
      expect(presentEnum('FUTURE_STATUS', labels, fallback)).toBe(fallback);
    },
  );
});
