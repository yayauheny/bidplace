type Versioned = { id: string; contentVersion: number };

export function keepCurrentContent<T extends Versioned>(
  previous: T | undefined,
  incoming: T,
): T {
  return previous?.id === incoming.id &&
    previous.contentVersion > incoming.contentVersion
    ? previous
    : incoming;
}

export function canEditCurrentContent(status: string | undefined) {
  return status === undefined || status === 'DRAFT';
}

export function draftBase(content: Versioned): string {
  return `${content.id}:${content.contentVersion}`;
}

export function sameContentVersion(
  content: Versioned,
  base: string | null,
): boolean {
  return draftBase(content) === base;
}

/** A successful POST can be an idempotent read of a newer existing resource.
 * Never derive permission to PATCH from that response alone. */
export function acceptCreatedContent(
  content: { status: string; contentVersion: number },
  submitted: object,
  returned: object,
) {
  return (
    content.status === 'DRAFT' &&
    Object.entries(submitted).every(([key, value]) =>
      Object.is(value, (returned as Record<string, unknown>)[key]),
    )
  );
}
