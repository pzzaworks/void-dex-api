import { Controller, Get } from '@nestjs/common';
import { MODULE_METADATA } from '@nestjs/common/constants';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../app.module';
import { configureApp, parseTrustProxy } from '../../app.setup';
import { HealthController } from '../../modules/health/health.controller';
import { RATE_LIMIT_MAX_REQUESTS, RateLimitModule } from './rate-limit.module';

@Controller('ping')
class PingController {
  @Get()
  ping() {
    return { ok: true };
  }
}

async function createApp(env: NodeJS.ProcessEnv = {}): Promise<{
  app: NestExpressApplication;
  baseUrl: string;
}> {
  const moduleRef = await Test.createTestingModule({
    imports: [RateLimitModule],
    controllers: [PingController, HealthController],
  }).compile();

  const app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
  configureApp(app, env);
  await app.listen(0, '127.0.0.1');
  return { app, baseUrl: `${await app.getUrl()}/api` };
}

async function exhaustLimit(url: string, headers: Record<string, string> = {}): Promise<void> {
  for (let i = 0; i < RATE_LIMIT_MAX_REQUESTS; i++) {
    const res = await fetch(url, { headers });
    expect(res.status).toBe(200);
  }
}

describe('RateLimitModule', () => {
  let app: NestExpressApplication | undefined;

  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  it('is registered in the application module', () => {
    const imports: unknown[] = Reflect.getMetadata(MODULE_METADATA.IMPORTS, AppModule);
    expect(imports).toContain(RateLimitModule);
  });

  it('rejects requests over the limit with 429', async () => {
    const created = await createApp();
    app = created.app;

    await exhaustLimit(`${created.baseUrl}/ping`);
    const res = await fetch(`${created.baseUrl}/ping`);

    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBeTruthy();
  });

  it('never limits the health check', async () => {
    const created = await createApp();
    app = created.app;

    await exhaustLimit(`${created.baseUrl}/ping`);
    expect((await fetch(`${created.baseUrl}/ping`)).status).toBe(429);

    for (let i = 0; i < RATE_LIMIT_MAX_REQUESTS + 5; i++) {
      const res = await fetch(`${created.baseUrl}/health`);
      expect(res.status).toBe(200);
    }
  });

  it('ignores X-Forwarded-For when no proxy is trusted', async () => {
    const created = await createApp();
    app = created.app;

    for (let i = 0; i < RATE_LIMIT_MAX_REQUESTS; i++) {
      const res = await fetch(`${created.baseUrl}/ping`, {
        headers: { 'X-Forwarded-For': `198.51.100.${i}` },
      });
      expect(res.status).toBe(200);
    }
    const spoofed = await fetch(`${created.baseUrl}/ping`, {
      headers: { 'X-Forwarded-For': '198.51.100.250' },
    });

    expect(spoofed.status).toBe(429);
  });

  it('tracks each client separately behind a trusted proxy', async () => {
    const created = await createApp({ TRUST_PROXY: '1' });
    app = created.app;
    const url = `${created.baseUrl}/ping`;

    await exhaustLimit(url, { 'X-Forwarded-For': '203.0.113.1' });

    const sameClient = await fetch(url, { headers: { 'X-Forwarded-For': '203.0.113.1' } });
    const otherClient = await fetch(url, { headers: { 'X-Forwarded-For': '203.0.113.2' } });

    expect(sameClient.status).toBe(429);
    expect(otherClient.status).toBe(200);
  });
});

describe('parseTrustProxy', () => {
  it.each([undefined, '', '  ', 'false', 'FALSE'])('does not trust proxies for %p', (value) => {
    expect(parseTrustProxy(value)).toBeUndefined();
  });

  it('parses a hop count', () => {
    expect(parseTrustProxy('2')).toBe(2);
  });

  it('passes proxy addresses and presets through', () => {
    expect(parseTrustProxy('loopback, 172.16.0.0/12')).toBe('loopback, 172.16.0.0/12');
  });

  it('refuses to trust every hop', () => {
    expect(() => parseTrustProxy('true')).toThrow(/TRUST_PROXY=true/);
  });
});
