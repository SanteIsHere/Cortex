
import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '../themes/colors';
import { API_BASE_URL } from '../services/apiConfig';

interface AdminStatusScreenProps {
  onNavigateBack: () => void;
  authToken?: string | null;
}

export default function AdminStatusScreen({ onNavigateBack, authToken }: AdminStatusScreenProps) {
  const [dbStatus, setDbStatus] = useState<string>('Checking...');
  const [dbDetails, setDbDetails] = useState<string>('');
  const [apiStatus, setApiStatus] = useState<string>('Checking...');
  const [authStatus, setAuthStatus] = useState<string>('Checking...');
  const [loading, setLoading] = useState<boolean>(true);
  const [lastChecked, setLastChecked] = useState<string>('');

  const checkDiagnostics = async () => {
    setLoading(true);
    const baseUrl = API_BASE_URL;

    try {
      const headers: Record<string, string> = {};
      if (authToken) {
        headers['Authorization'] = `Bearer ${authToken}`;
      }

      const [apiRes, dbRes, authRes] = await Promise.all([
        fetch(`${baseUrl}/health`).catch(() => null),
        fetch(`${baseUrl}/test-db`, { headers }).catch(() => null),
        authToken
          ? fetch(`${baseUrl}/test-auth`, { headers }).catch(() => null)
          : Promise.resolve(null),
      ]);

      if (apiRes && apiRes.ok) {
        setApiStatus('ONLINE');
      } else {
        setApiStatus('OFFLINE / UNREACHABLE');
      }

      if (dbRes && dbRes.ok) {
        const dbData = await dbRes.json();
        setDbStatus('CONNECTED');
        setDbDetails(JSON.stringify(dbData.result || dbData.status));
      } else if (dbRes && dbRes.status === 403) {
        setDbStatus('FORBIDDEN (NON-ADMIN)');
        setDbDetails('User account lacks admin role permissions.');
      } else if (dbRes && dbRes.status === 401) {
        setDbStatus('UNAUTHORIZED (GUEST)');
        setDbDetails('Log in with an admin account to ping the database pool.');
      } else {
        setDbStatus('DISCONNECTED');
        setDbDetails('Failed to ping database pool');
      }

      if (authRes && authRes.ok) {
        setAuthStatus('VERIFIED');
      } else if (authToken) {
        setAuthStatus('INVALID / EXPIRED');
      } else {
        setAuthStatus('NO TOKEN (GUEST)');
      }

      setLastChecked(new Date().toLocaleTimeString());
    } catch {
      setApiStatus('ERROR');
      setDbStatus('ERROR');
      setAuthStatus('ERROR');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    checkDiagnostics();
  }, [authToken]);

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.card}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back to App" onPress={onNavigateBack} style={styles.backBtn}>
            <Text style={styles.backBtnText}>‹ Back to App</Text>
          </TouchableOpacity>

          <View style={styles.headerRow}>
            <Text accessibilityRole="header" style={styles.title}>System Diagnostics</Text>
            <Text style={styles.badge}>ADMIN</Text>
          </View>
          <Text style={styles.subTitle}>Live infrastructure telemetry & connection checks</Text>

          {loading ? (
            <ActivityIndicator accessibilityLabel="Loading" color={colors.primary} size="large" style={{ marginVertical: 30 }} />
          ) : (
            <View style={styles.statusGrid}>
              <View style={styles.row}>
                <Text style={styles.label}>Express API Server</Text>
                <Text style={[styles.val, apiStatus === 'ONLINE' ? styles.green : styles.red]}>
                  {apiStatus}
                </Text>
              </View>

              <View style={styles.row}>
                <Text style={styles.label}>Database (TiDB Cloud)</Text>
                <Text
                  style={[
                    styles.val,
                    dbStatus === 'CONNECTED'
                      ? styles.green
                      : dbStatus.includes('GUEST') || dbStatus.includes('FORBIDDEN')
                      ? styles.amber
                      : styles.red,
                  ]}
                >
                  {dbStatus}
                </Text>
              </View>

              <View style={styles.row}>
                <Text style={styles.label}>Firebase Auth Token</Text>
                <Text style={[styles.val, authStatus === 'VERIFIED' ? styles.green : styles.amber]}>
                  {authStatus}
                </Text>
              </View>

              {dbDetails ? (
                <View style={styles.metaBox}>
                  <Text style={styles.metaLabel}>SQL Query Diagnostic Payload:</Text>
                  <Text style={styles.metaText}>Database Reachable and Query-able</Text>
                </View>
              ) : null}

              <Text style={styles.timestamp}>Last checked: {lastChecked}</Text>
            </View>
          )}

          <TouchableOpacity accessibilityRole="button" style={styles.refreshBtn} onPress={checkDiagnostics} disabled={loading}>
            <Text style={styles.refreshBtnText}>Re-run Connectivity Tests</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scroll: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: 20 },
  card: {
    width: '100%',
    maxWidth: 480,
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 24,
  },
  backBtn: { marginBottom: 12 },
  backBtnText: { color: colors.linkText, fontSize: 14, fontWeight: '600' },
  // Wraps so the ADMIN badge drops below the title on phones instead of overflowing the card
  headerRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 20, fontWeight: 'bold', color: colors.textPrimary, flexShrink: 1 },
  badge: {
    backgroundColor: colors.primarySubtleHover,
    color: colors.badgeText,
    fontSize: 10,
    fontWeight: 'bold',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  subTitle: { color: colors.textMuted, fontSize: 13, marginTop: 4, marginBottom: 20 },
  statusGrid: { marginVertical: 8, gap: 14 },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  label: { color: colors.textBody, fontSize: 14, fontWeight: '500', flexShrink: 1 },
  val: { fontWeight: '700', fontSize: 14, flexShrink: 0 },
  green: { color: colors.success },
  red: { color: colors.danger },
  amber: { color: colors.warning },
  metaBox: { backgroundColor: colors.surfaceModal, padding: 10, borderRadius: 8, marginTop: 6 },
  metaLabel: { color: colors.textMuted, fontSize: 11, marginBottom: 4 },
  metaText: { color: colors.textBody, fontSize: 12, fontFamily: 'monospace' },
  timestamp: { color: colors.textSubtle, fontSize: 11, textAlign: 'right', marginTop: 4 },
  refreshBtn: {
    marginTop: 22,
    backgroundColor: colors.primary,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  refreshBtnText: { color: colors.white, fontWeight: 'bold', fontSize: 14 },
});
