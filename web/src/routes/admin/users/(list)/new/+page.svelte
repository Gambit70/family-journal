<script lang="ts">
  import ReactivateUserConfirmModal from '#lib/gallery/user-admin/ReactivateUserConfirmModal.svelte';
  import { getAdminAlbumsQuery, setAdminUserAlbumRole } from '#lib/gallery/user-admin/user-albums.ts';
  import { createPreloadedQuery, executeMutation, queryClient } from '#lib/queries/client.ts';
  import { getUserConfigQuery } from '#lib/queries/config-user.query.ts';
  import { getStorageQuery } from '#lib/queries/server-info.query.ts';
  import {
    createUserAdminMutation,
    restoreUserAdminMutation,
    searchUsersAdminQuery,
    updateUserAdminMutation,
  } from '#lib/queries/user-admin.query.ts';
  import { Route } from '#lib/route.ts';
  import { ByteUnit, convertToBytes } from '#lib/utils/byte-units.ts';
  import { handleError } from '#lib/utils/handle-error.ts';
  import { AlbumUserRole, type UserAdminResponseDto } from '@immich/sdk';
  import {
    Field,
    FormModal,
    Heading,
    HelperText,
    Input,
    ListButton,
    PasswordInput,
    Stack,
    Switch,
    modalManager,
  } from '@immich/ui';
  import { createQuery } from '@tanstack/svelte-query';
  import { t } from 'svelte-i18n';
  import { SvelteSet } from 'svelte/reactivity';
  import { goto } from '$app/navigation';

  const queries = {
    config: createPreloadedQuery(getUserConfigQuery),
    storage: createQuery(getStorageQuery),
    // Gallery fork (2026-12-20): admin album access — the "Album access" picker on this form.
    albums: createQuery(() => getAdminAlbumsQuery()),
    // Gallery (owner, 2026-12-24): every account, deactivated ones included — see deactivatedAccountFor().
    users: createQuery(
      () => searchUsersAdminQuery({ withDeleted: true }),
      () => queryClient,
    ),
  };

  const config = $derived(queries.config.data);
  const serverInfo = $derived(queries.storage.data);
  const albums = $derived(queries.albums.data ?? []);
  const selectedAlbumIds = new SvelteSet<string>();

  const toggleAlbum = (albumId: string) => {
    if (selectedAlbumIds.has(albumId)) {
      selectedAlbumIds.delete(albumId);
    } else {
      selectedAlbumIds.add(albumId);
    }
  };

  let success = $state(false);

  let email = $state('');
  let password = $state('');
  let passwordConfirm = $state('');
  let name = $state('');
  let shouldChangePassword = $state(true);
  let notify = $state(true);
  let isAdmin = $state(false);

  let quotaSize: string | undefined = $state();
  let isCreatingUser = $state(false);

  let quotaSizeInBytes = $derived(quotaSize === null ? null : convertToBytes(Number(quotaSize), ByteUnit.GiB));
  let quotaSizeWarning = $derived(quotaSizeInBytes && serverInfo && quotaSizeInBytes > serverInfo.diskSizeRaw);

  const passwordMismatch = $derived(password !== passwordConfirm && passwordConfirm.length > 0);
  const passwordMismatchMessage = $derived(passwordMismatch ? $t('password_does_not_match') : '');
  const valid = $derived(!passwordMismatch && !isCreatingUser);

  const onClose = async () => {
    await goto(Route.users());
  };

  // Gallery (owner, 2026-12-24): a deactivated account keeps its email (user.email is unique), so creating a
  // user with that address failed on the database's constraint. Find that account and offer to reactivate it
  // with the details typed on this form instead (restore, then apply them; the address itself stays as stored).
  const deactivatedAccountFor = (value: string) =>
    queries.users.data?.find((user) => !!user.deletedAt && user.email.toLowerCase() === value.trim().toLowerCase());

  const grantPickedAlbums = async (userId: string) => {
    const picked = albums.filter((item) => selectedAlbumIds.has(item.albumId));
    for (const album of picked) {
      try {
        await setAdminUserAlbumRole(userId, album.albumId, AlbumUserRole.Editor);
      } catch (error) {
        handleError(error, $t('admin_user_albums_failed'));
      }
    }
  };

  const finishCreate = async (user: UserAdminResponseDto) => {
    await grantPickedAlbums(user.id);
    void goto(Route.viewUser(user), { replaceState: true });
  };

  const reactivate = async (target: UserAdminResponseDto) => {
    const restored = await executeMutation(restoreUserAdminMutation, [{ id: target.id }]);
    if (!restored) {
      isCreatingUser = false;
      return;
    }

    const updated = await executeMutation(updateUserAdminMutation, [
      {
        id: target.id,
        // Only a typed password is sent: an empty string would be stored as the password by the update.
        userAdminUpdateDto: {
          name,
          shouldChangePassword,
          isAdmin,
          quotaSizeInBytes,
          ...(password && { password }),
        },
      },
    ]);
    if (!updated) {
      isCreatingUser = false;
      return;
    }

    await grantPickedAlbums(updated.id);
    void goto(Route.viewUser(updated), { replaceState: true });
  };

  const onSubmit = async (event: Event) => {
    event.preventDefault();

    if (!valid) {
      return;
    }

    isCreatingUser = true;

    // Gallery (owner, 2026-12-24): an email that belongs to a deactivated account is offered for
    // reactivation instead of being sent to the create (which would fail on the unique email).
    const deactivated = deactivatedAccountFor(email);
    if (deactivated) {
      const confirmed = await modalManager.show(ReactivateUserConfirmModal, { user: deactivated });
      if (confirmed) {
        await reactivate(deactivated);
      } else {
        isCreatingUser = false;
      }
      return;
    }

    await executeMutation(
      createUserAdminMutation,
      [{ userAdminCreateDto: { email, password, shouldChangePassword, name, quotaSizeInBytes, notify, isAdmin } }],
      {
        onSuccess: (user) => {
          // Gallery fork (2026-12-20): admin album access — the albums picked on this form are
          // granted with Editor in the same step (decision: default role Editor). A failure here
          // does not undo the account: the user record's Albums card shows what was added.
          void finishCreate(user);
        },
      },
    );

    isCreatingUser = false;
  };
