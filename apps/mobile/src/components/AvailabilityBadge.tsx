import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, fonts, spacing, radius } from '../theme';
import type { Availability } from '../api/users.api';

interface Props {
  availability: Availability;
  /** 'sm' for list rows, 'md' for the profile header. */
  size?: 'sm' | 'md';
  /** Show the "eligible again on ..." line under the label. */
  showDetail?: boolean;
}

const formatDate = (iso: string): string =>
  new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

/**
 * The reason line shown beneath the status. The server already decides the
 * headline label; this only explains it.
 */
const detailFor = (availability: Availability): string | null => {
  const { reason, nextEligibleDate } = availability;

  if (reason === 'RECENT_DONATION') {
    return nextEligibleDate
      ? `Donated recently · eligible again on ${formatDate(nextEligibleDate)}`
      : 'Donated recently';
  }
  if (reason === 'TOGGLED_OFF') return 'Donor has paused their availability';
  if (reason === 'NOT_A_DONOR') return 'This account does not donate';
  return null;
};

export const AvailabilityBadge: React.FC<Props> = ({
  availability, size = 'md', showDetail = true,
}) => {
  const isAvailable = availability.status === 'AVAILABLE';
  const detail = showDetail ? detailFor(availability) : null;

  return (
    <View>
      <View
        style={[
          styles.pill,
          size === 'sm' ? styles.pillSm : styles.pillMd,
          isAvailable ? styles.availableBg : styles.unavailableBg,
        ]}
      >
        <Ionicons
          name={isAvailable ? 'checkmark-circle' : 'pause-circle'}
          size={size === 'sm' ? 14 : 18}
          color={isAvailable ? colors.success : colors.gray}
        />
        <Text
          style={[
            styles.label,
            size === 'sm' ? styles.labelSm : styles.labelMd,
            isAvailable ? styles.availableText : styles.unavailableText,
          ]}
        >
          {availability.label}
        </Text>
      </View>

      {detail && <Text style={styles.detail}>{detail}</Text>}
    </View>
  );
};

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: spacing.xs,
    borderRadius: radius.xl,
  },
  pillSm: { paddingVertical: 3, paddingHorizontal: spacing.sm },
  pillMd: { paddingVertical: spacing.xs, paddingHorizontal: spacing.md },
  availableBg: { backgroundColor: colors.successLight },
  unavailableBg: { backgroundColor: colors.grayPale },
  label: { fontWeight: '700' },
  labelSm: { fontSize: fonts.sizes.xs },
  labelMd: { fontSize: fonts.sizes.sm },
  availableText: { color: colors.success },
  unavailableText: { color: colors.textSecondary },
  detail: {
    fontSize: fonts.sizes.xs,
    color: colors.textSecondary,
    marginTop: spacing.xs,
  },
});
