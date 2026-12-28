import { createHash, randomBytes } from 'node:crypto';
import type { AuthProvider, OnboardingRequest } from '@bidplace/contracts';

export const AUTH_FLOW_TTL_MS = 10 * 60_000;

interface FlowContext {
  bindingHash: string;
  expiresAt: number;
}
export interface ProviderIdentity {
  provider: AuthProvider;
  issuer: string;
  subject: string;
  email: string | null;
  emailProof: string | null;
}
export interface RegistrationFlow extends FlowContext {
  kind: 'registration';
  email: string;
}
export interface LoginCodeFlow extends FlowContext {
  kind: 'email-login';
  email: string;
}
export interface ProviderFlow extends FlowContext {
  kind: 'provider';
  provider: AuthProvider;
  challengeId: string;
  intent: 'login' | 'link';
  returnPath: string;
  linkUser?: { userId: string; version: number; binding: string };
}
export interface OnboardingFlow extends FlowContext {
  kind: 'onboarding';
  identity: ProviderIdentity;
  returnPath: string;
  draft?: OnboardingRequest;
}
export interface ReadyFlow extends FlowContext {
  kind: 'ready';
  source: 'registration' | 'email-login' | 'provider';
  userId: string;
  version: number;
  returnPath: string;
  provider?: AuthProvider;
}
export type AuthFlowState =
  | RegistrationFlow
  | LoginCodeFlow
  | ProviderFlow
  | OnboardingFlow
  | ReadyFlow;

export function newFlowContext(): FlowContext {
  return {
    bindingHash: createHash('sha256').update(randomBytes(32)).digest('hex'),
    expiresAt: Date.now() + AUTH_FLOW_TTL_MS,
  };
}
