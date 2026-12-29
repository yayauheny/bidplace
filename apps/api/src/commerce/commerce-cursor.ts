/** A row's position is immutable even if it leaves a filtered queue between pages. */
export function olderThan(cursor: { id: string; createdAt: Date } | null) {
  return cursor
    ? {
        OR: [
          { createdAt: { lt: cursor.createdAt } },
          { createdAt: cursor.createdAt, id: { lt: cursor.id } },
        ],
      }
    : {};
}
