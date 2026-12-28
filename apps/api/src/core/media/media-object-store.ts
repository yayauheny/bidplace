import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, link, unlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import type { RawImageUpload } from '../../images/image-upload-policy';
import type { MediaTier } from '@bidplace/database';
import type { ServerEnv } from '../config';

export type StoredMedia = { bytes: Uint8Array; mimeType: string };
export type MediaIdentity = {
  sha256: string;
  byteLength: number;
  mimeType: string;
};
export function mediaInputChecksum(file: RawImageUpload) {
  return mediaChecksum(file.buffer);
}
export function mediaChecksum(bytes: Uint8Array) {
  return createHash('sha256').update(bytes).digest('hex');
}
export abstract class MediaObjectStore {
  abstract get(
    tier: MediaTier,
    key: string,
    signal?: AbortSignal,
  ): Promise<StoredMedia | null>;
  abstract head(
    tier: MediaTier,
    key: string,
    signal?: AbortSignal,
  ): Promise<MediaIdentity | null>;
  abstract put(
    tier: MediaTier,
    key: string,
    value: StoredMedia,
    identity: MediaIdentity,
    signal?: AbortSignal,
  ): Promise<void>;
  abstract delete(
    tier: MediaTier,
    key: string,
    signal?: AbortSignal,
  ): Promise<void>;
}
function boundedIo(signal?: AbortSignal) {
  const own = AbortSignal.timeout(30_000);
  return signal ? AbortSignal.any([signal, own]) : own;
}
function missing(error: unknown) {
  return (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    ['NoSuchKey', 'NotFound'].includes(String(error.name))
  );
}
export class S3MediaObjectStore extends MediaObjectStore {
  private readonly client: S3Client;
  constructor(private readonly env: ServerEnv) {
    super();
    if (
      !env.S3_BUCKET ||
      !env.S3_PUBLIC_BUCKET ||
      env.S3_BUCKET === env.S3_PUBLIC_BUCKET
    )
      throw new Error('Distinct private/public buckets are required');
    this.client = new S3Client({
      endpoint: env.S3_ENDPOINT!,
      region: env.S3_REGION!,
      forcePathStyle: true,
      maxAttempts: 2,
      credentials: {
        accessKeyId: env.S3_ACCESS_KEY_ID!,
        secretAccessKey: env.S3_SECRET_ACCESS_KEY!,
      },
    });
  }
  private bucket(tier: MediaTier, key: string) {
    assertMediaKey(tier, key);
    return tier === 'PRIVATE'
      ? this.env.S3_BUCKET!
      : this.env.S3_PUBLIC_BUCKET!;
  }
  async get(
    tier: MediaTier,
    key: string,
    signal?: AbortSignal,
  ): Promise<StoredMedia | null> {
    const deadline = boundedIo(signal);
    deadline.throwIfAborted();
    try {
      const result = await this.client.send(
        new GetObjectCommand({ Bucket: this.bucket(tier, key), Key: key }),
        { abortSignal: deadline },
      );
      if (!result.Body) throw new Error('Missing media body');
      const body = result.Body;
      if ((result.ContentLength ?? 0) > 5 * 1024 * 1024) {
        if ('destroy' in body && typeof body.destroy === 'function')
          body.destroy();
        throw new Error('Stored image exceeds maximum size');
      }
      const abort = () => {
        if ('destroy' in body && typeof body.destroy === 'function')
          body.destroy(new Error('Media read aborted'));
      };
      deadline.addEventListener('abort', abort, { once: true });
      try {
        deadline.throwIfAborted();
        const bytes = await body.transformToByteArray();
        deadline.throwIfAborted();
        if (bytes.length > 5 * 1024 * 1024)
          throw new Error('Stored image exceeds maximum size');
        return {
          bytes,
          mimeType: result.ContentType ?? 'application/octet-stream',
        };
      } finally {
        deadline.removeEventListener('abort', abort);
      }
    } catch (error) {
      if (missing(error)) return null;
      throw error;
    }
  }
  async head(
    tier: MediaTier,
    key: string,
    signal?: AbortSignal,
  ): Promise<MediaIdentity | null> {
    const deadline = boundedIo(signal);
    deadline.throwIfAborted();
    try {
      const result = await this.client.send(
        new HeadObjectCommand({ Bucket: this.bucket(tier, key), Key: key }),
        { abortSignal: deadline },
      );
      return {
        sha256: result.Metadata?.sha256 ?? '',
        byteLength: result.ContentLength ?? -1,
        mimeType: result.ContentType ?? '',
      };
    } catch (error) {
      if (missing(error)) return null;
      throw error;
    }
  }
  async put(
    tier: MediaTier,
    key: string,
    value: StoredMedia,
    identity: MediaIdentity,
    signal?: AbortSignal,
  ) {
    const deadline = boundedIo(signal);
    deadline.throwIfAborted();
    await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket(tier, key),
        Key: key,
        Body: value.bytes,
        ContentType: value.mimeType,
        Metadata: { sha256: identity.sha256 },
        IfNoneMatch: '*',
        CacheControl:
          tier === 'PUBLIC'
            ? 'public, max-age=0, must-revalidate, s-maxage=300'
            : 'private, no-store',
      }),
      { abortSignal: deadline },
    );
  }
  async delete(tier: MediaTier, key: string, signal?: AbortSignal) {
    const deadline = boundedIo(signal);
    deadline.throwIfAborted();
    await this.client.send(
      new DeleteObjectCommand({ Bucket: this.bucket(tier, key), Key: key }),
      { abortSignal: deadline },
    );
  }
}

