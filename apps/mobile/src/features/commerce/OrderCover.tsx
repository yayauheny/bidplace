import { View } from 'react-native';
import { Image } from 'expo-image';
import { useQueryClient } from '@tanstack/react-query';
import { designTokens } from '@bidplace/design-tokens';
import { ImagePlaceholder } from '../../components/ui';
import { usePrivateCacheEpoch } from '../../lib/use-private-cache-epoch';
import { usePrivateImage } from '../../lib/media/use-private-image';
import { retainedCoverId } from '../../lib/share-card/media';
export function OrderCover({
  path,
  width,
  height,
}: {
  path: string | null;
  width: number;
  height: number;
}) {
  const epoch = usePrivateCacheEpoch(useQueryClient());
  const image = usePrivateImage(retainedCoverId(path), epoch);
  return image.uri && !image.failed ? (
    <Image
      source={{ uri: image.uri }}
      contentFit="cover"
      accessible={false}
      onError={image.fail}
      style={{ width, height, borderRadius: designTokens.radius.image }}
    />
  ) : (
    <View style={{ width }}>
      <ImagePlaceholder ratio={width / height} label="Нет обложки" />
    </View>
  );
}
