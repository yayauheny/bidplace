import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { FormProvider, useWatch } from 'react-hook-form';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { View } from 'react-native';
import { designTokens } from '@bidplace/design-tokens';
import { AppShell, FormPageShell } from '../../components/layout';
import { InfrastructurePageStatus } from '../../components/shared/InfrastructurePageStatus';
import {
  AppDialog,
  AppText,
  PageHeader,
  PrimaryButton,
  SecondaryButton,
} from '../../components/ui';
import {
  authKeys,
  canWritePrivateCache,
  invalidateWorkSurfaces,
} from '../../lib/query-cache';
import { presentEnum, sellerStatusLabels } from '../../lib/presentation';
import { AccountLogoutButton } from '../auth/AccountLogoutButton';
import { useAccountLogout } from '../auth/account-logout';
import { useApiClient } from '../../providers/api-provider';
import { usePrivateCacheEpoch } from '../../lib/use-private-cache-epoch';
import { AuthorIntroDialog } from './AuthorIntroDialog';
import { AuthorApplicationAboutStep } from './author-application-about-step';
import { AuthorApplicationBasicsStep } from './author-application-basics-step';
import { AuthorApplicationContactsStep } from './author-application-contacts-step';
import {
  useProfileData,
  toFields,
  classifySellerProfileQuery,
  profileFieldsToWrite,
  sellerProfileQueryKey,
} from './seller-profile-data';
import {
  profileDraftFieldsSchema,
  profileDraftSchema,
} from './profile-validation';
import { useDraftAutosave } from './use-draft-autosave';
import { useLocalFormRestore } from './local-form-restore';
import {
  type ProfileFields,
  ProfileFieldWriteGuard,
  ProfileRequirementScope,
  ProfileBasicsFields,
  ProfileContactsFields,
  ProfileAboutFields,
} from './seller-profile-steps';
import { useProfileOperationGuard } from './seller-profile-operation-guard';
import { useSellerProfileForm } from './seller-profile-form';
import { PhotoEditor } from './photo-editor';
import { originalPhotoEdit } from '../../lib/media/photo-edit';
import { useProfilePhoto } from './seller-profile-photo';
import { SellerProfileCabinetForm } from './seller-profile-cabinet-form';
import {
  acceptCreatedContent,
  canEditCurrentContent,
  draftBase,
  sameContentVersion,
} from './current-content';
import type { SellerProfileResponse } from '@bidplace/contracts';

