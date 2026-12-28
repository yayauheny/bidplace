import { Image } from 'expo-image';
import { View, type ImageStyle } from 'react-native';
import { AppText, SecondaryButton } from '../ui';
import { usePrivateImage } from '../../lib/media/use-private-image';

/** Authenticated media preview, never a public source URL with credentials. */
export function PrivateStoryImage({
  mediaAssetId,
  authEpoch,
  label,
  style,
}: {
  mediaAssetId: string;
  authEpoch: number;
  label: string;
  style: ImageStyle;
}) {
  const { uri, failed, retry, fail } = usePrivateImage(mediaAssetId, authEpoch);
  if (!uri || failed)
    return (
      <View style={[style, { justifyContent: 'center', alignItems: 'center' }]}>
        <AppText role="bodySmall" tone={failed ? 'danger' : 'secondary'}>
          {failed ? 'Фото недоступно' : 'Загрузка фото'}
        </AppText>
        {failed ? (
          <SecondaryButton label="Повторить загрузку фото" onPress={retry} />
        ) : null}
      </View>
    );
  return (
    <Image
      source={{ uri }}
      accessibilityLabel={label}
      contentFit="cover"
      style={style}
      onError={fail}
    />
  );
}