</script>

<FormModal title={$t('create_new_user')} size="small" disabled={!valid} submitText={$t('create')} {onClose} {onSubmit}>
  {#if success}
    <p class="text-sm text-immich-primary">{$t('new_user_created')}</p>
  {/if}

  <Stack gap={4}>
    <Field label={$t('email')} required>
      <Input bind:value={email} type="email" />
    </Field>

    {#if config.notifications.smtp.enabled}
      <Field label={$t('admin.send_welcome_email')}>
        <Switch id="send-welcome-email" bind:checked={notify} class="text-sm" />
      </Field>
    {/if}

    <Field label={$t('password')} required={!config.oauth.enabled}>
      <PasswordInput id="password" bind:value={password} autocomplete="new-password" />
    </Field>

    <Field label={$t('confirm_password')} required={!config.oauth.enabled}>
      <PasswordInput id="confirmPassword" bind:value={passwordConfirm} autocomplete="new-password" />
      <HelperText color="danger">{passwordMismatchMessage}</HelperText>
    </Field>

    <Field label={$t('admin.require_password_change_on_login')}>
      <Switch id="require-password-change" bind:checked={shouldChangePassword} class="text-start text-sm" />
    </Field>

    <Field label={$t('name')} required>
      <Input bind:value={name} />
    </Field>

    {#if albums.length > 0}
      <!-- Gallery fork (2026-12-20): admin album access — give the new account its albums here,
           as Editor (they can add memories, comment and love). The heading is rendered here, not
           via Field: @immich/ui inputs draw a Field's label themselves, so a bare list inside a
           Field showed no label at all. -->
      <div class="flex flex-col gap-1">
        <Heading tag="h4" size="tiny">{$t('admin_create_user_albums')}</Heading>
        <HelperText>{$t('admin_create_user_albums_hint')}</HelperText>
        <div class="flex flex-col gap-1" data-testid="create-user-albums">
          {#each albums as album (album.albumId)}
            <ListButton selected={selectedAlbumIds.has(album.albumId)} onclick={() => toggleAlbum(album.albumId)}>
              <span class="text-sm">{album.albumName}</span>
            </ListButton>
          {/each}
        </div>
      </div>
    {/if}

    <Field label={$t('admin.quota_size_gib')}>
      <Input bind:value={quotaSize} type="number" placeholder={$t('unlimited')} min="0" step="1" />
      {#if quotaSizeWarning}
        <HelperText color="danger">{$t('errors.quota_higher_than_disk_size')}</HelperText>
      {/if}
    </Field>

    <Field label={$t('admin.admin_user')}>
      <Switch bind:checked={isAdmin} />
    </Field>
  </Stack>
</FormModal>
