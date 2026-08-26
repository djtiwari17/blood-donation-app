import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity, ActivityIndicator,
} from 'react-native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import { colors, fonts, spacing, radius } from '../../theme';
import { Header } from '../../components/Header';
import { Input } from '../../components/Input';
import { Avatar } from '../../components/Avatar';
import { BloodGroupBadge } from '../../components/Badge';
import { AvailabilityBadge } from '../../components/AvailabilityBadge';
import { usersApi, PublicProfile } from '../../api/users.api';

interface Props {
  navigation: NativeStackNavigationProp<any>;
}

const DEBOUNCE_MS = 400;
// Matches SEARCH_MIN_LENGTH on the server. The field is a filter: partial
// input is expected, and the user picks from the options it returns.
const MIN_QUERY_LENGTH = 2;

export const UserSearchScreen: React.FC<Props> = ({ navigation }) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<PublicProfile[]>([]);
  const [searching, setSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);

  const requestSeq = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const runSearch = useCallback(async (value: string) => {
    const seq = requestSeq.current + 1;
    requestSeq.current = seq;
    setSearching(true);

    try {
      const response = await usersApi.searchByUsername(value);
      if (seq !== requestSeq.current) return; // superseded by a newer query
      setResults(response.results);
    } catch {
      if (seq !== requestSeq.current) return;
      setResults([]);
    } finally {
      if (seq === requestSeq.current) {
        setSearching(false);
        setHasSearched(true);
      }
    }
  }, []);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);

    const value = query.trim().toLowerCase();
    if (value.length < MIN_QUERY_LENGTH) {
      setResults([]);
      setHasSearched(false);
      setSearching(false);
      return;
    }

    timer.current = setTimeout(() => runSearch(value), DEBOUNCE_MS);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [query, runSearch]);

  const renderItem = ({ item }: { item: PublicProfile }) => (
    <TouchableOpacity
      style={styles.row}
      activeOpacity={0.7}
      onPress={() => navigation.navigate('PublicProfile', { username: item.username })}
    >
      <Avatar name={item.name} size={48} />

      <View style={styles.rowBody}>
        <View style={styles.nameRow}>
          <Text style={styles.name} numberOfLines={1}>{item.name}</Text>
          {item.isVerified && (
            <Ionicons name="checkmark-circle" size={14} color={colors.success} />
          )}
        </View>

        <Text style={styles.username}>@{item.username}</Text>

        {(item.area || item.city) && (
          <View style={styles.locationRow}>
            <Ionicons name="location-outline" size={12} color={colors.textHint} />
            <Text style={styles.location} numberOfLines={1}>
              {[item.area, item.city].filter(Boolean).join(', ')}
            </Text>
          </View>
        )}

        <View style={styles.badgeRow}>
          <AvailabilityBadge availability={item.availability} size="sm" showDetail={false} />
        </View>
      </View>

      <View style={styles.rowRight}>
        <BloodGroupBadge group={item.bloodGroup} size="sm" />
        <Ionicons name="chevron-forward" size={18} color={colors.grayLight} />
      </View>
    </TouchableOpacity>
  );

  const renderEmpty = () => {
    if (searching) return null;

    if (query.trim().length < MIN_QUERY_LENGTH) {
      return (
        <View style={styles.empty}>
          <Ionicons name="search-outline" size={40} color={colors.grayLight} />
          <Text style={styles.emptyTitle}>Search by username</Text>
          <Text style={styles.emptyText}>
            Start typing a username — matching profiles appear as you type.
          </Text>
        </View>
      );
    }

    if (hasSearched) {
      return (
        <View style={styles.empty}>
          <Ionicons name="person-outline" size={40} color={colors.grayLight} />
          <Text style={styles.emptyTitle}>No one found</Text>
          <Text style={styles.emptyText}>
            No username starts with “{query.trim().toLowerCase()}”. Try fewer characters.
          </Text>
        </View>
      );
    }

    return null;
  };

  return (
    <View style={styles.container}>
      <Header title="Find a user" onBack={() => navigation.goBack()} />

      <View style={styles.searchWrap}>
        <Input
          value={query}
          onChangeText={(text) => setQuery(text.replace(/\s/g, '').toLowerCase())}
          placeholder="Search username, e.g. rahul"
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus
          containerStyle={styles.searchInput}
        />
        {searching && <ActivityIndicator style={styles.spinner} size="small" color={colors.primary} />}
      </View>

      <FlatList
        data={results}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        ListEmptyComponent={renderEmpty}
        contentContainerStyle={results.length ? styles.list : styles.listEmpty}
        keyboardShouldPersistTaps="handled"
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.screenBg },
  searchWrap: {
    paddingHorizontal: spacing.base,
    paddingTop: spacing.md,
    backgroundColor: colors.white,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  searchInput: { marginBottom: spacing.md },
  spinner: { position: 'absolute', right: spacing.xl, top: spacing.xl },
  list: { padding: spacing.base, gap: spacing.md },
  listEmpty: { flexGrow: 1 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.white,
    borderRadius: radius.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  rowBody: { flex: 1, gap: 2 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  name: {
    fontSize: fonts.sizes.base,
    fontWeight: '700',
    color: colors.textPrimary,
    flexShrink: 1,
  },
  username: { fontSize: fonts.sizes.sm, color: colors.textSecondary },
  locationRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  location: { fontSize: fonts.sizes.xs, color: colors.textHint, flexShrink: 1 },
  badgeRow: { marginTop: spacing.xs },
  rowRight: { alignItems: 'center', gap: spacing.sm },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.xl,
    gap: spacing.sm,
  },
  emptyTitle: { fontSize: fonts.sizes.base, fontWeight: '700', color: colors.textPrimary },
  emptyText: {
    fontSize: fonts.sizes.sm,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
  },
});
