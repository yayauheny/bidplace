import { Image as LocalPreviewImage } from 'react-native';
import { Link } from 'expo-router';

import { designTokens } from '@bidplace/design-tokens';

import { FormPageColumns } from '../../components/layout';
import {
  FormSection,
  ImagePlaceholder,
  PrimaryButton,
  SecondaryButton,
} from '../../components/ui';
import {
  ProfileAboutFields,
  ProfileBasicsFields,
  ProfileContactsFields,
} from './seller-profile-steps';

/** Published or submitted profiles can be edited only after withdrawal. */
export function SellerProfileCabinetForm({
  photo,
  showCreate,
}: {
  photo: {
    // The editor provides a local preview of the authenticated private asset.
    uri: string | null;
    failed: boolean;
    preparing?: boolean;
    onFailed: () => void;
  };
  showCreate: boolean;
}) {
  return (
    <>
      <FormPageColumns
        sidebarFirstOnCompact
        sidebar={
          <FormSection
            title="Фото профиля"
            description="Квадратный портрет или логотип автора."
          >
            {photo.uri && !photo.failed ? (
              <LocalPreviewImage
                source={{ uri: photo.uri }}
                resizeMode="cover"
                style={{
                  width: '100%',
                  aspectRatio: 1,
                  borderRadius: designTokens.radius.image,
                }}
                onError={photo.onFailed}
              />
            ) : (
              <ImagePlaceholder
                ratio={1}
                label="Фото профиля недоступно или не выбрано"
                style={{ width: '100%', aspectRatio: 1 }}
              />
            )}
            <SecondaryButton
              label={photo.uri ? 'Изменить фото' : 'Добавить фото'}
              disabled
              width="block"
              loading={photo.preparing}
              onPress={() => undefined}
            />
          </FormSection>
        }
      >
        <FormSection
          title="Основная информация"
          description="Эти данные увидят посетители после одобрения заявки."
        >
          <ProfileBasicsFields editable={false} slugEditable={false} />
        </FormSection>
        <FormSection
          title="Контакты"
          description="Все контакты необязательны и станут публичными только после одобрения."
        >
          <ProfileContactsFields editable={false} />
        </FormSection>
        <FormSection
          title="Раскройте себя как автора"
          description="Расскажите посетителям о вашем направлении и подходе."
        >
          <ProfileAboutFields editable={false} />
        </FormSection>
      </FormPageColumns>
      {showCreate ? (
        <Link href="/products/new" asChild>
          <PrimaryButton
            label="Создать предмет"
            width="block"
            onPress={() => undefined}
          />
        </Link>
      ) : null}
    </>
  );
}
