// frontend/src/screens/AdminStatusScreen.tsx
import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
  SafeAreaView,
  ScrollView,
} from 'react-native';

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
    const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';

    try {
      const headers: Record<string, string> = {};
      if (authToken) {
        headers['Authorization'] = `Bearer ${authToken}`;
      }

      // Query health, database test and authentication test endpoints
      const [apiRes, dbRes, authRes] = await Promise.all([
        fetch(`${baseUrl}/health`).catch(() => null),
        fetch(`${baseUrl}/test-db`, { headers }).catch(() => null),
        authToken
          ? fetch(`${baseUrl}/test-auth`, { headers }).catch(() => null)
          : Promise.resolve(null),
      ]);

      // 1. API Health Check
      if (apiRes && apiRes.ok) {
        setApiStatus('ONLINE');
      } else {
        setApiStatus('OFFLINE / UNREACHABLE');
      }

      // 2. MySQL Cloud SQL Check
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

      // 3. Auth Token Status Check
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
          <TouchableOpacity onPress={onNavigateBack} style={styles.backBtn}>
            <Text style={styles.backBtnText}>‹ Back to App</Text>
          </TouchableOpacity>

          <View style={styles.headerRow}>
            <Text style={styles.title}>System Diagnostics</Text>
            <Text style={styles.badge}>ADMIN</Text>
          </View>
          <Text style={styles.subTitle}>Live infrastructure telemetry & connection checks</Text>

          {loading ? (
            <ActivityIndicator color="#4F46E5" size="large" style={{ marginVertical: 30 }} />
          ) : (
            <View style={styles.statusGrid}>
              <View style={styles.row}>
                <Text style={styles.label}>Express API Server</Text>
                <Text style={[styles.val, apiStatus === 'ONLINE' ? styles.green : styles.red]}>
                  {apiStatus}
                </Text>
              </View>

              <View style={styles.row}>
                <Text style={styles.label}>Cloud SQL (MySQL 8.0)</Text>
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

          <TouchableOpacity style={styles.refreshBtn} onPress={checkDiagnostics} disabled={loading}>
            <Text style={styles.refreshBtnText}>Re-run Connectivity Tests</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#090D16' },
  scroll: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: 20 },
  card: {
    width: '100%',
    maxWidth: 480,
    backgroundColor: '#1E293B',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#334155',
    padding: 24,
  },
  backBtn: { marginBottom: 12 },
  backBtnText: { color: '#818CF8', fontSize: 14, fontWeight: '600' },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 20, fontWeight: 'bold', color: '#F8FAFC' },
  badge: {
    backgroundColor: '#3730A3',
    color: '#C7D2FE',
    fontSize: 10,
    fontWeight: 'bold',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  subTitle: { color: '#94A3B8', fontSize: 13, marginTop: 4, marginBottom: 20 },
  statusGrid: { marginVertical: 8, gap: 14 },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#334155',
  },
  label: { color: '#E2E8F0', fontSize: 14, fontWeight: '500' },
  val: { fontWeight: '700', fontSize: 14 },
  green: { color: '#10B981' },
  red: { color: '#EF4444' },
  amber: { color: '#F59E0B' },
  metaBox: { backgroundColor: '#0F172A', padding: 10, borderRadius: 8, marginTop: 6 },
  metaLabel: { color: '#94A3B8', fontSize: 11, marginBottom: 4 },
  metaText: { color: '#CBD5E1', fontSize: 12, fontFamily: 'monospace' },
  timestamp: { color: '#64748B', fontSize: 11, textAlign: 'right', marginTop: 4 },
  refreshBtn: {
    marginTop: 22,
    backgroundColor: '#4F46E5',
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  refreshBtnText: { color: '#FFFFFF', fontWeight: 'bold', fontSize: 14 },
});
