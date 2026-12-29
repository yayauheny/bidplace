import { describe, expect, it } from 'vitest';
import { figmaIconStrokeWidth } from '../../../../src/components/figma/figma-icon-style';

describe('Figma icon stroke widths', () => {
  it.each([
    [23, 1.3],
    [24, 1.6],
  ])(
    'uses the captured stroke at the dock threshold: %ipx → %spx',
    (size, stroke) => {
      expect(figmaIconStrokeWidth(size)).toBeCloseTo(stroke);
    },
  );
});
