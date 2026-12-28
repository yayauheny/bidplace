import { useState } from 'react';
import { Linking, Pressable, View } from 'react-native';

import type { PortfolioWorkDetailResponse } from '@bidplace/contracts';
import { designTokens } from '@bidplace/design-tokens';

import {
  PaddedGrid,
  gridColumnsFromWidth,
} from '../../components/figma/PaddedGrid';
import { AppText } from '../../components/ui';

export function AuthorAbout({
  author,
}: {
  author: PortfolioWorkDetailResponse['author'];
}) {
  const [width, setWidth] = useState(0);
  const columns = gridColumnsFromWidth(width, {
    minCardWidth: 440,
    gap: 40,
    max: 2,
  });
  const sections = author.biography
    ? [{ title: 'Биография', body: author.biography }]
    : [];
  return (
    <View
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={{ gap: designTokens.space.authorAboutGap }}
    >
      <PaddedGrid
        items={sections}
        columns={columns}
        gap={40}
        keyExtractor={(item) => item.title}
        renderItem={(item) => <AboutSection {...item} wide={columns === 2} />}
      />
      {!author.biography && !author.publicEmail ? (
        <AppText role="bodySmall" tone="secondary">
          Автор пока не добавил описание.
        </AppText>
      ) : null}
      {author.publicEmail ? (
        <View style={{ gap: designTokens.space.x2 }}>
          <AppText role="profileHeading" accessibilityRole="header">
            Контакты
          </AppText>
          <Pressable
            onPress={() => void Linking.openURL(`mailto:${author.publicEmail}`)}
          >
            <AppText role="bodySmall">{author.publicEmail}</AppText>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

function AboutSection({
  title,
  body,
  wide,
}: {
  title: string;
  body: string;
  wide: boolean;
}) {
  return (
    <View style={{ gap: designTokens.space.x2 }}>
      <AppText
        role={wide ? 'aboutHeadingWide' : 'profileHeading'}
        tone="strong"
        accessibilityRole="header"
      >
        {title}
      </AppText>
      <AppText
        role={wide ? 'aboutBodyWide' : 'bodySmall'}
        tone={wide ? 'subdued' : 'strong'}
      >
        {body}
      </AppText>
    </View>
  );
}
