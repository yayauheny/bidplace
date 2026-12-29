import { useEffect, useState } from 'react';
import type { PublicLot } from '@bidplace/contracts';

import { UncertainTrade, type TradeIntent } from './UncertainTrade';
import { BidHistorySheet } from './BidHistorySheet';
import { BidSheet } from './BidSheet';
import { PurchaseDialog } from './PurchaseDialog';
import { usePlaceBid, usePurchase } from './use-lot-actions';

export function LotCommerce({
  publicId,
  lot,
  title,
  imageUrl,
  mode,
  canStartTrade,
  onClose,
  onPurchased,
}: {
  publicId: string;
  lot: PublicLot | null;
  title: string;
  imageUrl: string | null;
  mode: 'bid' | 'buy' | 'history' | null;
  canStartTrade: boolean;
  onClose: () => void;
  onPurchased?: (order: { publicId: string }) => void;
}) {
  const auctionId = lot?.type === 'AUCTION' ? lot.id : null;
  const fixedId = lot?.type === 'FIXED' ? lot.id : null;
  const bid = usePlaceBid(publicId, auctionId);
  const purchase = usePurchase(publicId, fixedId);
  useEffect(() => {
    if (mode === 'bid') bid.reset();
    if (mode === 'buy') purchase.reset();
  }, [mode, bid.reset, purchase.reset]);
  // Owned by WorkSale's exact actor/session/work/lot/price key. Closing a sheet
  // or receiving a higher quote cannot turn an unanswered POST into a new bid.
  const [unanswered, setUnanswered] = useState<TradeIntent | null>(null);
  async function sendBid(amountMinor: number) {
    if (
      unanswered &&
      (unanswered.kind !== 'bid' || unanswered.amountMinor !== amountMinor)
    )
      return { status: 'busy' } as const;
    const result = await bid.submit(amountMinor);
    if (result.status !== 'busy')
      setUnanswered(
        result.status === 'failed' && result.uncertain
          ? { kind: 'bid', amountMinor }
          : null,
      );
    return result;
  }
  async function buy(amountMinor: number, comment: string) {
    if (
      unanswered &&
      (unanswered.kind !== 'buy' ||
        unanswered.amountMinor !== amountMinor ||
        unanswered.comment !== comment)
    )
      return { status: 'busy' } as const;
    const result = await purchase.submit(amountMinor, comment);
    if (result.status !== 'busy')
      setUnanswered(
        result.status === 'failed' && result.uncertain
          ? { kind: 'buy', amountMinor, comment }
          : null,
      );
    return result;
  }
  const recovery =
    unanswered && lot ? (
      <UncertainTrade
        intent={unanswered}
        currency={lot.currency}
        pending={bid.pending || purchase.pending}
        onRetry={async () => {
          if (unanswered.kind === 'bid') {
            if ((await sendBid(unanswered.amountMinor)).status === 'accepted')
              onClose();
          } else {
            const result = await buy(
              unanswered.amountMinor,
              unanswered.comment,
            );
            if (result.status === 'accepted' && result.value.applied)
              onPurchased?.(result.value);
          }
        }}
        onNew={
          canStartTrade
            ? () => {
                setUnanswered(null);
                bid.reset();
                purchase.reset();
              }
            : undefined
        }
      />
    ) : null;
  return (
    <>
      <BidSheet
        open={mode === 'bid' && (canStartTrade || unanswered?.kind === 'bid')}
        lot={lot?.type === 'AUCTION' ? lot : null}
        pending={bid.pending}
        error={bid.error}
        onClearError={bid.reset}
        onClose={onClose}
        recovery={unanswered?.kind === 'bid' ? recovery : null}
        onSubmit={sendBid}
      />
      <PurchaseDialog
        open={mode === 'buy' && (canStartTrade || unanswered?.kind === 'buy')}
        lot={lot?.type === 'FIXED' ? lot : null}
        title={title}
        imageUrl={imageUrl}
        pending={purchase.pending}
        error={purchase.error}
        onClose={onClose}
        recovery={unanswered?.kind === 'buy' ? recovery : null}
        onSubmit={buy}
        onPurchased={onPurchased}
      />
      <BidHistorySheet
        open={mode === 'history'}
        listingId={auctionId}
        currency={lot?.currency ?? 'BYN'}
        onClose={onClose}
      />
    </>
  );
}
