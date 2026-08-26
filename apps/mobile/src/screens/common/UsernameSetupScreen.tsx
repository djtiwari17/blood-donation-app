import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, ActivityIndicator, Alert, KeyboardAvoidingView, Platform,
} from 'react-native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RouteProp } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { validateUsername, USERNAME_MAX_LENGTH } from '@blood-donation/types';
import { colors, fonts, spacing, radius } from '../../theme';
import { Header } from '../../components/Header';
import { Input } from '../../components/Input';
import { Button } from '../../components/Button';
import { usersApi } from '../../api/users.api';
import { useAuthStore } from '../../store/auth.store';

type ParamList = { UsernameSetup?: { isFirstTime?: boolean } };

interface Props {
  navigation: NativeStackNavigationProp<any>;
  route: RouteProp<ParamList, 'UsernameSetup'>;
}

type CheckState =
  | { kind: 'idle' }
  | { kind: 'checking' }
  | { kind: 'available' }
  | { kind: 'unavailable'; reason: string };

const DEBOUNCE_MS = 400;

export const UsernameSetupScreen: React.FC<Props> = ({ navigation, route }) => {
  const isFirstTime = route.params?.isFirstTime ?? false;
  const user = useAuthStore((state) => state.user);

  const [value, setValue] = useState('');
  const [check, setCheck] = useState<CheckState>({ kind: 'idle' });
  const [saving, setSaving] = useState(false);

  // Guards against a slow earlier response overwriting a newer one.
  const requestSeq = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const runCheck = useCallback(async (candidate: string) => {
    // Same rules the server enforces — no point spending a request on input
    // that cannot be valid.
    const local = validateUsername(candidate);
    if (!local.valid) {
      setCheck({ kind: 'unavailable', reason: local.error as string });
      return;
    }

    const seq = requestSeq.current + 1;
    requestSeq.current = seq;
    setCheck({ kind: 'checking' });

    try {
      const result = await usersApi.checkUsername(candidate);
      if (seq !== requestSeq.current) return; // a newer keystroke won
      setCheck(result.available
        ? { kind: 'available' }
        : { kind: 'unavailable', reason: result.reason ?? 'Not available' });
    } catch {
      if (seq !== requestSeq.current) return;
      setCheck({ kind: 'idle' });
    }
  }, []);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);

    const candidate = value.trim().toLowerCase();
    if (!candidate) {
      setCheck({ kind: 'idle' });
      return;
    }

    timer.current = setTimeout(() => runCheck(candidate), DEBOUNCE_MS);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [value, runCheck]);

  const handleSave = async () => {
    const candidate = value.trim().toLowerCase();
    const local = validateUsername(candidate);
    if (!local.valid) {
      Alert.alert('Invalid username', local.error);
      return;
    }

    setSaving(true);
    try {
      const result = await usersApi.setUsername(candidate);
      // Keep the cached user in step so the profile screen shows it at once.
      // Direct setState matches how RootNavigator refreshes the cached user.
      if (user) useAuthStore.setState({ user: { ...user, username: result.username } });
      navigation.goBack();
    } catch (error: any) {
      const status = error?.response?.status;
      const message = error?.response?.data?.message;

      if (status === 409) {
        setCheck({ kind: 'unavailable', reason: 'This username is already taken' });
      } else if (status === 429) {
        Alert.alert(
          'Cannot change yet',
          typeof message === 'string' ? message : 'You changed your username too recently.',
        );
      } else {
        Alert.alert('Error', typeof message === 'string' ? message : 'Could not save your username.');
      }
    } finally {
      setSaving(false);
    }
  };

  const canSave = check.kind === 'available' && !saving;

  return (
    <View style={styles.container}>
      <Header
        title={isFirstTime ? 'Choose a username' : 'Change username'}
        onBack={() => navigation.goBack()}
      />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={styles.intro}>
            Your username is how others find you in the app. Pick something easy to share.
          </Text>

          {user?.username ? (
            <View style={styles.currentCard}>
              <Text style={styles.currentLabel}>Current username</Text>
              <Text style={styles.currentValue}>@{String(user.username)}</Text>
            </View>
          ) : null}

          <Input
            label="New username"
            value={value}
            onChangeText={(text) => setValue(text.replace(/\s/g, '').toLowerCase())}
            placeholder="e.g. rahul_sharma"
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={USERNAME_MAX_LENGTH}
          />

          <View style={styles.statusRow}>
            {check.kind === 'checking' && (
              <>
                <ActivityIndicator size="small" color={colors.gray} />
                <Text style={styles.checking}>Checking availability…</Text>
              </>
            )}
            {check.kind === 'available' && (
              <>
                <Ionicons name="checkmark-circle" size={16} color={colors.success} />
                <Text style={styles.available}>@{value.trim().toLowerCase()} is available</Text>
              </>
            )}
            {check.kind === 'unavailable' && (
              <>
                <Ionicons name="close-circle" size={16} color={colors.error} />
                <Text style={styles.unavailable}>{check.reason}</Text>
              </>
            )}
          </View>

          <View style={styles.rulesCard}>
            <Text style={styles.rulesTitle}>Username rules</Text>
            {[
              '3 to 20 characters',
              'Must start with a letter',
              'Letters, numbers and underscore only',
              'You can change it again after 30 days',
            ].map((rule) => (
              <View key={rule} style={styles.ruleRow}>
                <Ionicons name="ellipse" size={5} color={colors.textHint} />
                <Text style={styles.ruleText}>{rule}</Text>
              </View>
            ))}
          </View>

          <Button
            label={saving ? 'Saving…' : 'Save username'}
            onPress={handleSave}
            disabled={!canSave}
          />

          {isFirstTime && (
            <Button
              label="Skip for now"
              variant="ghost"
              onPress={() => navigation.goBack()}
            />
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.screenBg },
  flex: { flex: 1 },
  content: { padding: spacing.base, paddingBottom: spacing.xxl },
  intro: {
    fontSize: fonts.sizes.md,
    color: colors.textSecondary,
    marginBottom: spacing.lg,
    lineHeight: 21,
  },
  currentCard: {
    backgroundColor: colors.white,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.base,
    borderWidth: 1,
    borderColor: colors.border,
  },
  currentLabel: { fontSize: fonts.sizes.xs, color: colors.textSecondary },
  currentValue: {
    fontSize: fonts.sizes.lg,
    fontWeight: '700',
    color: colors.textPrimary,
    marginTop: 2,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: 22,
    marginBottom: spacing.base,
  },
  checking: { fontSize: fonts.sizes.sm, color: colors.textSecondary },
  available: { fontSize: fonts.sizes.sm, color: colors.success, fontWeight: '600' },
  unavailable: { fontSize: fonts.sizes.sm, color: colors.error, flex: 1 },
  rulesCard: {
    backgroundColor: colors.white,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  rulesTitle: {
    fontSize: fonts.sizes.sm,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: spacing.sm,
  },
  ruleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.xs },
  ruleText: { fontSize: fonts.sizes.sm, color: colors.textSecondary },
});
