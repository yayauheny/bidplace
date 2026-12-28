import { type ReactNode } from 'react';
import { View } from 'react-native';

import { designTokens } from '@bidplace/design-tokens';

import { AuthorApplicationStepShell } from './author-application-step-shell';

export function AuthorApplicationAboutStep({
  closeDisabled,
  onClose,
  onBack,
  backDisabled,
  fields,
  formAlert,
  action,
  footer,
}: {
  closeDisabled: boolean;
  onClose: () => void;
  onBack?: () => void;
  backDisabled?: boolean;
  fields: ReactNode;
  formAlert: ReactNode;
  action: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <AuthorApplicationStepShell
      profileStep={3}
      closeDisabled={closeDisabled}
      onClose={onClose}
      onBack={onBack}
      backDisabled={backDisabled}
      title="Раскройте себя как автора"
      subtitle="Заполняйте с душой, а если устанете, сохраните и сможете заполнить позже"
      footer={footer}
    >
      <View style={{ gap: designTokens.authorApplication.bodyFieldGap }}>
        {fields}
        {formAlert}
        {action}
      </View>
    </AuthorApplicationStepShell>
  );
}
