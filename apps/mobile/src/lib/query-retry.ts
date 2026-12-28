import { ApiClientError } from '@bidplace/api-client';

const nonRetryableKinds = new Set([
  'bad_request',
  'validation',
  'unauthorized',
  'forbidden',
  'not_found',
  'conflict',
]);

export function retryTransientPublicQuery(
  failureCount: number,
  error: unknown,
): boolean {
  if (error instanceof Error && error.name === 'AbortError') {
    return false;
  }

  if (error instanceof ApiClientError && nonRetryableKinds.has(error.kind)) {
    return false;
  }

  return failureCount < 2;
}

// A server denial is authoritative even when a previous public payload is cached.
export function publicContentUnavailable(error: unknown): boolean {
  return (
    error instanceof ApiClientError &&
    (error.status === 403 ||
      error.status === 404 ||
      error.kind === 'forbidden' ||
      error.kind === 'not_found')
  );
}
