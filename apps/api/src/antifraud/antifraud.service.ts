import type { AdminUserStatusUpdateRequest } from '@bidplace/contracts';
import { Injectable } from '@nestjs/common';

import { hasBuyerContact as buyerHasContact } from './antifraud.policy';
import { getTrustSignals } from './trust-signals';
import {
  FraudSignalsService,
  type BanHook,
} from './signals/fraud-signals.service';

import { AuthAbuseService } from './auth/auth-abuse.service';

@Injectable()
export class AntifraudService {
  constructor(
    private readonly auth: AuthAbuseService,
    private readonly signals: FraudSignalsService,
  ) {}

  recordSignal(...args: Parameters<FraudSignalsService['recordSignal']>) {
    return this.signals.recordSignal(...args);
  }
  lockUsers(...args: Parameters<FraudSignalsService['lockUsers']>) {
    return this.signals.lockUsers(...args);
  }
  assertCanAct(...args: Parameters<FraudSignalsService['assertCanAct']>) {
    return this.signals.assertCanAct(...args);
  }
  isPurchaseBlocked(
    ...args: Parameters<FraudSignalsService['isPurchaseBlocked']>
  ) {
    return this.signals.isPurchaseBlocked(...args);
  }
  getTrustSignals(
    ...args: Parameters<typeof getTrustSignals>
  ) {
    return getTrustSignals(...args);
  }
  onBan(hook: BanHook): () => void {
    return this.signals.registerBanHook(hook);
  }
  recordBidSignals(
    ...args: Parameters<FraudSignalsService['recordBidSignals']>
  ) {
    return this.signals.recordBidSignals(...args);
  }
  recordPurchaseSignals(
    ...args: Parameters<FraudSignalsService['recordPurchaseSignals']>
  ) {
    return this.signals.recordPurchaseSignals(...args);
  }
  releaseHold(...args: Parameters<FraudSignalsService['releaseHold']>) {
    return this.signals.releaseHold(...args);
  }
  listActiveHolds() {
    return this.signals.listActiveHolds();
  }
  hasBuyerContact(values: Array<string | null | undefined>): boolean {
    return buyerHasContact(values);
  }
  banUser(adminId: string, userId: string, reason: string) {
    return this.updateUserStatus(adminId, userId, { status: 'banned', reason });
  }
  updateUserStatus(
    adminId: string,
    userId: string,
    request: AdminUserStatusUpdateRequest,
  ) {
    return this.signals.updateUserStatus(adminId, userId, request);
  }

  // Legacy trade callers only; the new auth flows inject AuthAbuseService directly.
  verifySignal(...args: Parameters<AuthAbuseService['verifySignal']>) {
    return this.auth.verifySignal(...args);
  }
}