export function SellerProfileScreen() {
  const client = useQueryClient();
  const epoch = usePrivateCacheEpoch(client);
  if (!canWritePrivateCache(client, epoch))
    return (
      <AppShell>
        <InfrastructurePageStatus status="loading" onRetry={() => undefined} />
      </AppShell>
    );
  return <SellerProfileEditor key={epoch} />;
}
function SellerProfileEditor() {
  const api = useApiClient();
  const queryClient = useQueryClient();
  const router = useRouter();
  const { intro, step: stepParam } = useLocalSearchParams<{
    intro?: string;
    step?: string;
  }>();
  const query = useProfileData();
  const profile = query.data?.sellerProfile;
  const guard = useProfileOperationGuard(queryClient);
  const logout = useAccountLogout();
  const availability = classifySellerProfileQuery(query);
  const editable =
    canEditCurrentContent(profile?.status) && !availability.isError;
  const fieldsEditable = editable && !guard.inputsLocked;
  const sessionSlug = canWritePrivateCache(queryClient, guard.authEpoch)
    ? (queryClient.getQueryData<{ slug?: string | null }>(authKeys.session)
        ?.slug ?? null)
    : null;
  const profileForm = useSellerProfileForm({
    queryClient,
    guard,
    sessionSlug,
    profile,
    isProfileLoading: query.isLoading,
    hydrationToken: profile ? draftBase(profile) : undefined,
  });
  const { form } = profileForm;
  const fieldValues = useWatch({ control: form.control });
  const { fullName = '', country = '', slug = '' } = fieldValues;
  const photo = useProfilePhoto({
    queryClient,
    guard,
    profile,
    fieldsEditable,
    reportError: profileForm.reportError,
    clearAlert: () => profileForm.setFormAlert(null),
  });
  const restore = useLocalFormRestore({
    form,
    accountId: canWritePrivateCache(queryClient, guard.authEpoch)
      ? (queryClient.getQueryData<{ id: string }>(authKeys.session)?.id ?? null)
      : null,
    scope: 'seller-application',
    entityId: profile?.id ?? 'new',
    baseToken: profileForm.hydratedToken(),
    serverValues: profile ? toFields(profile) : null,
    fields: profileDraftFieldsSchema,
    queryClient,
    canWrite: () => canWritePrivateCache(queryClient, guard.authEpoch),
  });
  const [exitIntent, setExitIntent] = useState<'home' | 'logout' | null>(null);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [refreshOpen, setRefreshOpen] = useState(false);
  const wizard = editable;
  const step =
    stepParam === 'photo'
      ? 0
      : stepParam === '1'
        ? 1
        : stepParam === '2'
          ? 2
          : stepParam === '3'
            ? 3
            : !profile?.avatar
              ? 0
              : !profile?.fullName || !profile?.country
                ? 1
                : 3;
  const introOpen = intro === '1' && availability.absent;
  const dirty = form.formState.isDirty || Boolean(photo.photoBlob);
  const busy = guard.inputsLocked || photo.preparing || logout.busy;

  function remember(
    saved: SellerProfileResponse,
    submitted = form.getValues(),
  ) {
    queryClient.setQueryData(sellerProfileQueryKey, saved);
    profileForm.rememberSaved(saved, submitted);
  }

  async function run(action: (owns: () => boolean) => Promise<void>) {
    if (busy || !guard.beginLockedTransition()) return false;
    const attempt = guard.captureAttempt();
    const owns = attempt.stillOwnsScreen;
    profileForm.setFormAlert(null);
    try {
      await queryClient.cancelQueries({ queryKey: sellerProfileQueryKey });
      if (owns()) await action(owns);
      return owns();
    } catch (error) {
      if (owns()) profileForm.reportError(error, 'seller-profile-save');
      return false;
    } finally {
      if (guard.sessionStillOwns(attempt.operation, attempt.epoch))
        guard.endLockedTransition();
    }
  }

  async function persistAvatar(
    saved: SellerProfileResponse,
    blob: Blob,
    owns: () => boolean,
    submitted: ProfileFields,
  ) {
    const intent = photo.uploadIntent(blob, saved.sellerProfile.contentVersion);
    const result = await api.images.uploadAvatar(blob, {
      authorId: saved.sellerProfile.id,
      expectedVersion: intent.expectedVersion,
      idempotencyKey: intent.key,
    });
    if (!owns()) return null;
    const current = await api.sellers.getMyProfile();
    if (!owns()) return null;
    if (
      current.sellerProfile.avatar?.id !== result.asset?.id ||
      current.sellerProfile.contentVersion !== result.contentVersion
    ) {
      profileForm.setFormAlert(
        'Профиль изменился. Обновите данные и выберите нужное фото заново.',
      );
      setRefreshOpen(true);
      return null;
    }
    remember(current, submitted);
    photo.clearIfCurrent(blob);
    return current;
  }

  async function persist(owns: () => boolean, includePhoto = true) {
    const input = form.getValues();
    if (!(await form.trigger()) || !owns()) return null;
    let saved = queryClient.getQueryData<SellerProfileResponse>(
      sellerProfileQueryKey,
    );
    let existing = saved?.sellerProfile;
    let needsWrite = form.formState.isDirty;
    const pendingBlob =
      includePhoto && photo.hasUploadIntent ? photo.photoBlobRef.current : null;
    if (pendingBlob && saved && existing) {
      // Resolve an uncertain upload at its original CAS before a text edit can
      // advance the version. Reconcile against the old server fields, not the dirty input.
      const uploaded = await persistAvatar(
        saved,
        pendingBlob,
        owns,
        toFields(existing),
      );
      if (!uploaded) return null;
      saved = uploaded;
      existing = uploaded.sellerProfile;
      needsWrite =
        JSON.stringify(profileFieldsToWrite(input)) !==
        JSON.stringify(profileFieldsToWrite(toFields(existing)));
    }
    if (
      existing &&
      needsWrite &&
      !sameContentVersion(existing, profileForm.hydratedToken())
    ) {
      profileForm.setFormAlert(
        'Профиль изменился в другой сессии. Ваш текст сохранён на этой странице. Обновите данные перед новым сохранением.',
      );
      setRefreshOpen(true);
      return null;
    }
    if (!existing || needsWrite) {
      const fields = profileFieldsToWrite(input);
      saved = existing
        ? await api.sellers.updateProfile({
            ...fields,
            expectedVersion: existing.contentVersion,
          })
        : await api.sellers.createProfile(fields);
      if (!owns()) return null;
      if (
        !existing &&
        (!acceptCreatedContent(
          saved.sellerProfile,
          fields,
          profileFieldsToWrite(toFields(saved.sellerProfile)),
        ) ||
          (photo.photoBlobRef.current && Boolean(saved.sellerProfile.avatar)))
      ) {
        profileForm.setFormAlert(
          'Заявка уже существует и была изменена. Ваши данные сохранены на этой странице. Обновите заявку перед продолжением.',
        );
        setRefreshOpen(true);
        return null;
      }
      if (!existing)
        restore.noteEntityCreated(
          saved.sellerProfile.id,
          draftBase(saved.sellerProfile),
        );
      remember(saved, input);
    }
    if (!saved) return null;
    const blob = includePhoto ? photo.photoBlobRef.current : null;
    if (blob) {
      const uploaded = await persistAvatar(saved, blob, owns, input);
      if (!uploaded) return null;
      saved = uploaded;
    }
    restore.clearDraft();
    return saved;
  }

  function go(next: number) {
    if (busy) return;
    if (step === 0 && next === 1 && !profile && photo.photoBlob) {
      router.setParams({ step: '1' });
      return;
    }
    void run(async (owns) => {
      if (dirty || !profile) {
        if (!(await persist(owns))) return;
      }
      if (owns())
        router.setParams({ step: next === 0 ? 'photo' : String(next) });
    });
  }
  function submit() {
    void run(async (owns) => {
      const saved = await persist(owns);
      if (!saved || !owns()) return;
      if (
        !saved.sellerProfile.avatar ||
        !saved.sellerProfile.fullName ||
        !saved.sellerProfile.country ||
        !saved.sellerProfile.slug ||
        !saved.sellerProfile.biography ||
        !saved.sellerProfile.discipline
      ) {
        profileForm.setFormAlert(
          'Добавьте фото, имя, никнейм, страну, направление и описание о себе.',
        );
        return;
      }
      const submitted = await api.portfolio.submitAuthorApplication(
        saved.sellerProfile.contentVersion,
      );
      if (!owns()) return;
      remember(submitted);
      restore.clearDraft();
      router.replace('/profile');
    });
  }
  function leave(intent: 'home' | 'logout') {
    if (busy) return;
    if (dirty) {
      setExitIntent(intent);
      return;
    }
    if (intent === 'logout') void logout.logout();
    else router.replace('/');
  }
  function confirmLeave() {
    void run(async (owns) => {
      if (dirty && !(await persist(owns))) return;
      if (!owns()) return;
      setExitIntent(null);
      if (exitIntent === 'logout') await logout.logout();
      else router.replace('/');
    });
  }
  function withdraw() {
    if (!profile) return;
    void run(async (owns) => {
      const saved = await api.sellers.withdrawProfile(profile.contentVersion);
      if (!owns()) return;
      remember(saved);
      setWithdrawOpen(false);
      router.setParams({ step: '1' });
      await invalidateWorkSurfaces(queryClient);
    });
  }
  function refresh() {
    void run(async (owns) => {
      const fetched = await api.sellers.getMyProfile();
      if (!owns()) return;
      restore.clearDraft();
      photo.clearIfCurrent(photo.photoBlobRef.current);
      remember(fetched);
      setRefreshOpen(false);
    });
  }

  const validatedDraft = profileDraftSchema.safeParse(fieldValues);
  const draftFields = validatedDraft.success
    ? profileFieldsToWrite(validatedDraft.data)
    : null;
  const autosaveMessage = useDraftAutosave({
    dirty: form.formState.isDirty,
    enabled:
      editable &&
      guard.isFocused &&
      !busy &&
      !photo.editor &&
      !photo.hasUploadIntent &&
      !refreshOpen &&
      !exitIntent &&
      !withdrawOpen &&
      !introOpen &&
      !query.isLoading &&
      !availability.isError,
    snapshot:
      draftFields &&
      (profile || Object.values(draftFields).some((value) => value !== null))
        ? JSON.stringify(draftFields)
        : null,
    save: async () => {
      let saved = false;
      const completed = await run(async (owns) => {
        saved = Boolean(await persist(owns, false));
      });
      return completed && saved;
    },
  });
  if (query.isLoading || availability.isError)
    return (
      <AppShell>
        <InfrastructurePageStatus
          status={query.isLoading ? 'loading' : 'error'}
          onRetry={() => void query.refetch()}
        />
      </AppShell>
    );
  if (photo.editor)
    return (
      <PhotoEditor
        avatar
        input={photo.editor.input}
        confirmed={originalPhotoEdit}
        name={fullName}
        pending={photo.preparing}
        error={profileForm.formAlert}
        onConfirm={(edit) => void photo.confirmEditor(edit)}
        onCancel={photo.cancelEditor}
      />
    );
  const stepPhoto = {
    uri: photo.preview,
    local: Boolean(photo.preview),
    failed: photo.photoFailed,
    disabled: !fieldsEditable || photo.preparing,
    preparing: photo.preparing,
    onChoose: () => void photo.choosePhoto(),
    onFailed: () => photo.setPhotoFailed(true),
  };
  const footer = (
    <AccountLogoutButton
      variant="ghost"
      width="content"
      pending={busy}
      onPress={() => leave('logout')}
    />
  );
  const nav = {
    onClose: () => leave('home'),
    closeDisabled: busy,
    onBack: () => go(step - 1),
    backDisabled: busy,
    formAlert: profileForm.formAlertText,
    action: null,
    footer,
  };
  const action = (
    <PrimaryButton
      label={step === 3 ? 'Сохранить и завершить' : 'Продолжить'}
      size="creationAction"
      width="block"
      loading={guard.inputsLocked}
      disabled={
        busy ||
        (step === 0 && (!photo.preview || photo.photoFailed)) ||
        (step === 1 && (!fullName.trim() || !country.trim() || !slug.trim()))
      }
      onPress={() => (step === 3 ? submit() : go(step + 1))}
    />
  );
  return (
    <View style={{ flex: 1, display: guard.isFocused ? 'flex' : 'none' }}>
      <FormProvider {...form}>
        <ProfileRequirementScope
          epoch={profileForm.requirementEpoch}
          controls={profileForm.requirementControls}
        >
          <ProfileFieldWriteGuard guard={guard.transitionLock}>
            <FormPageShell
              hideDock={wizard}
              variant={wizard ? 'authorApplication' : 'default'}
              bottomAction={wizard && !introOpen ? action : undefined}
            >
              <View style={{ gap: designTokens.space.x5 }}>
                {autosaveMessage ? (
                  <AppText
                    role="caption"
                    tone="secondary"
                    accessibilityLiveRegion="polite"
                  >
                    {autosaveMessage}
                  </AppText>
                ) : null}
                {profile?.lastModerationReason ? (
                  <AppText role="bodySmall" tone="danger">
                    {profile.lastModerationReason}
                  </AppText>
                ) : null}
                {restore.recoveryText ? (
                  <View style={{ gap: designTokens.space.x2 }}>
                    <AppText role="bodySmall" tone="secondary">
                      Есть несохранённый текст предыдущей версии. Он не применён
                      автоматически.
                    </AppText>
                    <AppText role="bodySmall" selectable>
                      {restore.recoveryText}
                    </AppText>
                    <SecondaryButton
                      label="Удалить сохранённую копию текста"
                      onPress={restore.discardRecovery}
                    />
                  </View>
                ) : null}
                {restore.storageError ? (
                  <AppText role="bodySmall" tone="danger">
                    {restore.storageError}
                  </AppText>
                ) : null}
                {wizard ? (
                  step === 0 || step === 1 ? (
                    <AuthorApplicationBasicsStep
                      {...nav}
                      photo={stepPhoto}
                      photoStep={step === 0}
                      fields={
                        step === 1 ? (
                          <ProfileBasicsFields
                            editable={fieldsEditable}
                            slugEditable={false}
                          />
                        ) : null
                      }
                    />
                  ) : step === 2 ? (
                    <AuthorApplicationContactsStep
                      {...nav}
                      fields={
                        <ProfileContactsFields editable={fieldsEditable} />
                      }
                    />
                  ) : (
                    <AuthorApplicationAboutStep
                      {...nav}
                      fields={<ProfileAboutFields editable={fieldsEditable} />}
                    />
                  )
                ) : (
                  <>
                    <PageHeader title="Профиль автора" />
                    <AppText role="caption">
                      {presentEnum(
                        profile?.status ?? '',
                        sellerStatusLabels,
                        'Профиль автора',
                      )}
                    </AppText>
                    <SellerProfileCabinetForm
                      photo={stepPhoto}
                      fieldsEditable={false}
                      slugEditable={false}
                      editable={false}
                      savePending={busy}
                      saveDisabled
                      onSave={() => undefined}
                      canSubmit={false}
                      submitPending={busy}
                      submitDisabled
                      onSubmit={() => undefined}
                      showCreate={profile?.status === 'APPROVED'}
                    />
                    {profile?.status === 'APPROVED' ||
                    profile?.status === 'PENDING_REVIEW' ? (
                      <SecondaryButton
                        label="Снять с публикации или проверки и редактировать"
                        width="block"
                        disabled={busy}
                        onPress={() => setWithdrawOpen(true)}
                      />
                    ) : null}
                    {profileForm.formAlertText}
                    {footer}
                  </>
                )}
                {profile && editable && !busy ? (
                  <SecondaryButton
                    label="Сохранить черновик"
                    width="block"
                    onPress={() =>
                      void run(async (owns) => {
                        await persist(owns);
                      })
                    }
                  />
                ) : null}
                {profileForm.formAlert && profile ? (
                  <SecondaryButton
                    label="Обновить данные"
                    onPress={() => setRefreshOpen(true)}
                  />
                ) : null}
                <AuthorIntroDialog
                  open={introOpen}
                  onStart={() =>
                    router.setParams({ intro: undefined, step: 'photo' })
                  }
                  onClose={() => router.replace('/')}
                />
                <AppDialog
                  open={Boolean(exitIntent)}
                  title="Прервать заполнение?"
                  description="Сохраните изменения перед выходом."
                  onClose={() => {
                    if (!busy) setExitIntent(null);
                  }}
                >
                  {profileForm.formAlertText}
                  <PrimaryButton
                    label="Сохранить и выйти"
                    loading={busy}
                    onPress={confirmLeave}
                  />
                  <SecondaryButton
                    label="Продолжить заполнение"
                    disabled={busy}
                    onPress={() => setExitIntent(null)}
                  />
                </AppDialog>
                <AppDialog
                  open={withdrawOpen}
                  title="Снять профиль с публикации?"
                  description="Профиль и работы скроются. После изменений потребуется повторная проверка."
                  onClose={() => {
                    if (!busy) setWithdrawOpen(false);
                  }}
                >
                  {profileForm.formAlertText}
                  <PrimaryButton
                    label="Снять и редактировать"
                    loading={busy}
                    onPress={withdraw}
                  />
                  <SecondaryButton
                    label="Отмена"
                    disabled={busy}
                    onPress={() => setWithdrawOpen(false)}
                  />
                </AppDialog>
                <AppDialog
                  open={refreshOpen}
                  title="Обновить профиль?"
                  description="Несохранённые изменения на этой странице будут заменены последними данными с сервера."
                  onClose={() => {
                    if (!busy) setRefreshOpen(false);
                  }}
                >
                  {profileForm.formAlertText}
                  <PrimaryButton
                    label="Обновить"
                    loading={busy}
                    onPress={refresh}
                  />
                  <SecondaryButton
                    label="Отмена"
                    disabled={busy}
                    onPress={() => setRefreshOpen(false)}
                  />
                </AppDialog>
              </View>
            </FormPageShell>
          </ProfileFieldWriteGuard>
        </ProfileRequirementScope>
      </FormProvider>
    </View>
  );
}
