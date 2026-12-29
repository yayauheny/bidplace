import { View } from 'react-native';
import { designTokens } from '@bidplace/design-tokens';
import { AppText } from '../../components/ui';
import { FigmaButton } from '../../components/figma/FigmaButton';
import { useAppTheme } from '../../providers/theme-provider';
import { ApiClientError } from '@bidplace/api-client';
import type { NicknameSuggestions } from './nickname-suggestion-generator';
import { isInfrastructureError } from '../../errors';
import type { SlugAvailabilityResult } from './use-slug-availability';

function nicknameAvailabilityError(error: unknown) {
  if (error instanceof ApiClientError && error.kind === 'rate_limited') {
    return 'Слишком много проверок. Подождите и попробуйте снова.';
  }
  if (isInfrastructureError(error)) {
    return 'Не удалось проверить никнейм. Проверьте соединение и повторите.';
  }
  return 'Не удалось проверить никнейм. Попробуйте ещё раз.';
}

export function NicknameSuggestionList({
  suggestions,
  onSelect,
}: {
  suggestions: NicknameSuggestions;
  onSelect: (suggestion: string) => void;
}) {
  const palette = useAppTheme();
  return (
    <View
      nativeID="nickname-suggestions"
      style={{ gap: designTokens.space.x2, width: '100%' }}
    >
      <AppText
        role="metadata"
        style={{
          color: palette.fieldLabel,
          textAlign: 'center',
          ...designTokens.typography.authSuggestionLabel,
        }}
      >
        Предложения:
      </AppText>
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          justifyContent: 'center',
          gap: designTokens.space.x1,
        }}
      >
        {suggestions.map((suggestion) => (
          <FigmaButton
            key={suggestion}
            label={suggestion}
            accessibilityHint="Заполнить поле никнейма"
            variant="outline"
            size="suggestion"
            onPress={() => onSelect(suggestion)}
          />
        ))}
      </View>
    </View>
  );
}

function nicknameStatusFor(
  result: SlugAvailabilityResult | null,
  palette: ReturnType<typeof useAppTheme>,
) {
  if (!result) return null;
  switch (result.status) {
    case 'checking':
      return { color: palette.textSubdued, text: 'Проверяем никнейм…' };
    case 'available':
      return {
        color: palette.usernameAvailable,
        text: `@${result.slug} доступен`,
      };
    case 'taken':
      return {
        color: palette.usernameTaken,
        text: `@${result.slug} недоступен`,
      };
    case 'error':
      return {
        color: palette.usernameTaken,
        text: nicknameAvailabilityError(result.error),
      };
  }
}

export function NicknameAvailabilityStatus({
  result,
}: {
  result: SlugAvailabilityResult | null;
}) {
  const palette = useAppTheme();
  const nicknameStatus = nicknameStatusFor(result, palette);
  return (
    <View
      nativeID="nickname-status-slot"
      style={{
        // Reserve exactly one authStatus line so an appearing status
        // doesn't shift the field/button; minHeight still lets long
        // errors wrap and grow the area.
        minHeight: designTokens.typography.authStatus.lineHeight,
        width: '100%',
        alignItems: 'center',
      }}
    >
      {nicknameStatus ? (
        <AppText
          nativeID="nickname-availability-status"
          role="authStatus"
          accessibilityLiveRegion="polite"
          style={{
            color: nicknameStatus.color,
            textAlign: 'center',
          }}
        >
          {nicknameStatus.text}
        </AppText>
      ) : null}
    </View>
  );
}
