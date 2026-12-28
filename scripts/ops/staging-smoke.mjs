import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  stagingApiPaths,
  stagingWebPaths,
} from './lib/staging-smoke-routes.mjs';

class StagingSmokeError extends Error {}

function requiredOrigin(name, value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new StagingSmokeError(`${name} must be an absolute HTTP(S) origin`);
  }
  if (!['http:', 'https:'].includes(url.protocol) ||
      url.username || url.password || url.search || url.hash || url.pathname !== '/')
    throw new StagingSmokeError(`${name} must be an HTTP(S) origin without credentials, path, query or fragment`);
  return url;
}

async function request(fetchImpl, base, path) {
  try {
    return await fetchImpl(new URL(path, base), { redirect: 'manual' });
  } catch {
    throw new StagingSmokeError(`Request failed for ${path}`);
  }
}

export async function runStagingSmoke({ apiBaseUrl, webBaseUrl, fetchImpl = fetch }) {
  const api = requiredOrigin('STAGING_API_URL', apiBaseUrl);
  const web = requiredOrigin('STAGING_WEB_URL', webBaseUrl);
  for (const path of stagingApiPaths) {
    const response = await request(fetchImpl, api, path);
    if (!response.ok)
      throw new StagingSmokeError(`API ${path} returned ${response.status}`);
    if (response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json')
      throw new StagingSmokeError(`API ${path} did not return JSON`);
    try {
      const body = await response.json();
      if (body === null || typeof body !== 'object' || Array.isArray(body))
        throw new Error();
    } catch {
      throw new StagingSmokeError(`API ${path} returned invalid JSON`);
    }
  }
  for (const path of stagingWebPaths) {
    const response = await request(fetchImpl, web, path);
    if (response.ok) {
      if (response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'text/html')
        throw new StagingSmokeError(`Web ${path} did not return HTML`);
      continue;
    }
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('Location');
      try {
        const target = location && new URL(location, web);
        if (target && target.origin === web.origin && !target.username && !target.password)
          continue;
      } catch {
        // A malformed redirect is a failed smoke, not an accepted web route.
      }
    }
    throw new StagingSmokeError(`Web ${path} returned ${response.status} without a valid local redirect`);
  }
  return { status: 'ok', apiPaths: stagingApiPaths, webPaths: stagingWebPaths };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runStagingSmoke({
    apiBaseUrl: process.env.STAGING_API_URL,
    webBaseUrl: process.env.STAGING_WEB_URL,
  }).then((report) => console.log(JSON.stringify(report, null, 2)))
    .catch((error) => {
      console.error(error instanceof StagingSmokeError
        ? `Staging smoke failed: ${error.message}` : 'Staging smoke failed');
      process.exitCode = 1;
    });
}
