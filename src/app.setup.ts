import { ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';

const DEFAULT_CORS_ORIGINS = ['http://localhost:3012', 'http://127.0.0.1:3012'];

/**
 * Parses `TRUST_PROXY` into an Express `trust proxy` value.
 *
 * - unset, empty or `false`: proxies are not trusted and `req.ip` is the
 *   socket address (safe default for a directly exposed server).
 * - a whole number: trust that many proxy hops in front of the app.
 * - anything else: a comma-separated list of proxy addresses, subnets or the
 *   Express presets `loopback`, `linklocal` and `uniquelocal`.
 *
 * `true` is rejected on purpose: trusting every hop lets any client choose its
 * own IP through `X-Forwarded-For` and walk around the rate limiter.
 */
export function parseTrustProxy(value: string | undefined): number | string | undefined {
  const trimmed = value?.trim();
  if (!trimmed || trimmed.toLowerCase() === 'false') {
    return undefined;
  }
  if (trimmed.toLowerCase() === 'true') {
    throw new Error(
      'TRUST_PROXY=true trusts every X-Forwarded-For hop and lets clients spoof their IP. ' +
        'Set the number of proxy hops (for example 1) or the proxy addresses instead.',
    );
  }
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed);
  }
  return trimmed;
}

/**
 * Applies the HTTP configuration shared by the server and the tests:
 * proxy trust, CORS, request validation and the `/api` prefix.
 */
export function configureApp(
  app: NestExpressApplication,
  env: NodeJS.ProcessEnv = process.env,
): void {
  const trustProxy = parseTrustProxy(env.TRUST_PROXY);
  if (trustProxy !== undefined) {
    app.set('trust proxy', trustProxy);
  }

  const corsOrigins = env.CORS_ORIGIN
    ? env.CORS_ORIGIN.split(',').map((o) => o.trim())
    : DEFAULT_CORS_ORIGINS;

  app.enableCors({
    origin: corsOrigins,
    credentials: true,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  app.setGlobalPrefix('api');
}
