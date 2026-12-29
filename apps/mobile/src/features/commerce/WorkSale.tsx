import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter, type Href } from 'expo-router';
import { type PortfolioWorkDetailResponse } from '@bidplace/contracts';
import { useAuth } from '../../providers/auth-provider';
import { usePrivateCacheEpoch } from '../../lib/use-private-cache-epoch';
import { getApiAssetUrl } from '../../lib/environment';
import { useSellerCapability } from '../../hooks/use-seller-capability';
import { TextButton } from '../../components/ui/Button';
import { AdminRemoveListing } from '../admin/AdminRemoveListing';
import { useTradeAvailability } from './use-trade-availability';
import { LotPanel } from './LotPanel';
import { useLot } from './use-lot';
import { presentLot, syncedNowMs, lotSaleOpen } from './lot-view';
import { LotCommerce } from './LotCommerce';
import { CancelLotDialog, CreateLotSheet } from './CreateLotSheet';
import { useTradeRulesGate } from './use-trade-rules-gate';

type Sheet = 'sell' | 'cancel' | 'buy' | 'bid' | 'history' | 'rules';
export function useWorkSale(
  publicId: string,
  detail: PortfolioWorkDetailResponse | undefined,
  sell: string | undefined,
) {
  const router = useRouter(),
    auth = useAuth(),
    client = useQueryClient();
  const epoch = usePrivateCacheEpoch(client),
    owner = useSellerCapability(),
    read = useLot(publicId);
  const { modes, loading: modesLoading } = useTradeAvailability();
  const listing = read.lot;
  const allowed =
    !!modes &&
    (listing
      ? listing.type === 'FIXED'
        ? modes.fixed
        : modes.auction
      : modes.fixed || modes.auction);
  const view = listing
    ? presentLot({
        lot: listing,
        syncedNowMs: syncedNowMs({
          serverNow: listing.serverNow,
          dataUpdatedAt: read.dataUpdatedAt,
          deviceNow: Date.now(),
        }),
        extensionUntil: read.extensionUntil,
      })
    : null;
  const mayList =
    allowed &&
    owner.status === 'APPROVED' &&
    owner.profile?.userId === auth.user?.id &&
    owner.profile?.id === detail?.author.id &&
    (read.status === 'empty' ||
      (read.status === 'ready' && view?.phase === 'portfolio'));
  // A dialog belongs to one exact actor, work, listing and price, not whatever a refresh brings back.
  const scope = JSON.stringify([
    publicId,
    epoch,
    auth.user?.id,
    listing?.id,
    listing?.type === 'FIXED' ? listing.priceMinor : null,
  ]);
  const [intent, setIntent] = useState<{ scope: string; sheet: Sheet } | null>(
    null,
  );
  const open = (sheet: Sheet) => setIntent({ scope, sheet });
  const close = () => setIntent(null);
  const sheet =
    intent?.scope === scope &&
    (allowed || intent.sheet === 'cancel' || intent.sheet === 'history') &&
    (read.status === 'ready' || read.status === 'empty')
      ? intent.sheet
      : null;
  // Do not reopen an old confirmation when a disabled mode, denied lot or former actor returns.
  useEffect(() => {
    if (
      intent &&
      (intent.scope !== scope ||
        read.status === 'error' ||
        read.status === 'stale' ||
        read.status === 'empty-stale' ||
        (!allowed && intent.sheet !== 'history' && intent.sheet !== 'cancel'))
    )
      setIntent(null);
  }, [intent, scope, read.status, allowed]);
  const consumedSell = useRef<string | null>(null);
  useEffect(() => {
    if (sell !== '1') {
      consumedSell.current = null;
      return;
    }
    if (
      consumedSell.current === scope ||
      !detail ||
      !auth.ready ||
      owner.isLoading ||
      modesLoading ||
      read.status === 'loading' ||
      read.status === 'auth-loading'
    )
      return;
    consumedSell.current = scope;
    if (mayList) setIntent({ scope, sheet: 'sell' });
    router.setParams({ sell: undefined });
  }, [
    scope,
    sell,
    detail,
    auth.ready,
    owner.isLoading,
    modesLoading,
    read.status,
    mayList,
    router,
  ]);
  const promise =
    sheet === 'sell' || sheet === 'buy' || sheet === 'bid' || sheet === 'rules';
  const gate = useTradeRulesGate(
    promise,
    close,
    () => {
      void read.refetch();
      close();
    },
    sheet === 'rules',
  );
  const activeSheet = promise && !gate.proof ? null : sheet;
  const canStartTrade =
    (sheet === 'bid' || sheet === 'buy') &&
    view?.action?.kind === sheet &&
    view.action.enabled;
  const panel =
    !listing && !allowed ? null : (
      <>
        <LotPanel
          read={read}
          tradeEnabled={allowed}
          listOffer={mayList ? { enabled: true, reason: null } : null}
          onList={() => open('sell')}
          onHistory={
            read.status === 'ready' ? () => open('history') : undefined
          }
          onAction={
            read.status !== 'ready'
              ? undefined
              : (action) => {
                  if (!action.enabled) return;
                  switch (action.kind) {
                    case 'cancel-lot':
                      open('cancel');
                      break;
                    case 'rules':
                    case 'bid':
                    case 'buy':
                      open(action.kind);
                      break;
                    case 'sign-in':
                      router.push({
                        pathname: '/login',
                        params: { redirectTo: '/product/' + publicId },
                      });
                      break;
                    case 'verify-email':
                    case 'contacts':
                      router.push(
                        ((action.kind === 'contacts'
                          ? '/account/contacts'
                          : '/verify-email') +
                          '?redirectTo=' +
                          encodeURIComponent('/product/' + publicId)) as Href,
                      );
                      break;
                  }
                }
          }
        />
        {allowed &&
        read.status === 'ready' &&
        listing?.viewer?.role === 'seller' ? (
          <TextButton label="Правила сделок" onPress={() => open('rules')} />
        ) : null}
        {read.status === 'ready' &&
        listing?.viewer?.role === 'admin' &&
        (listing.effectiveStatus === 'LIVE' ||
          listing.effectiveStatus === 'SCHEDULED') ? (
          <AdminRemoveListing
            key={scope}
            listingId={listing.id}
            publicId={publicId}
          />
        ) : null}
      </>
    );
  const dialogs = !detail ? null : (
    <>
      {gate.dialog}
      <LotCommerce
        key={scope}
        canStartTrade={canStartTrade}
        publicId={publicId}
        lot={listing}
        title={detail.work.title}
        imageUrl={getApiAssetUrl(detail.work.images[0].previewUrl)}
        mode={
          activeSheet === 'history' ||
          activeSheet === 'bid' ||
          activeSheet === 'buy'
            ? activeSheet
            : null
        }
        onClose={close}
        onPurchased={(order) => {
          close();
          router.push(('/account/orders/' + order.publicId) as Href);
        }}
      />
      <CreateLotSheet
        open={activeSheet === 'sell' && mayList}
        modes={modes ?? { fixed: false, auction: false }}
        productId={detail.work.id}
        publicId={publicId}
        title={detail.work.title}
        imageUrl={getApiAssetUrl(detail.work.images[0].previewUrl)}
        onClose={close}
      />
      <CancelLotDialog
        open={
          activeSheet === 'cancel' &&
          view?.action?.kind === 'cancel-lot' &&
          view.action.enabled
        }
        publicId={publicId}
        listingId={listing?.id ?? null}
        onClose={close}
      />
    </>
  );
  return {
    panel,
    dialogs,
    view,
    sale: lotSaleOpen(view),
    loading:
      modesLoading ||
      read.status === 'loading' ||
      read.status === 'auth-loading',
  };
}
