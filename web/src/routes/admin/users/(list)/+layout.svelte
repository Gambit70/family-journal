<script lang="ts">
  import AdminPageLayout from '#lib/components/layouts/AdminPageLayout.svelte';
  import { createPreloadedQuery } from '#lib/queries/client.ts';
  import { searchUsersAdminQuery } from '#lib/queries/user-admin.query.ts';
  import { Route } from '#lib/route.ts';
  import { getUserAdminActions, getUserAdminsActions } from '#lib/services/user-admin.service.ts';
  import { locale } from '#lib/stores/preferences.store.ts';
  import { getByteUnitString } from '#lib/utils/byte-units.ts';
  import type { UserAdminResponseDto } from '@immich/sdk';
  import {
    CommandPaletteDefaultProvider,
    Container,
    ContextMenuButton,
    Heading,
    Icon,
    Link,
    MenuItemType,
    Table,
    TableBody,
    TableCell,
    TableHeader,
    TableHeading,
    TableRow,
  } from '@immich/ui';
  import { mdiInfinity } from '@mdi/js';
  import type { Snippet } from 'svelte';
  import { t } from 'svelte-i18n';
  import type { LayoutData } from './$types';

  type Props = {
    children?: Snippet;
    data: LayoutData;
  };

  let { children, data }: Props = $props();

  const query = createPreloadedQuery(() => searchUsersAdminQuery({ withDeleted: true }));
  const users = $derived(query.data);

  // Gallery (owner, 2026-12-24): active accounts first, deactivated ones grouped at the bottom under their
  // own heading — the people you actually deal with are the ones at the top of the list. Each group is sorted
  // by name (the server returns users newest-first by createdAt), case-insensitively in the UI's language.
  const byName = (a: UserAdminResponseDto, b: UserAdminResponseDto) =>
    a.name.localeCompare(b.name, $locale || undefined, { sensitivity: 'base' });
  const activeUsers = $derived(users.filter((user) => !user.deletedAt).sort(byName));
  const deactivatedUsers = $derived(users.filter((user) => !!user.deletedAt).sort(byName));

  const { Create } = $derived(getUserAdminsActions($t));

  const getActionsForUser = (user: UserAdminResponseDto) => {
    const { Detail, Update, Deactivate, Restore, ResetPassword, ResetPinCode } = getUserAdminActions($t, user);
    return [Detail, Update, ResetPassword, ResetPinCode, MenuItemType.Divider, Restore, Deactivate];
  };

  const classes = {
    column1: 'w-8/12 md:w-5/12 lg:w-4/12',
    column2: 'hidden md:block md:w-5/12 lg:w-4/12',
    column3: 'hidden lg:block lg:w-2/12',
    column4: 'w-4/12 md:w-2/12 flex justify-end',
  };
</script>

<CommandPaletteDefaultProvider name={$t('users')} actions={[Create]} />

{#snippet tableHead()}
  <TableHeader>
    <TableHeading class={classes.column1}>{$t('name')}</TableHeading>
    <TableHeading class={classes.column2}>{$t('email')}</TableHeading>
    <TableHeading class={classes.column3}>{$t('has_quota')}</TableHeading>
  </TableHeader>
{/snippet}

{#snippet userRow(user: UserAdminResponseDto)}
  <TableRow color={user.deletedAt ? 'danger' : undefined}>
    <TableCell class={classes.column1}>
      <Link href={Route.viewUser(user)}>{user.name}</Link>
    </TableCell>
    <TableCell class={classes.column2}>{user.email}</TableCell>
    <TableCell class={classes.column3}>
      <div class="container mx-auto flex flex-wrap justify-center">
        {#if user.quotaSizeInBytes !== null && user.quotaSizeInBytes >= 0}
          {getByteUnitString(user.quotaSizeInBytes, $locale)}
        {:else}
          <Icon icon={mdiInfinity} size="16" />
        {/if}
      </div>
    </TableCell>
    <TableCell class={classes.column4}>
      <ContextMenuButton color="primary" aria-label={$t('open')} items={getActionsForUser(user)} />
    </TableCell>
  </TableRow>
{/snippet}

<AdminPageLayout breadcrumbs={[{ title: data.meta.title }]} actions={[Create]}>
  <Container center size="large">
    <Table class="mt-4" striped spacing="small" size="small">
      {@render tableHead()}

      <TableBody>
        {#each activeUsers as user (user.id)}
          {@render userRow(user)}
        {/each}
      </TableBody>
    </Table>

    {#if deactivatedUsers.length > 0}
      <Heading tag="h2" size="small" class="mt-8" data-testid="users-deactivated-heading">
        {$t('admin_users_deactivated', { values: { count: deactivatedUsers.length } })}
      </Heading>
      <Table class="mt-2" striped spacing="small" size="small">
        {@render tableHead()}

        <TableBody>
          {#each deactivatedUsers as user (user.id)}
            {@render userRow(user)}
          {/each}
        </TableBody>
      </Table>
    {/if}

    {@render children?.()}
  </Container>
</AdminPageLayout>
