import { FormPageShell } from '../../../../components/layout';
import { PageState, SecondaryButton } from '../../../../components/ui';
export default function TradeUnavailable() {
  return (
    <FormPageShell hideDock>
      <PageState title="Сделки пока недоступны" />
      <SecondaryButton label="К аккаунту" href="/account" />
    </FormPageShell>
  );
}
