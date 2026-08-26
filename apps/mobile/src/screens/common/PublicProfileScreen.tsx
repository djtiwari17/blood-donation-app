import React from 'react';
import {
  View, Text, StyleSheet, ScrollView, ActivityIndicator, TouchableOpacity,
} from 'react-native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RouteProp } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { colors, fonts, spacing, radius } from '../../theme';
import { Header } from '../../components/Header';
import { Avatar } from '../../components/Avatar';
import { BloodGroupBadge } from '../../components/Badge';
import { AvailabilityBadge } from '../../components/AvailabilityBadge';
import { usersApi } from '../../api/users.api';

type ParamList = { PublicProfile: { username: string } };

interface Props {
  navigation: NativeStackNavigationProp<any>;
  route: RouteProp<ParamList, 'PublicProfile'>;
}

export const PublicProfileScreen: React.FC<Props> = ({ navigation, route }) => {
  const { username } = route.params;
  const insets = useSafeAreaInsets();

  const { data: profile, isLoading, isError } = useQuery({
    queryKey: ['publicProfile', username],
    queryFn: () => usersApi.getPublicProfile(username),
  });

  if (isLoading) {
    return (
      <View style={styles.container}>
        <Header title="Profile" onBack={() => navigation.goBack()} />
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      </View>
    );
  }

  if (isError || !profile) {
    return (
      <View style={styles.container}>
        <Header title="Profile" onBack={() => navigation.goBack()} />
        <View style={styles.centered}>
          <Ionicons name="person-outline" size={40} color={colors.grayLight} />
          <Text style={styles.errorTitle}>Profile not found</Text>
          <Text style={styles.errorText}>
            @{username} does not exist, or the account is no longer active.
          </Text>
        </View>
      </View>
    );
  }

  const location = [profile.area, profile.city].filter(Boolean).join(', ');

  return (
    <View style={styles.container}>
      <Header title="Profile" onBack={() => navigation.goBack()} />

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing.xl }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.cover}>
          <Avatar name={profile.name} size={80} />

          <View style={styles.nameRow}>
            <Text style={styles.name}>{profile.name}</Text>
            {profile.isVerified && (
              <Ionicons name="checkmark-circle" size={20} color={colors.success} />
            )}
          </View>

          <Text style={styles.username}>@{profile.username}</Text>

          <BloodGroupBadge group={profile.bloodGroup} size="md" />
        </View>

        {/* The headline the client asked for: one unambiguous status. */}
        <View style={styles.statusCard}>
          <Text style={styles.sectionLabel}>Donation availability</Text>
          <AvailabilityBadge availability={profile.availability} size="md" />
        </View>

        {/*
          Sets expectations for the searcher: an unverified donor can look
          available, but matching.service.ts only routes requests to VERIFIED
          donors (BR-03), and search exposes no phone number — so without this
          the profile is a dead end with no explanation.
        */}
        {profile.isDonor && !profile.isVerified && (
          <View style={styles.verifyCard}>
            <Ionicons name="shield-outline" size={18} color={colors.secondary} />
            <Text style={styles.verifyText}>
              This donor has not completed verification yet, so blood requests are not
              sent to them automatically.
            </Text>
          </View>
        )}

        {location ? (
          <View style={styles.infoCard}>
            <View style={styles.infoRow}>
              <Ionicons name="location-outline" size={18} color={colors.textSecondary} />
              <View style={styles.infoBody}>
                <Text style={styles.infoLabel}>Area</Text>
                <Text style={styles.infoValue}>{location}</Text>
              </View>
            </View>
          </View>
        ) : null}

        {/*
          No phone number and no exact location here by design: contact only
          ever happens through the existing blood-request flow, where the
          number is revealed after a match is ACCEPTED (M-03).
        */}
        <View style={styles.contactCard}>
          <Ionicons name="information-circle-outline" size={18} color={colors.textSecondary} />
          <Text style={styles.contactText}>
            To reach {profile.name.split(' ')[0]}, post a blood request. Nearby matching donors are
            notified and can share their contact details once they accept.
          </Text>
        </View>

        <TouchableOpacity
          style={styles.reportRow}
          activeOpacity={0.7}
          onPress={() => navigation.navigate('ReportUser', {
            userId: profile.id,
            userName: profile.name,
          })}
        >
          <Ionicons name="flag-outline" size={18} color={colors.error} />
          <Text style={styles.reportText}>Report this user</Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.screenBg },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.sm, padding: spacing.xl },
  errorTitle: { fontSize: fonts.sizes.base, fontWeight: '700', color: colors.textPrimary },
  errorText: { fontSize: fonts.sizes.sm, color: colors.textSecondary, textAlign: 'center' },
  content: { padding: spacing.base, gap: spacing.md },
  cover: {
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    paddingVertical: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  name: { fontSize: fonts.sizes.xl, fontWeight: '700', color: colors.textPrimary },
  username: { fontSize: fonts.sizes.md, color: colors.textSecondary },
  statusCard: {
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: spacing.base,
    gap: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sectionLabel: {
    fontSize: fonts.sizes.xs,
    fontWeight: '700',
    color: colors.textHint,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  infoCard: {
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    padding: spacing.base,
    borderWidth: 1,
    borderColor: colors.border,
  },
  infoRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  infoBody: { flex: 1 },
  infoLabel: { fontSize: fonts.sizes.xs, color: colors.textHint },
  infoValue: { fontSize: fonts.sizes.md, color: colors.textPrimary, fontWeight: '500' },
  verifyCard: {
    flexDirection: 'row',
    gap: spacing.sm,
    backgroundColor: '#E3F2FD',
    borderRadius: radius.md,
    padding: spacing.md,
  },
  verifyText: { flex: 1, fontSize: fonts.sizes.sm, color: colors.secondary, lineHeight: 19 },
  contactCard: {
    flexDirection: 'row',
    gap: spacing.sm,
    backgroundColor: colors.grayPale,
    borderRadius: radius.md,
    padding: spacing.md,
  },
  contactText: { flex: 1, fontSize: fonts.sizes.sm, color: colors.textSecondary, lineHeight: 19 },
  reportRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.md,
  },
  reportText: { fontSize: fonts.sizes.sm, color: colors.error, fontWeight: '600' },
});
