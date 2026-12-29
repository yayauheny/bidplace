import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'expo-router';

import { logInfrastructureError } from '../../errors';
import { clearAccountFormDrafts } from '../../lib/local-form-draft';
import { useAuth } from '../../providers/auth-provider';

export async function completeAccountLogout(input: {
  logout: (beforeRetirement: () => void) => Promise<void>;
  replaceHome: () => void;
  canLeave?: () => boolean;
}): Promise<void> {
  try {
    await input.logout(() => {
      if (!input.canLeave || input.canLeave()) input.replaceHome();
    });
  } catch (error) {
    logInfrastructureError(error, 'account-logout');
  }
}

export function useAccountLogout() {
  const auth = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const mounted = useRef(true);
  const pathnameRef = useRef(pathname);
  pathnameRef.current = pathname;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const logout = useCallback(async () => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    const path = pathnameRef.current;
    // Local form drafts belong to the signed-in account only; drop them with
    // the session so a later login never resurrects pre-logout input.
    if (auth.user?.id) clearAccountFormDrafts(auth.user.id);
    try {
      await completeAccountLogout({
        logout: auth.logout,
        replaceHome: () => {
          router.replace('/');
        },
        canLeave: () => mounted.current && pathnameRef.current === path,
      });
    } finally {
      pending.current = false;
      if (mounted.current) setBusy(false);
    }
  }, [auth, router]);

  return { logout, busy };
}
