import type { Page } from '@playwright/test';

type CapturedFile = {
  sequence: number;
  width: number;
  height: number;
  bytesLength: number;
  url?: string;
  name: string;
  type: string;
  signature: number[];
  text: string;
};

// Capture the OS handoff only. The app still fetches assets and renders the real canvas.
export async function installShareCapture(page: Page) {
  await page.evaluate(() => {
    const painted: string[] = [];
    let sequence = 0;
    const fill = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (
      text,
      x,
      y,
      maxWidth,
    ) {
      painted.push(text);
      if (maxWidth === undefined) return fill.call(this, text, x, y);
      return fill.call(this, text, x, y, maxWidth);
    };
    Object.defineProperty(navigator, 'canShare', {
      configurable: true,
      value: () => true,
    });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (data: ShareData) => {
        const file = data.files?.[0];
        if (!file) throw new Error('Expected the app to share a file');
        const source = URL.createObjectURL(file);
        const image = new Image();
        try {
          image.src = source;
          await image.decode();
        } finally {
          URL.revokeObjectURL(source);
        }
        const captured: CapturedFile = {
          sequence: ++sequence,
          width: image.naturalWidth,
          height: image.naturalHeight,
          bytesLength: file.size,
          url: data.url,
          name: file.name,
          type: file.type,
          signature: Array.from(
            new Uint8Array(await file.slice(0, 8).arrayBuffer()),
          ),
          text: painted.splice(0).join(' '),
        };
        Reflect.set(window, '__bidplaceSharedFile', captured);
      },
    });
  });
}

export function readSharedFile(page: Page): Promise<CapturedFile | null> {
  return page.evaluate(
    () => Reflect.get(window, '__bidplaceSharedFile') ?? null,
  );
}
