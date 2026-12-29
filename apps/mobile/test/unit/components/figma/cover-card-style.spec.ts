import { beforeAll, describe, expect, it, vi } from 'vitest';

import { designTokens } from '@bidplace/design-tokens';

vi.mock('react-native', () => ({
  Platform: { OS: 'web' },
}));

let coverArtworkFrameStyle: typeof import('../../../../src/components/figma/cover-card-style').coverArtworkFrameStyle;
let coverFrostZoneStyle: typeof import('../../../../src/components/figma/cover-card-style').coverFrostZoneStyle;
let coverCardFrameStyle: typeof import('../../../../src/components/figma/cover-card-style').coverCardFrameStyle;

describe('coverCardFrameStyle', () => {
  beforeAll(async () => {
    ({ coverArtworkFrameStyle, coverCardFrameStyle, coverFrostZoneStyle } =
      await import('../../../../src/components/figma/cover-card-style'));
  });

  it('clips the lower frost corners without rounding the top name scrim', () => {
    expect(coverFrostZoneStyle()).toMatchObject({ borderTopLeftRadius: designTokens.radius.overlay, borderTopRightRadius: designTokens.radius.overlay, overflow: 'hidden' });
    expect(coverFrostZoneStyle('top')).not.toHaveProperty('borderTopLeftRadius');
  });

  it('keeps the default author card on the shared cover aspect ratio', () => {
    expect(
      coverCardFrameStyle('author', undefined, undefined, designTokens.color),
    ).toMatchObject({
      width: '100%',
      aspectRatio: designTokens.size.coverWidth / designTokens.size.coverHeight,
      borderRadius: designTokens.radius.authorCover,
    });
  });

  it('occupies an explicit Frame 47 box without scaling', () => {
    expect(
      coverCardFrameStyle(
        'author',
        { width: 322, height: 430 },
        undefined,
        designTokens.color,
      ),
    ).toMatchObject({
      width: 322,
      height: 430,
      borderRadius: designTokens.radius.authorCover,
    });
    expect(
      coverCardFrameStyle(
        'author',
        { width: 322, height: 430 },
        undefined,
        designTokens.color,
      ).aspectRatio,
    ).toBeUndefined();
  });

  it('lets the Home fan use Frame 47 radius without changing catalog cards', () => {
    expect(
      coverCardFrameStyle(
        'author',
        { width: 322, height: 430 },
        24,
        designTokens.color,
      ),
    ).toMatchObject({
      width: 322,
      height: 430,
      borderRadius: 24,
      overflow: 'hidden',
    });
    expect(
      coverCardFrameStyle('author', undefined, undefined, designTokens.color)
        .borderRadius,
    ).toBe(designTokens.radius.authorCover);
  });

  it('clips the artwork layer to the same fan radius and can stay unscaled', () => {
    expect(coverArtworkFrameStyle(false, 24)).toMatchObject({
      borderRadius: 24,
      overflow: 'hidden',
      transform: [{ scale: 1 }],
    });
    expect(coverArtworkFrameStyle(true).borderRadius).toBeUndefined();
  });
});
