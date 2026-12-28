import { Redirect, useLocalSearchParams } from 'expo-router';
import { uuidSchema } from '@bidplace/contracts';
import { PageState, PrimaryButton } from '../../../components/ui';
import { firstRouteParam } from '../../../features/sellers/product-draft-wizard';

import { AppShell } from '../../../components/layout';
import { InfrastructurePageStatus } from '../../../components/shared/InfrastructurePageStatus';
import { ProductDraftScreen } from '../../../features/sellers/product-draft-screen';
import { getMobileCreateHref } from '../../../components/layout/header-chrome';
import { useSellerCapability } from '../../../hooks/use-seller-capability';

function CreateWorkEntry() {
  const capability = useSellerCapability();
  if (
    capability.isLoading ||
    capability.isError ||
    (capability.status === null && !capability.isAbsent)
  ) {
    return (
      <AppShell>
        <InfrastructurePageStatus
          status={capability.isError ? 'error' : 'loading'}
          onRetry={() => void capability.refetch()}
        />
      </AppShell>
    );
  }
  return (
    <Redirect
      href={getMobileCreateHref({
        isAuthenticated: true,
        sellerStatus: capability.status,
        sellerState: capability,
      })}
    />
  );
}

export default function NewProductRoute() {
  const { entry, draftId, step } = useLocalSearchParams<{
    entry?: string;
    draftId?: string | string[];
    step?: string | string[];
  }>();
  if (entry === 'create') return <CreateWorkEntry />;
  const saved = uuidSchema.safeParse(firstRouteParam(draftId));
  if (draftId !== undefined && !saved.success)
    return (
      <AppShell>
        <PageState title="Черновик не найден" />
        <PrimaryButton label="Открыть кабинет" href="/cabinet" />
      </AppShell>
    );
  return (
    <ProductDraftScreen
      draftId={saved.success ? saved.data : undefined}
      stepParam={step}
    />
  );
}
