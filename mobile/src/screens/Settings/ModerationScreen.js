// src/screens/Settings/ModerationScreen.js
// Admin-only moderation queue, reached from the "Moderation" button on the
// Profile tab (shown only when is_admin() is true). Every action goes through
// security-definer SQL functions (admin_list_reports, admin_resolve_report,
// admin_unsuspend_user) that re-check the caller's role server-side, so
// hiding the button is a convenience, not the security boundary.
//
// Actions per report:
//   Dismiss          -> report resolved, nothing else changes
//   Remove content   -> the reported Café message / prompt answer is deleted
//   Suspend user     -> user can no longer post anywhere; reported content is removed
import React, { useCallback, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, FlatList, Alert, ActivityIndicator, RefreshControl } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { COLORS, SPACING, BORDER_RADIUS } from '../../constants/theme';
import * as api from '../../services/api';

const CONTENT_LABELS = { cafe_message: 'Café message', prompt_response: 'Prompt answer' };
const RESOLUTION_LABELS = { dismissed: 'Dismissed', content_removed: 'Content removed', user_suspended: 'User suspended' };

function timeAgo(iso) {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 60) return `${Math.max(mins, 1)}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

export default function ModerationScreen({ navigation }) {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [mode, setMode] = useState('open'); // 'open' | 'all' | 'suggestions'
  const showResolved = mode === 'all';
  const [reports, setReports] = useState([]);
  const [suggestions, setSuggestions] = useState([]);
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async (includeResolved, which = 'reports') => {
    try {
      if (which === 'suggestions') setSuggestions(await api.listSuggestions(false));
      else setReports(await api.listReports(includeResolved));
    } catch (e) {
      Alert.alert('Could not load reports', e.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load(showResolved, mode === 'suggestions' ? 'suggestions' : 'reports');
    }, [load, showResolved, mode])
  );

  const runAction = (report, action) => {
    const name = report.reported_name || 'this user';
    const copy = {
      dismissed: ['Dismiss report?', 'No action will be taken.', 'Dismiss'],
      content_removed: ['Remove content?', `The reported ${CONTENT_LABELS[report.content_type]?.toLowerCase() || 'content'} will be deleted for everyone.`, 'Remove'],
      user_suspended: [`Suspend ${name}?`, `${name} won't be able to post anywhere in Intro, and the reported content will be deleted.`, 'Suspend'],
    }[action];

    Alert.alert(copy[0], copy[1], [
      { text: 'Cancel', style: 'cancel' },
      {
        text: copy[2],
        style: action === 'dismissed' ? 'default' : 'destructive',
        onPress: async () => {
          setBusyId(report.id);
          try {
            await api.resolveReport(report.id, action);
            await load(showResolved, 'reports');
          } catch (e) {
            Alert.alert('Error', e.message);
          } finally {
            setBusyId(null);
          }
        },
      },
    ]);
  };

  const handleUnsuspend = (report) => {
    Alert.alert(`Lift suspension for ${report.reported_name || 'this user'}?`, 'They will be able to post again.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Lift',
        onPress: async () => {
          setBusyId(report.id);
          try {
            await api.unsuspendUser(report.reported_id);
            await load(showResolved, 'reports');
          } catch (e) {
            Alert.alert('Error', e.message);
          } finally {
            setBusyId(null);
          }
        },
      },
    ]);
  };

  const review = (item, approve) => {
    const what = item.kind === 'circle' ? `the circle "${item.title}"` : 'this prompt';
    Alert.alert(
      approve ? 'Approve?' : 'Decline?',
      approve
        ? (item.kind === 'circle' ? `Creates ${what} with you as host. ${item.user_name || 'The suggester'} is added as a member.` : `Adds it as tomorrow's prompt in ${item.circle_name}.`)
        : 'The suggestion is closed. Nothing is created.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: approve ? 'Approve' : 'Decline',
          style: approve ? 'default' : 'destructive',
          onPress: async () => {
            setBusyId(item.id);
            try {
              await api.reviewSuggestion(item.id, approve);
              await load(false, 'suggestions');
            } catch (e) {
              Alert.alert('Error', e.message);
            } finally {
              setBusyId(null);
            }
          },
        },
      ]
    );
  };

  const renderSuggestion = ({ item }) => (
    <View style={styles.card}>
      <View style={styles.cardTop}>
        <Text style={styles.reason}>{item.kind === 'circle' ? 'New circle' : `Prompt · ${item.circle_name || ''}`}</Text>
        <Text style={styles.time}>{timeAgo(item.created_at)}</Text>
      </View>
      <Text style={[styles.excerpt, { marginTop: SPACING.sm }]}>{item.title}</Text>
      {item.details ? <Text style={styles.details}>{item.details}</Text> : null}
      <Text style={styles.people}>from <Text style={styles.name}>{item.user_name || 'a member'}</Text></Text>
      {busyId === item.id ? (
        <ActivityIndicator color={COLORS.primary} style={{ marginTop: SPACING.md }} />
      ) : (
        <View style={styles.actions}>
          <TouchableOpacity style={[styles.btn, styles.btnApprove]} onPress={() => review(item, true)}>
            <Text style={[styles.btnText, styles.btnApproveText]}>Approve</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.btn} onPress={() => review(item, false)}>
            <Text style={styles.btnText}>Decline</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );

  const renderReport = ({ item }) => {
    const resolved = item.status === 'resolved';
    const busy = busyId === item.id;
    const hasContent = !!item.content_id && !!CONTENT_LABELS[item.content_type];
    return (
      <View style={[styles.card, resolved && styles.cardResolved]}>
        <View style={styles.cardTop}>
          <Text style={styles.reason}>{item.reason || 'Report'}</Text>
          <Text style={styles.time}>{timeAgo(item.created_at)}</Text>
        </View>

        <Text style={styles.people}>
          <Text style={styles.name}>{item.reporter_name || 'Someone'}</Text> reported{' '}
          <Text style={styles.name}>{item.reported_name || 'a user'}</Text>
          {item.reported_suspended ? <Text style={styles.suspendedTag}>  · suspended</Text> : null}
        </Text>

        {item.content_excerpt ? (
          <View style={styles.excerptBox}>
            <Text style={styles.excerptLabel}>{CONTENT_LABELS[item.content_type] || 'Content'}</Text>
            <Text style={styles.excerpt}>“{item.content_excerpt}”</Text>
          </View>
        ) : null}

        {item.details ? <Text style={styles.details}>{item.details}</Text> : null}

        {busy ? (
          <ActivityIndicator color={COLORS.primary} style={{ marginTop: SPACING.md }} />
        ) : resolved ? (
          <View style={styles.actions}>
            <Text style={styles.resolution}>{RESOLUTION_LABELS[item.resolution] || 'Resolved'}</Text>
            {item.reported_suspended && (
              <TouchableOpacity style={styles.btn} onPress={() => handleUnsuspend(item)}>
                <Text style={styles.btnText}>Lift suspension</Text>
              </TouchableOpacity>
            )}
          </View>
        ) : (
          <View style={styles.actions}>
            <TouchableOpacity style={styles.btn} onPress={() => runAction(item, 'dismissed')}>
              <Text style={styles.btnText}>Dismiss</Text>
            </TouchableOpacity>
            {hasContent && (
              <TouchableOpacity style={styles.btn} onPress={() => runAction(item, 'content_removed')}>
                <Text style={styles.btnText}>Remove content</Text>
              </TouchableOpacity>
            )}
            {!item.reported_suspended && (
              <TouchableOpacity style={[styles.btn, styles.btnDanger]} onPress={() => runAction(item, 'user_suspended')}>
                <Text style={[styles.btnText, styles.btnDangerText]}>Suspend user</Text>
              </TouchableOpacity>
            )}
          </View>
        )}
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Text style={styles.backBtn}>‹ Back</Text>
        </TouchableOpacity>
        <Text style={styles.header}>Moderation</Text>
        <View style={{ width: 60 }} />
      </View>

      <View style={styles.tabs}>
        {[['open', 'Open reports'], ['all', 'All reports'], ['suggestions', 'Suggestions']].map(([key, label]) => (
          <TouchableOpacity key={key} style={[styles.tab, mode === key && styles.tabActive]} onPress={() => { setLoading(true); setMode(key); }}>
            <Text style={[styles.tabText, mode === key && styles.tabTextActive]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {loading ? (
        <ActivityIndicator color={COLORS.primary} style={{ marginTop: SPACING.xl }} />
      ) : (
        <FlatList
          data={mode === 'suggestions' ? suggestions : reports}
          keyExtractor={(r) => r.id}
          renderItem={mode === 'suggestions' ? renderSuggestion : renderReport}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(showResolved, mode === 'suggestions' ? 'suggestions' : 'reports'); }} tintColor={COLORS.primary} />}
          ListEmptyComponent={
            <Text style={styles.emptyText}>{mode === 'suggestions' ? 'No suggestions waiting.' : showResolved ? 'No reports yet.' : 'No open reports. All clear.'}</Text>
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg, paddingTop: SPACING.xxl },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: SPACING.md, paddingHorizontal: SPACING.lg },
  backBtn: { fontSize: 18, color: COLORS.primary, width: 60 },
  header: { fontSize: 24, fontWeight: 'bold', color: COLORS.text },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm, paddingHorizontal: SPACING.lg, marginBottom: SPACING.md },
  tab: { paddingHorizontal: SPACING.md, paddingVertical: 6, borderRadius: BORDER_RADIUS.round, borderWidth: 1, borderColor: COLORS.border },
  tabActive: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  tabText: { color: COLORS.textSecondary, fontWeight: '600' },
  tabTextActive: { color: COLORS.onPrimary },
  list: { paddingHorizontal: SPACING.lg, paddingBottom: SPACING.xxl },
  emptyText: { color: COLORS.textMuted, fontSize: 15, textAlign: 'center', marginTop: SPACING.xl },
  card: {
    backgroundColor: COLORS.bgLight, borderRadius: BORDER_RADIUS.md, padding: SPACING.md,
    marginBottom: SPACING.sm, borderWidth: 1, borderColor: COLORS.border,
  },
  cardResolved: { opacity: 0.7 },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  reason: { color: COLORS.text, fontSize: 16, fontWeight: '700', textTransform: 'capitalize' },
  time: { color: COLORS.textMuted, fontSize: 13 },
  people: { color: COLORS.textSecondary, fontSize: 14, marginTop: SPACING.xs },
  name: { color: COLORS.text, fontWeight: '600' },
  suspendedTag: { color: COLORS.danger, fontWeight: '600' },
  excerptBox: { backgroundColor: COLORS.bg, borderRadius: BORDER_RADIUS.sm, padding: SPACING.sm, marginTop: SPACING.sm },
  excerptLabel: { color: COLORS.textMuted, fontSize: 12, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 2 },
  excerpt: { color: COLORS.text, fontSize: 15 },
  details: { color: COLORS.textSecondary, fontSize: 14, marginTop: SPACING.sm, fontStyle: 'italic' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: SPACING.sm, marginTop: SPACING.md },
  btn: { borderWidth: 1, borderColor: COLORS.border, borderRadius: BORDER_RADIUS.sm, paddingHorizontal: SPACING.sm + 2, paddingVertical: 6 },
  btnText: { color: COLORS.text, fontSize: 14, fontWeight: '600' },
  btnDanger: { borderColor: COLORS.danger },
  btnApprove: { backgroundColor: COLORS.primary, borderColor: COLORS.primary },
  btnApproveText: { color: COLORS.onPrimary },
  btnDangerText: { color: COLORS.danger },
  resolution: { color: COLORS.textSecondary, fontSize: 14, fontWeight: '600', marginRight: SPACING.sm },
});
