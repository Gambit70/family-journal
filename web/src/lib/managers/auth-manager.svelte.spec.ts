import { getAboutInfo, getAdminConfig, getMyPreferences, getMyUser, getUserConfig } from '@immich/sdk';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@immich/sdk', async () => {
  const actual = await vi.importActual<typeof import('@immich/sdk')>('@immich/sdk');
  return {
    ...actual,
    getMyUser: vi.fn(),
    getMyPreferences: vi.fn(),
    getAboutInfo: vi.fn(),
    getUserConfig: vi.fn(),
    getAdminConfig: vi.fn(),
  };
});

vi.mock('#lib/managers/event-manager.svelte.ts', () => ({
  eventManager: { on: vi.fn(), emit: vi.fn() },
}));

// Imported after the mocks so the singleton is built against them.
const { authManager } = await import('./auth-manager.svelte');
const { queryClient } = await import('#lib/queries/client.ts');

const adminUser = (overrides: Record<string, unknown> = {}) =>
  ({
    id: 'u-admin',
    email: 'admin@example.com',
    name: 'Admin',
    isAdmin: true,
    isOnboarded: true,
    ...overrides,
  }) as never;

// getUserConfigQuery selects through `withEffectiveFlags`, which reads machineLearning.* — the stub
// needs the shape, not just an empty object.
const userConfig = {
  machineLearning: {
    enabled: false,
    clip: { enabled: true },
    facialRecognition: { enabled: true },
    ocr: { enabled: true },
    duplicateDetection: { enabled: true },
  },
} as never;

describe('AuthManager.refresh — admin config is best-effort', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authManager.reset();
    queryClient.clear();
    vi.mocked(getMyPreferences).mockResolvedValue({} as never);
    vi.mocked(getAboutInfo).mockResolvedValue({ licensed: false } as never);
    vi.mocked(getUserConfig).mockResolvedValue(userConfig);
  });

  it('signs an administrator in when the admin config is refused at the edge (404)', async () => {
    // The tunnel's edge answers 404 for /api/admin/* (admin stays LAN-only). Before the fix that refusal
    // left the admin signed out and bounced the browser back to the login page.
    vi.mocked(getMyUser).mockResolvedValue(adminUser());
    vi.mocked(getAdminConfig).mockRejectedValue(new Error('Not Found'));

    await authManager.refresh();

    expect(getAdminConfig).toHaveBeenCalled();
    expect(authManager.authenticated).toBe(true);
    expect(authManager.user.isAdmin).toBe(true);
  });

  it('still loads the admin config when it is reachable (on the LAN)', async () => {
    vi.mocked(getMyUser).mockResolvedValue(adminUser());
    vi.mocked(getAdminConfig).mockResolvedValue({} as never);

    await authManager.refresh();

    expect(getAdminConfig).toHaveBeenCalled();
    expect(authManager.authenticated).toBe(true);
  });

  it('does not request the admin config for a non-admin user', async () => {
    vi.mocked(getMyUser).mockResolvedValue(adminUser({ isAdmin: false }));

    await authManager.refresh();

    expect(getAdminConfig).not.toHaveBeenCalled();
    expect(authManager.authenticated).toBe(true);
  });
});
