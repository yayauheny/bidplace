import { SESSION_BINDING_HEADER } from '@bidplace/contracts';
import { NestFactory } from '@nestjs/core';
import type { INestApplication } from '@nestjs/common';

import { configureHttpApp } from '../../src/bootstrap';
import { syntheticServerEnv } from '../../src/core/config/synthetic-server-env';

export type HttpTestApp = {
  app: INestApplication;
  baseUrl: string;
  close: () => Promise<void>;
};

export async function createHttpTestApp(
  databaseUrl: string,
  corsOrigin = 'http://localhost:8081',
  options: { env?: NodeJS.ProcessEnv; port?: number; logErrors?: boolean } = {},
): Promise<HttpTestApp> {
  const url = new URL(databaseUrl);
  const socket = url.searchParams.get('host');
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
      (socket !== null && !socket.startsWith('/')) ||
      !/^(?:itest_|auth_browser_)[a-f0-9]+$/.test(url.searchParams.get('schema') ?? ''))
    throw new Error('HTTP tests require a helper-owned disposable database schema');
  const previous = process.env.DATABASE_URL;
  process.env.DATABASE_URL = databaseUrl;
  // Tests use explicit synthetic config, never the developer's dotenv or real providers.
  const restoreDatabaseUrl = () => {
    if (previous === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previous;
  };
  let app: INestApplication | undefined;
  try {
    const env = syntheticServerEnv({
      ...options.env,
      NODE_ENV: 'test',
      APP_ENV: 'local',
      DATABASE_URL: databaseUrl,
      CORS_ORIGIN: corsOrigin,
      TRUST_PROXY: 'true',
      MEDIA_STORAGE_PROVIDER: 'local',
      TEST_EMAIL_BYPASS: 'false',
      TURNSTILE_VERIFIER: 'test',
      TURNSTILE_HOSTNAME: 'localhost',
    });
    const { AppModule } = await import('../../src/app.module');
    app = await NestFactory.create(AppModule.forRoot(env), {
      logger: options.logErrors ? ['error'] : false,
      abortOnError: false,
    });
    configureHttpApp(app, env);
    await app.listen(options.port ?? 0, '127.0.0.1');
    const runningApp = app;
    return {
      app: runningApp,
      baseUrl: await runningApp.getUrl(),
      close: async () => {
        try {
          await runningApp.close();
        } finally {
          restoreDatabaseUrl();
        }
      },
    };
  } catch (error) {
    try {
      await app?.close();
    } finally {
      restoreDatabaseUrl();
    }
    throw error;
  }
}

export type HttpRequestInit = Omit<RequestInit, 'body'> & {
  body?: RequestInit['body'] | Record<string, unknown>;
};

export class HttpTestClient {
  private readonly cookies = new Map<string, string>();
  private sessionBinding: string | null = null;

  constructor(
    private readonly baseUrl: string,
    private readonly origin?: string,
    private readonly forwardedFor?: string,
  ) {}

  async request(path: string, init: HttpRequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    const cookie = this.cookieHeader();

    if (cookie) headers.set('cookie', cookie);
    if (this.sessionBinding && !headers.has(SESSION_BINDING_HEADER))
      headers.set(SESSION_BINDING_HEADER, this.sessionBinding);
    headers.set('origin', this.origin ?? 'http://localhost:8081');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(init.method ?? 'GET'))
      headers.set('X-Bidplace-Request', '1');
    if (this.forwardedFor) headers.set('x-forwarded-for', this.forwardedFor);

    let body = init.body;
    if (
      body &&
      typeof body === 'object' &&
      !(body instanceof ArrayBuffer) &&
      !(body instanceof Blob) &&
      !(body instanceof FormData) &&
      !(body instanceof URLSearchParams)
    ) {
      headers.set('content-type', 'application/json');
      body = JSON.stringify(body);
    }

    const response = await fetch(new URL(`/api${path}`, this.baseUrl), {
      ...init,
      headers,
      body: (body ?? null) as NonNullable<RequestInit['body']> | null,
    });

    if (response.ok && response.headers.has(SESSION_BINDING_HEADER))
      this.sessionBinding = response.headers.get(SESSION_BINDING_HEADER);
    if (response.ok && path === '/auth/logout') this.sessionBinding = null;
    this.storeCookies(response);
    return response;
  }

  get(path: string, init?: HttpRequestInit): Promise<Response> {
    return this.request(path, { ...init, method: 'GET' });
  }

  post(path: string, body?: HttpRequestInit['body']): Promise<Response> {
    return this.request(path, { method: 'POST', body });
  }

  patch(path: string, body?: HttpRequestInit['body']): Promise<Response> {
    return this.request(path, { method: 'PATCH', body });
  }

  put(path: string, body?: HttpRequestInit['body']): Promise<Response> {
    return this.request(path, { method: 'PUT', body });
  }

  delete(path: string): Promise<Response> {
    return this.request(path, { method: 'DELETE' });
  }

  setCookie(name: string, value: string): void {
    this.cookies.set(name, value);
  }

  cookie(name: string): string | undefined {
    return this.cookies.get(name);
  }

  private cookieHeader(): string {
    return [...this.cookies.entries()]
      .map(([name, value]) => `${name}=${value}`)
      .join('; ');
  }

  private storeCookies(response: Response): void {
    for (const setCookie of response.headers.getSetCookie()) {
      const [pair = '', ...attributes] = setCookie.split(';');
      const separator = pair.indexOf('=');
      if (separator < 1) continue;

      const name = pair.slice(0, separator).trim();
      const value = pair.slice(separator + 1).trim();
      const maxAge = attributes.find((attribute) =>
        attribute.trim().toLowerCase().startsWith('max-age='),
      );

      if (maxAge?.trim().toLowerCase() === 'max-age=0' || value === '') {
        this.cookies.delete(name);
        if (name === 'bidplace_session') this.sessionBinding = null;
      } else {
        this.cookies.set(name, value);
      }
    }
  }
}

export async function responseJson(response: Response): Promise<unknown> {
  return response.json();
}
