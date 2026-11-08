// frontend/App.tsx
import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { auth } from './src/services/firebase';
import HomeScreen from './src/screens/HomeScreen';
import CatalogScreen from './src/screens/CatalogScreen';
import LibraryScreen from './src/screens/LibraryScreen';
import AdminStatusScreen from './src/screens/AdminStatusScreen';
import ProfileScreen from './src/screens/ProfileScreen';
import ChatModal, { GameRecommendation } from './src/components/ChatModal';
import AuthModal from './src/components/AuthModal';
import { colors } from './src/themes/colors';

export default function App() {
  const [currentScreen, setCurrentScreen] = useState<
    'home' | 'catalog' | 'library' | 'admin' | 'profile'
  >('home');

  // Session State
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [userName, setUserName] = useState<string>('Guest');
  const [isAdmin, setIsAdmin] = useState<boolean>(false);
  const [initializingAuth, setInitializingAuth] = useState<boolean>(true);

  // Modal Visibility State
  const [isAuthModalOpen, setIsAuthModalOpen] = useState<boolean>(false);
  const [isChatModalOpen, setIsChatModalOpen] = useState<boolean>(false);
  // Bumped whenever the Vector chat closes so the Home screen refreshes recent recommendations (US015)
  const [recommendationsRefreshKey, setRecommendationsRefreshKey] = useState<number>(0);

  const handleCloseChat = () => {
    setIsChatModalOpen(false);
    setRecommendationsRefreshKey((key) => key + 1);
  };

  const handleOpenLogin = () => {
    setIsAuthModalOpen(true);
  };

  // 1. Session Persistence Listener
  useEffect(() => {
    if (!auth) {
      setInitializingAuth(false);
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (user) {
        try {
          const token = await user.getIdToken();
          setAuthToken(token);

          // Resolve display name
          const resolvedName = user.displayName?.trim() || user.email?.split('@')[0] || 'Gamer';
          setUserName(resolvedName);

          // Check if admin role
          const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
          const roleRes = await fetch(`${baseUrl}/auth/role`, {
            headers: { Authorization: `Bearer ${token}` },
          }).catch(() => null);

          if (roleRes && roleRes.ok) {
            const roleData = await roleRes.json();
            setIsAdmin(roleData.role === 'admin');
          }
        } catch (err) {
          console.warn('[App] Error re-authenticating session:', err);
        }
      } else {
        // Guest mode
        setAuthToken(null);
        setUserName('Guest');
        setIsAdmin(false);
      }
      setInitializingAuth(false);
    });

    return () => unsubscribe();
  }, []);

  const handleLoginSuccess = async (token: string, name?: string) => {
    setAuthToken(token);
    if (name) setUserName(name);

    try {
      const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
      const roleRes = await fetch(`${baseUrl}/auth/role`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (roleRes.ok) {
        const data = await roleRes.json();
        setIsAdmin(data.role === 'admin');
      }
    } catch {
      setIsAdmin(false);
    }

    setIsAuthModalOpen(false);
  };

  const handleLogout = async () => {
    if (auth) {
      try {
        await signOut(auth);
      } catch (err) {
        console.warn('[App] Error signing out of Firebase:', err);
      }
    }
    setAuthToken(null);
    setUserName('Guest');
    setIsAdmin(false);
    setCurrentScreen('home');
  };

  const handleToggleLibrary = async (
    gameId: number | string,
    nextSavedState: boolean,
    gameObj?: any
  ) => {
    if (!authToken) {
      handleOpenLogin();
      return false;
    }

    const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';

    try {
      if (!nextSavedState) {
        const internalId = gameObj?.game_id || gameId;
        const res = await fetch(`${baseUrl}/library/${internalId}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${authToken}` },
        });
        if (!res.ok) throw new Error(`Library deletion failed (${res.status})`);
      } else {
        const payloadGame = {
          id: String(gameObj?.external_api_id || gameObj?.id || gameId),
          api_source: gameObj?.api_source === 'igdb' ? 'igdb' : 'rawg',
          name: gameObj?.title || gameObj?.name || 'Untitled Game',
          description_raw: gameObj?.description || gameObj?.description_raw || '',
          background_image: gameObj?.cover_image_url || gameObj?.background_image || null,
          cover_image_url: gameObj?.cover_image_url || gameObj?.background_image || null,
          difficulty: gameObj?.difficulty || 'Medium',
          genres: (gameObj?.genres || ['Action']).map((name: any) => ({
            name: typeof name === 'string' ? name : name?.name || 'Action',
          })),
          platforms: (gameObj?.platforms || ['PC']).map((name: any) => ({
            platform: { name: typeof name === 'string' ? name : name?.platform?.name || 'PC' },
          })),
        };

        const res = await fetch(`${baseUrl}/library`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({ status: 'backlog', game: payloadGame }),
        });

        if (!res.ok) throw new Error(`Library addition failed (${res.status})`);
      }
      return true;
    } catch (err) {
      console.error('[App] Failed to update library:', err);
      return false;
    }
  };

  if (initializingAuth) {
    return (
      <View style={styles.splashContainer}>
        <ActivityIndicator size="large" color={colors.primaryLight} />
        <Text style={styles.splashText}>Restoring session...</Text>
      </View>
    );
  }

  return (
    <View style={styles.root}>
      {/* 1. Underlying Active Screen */}
      {currentScreen === 'home' && (
        <HomeScreen
          authToken={authToken}
          userName={userName}
          onNavigateToCatalog={() => setCurrentScreen('catalog')}
          onNavigateToLibrary={() => {
            if (!authToken) handleOpenLogin();
            else setCurrentScreen('library');
          }}
          onNavigateToProfile={() => setCurrentScreen('profile')}
          onNavigateToAdmin={() => setCurrentScreen('admin')}
          onOpenVector={() => setIsChatModalOpen(true)}
          recommendationsRefreshKey={recommendationsRefreshKey}
          onNavigateToLogin={handleOpenLogin}
          onOpenLoginModal={handleOpenLogin}
          onLogout={handleLogout}
          isAdmin={isAdmin}
          onToggleLibrary={handleToggleLibrary}
        />
      )}

      {currentScreen === 'catalog' && (
        <CatalogScreen
          authToken={authToken}
          onNavigateBack={() => setCurrentScreen('home')}
          onNavigateToLibrary={() => setCurrentScreen('library')}
          onRequireAuth={handleOpenLogin}
        />
      )}

      {currentScreen === 'library' && (
        <LibraryScreen
          authToken={authToken}
          onNavigateBack={() => setCurrentScreen('home')}
        />
      )}

      {currentScreen === 'profile' && (
        <ProfileScreen
          authToken={authToken}
          onNavBack={() => setCurrentScreen('home')}
          onNavigateHome={() => setCurrentScreen('home')}
          onLogout={handleLogout}
        />
      )}

      {currentScreen === 'admin' && (
        <AdminStatusScreen
          authToken={authToken}
          onNavigateBack={() => setCurrentScreen('home')}
        />
      )}

      {/* 2. Floating Action Button (FAB) for Assistant
        - Rendered on ALL screens, excluding the Profile Screen
        */}
      {currentScreen !== 'profile' && (
        <Pressable
          style={({ hovered }: any) => [
            styles.chatFab,
            hovered && styles.chatFabHovered,
          ]}
          onPress={() => setIsChatModalOpen(true)}
          accessibilityLabel="Open recommendation assistant"
        >
          {({ hovered }: any) => (
            <>
              <View style={styles.assistantAvatarCircle}>
                <View style={styles.assistantCoreDot} />
              </View>
              {hovered && (
                <View style={styles.chatFabTooltipWrap} pointerEvents="none">
                  <View style={styles.chatFabTooltip}>
                    <Text style={styles.chatFabTooltipText}>Discover Games with Vector</Text>
                  </View>
                </View>
              )}
            </>
          )}
        </Pressable>)}

      {/* 3. Global Vector Chat Modal */}
      <ChatModal
        visible={isChatModalOpen}
        authToken={authToken}
        onClose={handleCloseChat}
        onRequireAuth={() => {
          setIsChatModalOpen(false);
          handleOpenLogin();
        }}
        onViewGameDetails={(_game: GameRecommendation) => {}}
      />

      {/* 4. Global Auth Modal */}
      <AuthModal
        visible={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
        onLoginSuccess={handleLoginSuccess}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  splashContainer: {
    flex: 1,
    backgroundColor: colors.background,
    justifyContent: 'center',
    alignItems: 'center',
  },
  splashText: {
    color: colors.textMuted,
    fontSize: 13,
    marginTop: 12,
    fontWeight: '600',
  },
  chatFab: {
    position: 'absolute',
    bottom: 24,
    right: 24,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 8,
    boxShadow: '0 8px 16px rgba(0, 0, 0, 0.45)',
    zIndex: 999,
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  chatFabHovered: {
    backgroundColor: colors.primaryHover,
    transform: [{ scale: 1.08 }],
    boxShadow: '0 10px 24px rgba(79, 70, 229, 0.6)',
  } as any,
  // Full-height strip beside the FAB so the tooltip is vertically centred on it
  // (and can never run off the bottom of the screen). max-content stops text wrapping.
  chatFabTooltipWrap: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: 68,
    justifyContent: 'center',
    width: 'max-content',
  } as any,
  chatFabTooltip: {
    backgroundColor: colors.surfaceModal,
    borderWidth: 1,
    borderColor: colors.primaryLight,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    boxShadow: '0 4px 14px rgba(0, 0, 0, 0.5)',
  } as any,
  chatFabTooltipText: {
    color: colors.textPrimary,
    fontSize: 12,
    fontWeight: '600',
    whiteSpace: 'nowrap',
  } as any,
  assistantAvatarCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.primarySubtle,
    borderWidth: 1.5,
    borderColor: colors.primaryLight,
    justifyContent: 'center',
    alignItems: 'center',
  },
  assistantCoreDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.accentSky,
  },
});
