import { useEffect, useRef } from 'react';
import { Alert } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { navigationRef } from '../navigation/navigationRef';
import { useAuthStore } from '../store/auth.store';

// Keyed per user: two accounts sharing a device each get their own prompt.
// SecureStore keys allow [A-Za-z0-9._-], so the raw UUID is safe to append.
const dismissedKey = (userId: string) => `usernamePromptDismissed_${userId}`;

/**
 * Nudges existing users to replace their auto-generated username, once.
 *
 * Deliberately non-blocking: it is a native alert over whatever screen the
 * user landed on, "Not now" is remembered forever, and nothing about the app
 * is gated on answering it. Users backfilled by migration
 * 20260826120000_user_username already have a working username, so this is
 * cosmetic — it must never get in the way of posting or answering a request.
 *
 * Trigger condition is `username set` + `usernameUpdatedAt still null`, i.e.
 * the handle is the generated one and has never been chosen by the user.
 */
export const useUsernamePrompt = () => {
  const user = useAuthStore((state) => state.user);
  const hasRun = useRef(false);

  useEffect(() => {
    if (hasRun.current || !user) return;

    const username = user.username as string | null | undefined;
    const usernameUpdatedAt = user.usernameUpdatedAt as string | null | undefined;

    // Nothing to prompt about if they have already chosen one.
    if (!username || usernameUpdatedAt) return;

    hasRun.current = true;

    (async () => {
      const key = dismissedKey(user.id);
      const dismissed = await SecureStore.getItemAsync(key);
      if (dismissed) return;

      // Let the navigator finish mounting before offering to navigate.
      if (!navigationRef.isReady()) return;

      Alert.alert(
        'Pick your username',
        `You were given @${username} automatically. Choose your own so friends can find you more easily.`,
        [
          {
            text: 'Not now',
            style: 'cancel',
            onPress: () => {
              SecureStore.setItemAsync(key, '1').catch(() => undefined);
            },
          },
          {
            text: 'Choose username',
            onPress: () => {
              SecureStore.setItemAsync(key, '1').catch(() => undefined);
              // Same cast the notification deep-link handler uses — the
              // container ref is untyped across the two navigators.
              const nav = navigationRef.navigate as (name: string, params?: object) => void;
              try {
                nav('Home', { screen: 'UsernameSetup', params: { isFirstTime: true } });
              } catch {
                // Route missing from the active navigator — ignore.
              }
            },
          },
        ],
        { cancelable: true },
      );
    })();
  }, [user]);
};
