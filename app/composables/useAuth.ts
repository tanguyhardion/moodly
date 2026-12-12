import { clearSessionToken, getSessionToken, moodlyBackendService } from '~/utils/moodly-backend';

// Shared across the app; the `api` plugin flips it to false when the backend rejects the token.
const isAuthenticated = ref(false);

export function useAuth() {
  /** Restores the session from sessionStorage. The backend still validates the token on every call. */
  const restoreSession = () => {
    isAuthenticated.value = !!getSessionToken();
  };

  // Get the next launch's passkey challenge now, so its prompt opens without a network wait
  const prefetchPasskeyChallenge = () => {
    try {
      if (localStorage.getItem('moodly-passkey-id')) void moodlyBackendService.prefetchPasskeyChallenge();
    } catch {
      // No passkey on this device
    }
  };

  const login = async (password: string) => {
    await moodlyBackendService.login(password);
    isAuthenticated.value = true;
    prefetchPasskeyChallenge();
    // Typing the password is what opens protected notes; a passkey login leaves them locked
    void useVault().unlockAfterLogin(password);
  };

  const loginWithPasskey = async (passkeyId?: string) => {
    await moodlyBackendService.loginWithPasskey(passkeyId);
    isAuthenticated.value = true;
    prefetchPasskeyChallenge();
  };

  const logout = () => {
    clearSessionToken();
    isAuthenticated.value = false;
    useVault().lock();
  };

  return {
    isAuthenticated: readonly(isAuthenticated),
    restoreSession,
    login,
    loginWithPasskey,
    logout,
  };
}
