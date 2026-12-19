import { sdkMock } from '#lib/gallery/__mocks__/sdk.mock.ts';
import type { UserAdminResponseDto } from '@immich/sdk';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page, userEvent } from 'vitest/browser';

// Loaded after the sdk mock (browser mode: a static import would link the query module to the real
// SDK before the mock is registered — same pattern as TagPeopleModal.spec.ts).
let DeactivateUserConfirmModal: typeof import('./DeactivateUserConfirmModal.svelte').default;
beforeAll(async () => {
  DeactivateUserConfirmModal = (await import('./DeactivateUserConfirmModal.svelte')).default;
});

const user = { id: 'user-1', name: 'Alex', email: 'alex@example.test' } as unknown as UserAdminResponseDto;

describe('DeactivateUserConfirmModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sdkMock.deleteUserAdmin.mockResolvedValue(user as never);
  });

  it('explains the deactivation and sends it with force false', async () => {
    const onClose = vi.fn();
    await render(DeactivateUserConfirmModal, { user, onClose });

    await expect.element(page.getByText('deactivate_user')).toBeInTheDocument();
    expect(document.body.textContent).toContain('user_deactivate_description');

    await userEvent.click(page.getByRole('button', { name: 'deactivate' }));

    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(sdkMock.deleteUserAdmin).toHaveBeenCalledWith({ id: 'user-1', userAdminDeleteDto: { force: false } });
  });

  it('closes without calling the server on cancel', async () => {
    const onClose = vi.fn();
    await render(DeactivateUserConfirmModal, { user, onClose });

    await userEvent.click(page.getByRole('button', { name: 'Cancel' }));

    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(sdkMock.deleteUserAdmin).not.toHaveBeenCalled();
  });

  it('shows the failure and stays open when the server refuses', async () => {
    sdkMock.deleteUserAdmin.mockRejectedValue(new Error('refused'));
    const onClose = vi.fn();
    await render(DeactivateUserConfirmModal, { user, onClose });

    await userEvent.click(page.getByRole('button', { name: 'deactivate' }));

    await expect.element(page.getByTestId('user-deactivate-failure')).toHaveTextContent('user_deactivate_failed');
    expect(onClose).not.toHaveBeenCalled();
  });
});