function assertMediaKey(tier: MediaTier, key: string) {
  if (
    !/^assets\/[a-f0-9-]{36}\/(source\.(jpeg|png|webp)|p2\/preview\.webp|g[1-9][0-9]*\/p2\/(preview|full)\.webp)$/.test(
      key,
    )
  )
    throw new Error('Invalid media key');
  if ((tier === 'PUBLIC') !== /\/g[1-9][0-9]*\//.test(key))
    throw new Error('SOURCE cannot be public');
}

function isMissingFile(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'ENOENT'
  );
}

export function localMediaDirectory(databaseUrl: string): string {
  return join(
    tmpdir(),
    'bidplace-mvp-media',
    mediaChecksum(Buffer.from(databaseUrl)),
  );
}

/** Local-only durable temp files; never enabled for deployed profiles. */
export class LocalMediaObjectStore extends MediaObjectStore {
  constructor(readonly root: string) {
    super();
  }
  static forDatabase(url: string) {
    return new LocalMediaObjectStore(localMediaDirectory(url));
  }
  private path(tier: MediaTier, key: string) {
    assertMediaKey(tier, key);
    return join(this.root, tier, key);
  }
  async get(
    tier: MediaTier,
    key: string,
    signal?: AbortSignal,
  ): Promise<StoredMedia | null> {
    try {
      const bytes = await readFile(this.path(tier, key), { signal });
      const extension = key.split('.').at(-1);
      return { bytes, mimeType: 'image/' + extension };
    } catch (error) {
      if (isMissingFile(error)) return null;
      throw error;
    }
  }
  async head(
    tier: MediaTier,
    key: string,
    signal?: AbortSignal,
  ): Promise<MediaIdentity | null> {
    const file = await this.get(tier, key, signal);
    return (
      file && {
        sha256: mediaChecksum(file.bytes),
        byteLength: file.bytes.length,
        mimeType: file.mimeType,
      }
    );
  }
  async put(
    tier: MediaTier,
    key: string,
    value: StoredMedia,
    identity: MediaIdentity,
    signal?: AbortSignal,
  ) {
    if (
      mediaChecksum(value.bytes) !== identity.sha256 ||
      value.bytes.length !== identity.byteLength ||
      value.mimeType !== identity.mimeType
    )
      throw new Error('Invalid media checksum');
    const path = this.path(tier, key);
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    const temporary = path + '.' + randomUUID();
    try {
      await writeFile(temporary, value.bytes, {
        mode: 0o600,
        flag: 'wx',
        signal,
      });
      signal?.throwIfAborted();
      await link(temporary, path);
    } catch (error) {
      await removeFileIfPresent(temporary);
      throw error;
    }
    await removeFileIfPresent(temporary);
  }
  async delete(tier: MediaTier, key: string, signal?: AbortSignal) {
    signal?.throwIfAborted();
    await removeFileIfPresent(this.path(tier, key));
  }
}
async function removeFileIfPresent(path: string) {
  try {
    await unlink(path);
  } catch (error) {
    if (!isMissingFile(error)) throw error;
  }
}
