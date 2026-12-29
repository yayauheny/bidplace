import { basename, join } from 'node:path';

/** Redirect only packaged legal Markdown; all other fs reads use the real implementation. */
export function legalFixtureFs(
  actual: typeof import('node:fs'),
  directory: () => string,
) {
  function redirect<T>(filename: T): T | string {
    return typeof filename === 'string' &&
      /[/\\]apps[/\\]api[/\\]src[/\\]auth[/\\]legal[/\\][^/\\]+\.md$/.test(
        filename,
      )
      ? join(directory(), basename(filename))
      : filename;
  }
  return {
    ...actual,
    existsSync: (filename: Parameters<typeof actual.existsSync>[0]) =>
      actual.existsSync(redirect(filename)),
    readFileSync: ((
      filename: Parameters<typeof actual.readFileSync>[0],
      options?: Parameters<typeof actual.readFileSync>[1],
    ) =>
      actual.readFileSync(
        redirect(filename),
        options,
      )) as typeof actual.readFileSync,
  };
}
