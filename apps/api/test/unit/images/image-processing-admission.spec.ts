import { ServiceUnavailableException } from '@nestjs/common';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { SharpImageProcessor } from '../../../src/core/media/media-pipeline';
import { withImageProcessingAdmission } from '../../../src/images/image-processing-admission';

async function png() {
  return sharp({
    create: { width: 8, height: 8, channels: 3, background: 'red' },
  })
    .png()
    .toBuffer();
}

async function holdAdmission() {
  let release!: () => void;
  let entered!: () => void;
  const enteredPromise = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const task = withImageProcessingAdmission(async () => {
    entered();
    await gate;
  });
  await enteredPromise;
  return { release: () => release(), task };
}

const processor = new SharpImageProcessor();

describe('image processing admission', () => {
  it('shares two slots across every media kind and releases them after failure', async () => {
    await expect(
      processor.process(
        { buffer: Buffer.from('broken image'), mimetype: 'image/jpeg' },
        'WORK_PHOTO',
      ),
    ).rejects.toThrow('Unsupported image type');

    const source = await png();
    const held = [await holdAdmission(), await holdAdmission()];
    try {
      for (const kind of ['AVATAR', 'STORY_PHOTO', 'WORK_PHOTO'] as const)
        await expect(
          processor.process({ buffer: source, mimetype: 'image/png' }, kind),
        ).rejects.toBeInstanceOf(ServiceUnavailableException);
    } finally {
      held.forEach((admission) => admission.release());
      await Promise.all(held.map((admission) => admission.task));
    }
    const result = await processor.process(
      { buffer: source, mimetype: 'image/png' },
      'STORY_PHOTO',
    );
    expect(result.map((item) => item.variant)).toEqual(['SOURCE', 'PREVIEW']);
  });

  it('does not consume a second slot for nested pipeline validation', async () => {
    const source = await png();
    let releaseOuter!: () => void;
    let pipelineDone!: () => void;
    const pipelineDonePromise = new Promise<void>((resolve) => {
      pipelineDone = resolve;
    });
    const outerGate = new Promise<void>((resolve) => {
      releaseOuter = resolve;
    });
    const outer = withImageProcessingAdmission(async () => {
      await processor.process(
        { buffer: source, mimetype: 'image/png' },
        'AVATAR',
      );
      pipelineDone();
      await outerGate;
    });
    try {
      await Promise.race([pipelineDonePromise, outer]);
      const sibling = await holdAdmission();
      try {
        await expect(
          withImageProcessingAdmission(async () => 'overflow'),
        ).rejects.toBeInstanceOf(ServiceUnavailableException);
      } finally {
        sibling.release();
        await sibling.task;
      }
    } finally {
      releaseOuter();
      await outer;
    }
  });
});
