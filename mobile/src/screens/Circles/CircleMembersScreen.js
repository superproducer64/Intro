/**
 * CircleMembersScreen.js
 * Intro — pivot/circles
 *
 * Everyone in a circle you belong to. Tap a person to open their profile.
 * Route params: { circleId: string, circleName?: string, coverColor?: string }
 */

import React, { useEffect, useState, useCallback } from 'react';
import {
  View, Text, FlatList, TouchableOpacity, StyleSheet, SafeAreaView,
  ActivityIndicator, Image, RefreshControl,
} from 'react-native';
import { supabase } from '../../services/supabase';
import * as api from '../../services/api';

const COLORS = {
  accent: '#AA2246',
  bg:     '#F7F3EF',
  card:   '#FFFFFF',
  fg:     '#1E1A1D',
  muted:  '#6B6168',
  line:   '#ECE5DF',
  chipBg: '#EFE7E1',
};

export function MemberAvatar({ member, size = 44, ring, tint = COLORS.accent }) {
  return (
    <View
      style={[
        styles.avatar,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: COLORS.chipBg },
        ring && { borderWidth: 2, borderColor: ring },
      ]}
    >
      {member.photo ? (
        <Image source={{ uri: member.photo }} style={{ width: '100%', height: '100%' }} />
      ) : (
        <Text style={[styles.avatarInitial, { fontSize: size * 0.4, color: tint }]}>
          {(member.name || '?').charAt(0).toUpperCase()}
        </Text>
      )}
    </View>
  );
}

export default function CircleMembersScreen({ route, navigation }) {
  const { circleId, circleName, coverColor } = route.params ?? {};
  const tint = coverColor || COLORS.accent;

  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(false);
  const [myId, setMyId] = useState(null);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setMyId(data?.user?.id ?? null));
  }, []);

  const load = useCallback(async () => {
    try {
      setError(false);
      setMembers(await api.getCircleMembers(circleId));
    } catch (e) {
      console.warn('getCircleMembers:', e?.message || e);
      setError(true);
    }
  }, [circleId]);

  useEffect(() => {
    load().finally(() => setLoading(false));
  }, [load]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const openProfile = (m) => {
    if (m.userId === myId) {
      navigation.navigate('Main', { screen: 'Profile' });
    } else {
      navigation.navigate('ViewProfile', { userId: m.userId, name: m.name });
    }
  };

  const renderItem = ({ item }) => {
    const isMe = item.userId === myId;
    return (
      <TouchableOpacity style={styles.row} onPress={() => openProfile(item)} activeOpacity={0.8}>
        <MemberAvatar member={item} size={48} tint={tint} />
        <View style={styles.rowText}>
          <Text style={styles.name} numberOfLines={1}>
            {item.name}{isMe ? ' (you)' : ''}
          </Text>
          <Text style={styles.sub}>
            {item.joinedAt ? `Joined ${new Date(item.joinedAt).toLocaleDateString([], { month: 'short', year: 'numeric' })}` : 'Member'}
          </Text>
        </View>
        {item.role === 'host' && (
          <View style={[styles.hostPill, { backgroundColor: tint }]}>
            <Text style={styles.hostPillText}>Host</Text>
          </View>
        )}
        <Text style={styles.chevron}>›</Text>
      </TouchableOpacity>
    );
  };

  return (
    <SafeAreaView style={styles.safe}>
      <TouchableOpacity style={styles.backRow} onPress={() => navigation.goBack()}>
        <Text style={styles.backArrow}>←</Text>
        <Text style={styles.backLabel}>Back</Text>
      </TouchableOpacity>

      <View style={styles.header}>
        <Text style={styles.title}>Members</Text>
        {circleName ? <Text style={styles.subtitle}>{circleName}</Text> : null}
      </View>

      {loading ? (
        <View style={styles.centered}><ActivityIndicator color={tint} size="large" /></View>
      ) : error ? (
        <View style={styles.centered}>
          <Text style={styles.emptyText}>Couldn't load members.</Text>
          <TouchableOpacity onPress={() => { setLoading(true); load().finally(() => setLoading(false)); }}>
            <Text style={[styles.retry, { color: tint }]}>Try again</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <FlatList
          data={members}
          keyExtractor={(m) => m.userId}
          renderItem={renderItem}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={tint} />}
          ListHeaderComponent={
            <Text style={styles.count}>
              {members.length} {members.length === 1 ? 'person' : 'people'}
            </Text>
          }
          ListEmptyComponent={
            <Text style={styles.emptyText}>Join this circle to see who's in it.</Text>
          }
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },

  backRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 12, paddingBottom: 4, gap: 6 },
  backArrow: { fontSize: 20, color: COLORS.accent },
  backLabel: { fontSize: 15, color: COLORS.accent, fontWeight: '500' },

  header: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 12, gap: 2 },
  title: { fontSize: 28, fontWeight: '800', color: COLORS.fg, letterSpacing: -0.5 },
  subtitle: { fontSize: 15, color: COLORS.muted },

  list: { paddingHorizontal: 20, paddingBottom: 48 },
  count: {
    fontSize: 12, fontWeight: '700', letterSpacing: 0.96, textTransform: 'uppercase',
    color: COLORS.accent, marginBottom: 12,
  },

  row: {
    flexDirection: 'row', alignItems: 'center', gap: 14,
    backgroundColor: COLORS.card, borderRadius: 16, padding: 14, marginBottom: 10,
    borderWidth: 1, borderColor: COLORS.line,
  },
  rowText: { flex: 1, gap: 2 },
  name: { fontSize: 16, fontWeight: '600', color: COLORS.fg },
  sub: { fontSize: 13, color: COLORS.muted },
  hostPill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  hostPillText: { fontSize: 12, fontWeight: '700', color: '#FFF' },
  chevron: { fontSize: 22, color: COLORS.muted, marginLeft: 2 },

  avatar: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  avatarInitial: { fontWeight: '700' },

  emptyText: { fontSize: 15, color: COLORS.muted, textAlign: 'center', marginTop: 24 },
  retry: { fontSize: 15, fontWeight: '600' },
});
