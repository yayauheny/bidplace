export { classifyMailFailure } from './auth/mail-outcome';
export type { MailDelivery } from './auth/auth-abuse.service';
export { readClientIpContext, resolveClientIp, type ClientIpRequest } from './auth/client-ip';
export { RateLimit, RATE_LIMIT_METADATA_KEY, type RateLimitOptions, type RateLimitScope } from './rate-limit/rate-limit.decorator';
export { RateLimitGuard } from './rate-limit/rate-limit.guard';
export { RateLimitModule } from './rate-limit/rate-limit.module';

export { AuthAbuseService } from './auth/auth-abuse.service';
export { AuthAbuseModule } from './auth/auth-abuse.module';
export { AuthAbuseStore, lockAuthAbuse } from './auth/auth-abuse.store';
export type { ChallengeContext, ChallengeState } from './auth/auth-abuse.store';
export { DisposableEmailList } from './auth/disposable-email';
export { TurnstileVerifier } from './auth/turnstile-verifier';
export { RateLimitService } from './rate-limit/rate-limit.service';
export { AUTH_HTTP_GUARDS } from './auth/auth-abuse.policy';
export { authAbuseConfig, delayAfter, normalizeEmail, utcDayEnd, utcMonthEnd } from './auth/auth-abuse.policy';
export { CloudflareTurnstileVerifier, ScriptedTurnstileVerifier, UnavailableTurnstileVerifier, createTurnstileVerifier, interpretTurnstileResponse, turnstileValidationId } from './auth/turnstile-verifier';
export { RateLimitCleanupService } from './rate-limit/rate-limit-cleanup.service';
