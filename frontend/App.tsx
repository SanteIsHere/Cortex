import React, { useState } from 'react';
import { StyleSheet, Text, View, TouchableOpacity, ActivityIndicator } from 'react-native';
import { HealthCheckResponse, GameCatalog } from './src/types/schema';

export default function App() {
  const [health, setHealth] = useState<HealthCheckResponse | null>(null);
  const [game, setGame] = useState<GameCatalog | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const testBackendConnection = async () => {
    setLoading(true);
    setError(null);
    try {
      const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';

      // 1. Health check verification
      const healthRes = await fetch(`${baseUrl}/health`);
      if (!healthRes.ok) throw new Error('Failed to reach Express health endpoint');
      const healthJson: HealthCheckResponse = await healthRes.json();
      setHealth(healthJson);

      // 2. Mock game payload fetch matching GameCatalog schema
      const gameRes = await fetch(`${baseUrl}/test-game`);
      if (!gameRes.ok) throw new Error('Failed to fetch test game payload');
      const gameJson: GameCatalog = await gameRes.json();
      setGame(gameJson);
    } catch (err: any) {
      setError(err.message || 'Could not connect to Express server');
    } finally {
      setLoading(false);
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.headerTitle}>Video Game Recommender</Text>
      <Text style={styles.subtitle}>Phase 1 Full-Stack Connectivity Test</Text>

      <TouchableOpacity 
        style={styles.button} 
        onPress={testBackendConnection} 
        disabled={loading}
      >
        <Text style={styles.buttonText}>Ping Backend Server</Text>
      </TouchableOpacity>

      {loading && <ActivityIndicator size="large" color="#4F46E5" style={{ marginTop: 20 }} />}
      {error && <Text style={styles.errorText}>Error: {error}</Text>}

      {health && (
        <View style={styles.card}>
          <Text style={styles.sectionLabel}>SERVER STATUS</Text>
          <Text style={styles.healthStatus}>Status: {health.status.toUpperCase()}</Text>
          <Text style={styles.healthMessage}>{health.message}</Text>
        </View>
      )}

      {game && (
        <View style={styles.card}>
          <Text style={styles.sectionLabel}>SAMPLE CATALOG PAYLOAD</Text>
          <Text style={styles.gameTitle}>{game.title}</Text>
          <Text style={styles.gameInfo}>Genre: {game.genre}</Text>
          <Text style={styles.gameInfo}>Platforms: {game.platforms}</Text>
          <Text style={styles.gameInfo}>Avg Session: {game.avg_session_minutes ?? 'N/A'} mins</Text>
          <Text style={styles.badge}>Difficulty: {game.difficulty}</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#090D16',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  headerTitle: {
    fontSize: 26,
    fontWeight: 'bold',
    color: '#F8FAFC',
    marginBottom: 6,
  },
  subtitle: {
    fontSize: 14,
    color: '#94A3B8',
    marginBottom: 24,
  },
  button: {
    backgroundColor: '#4F46E5',
    paddingVertical: 14,
    paddingHorizontal: 28,
    borderRadius: 8,
  },
  buttonText: {
    color: '#FFFFFF',
    fontWeight: 'bold',
    fontSize: 16,
  },
  errorText: {
    color: '#EF4444',
    marginTop: 18,
    fontSize: 14,
  },
  card: {
    marginTop: 18,
    backgroundColor: '#1E293B',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#334155',
    padding: 18,
    width: '100%',
    maxWidth: 340,
  },
  sectionLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: '#818CF8',
    letterSpacing: 1,
    marginBottom: 6,
  },
  healthStatus: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#10B981',
  },
  healthMessage: {
    fontSize: 13,
    color: '#CBD5E1',
    marginTop: 2,
  },
  gameTitle: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#F8FAFC',
    marginBottom: 4,
  },
  gameInfo: {
    fontSize: 14,
    color: '#94A3B8',
    marginBottom: 2,
  },
  badge: {
    marginTop: 10,
    fontSize: 12,
    fontWeight: '600',
    color: '#38BDF8',
  },
});
