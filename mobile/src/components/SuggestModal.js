// SuggestModal.js
// "Suggest a circle" / "Suggest a prompt" sheet. Writes to public.suggestions;
// nothing goes live until an admin approves it (admin page or in-app
// Moderation > Suggestions). Server side enforces the content filter, a
// 5-per-day limit and suspensions, so errors from those are shown as-is.
import React, { useState } from 'react';
import { Modal, View, Text, TextInput, TouchableOpacity, StyleSheet, KeyboardAvoidingView, Platform, ActivityIndicator, Alert } from 'react-native';
import { supabase } from '../services/supabase';

const COLORS = { accent: '#AA2246', bg: '#F7F3EF', card: '#FFFFFF', fg: '#1E1A1D', muted: '#6B6168', line: '#ECE5DF' };

function friendlyError(msg = '') {
  if (msg.includes('rate_limited')) return "You've sent a lot of suggestions today. Try again tomorrow.";
  if (msg.includes('blocked_content_filter')) return 'That contains words we don’t allow. Try rewording it.';
  if (msg.includes('account_suspended')) return 'Your account can’t send suggestions right now.';
  return msg || 'Something went wrong. Please try again.';
}

// kind: 'circle' | 'prompt'. For 'prompt', pass circleId and circleName.
export default function SuggestModal({ visible, onClose, kind, circleId, circleName }) {
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [sending, setSending] = useState(false);
  const isCircle = kind === 'circle';

  const close = () => { setTitle(''); setDetails(''); onClose(); };

  const submit = async () => {
    const t = title.trim();
    if (t.length < 3) { Alert.alert(isCircle ? 'Name your circle' : 'Write your prompt', 'A few more words, please.'); return; }
    setSending(true);
    try {
      const row = { kind, title: t, details: details.trim() || null };
      if (!isCircle) row.circle_id = circleId;
      const { error } = await supabase.from('suggestions').insert(row);
      if (error) throw error;
      close();
      Alert.alert('Thanks!', isCircle
        ? "We'll take a look. If it's a fit, it'll show up in Circles."
        : `We'll take a look. If it's a fit, it'll become a daily prompt in ${circleName || 'this circle'}.`);
    } catch (e) {
      Alert.alert('Not sent', friendlyError(e?.message));
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close}>
      <KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.sheet}>
          <Text style={styles.heading}>{isCircle ? 'Suggest a circle' : 'Suggest a prompt'}</Text>
          <Text style={styles.sub}>
            {isCircle
              ? 'What would you love to talk about with people who get it?'
              : `A question for ${circleName || 'this circle'} to answer one day.`}
          </Text>

          <TextInput
            style={styles.input}
            placeholder={isCircle ? 'Circle name, e.g. Board Game Night' : 'e.g. What book would you want turned into a film?'}
            placeholderTextColor={COLORS.muted}
            value={title}
            onChangeText={setTitle}
            maxLength={isCircle ? 60 : 200}
            multiline={!isCircle}
            autoFocus
          />
          {isCircle && (
            <TextInput
              style={[styles.input, styles.multiline]}
              placeholder="What's it about? (optional)"
              placeholderTextColor={COLORS.muted}
              value={details}
              onChangeText={setDetails}
              maxLength={300}
              multiline
            />
          )}

          <View style={styles.row}>
            <TouchableOpacity style={styles.cancel} onPress={close} disabled={sending}>
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.send} onPress={submit} disabled={sending}>
              {sending ? <ActivityIndicator color="#fff" /> : <Text style={styles.sendText}>Send</Text>}
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(30,26,29,0.35)' },
  sheet: { backgroundColor: COLORS.bg, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 24, paddingBottom: 36 },
  heading: { fontSize: 22, fontWeight: '700', color: COLORS.fg },
  sub: { fontSize: 15, color: COLORS.muted, marginTop: 4, marginBottom: 16 },
  input: { backgroundColor: COLORS.card, borderWidth: 1, borderColor: COLORS.line, borderRadius: 12, padding: 14, fontSize: 16, color: COLORS.fg, marginBottom: 10 },
  multiline: { minHeight: 80, textAlignVertical: 'top' },
  row: { flexDirection: 'row', gap: 10, marginTop: 6 },
  cancel: { flex: 1, borderWidth: 1, borderColor: COLORS.line, borderRadius: 12, paddingVertical: 14, alignItems: 'center', backgroundColor: COLORS.card },
  cancelText: { color: COLORS.fg, fontSize: 16, fontWeight: '600' },
  send: { flex: 1, backgroundColor: COLORS.accent, borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
  sendText: { color: '#fff', fontSize: 16, fontWeight: '600' },
});
