import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';

/** Requests allowed per client IP within one window. */
export const RATE_LIMIT_MAX_REQUESTS = 100;

/** Length of the rate limit window in milliseconds. */
export const RATE_LIMIT_WINDOW_MS = 60_000;

/**
 * Applies the throttler to every route through a global guard.
 * Clients are tracked by `req.ip`, so the app must be configured with the
 * right `trust proxy` setting when it runs behind a reverse proxy (see
 * `configureApp`). Routes that must never be limited, such as the health
 * check, opt out with `@SkipThrottle()`.
 */
@Module({
  imports: [
    ThrottlerModule.forRoot([
      {
        ttl: RATE_LIMIT_WINDOW_MS,
        limit: RATE_LIMIT_MAX_REQUESTS,
      },
    ]),
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class RateLimitModule {}
