import {
  blackColorMap,
  designTokens,
  figmaButtonContentGap,
  figmaButtonContentHeight,
  figmaButtonInteractions,
  figmaButtonMatrixCell,
  figmaButtonSizeMetrics,
  figmaButtonTokens,
  figmaButtonVariants,
  lightColorMap,
  resolveFigmaButtonInteraction,
} from '@bidplace/design-tokens';
import { describe, expect, it } from 'vitest';

import {
  figmaButtonGradientAxis,
  figmaButtonLabelColor,
  figmaButtonScaledGradientAxis,
  figmaButtonStrokeRadius,
  figmaButtonStyle,
} from '../../../../src/components/figma/figma-button-style';

const light = lightColorMap;

describe('figma button matrix', () => {
  it('uses the shared creation action shadow without changing other buttons', () => {
    expect(
      figmaButtonStyle('solid', 'idle', 'creationAction', light).boxShadow,
    ).toBe(designTokens.shadow.primaryAction);
    expect(
      figmaButtonStyle('solid', 'idle', 'matrix', light),
    ).not.toHaveProperty('boxShadow');
  });
  it('prioritizes disabled over pressed and hover', () => {
    expect(
      resolveFigmaButtonInteraction({
        inactive: true,
        hovered: true,
        pressed: true,
      }),
    ).toBe('disabled');
    expect(
      resolveFigmaButtonInteraction({
        inactive: false,
        hovered: true,
        pressed: true,
      }),
    ).toBe('pressed');
    expect(
      resolveFigmaButtonInteraction({
        inactive: false,
        hovered: true,
        pressed: false,
      }),
    ).toBe('hover');
  });

  it('leaves the shell unclipped in every interaction', () => {
    for (const variant of figmaButtonVariants) {
      for (const interaction of figmaButtonInteractions) {
        const style = figmaButtonStyle(variant, interaction, 'matrix', light);
        expect('overflow' in style).toBe(false);
      }
    }
  });

  it('keeps auth and nickname suggestion heights on the shared padding formula', () => {
    expect(figmaButtonContentHeight()).toBe(43);
    expect(figmaButtonContentHeight('creationAction')).toBe(55);
    expect(figmaButtonContentHeight('auth')).toBe(
      designTokens.auth.actionHeight,
    );
    expect(figmaButtonContentHeight('auth')).toBe(
      designTokens.auth.resendHeight,
    );
    expect(figmaButtonContentHeight('suggestion')).toBe(
      designTokens.auth.suggestionHeight,
    );
    const auth = figmaButtonStyle('solid', 'idle', 'auth', light);
    expect(auth.paddingHorizontal).toBe(
      figmaButtonTokens.metrics.paddingX +
        figmaButtonTokens.metrics.strokeWidth,
    );
    expect(auth.paddingVertical).toBe(
      designTokens.space.x3 + figmaButtonTokens.metrics.strokeWidth,
    );
    expect(auth.backgroundColor).toBe('transparent');
    expect(auth.opacity).toBe(1);
    const suggestion = figmaButtonStyle('outline', 'idle', 'suggestion', light);
    expect(suggestion.paddingHorizontal).toBe(
      designTokens.auth.suggestionX + figmaButtonTokens.metrics.strokeWidth,
    );
    expect(suggestion.paddingVertical).toBe(
      designTokens.auth.suggestionY + figmaButtonTokens.metrics.strokeWidth,
    );
    expect(suggestion.borderRadius).toBe(figmaButtonTokens.metrics.radius);
  });

  it('uses a 43px trailing-icon size without changing event', () => {
    const compact = figmaButtonStyle('solid', 'idle', 'compactIcon', light);
    expect(figmaButtonContentHeight('compactIcon')).toBe(43);
    expect(compact.paddingHorizontal).toBe(
      figmaButtonTokens.metrics.paddingX +
        figmaButtonTokens.metrics.strokeWidth,
    );
    expect(compact.paddingRight).toBe(
      designTokens.space.x2 + figmaButtonTokens.metrics.strokeWidth,
    );
    expect(compact.paddingVertical).toBe(
      figmaButtonTokens.metrics.paddingY +
        figmaButtonTokens.metrics.strokeWidth,
    );
    expect(figmaButtonSizeMetrics('compactIcon').typography).toEqual(
      figmaButtonTokens.typography,
    );
    expect(figmaButtonContentGap('compactIcon')).toBe(2);
    const event = figmaButtonStyle('solid', 'idle', 'event', light);
    expect(figmaButtonContentHeight('event')).toBe(47);
    expect(event.paddingHorizontal).toBe(
      16 + figmaButtonTokens.metrics.strokeWidth,
    );
    expect(event.paddingVertical).toBe(
      10 + figmaButtonTokens.metrics.strokeWidth,
    );
    expect(event).not.toHaveProperty('paddingRight');
    expect(figmaButtonContentGap('event')).toBe(2);
    expect(figmaButtonContentGap('matrix')).toBe(designTokens.space.x2);
  });

  it('uses shared metrics and label colors', () => {
    const idle = figmaButtonStyle('solid', 'idle', 'matrix', light);
    expect(idle.paddingHorizontal).toBe(
      figmaButtonTokens.metrics.paddingX +
        figmaButtonTokens.metrics.strokeWidth,
    );
    expect(idle.paddingVertical).toBe(
      figmaButtonTokens.metrics.paddingY +
        figmaButtonTokens.metrics.strokeWidth,
    );
    expect(idle.borderRadius).toBe(figmaButtonTokens.metrics.radius);
    expect(figmaButtonLabelColor('solid', 'matrix', light)).toBe(
      light.onAction,
    );
    expect(figmaButtonLabelColor('outline', 'matrix', light)).toBe(
      light.inkStrong,
    );
  });

  it('maps solid disabled fill and radius from export node 292:5054', () => {
    const cell = figmaButtonMatrixCell('solid', 'disabled', light);
    expect(cell.fill).toBe(light.solidDisabled);
    expect(cell.borderRadius).toBe(
      figmaButtonTokens.metrics.disabledSolidRadius,
    );
  });

  it('keeps gradient stroke axes aligned with fallbacks/001-292_5058.svg', () => {
    expect(figmaButtonGradientAxis('outline', light)).toMatchObject({
      x1: 0,
      y1: 0,
      x2: 88.232,
      y2: 20.724,
      start: '#D1D1D1',
      end: '#EBEBEB',
    });
    expect(figmaButtonGradientAxis('solid', light)).toMatchObject({
      x1: 0,
      y1: 0,
      x2: 84.791,
      y2: 39.1182,
      start: '#2A2A2A',
      end: '#585858',
    });
  });

  it('uses one capsule stroke radius for both axes', () => {
    const { strokeWidth, radius, sampleWidth, sampleHeight } =
      figmaButtonTokens.metrics;
    expect(
      figmaButtonStrokeRadius({
        borderRadius: radius,
        width: sampleWidth,
        height: sampleHeight,
        strokeWidth,
      }),
    ).toBe(21.25);
    expect(
      figmaButtonStrokeRadius({
        borderRadius: radius,
        width: 136,
        height: sampleHeight,
        strokeWidth,
      }),
    ).toBe((sampleHeight - strokeWidth) / 2);
  });

  it('scales the sample gradient axis with the measured button', () => {
    const { sampleWidth, sampleHeight } = figmaButtonTokens.metrics;
    expect(
      figmaButtonScaledGradientAxis('solid', sampleWidth, sampleHeight, light),
    ).toMatchObject({
      x2: 84.791,
      y2: 39.1182,
    });
    const wide = figmaButtonScaledGradientAxis(
      'solid',
      136,
      sampleHeight,
      light,
    );
    expect(wide.x2).toBeCloseTo(84.791 * (136 / sampleWidth));
    expect(wide.y2).toBeCloseTo(39.1182);
    const outline = figmaButtonScaledGradientAxis(
      'outline',
      141,
      sampleHeight,
      light,
    );
    expect(outline.x2).toBeCloseTo(88.232 * (141 / sampleWidth));
    expect(outline.y2).toBeCloseTo(20.724);
  });

  it('uses the active palette for the solid and pressed ghost controls', () => {
    for (const palette of [lightColorMap, blackColorMap]) {
      expect(figmaButtonMatrixCell('solid', 'idle', palette)).toMatchObject({
        fill: palette.inkStrong,
        labelColor: palette.onAction,
      });
      expect(figmaButtonGradientAxis('solid', palette).start).toBe(
        palette.solidBorderGradientStart,
      );
      expect(figmaButtonMatrixCell('ghost', 'pressed', palette)).toMatchObject({
        fill: palette.canvas,
        labelColor: palette.inkStrong,
        overlay: palette.overlayOnLight,
        strokeMode: 'none',
        pressedGhostInset: true,
      });
    }
  });
});
