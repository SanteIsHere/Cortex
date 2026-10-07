import React, { useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import { HealthCheckResponse } from './src/types/schema';
import LoginScreen from './src/screens/LoginScreen';
import CatalogScreen from './src/screens/CatalogScreen';
import ChatScreen, { GameRecommendation } from './src/screens/ChatScreen';

type Screen = 'login' | 'connectivity' | 'catalog' | 'chat';

const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';

export default function App() {
  // Catalog is the temporary starting screen while we build the frontend.
  const [currentScreen, setCurrentScreen] = useState<Screen>('catalog');
  const [authToken, setAuthToken] = useState<string | null>(null);

  const [health, setHealth] = useState<HealthCheckResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const handleLoginSuccess = (token: string) => {
    console.log('Login successful');
    setAuthToken(token);
    setCurrentScreen('chat');
  };

  const handleGuestBypass = () => {
    setAuthToken(null);
    setCurrentScreen('chat');
  };

  const testBackendConnection = async () => {
    setLoading(true);
    setError(null);

    try {
      const response = await fetch(`${API_BASE_URL}/health`);

      if (!response.ok) {
        throw new Error('Failed to reach Express health endpoint');
      }

      const data: HealthCheckResponse = await response.json();
      setHealth(data);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Could not connect to Express server';

      setError(message);
    } finally {
      setLoading(false);
    }
  };

  // AI Chat Screen
  if (currentScreen === 'chat') {
    return (
      <ChatScreen
        authToken={authToken}
        onNavigateBack={() => setCurrentScreen('connectivity')}
        onViewGameDetails={(recommendedGame: GameRecommendation) => {
          console.log('Viewing details for:', recommendedGame.title);
        }}
      />
    );
  }

  // Game Catalog
  if (currentScreen === 'catalog') {
    return (
      <CatalogScreen
        onNavigateBack={() => setCurrentScreen('connectivity')}
        onSelectGame={(selectedGame) => {
          console.log('Selected game:', selectedGame.title);
        }}
      />
    );
  }

  // Login Screen
  if (currentScreen === 'login') {
    return (
      <LoginScreen
        onLoginSuccess={handleLoginSuccess}
        onNavigateToRegister={() => alert('Navigate to Register')}
        onBypassToGuest={handleGuestBypass}
      />
    );
  }

  // Development / Connectivity Dashboard
  return (
    <View style={styles.container}>
      <Text style={styles.headerTitle}>Video Game Recommender</Text>

      <Text style={styles.subtitle}>
        AI-assisted game discovery
      </Text>

      {authToken ? (
        <View style={styles.tokenCard}>
          <Text style={styles.tokenLabel}>AUTHENTICATED</Text>
        </View>
      ) : (
        <View style={[styles.tokenCard, styles.guestBadge]}>
          <Text style={[styles.tokenLabel, styles.guestLabel]}>
            GUEST BROWSING MODE
          </Text>
        </View>
      )}

      <TouchableOpacity
        style={[styles.button, styles.chatNavButton]}
        onPress={() => setCurrentScreen('chat')}
      >
        <Text style={styles.buttonText}>Open AI Chat 🤖</Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={[styles.button, styles.catalogNavButton]}
        onPress={() => setCurrentScreen('catalog')}
      >
        <Text style={styles.buttonText}>Browse Games</Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.button}
        onPress={testBackendConnection}
        disabled={loading}
      >
        <Text style={styles.buttonText}>Check Backend</Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={[styles.button, styles.switchScreenButton]}
        onPress={() => {
          setAuthToken(null);
          setCurrentScreen('login');
        }}
      >
        <Text style={styles.buttonText}>Login</Text>
      </TouchableOpacity>

      {loading && (
        <ActivityIndicator
          size="large"
          color="#4F46E5"
          style={styles.loader}
        />
      )}

      {error && (
        <Text style={styles.errorText}>
          Error: {error}
        </Text>
      )}

      {health && (
        <View style={styles.card}>
          <Text style={styles.sectionLabel}>SERVER STATUS</Text>

          <Text style={styles.healthStatus}>
            Status: {health.status.toUpperCase()}
          </Text>

          <Text style={styles.healthMessage}>
            {health.message}
          </Text>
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
    marginTop: 10,
    width: '100%',
    maxWidth: 340,
    alignItems: 'center',
  },

  chatNavButton: {
    backgroundColor: '#6366F1',
  },

  catalogNavButton: {
    backgroundColor: '#059669',
  },

  switchScreenButton: {
    backgroundColor: '#334155',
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

  tokenCard: {
    backgroundColor: '#1E293B',
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#10B981',
    marginBottom: 16,
    width: '100%',
    maxWidth: 340,
  },

  guestBadge: {
    borderColor: '#64748B',
  },

  tokenLabel: {
    color: '#10B981',
    fontSize: 11,
    fontWeight: '700',
    textAlign: 'center',
  },

  guestLabel: {
    color: '#94A3B8',
  },

  loader: {
    marginTop: 20,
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
  },
});