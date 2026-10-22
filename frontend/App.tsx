/*
The entry point for the application.
Responsible for:

1. Managing Screen state - determine what the active screen is and render it conditionally.
2. Manage user state - handle authentication for screen components that require it
*/


import React, { useState } from 'react';
import { View, StyleSheet, Text, Pressable, Alert } from 'react-native';
import HomeScreen from './src/screens/HomeScreen';
import LibraryScreen from './src/screens/LibraryScreen';
import ChatModal, { GameRecommendation } from './src/components/ChatModal';
import CatalogScreen from './src/screens/CatalogScreen';
import AdminStatusScreen from './src/screens/AdminStatusScreen';
import AuthModal from './src/components/AuthModal';
import { colors } from './src/themes/colors'
export type ScreenType = 'home' | 'library' | 'catalog' | 'status';

export default function App() {
  const [currentScreen, setCurrentScreen] = useState<ScreenType>('home');
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [userName, setUserName] = useState<string>('Gamer');
  const [userRole, setUserRole] = useState<'user' | 'admin'>('user');
  const [isAuthModalOpen, setIsAuthModalOpen] = useState<boolean>(false);
  const [isChatOpen, setIsChatOpen] = useState<boolean>(false);

  const handleOpenLogin = () => {
    setIsAuthModalOpen(true);
  };

  const verifyUserRole = async (token: string): Promise<'user' | 'admin'> => {
    const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
    try {
      const res = await fetch(`${baseUrl}/auth/role`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        return data.role === 'admin' ? 'admin' : 'user';
      }
      return 'user';
    } catch {
      return 'user';
    }
  };

  const handleLoginSuccess = async (token: string, name?: string) => {
    setAuthToken(token);
    if (name && name.trim()) {
      setUserName(name.trim());
    }

    const role = await verifyUserRole(token);
    setUserRole(role);
    setIsAuthModalOpen(false);
  };

  const handleLogout = () => {
    setAuthToken(null);
    setUserName('Gamer');
    setUserRole('user');
    setCurrentScreen('home');
  };

  // Called when authenticated user clicks "Admin Login" in AuthModal or the Diagnostics pill
  const handleNavigateToAdmin = () => {
    if (!authToken) {
      Alert.alert(
        'Admin Login Required',
        'Please enter your admin credentials in the email and password fields above.'
      );
      return;
    }

    if (userRole !== 'admin') {
      Alert.alert(
        'Access Denied',
        'You do not have administrative privileges to view the system diagnostics panel.'
      );
      return;
    }

    setIsAuthModalOpen(false);
    setCurrentScreen('status');
  };

  // Direct authentication check triggered by AuthModal's Admin button
  const handleAdminDirectAuth = async (token: string, displayName: string): Promise<boolean> => {
    const role = await verifyUserRole(token);
    if (role === 'admin') {
      setAuthToken(token);
      setUserName(displayName);
      setUserRole('admin');
      setCurrentScreen('status');
      return true;
    }
    return false;
  };

  const handleToggleLibrary = async (
    gameId: number | string,
    nextSavedState: boolean,
    status: string = 'backlog',
    gameObj?: any
  ): Promise<boolean> => {
    if (!authToken) {
      handleOpenLogin();
      return false;
    }

    const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';

    try {
      if (!nextSavedState) {
        const res = await fetch(`${baseUrl}/library/${gameId}`, {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${authToken}`,
          },
        });
        return res.ok;
      } else {
        const payloadGame = gameObj || {
          id: gameId,
          name: 'Game Entry',
        };

        const res = await fetch(`${baseUrl}/library`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({
            status,
            game: {
              id: payloadGame.gameId || payloadGame.id || gameId,
              name: payloadGame.title || payloadGame.name,
              description_raw: payloadGame.description || payloadGame.description_raw || payloadGame.matchRationale,
              background_image: payloadGame.coverUrl || payloadGame.cover_image_url || payloadGame.background_image,
              cover_image_url: payloadGame.coverUrl || payloadGame.cover_image_url || payloadGame.background_image,
              released: payloadGame.release_date || payloadGame.released,
              playtime: payloadGame.playtime || payloadGame.avg_session_minutes,
              genres: payloadGame.genre
                ? payloadGame.genre.split(', ').map((name: string) => ({ name }))
                : payloadGame.genres || [{ name: 'Action' }],
              platforms: Array.isArray(payloadGame.platforms)
                ? payloadGame.platforms.map((p: string | any) =>
                    typeof p === 'string' ? { platform: { name: p } } : p
                  )
                : [{ platform: { name: 'PC' } }],
            },
          }),
        });
        return res.ok;
      }
    } catch (err) {
      console.error('[App] Failed to update library item:', err);
      return false;
    }
  };

  return (
    <View style={styles.root}>
      {/* 1. Landing & Home Dashboard */}
      {currentScreen === 'home' && (
        <HomeScreen
          authToken={authToken}
          userName={userName}
          isAdmin={userRole === 'admin'}
          onNavigateToCatalog={() => setCurrentScreen('catalog')}
          onNavigateToLibrary={() => {
            if (!authToken) {
              handleOpenLogin();
            } else {
              setCurrentScreen('library');
            }
          }}
          onNavigateToLogin={handleOpenLogin}
          onNavigateToAdmin={handleNavigateToAdmin}
          onLogout={handleLogout}
        />
      )}

      {/* 2. User Backlog & Library Screen */}
      {currentScreen === 'library' && (
        <LibraryScreen
          authToken={authToken}
          onNavigateBack={() => setCurrentScreen('home')}
        />
      )}

      {/* 3. AI Recommendation Chat Modal (Vector) */}
      <ChatModal
        visible={isChatOpen}
        onClose={() => setIsChatOpen(false)}
        authToken={authToken}
        onRequireAuth={handleOpenLogin}
        onViewGameDetails={(_game: GameRecommendation) => {}}
        onToggleLibrary={(gameId, nextSavedState, status, gameObj) => {
          handleToggleLibrary(gameId, nextSavedState, status, gameObj);
        }}
      />

      {/* 4. Master Catalog Screen */}
      {currentScreen === 'catalog' && (
        <CatalogScreen
          authToken={authToken}
          onNavigateBack={() => setCurrentScreen('home')}
          onNavigateToLibrary={() => setCurrentScreen('library')}
          onRequireAuth={handleOpenLogin}
        />
      )}

      {/* 5. Gated Admin Diagnostics Screen */}
      {currentScreen === 'status' && (
        <AdminStatusScreen
          authToken={authToken}
          onNavigateBack={() => setCurrentScreen('home')}
        />
      )}

      {/* Global Authentication Modal with Admin Verification Gate */}
      <AuthModal
        visible={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
        onLoginSuccess={handleLoginSuccess}
        onAdminLogin={handleNavigateToAdmin}
        onAdminDirectAuth={handleAdminDirectAuth}
      />

      {/* Floating Action Button (FAB) - Hidden on Admin Diagnostics */}
      {currentScreen !== 'status' && (
        <Pressable
          style={({ hovered }: any) => [
            styles.chatFab,
            hovered && styles.chatFabHover,
          ]}
          onPress={() => setIsChatOpen(true)}
          accessibilityLabel="Open recommendation assistant"
        >
          <Text style={styles.chatFabIcon}>💬</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    width: '100%',
    height: '100%',
    backgroundColor: colors.background,
  },
  chatFab: {
    position: 'absolute',
    bottom: 24,
    right: 24,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.primaryLight,
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
    zIndex: 999,
    cursor: 'pointer',
    transitionProperty: 'transform, box-shadow, background-color',
    transitionDuration: '180ms',
    transitionTimingFunction: 'ease-out',
  } as any,
  chatFabHover: {
    transform: [{ scale: 1.1 }, { translateY: -2 }],
    backgroundColor: colors.primary,
    boxShadow: '0 8px 24px -2px rgba(99, 102, 241, 0.55)',
  } as any,
  chatFabIcon: {
    fontSize: 24,
  },
});
