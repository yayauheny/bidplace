import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { View } from 'react-native';
import { designTokens } from '@bidplace/design-tokens';
import { AppText, SecondaryButton } from '../ui';
import { useAuth } from '../../providers/auth-provider';
import { logInfrastructureError } from '../../errors';
import { recheckPrivateCommerceAccess } from '../../lib/private-commerce-access';

export function PrivateCommerceAccessStatus() {
  const client = useQueryClient();
  const auth = useAuth();
  const pending = useRef(false);
  const [checking, setChecking] = useState(false);
  const [failed, setFailed] = useState(false);

  async function check() {
    if (pending.current) return;
    pending.current = true;
    setChecking(true);
    setFailed(false);
    try {
      const allowed = await recheckPrivateCommerceAccess(client, () =>
        auth.refreshSession({
          signal: new AbortController().signal,
          announce: false,
        }),
      );
      if (!allowed) setFailed(true);
    } catch (error) {
      logInfrastructureError(error, 'commerce-access');
      setFailed(true);
    } finally {
      pending.current = false;
      setChecking(false);
    }
  }

  return (
    <View style={{ gap: designTokens.space.x2 }}>
      <AppText role="body">
        Доступ к сделкам требует повторной проверки.
      </AppText>
      {failed ? (
        <AppText role="bodySmall">
          Не удалось подтвердить доступ. Проверьте сессию и подтверждение почты.
        </AppText>
      ) : null}
      <SecondaryButton
        label="Проверить доступ"
        disabled={checking}
        onPress={() => void check()}
      />
    </View>
  );
}
