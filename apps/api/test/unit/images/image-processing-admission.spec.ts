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
  it('releases a slot after failure so later work can enter', async () => {
    await expect(
      processor.process(
        { buffer: Buffer.from('broken image'), mimetype: 'image/jpeg' },
        'WORK_PHOTO',
      ),
    ).rejects.toThrow('Unsupported image type');

    const held = [await holdAdmission(), await holdAdmission()];
    await expect(
      withImageProcessingAdmission(async () => 'busy'),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    held.forEach((admission) => admission.release());
    await Promise.all(held.map((admission) => admission.task));

    const source = await png();
    const result = await processor.process(
      { buffer: source, mimetype: 'image/png' },
      'STORY_PHOTO',
    );
    expect(result.map((item) => item.variant)).toEqual(['SOURCE', 'PREVIEW']);
    expect(result[0]?.mimeType).toBe('image/webp');
  });

  it('shares one admission across avatar, story, and work processing', async () => {
    const source = await png();
    const held = [await holdAdmission(), await holdAdmission()];
    await expect(
      processor.process({ buffer: source, mimetype: 'image/png' }, 'AVATAR'),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    held.forEach((admission) => admission.release());
    await Promise.all(held.map((admission) => admission.task));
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
    await pipelineDonePromise;
    const sibling = await holdAdmission();
    await expect(
      withImageProcessingAdmission(async () => 'overflow'),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    sibling.release();
    await sibling.task;
    releaseOuter();
    await outer;
  });
});
