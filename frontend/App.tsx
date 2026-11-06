// frontend/App.tsx
import React, { useState, useEffect, useRef } from 'react';
import { View, StyleSheet, Pressable, Alert } from 'react-native';
import HomeScreen from './src/screens/HomeScreen';
import LibraryScreen from './src/screens/LibraryScreen';
import ChatModal, { GameRecommendation } from './src/components/ChatModal';
import CatalogScreen from './src/screens/CatalogScreen';
import AdminStatusScreen from './src/screens/AdminStatusScreen';
import ProfileScreen from './src/screens/ProfileScreen';
import AuthModal from './src/components/AuthModal';
import { colors } from './src/themes/colors';

import { onIdTokenChanged, signOut } from 'firebase/auth';
import { auth } from './src/services/firebase';
import { chatMayStart } from './src/services/chatLogin';
import { bindGuestSaveIntent, createGuestSaveIntent, guestSaveForOwner, type GuestSaveIntent } from './src/services/guestSaveIntent';
import { newChatRequestId } from './src/services/chatStorage';

export type ScreenType = 'home' | 'library' | 'catalog' | 'status' | 'profile';

export default function App() {
  const [currentScreen, setCurrentScreen] = useState<ScreenType>('home');
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [authUid, setAuthUid] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [loginInProgress, setLoginInProgress] = useState(false);
  const [chatLoginRevision, setChatLoginRevision] = useState(0);
  const [guestSaveIntent, setGuestSaveIntent] = useState<GuestSaveIntent | null>(null);
  const identityEpoch = useRef(0);
  const identityUid = useRef<string | null>(null);
  useEffect(() => {
    if (!auth) { setAuthReady(true); return; }
    return onIdTokenChanged(auth, async user => {
      const epoch = ++identityEpoch.current;
      if (identityUid.current !== (user?.uid ?? null)) {
        if (identityUid.current !== null) setGuestSaveIntent(null);
        identityUid.current = user?.uid ?? null;
        setAuthToken(null); setAuthUid(user?.uid ?? null); setUserRole('user');
        setUserName(user?.displayName || 'Gamer');
      }
      try {
        const token = user ? await user.getIdToken() : null;
        if (epoch === identityEpoch.current) setAuthToken(token);
      } catch { if (epoch === identityEpoch.current) setAuthToken(null); }
      finally { if (epoch === identityEpoch.current) setAuthReady(true); }
    });
  }, []);
  const [userName, setUserName] = useState<string>('Gamer');
  const [userRole, setUserRole] = useState<'user' | 'admin'>('user');
  const [isAuthModalOpen, setIsAuthModalOpen] = useState<boolean>(false);
  const [isChatOpen, setIsChatOpen] = useState<boolean>(false);

  const handleOpenLogin = () => {
    setIsAuthModalOpen(true);
  };

  const handleLoginSuccess = async (token: string, name: string | undefined, uid: string) => {
    if (auth?.currentUser?.uid !== uid) return;
    // AuthModal invokes this only after explicit SQL synchronization succeeds.
    setGuestSaveIntent(intent => bindGuestSaveIntent(intent, uid));
    setChatLoginRevision(revision => revision + 1);
    setAuthUid(uid); setAuthToken(token);
    if (name && name.trim()) {
      setUserName(name.trim());
    }

    const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
    try {
      const res = await fetch(`${baseUrl}/auth/role`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        if (auth?.currentUser?.uid !== uid) return;
        setUserRole(data.role === 'admin' ? 'admin' : 'user');
      }
    } catch {
      if (auth?.currentUser?.uid === uid) setUserRole('user');
    }

    if (auth?.currentUser?.uid === uid) setIsAuthModalOpen(false);
  };

  const handleLogout = () => {
    ++identityEpoch.current; identityUid.current = null; setAuthUid(null); setGuestSaveIntent(null);
    if (auth) void signOut(auth).catch(() => Alert.alert('Sign out incomplete', 'Please retry signing out.'));
    setAuthToken(null);
    setUserName('Gamer');
    setUserRole('user');
    setIsChatOpen(false);
    setCurrentScreen('home');
  };

  const handleNavigateToAdmin = () => {
    if (!authToken || userRole !== 'admin') {
      Alert.alert(
        'Access Denied',
        'You do not have administrative privileges to view the system diagnostics panel.'
      );
      return;
    }
    setIsChatOpen(false);
    setCurrentScreen('status');
  };

  const handleNavigateToProfile = () => {
    setIsChatOpen(false);
    setCurrentScreen('profile');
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
          onNavigateToProfile={handleNavigateToProfile}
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
        key={authUid ?? (authReady ? 'guest' : 'restoring')}
        visible={isChatOpen}
        authUid={authUid}
        authRestoring={!chatMayStart(true, authReady, loginInProgress)}
        loginRevision={chatLoginRevision}
        guestSaveIntent={guestSaveForOwner(guestSaveIntent, authUid)}
        onGuestSaveRequested={card => {
          if (auth?.currentUser) return;
          setGuestSaveIntent(createGuestSaveIntent(card, newChatRequestId()));
          handleOpenLogin();
        }}
        onDismissGuestSave={id => setGuestSaveIntent(intent => intent?.id === id ? null : intent)}
        onClose={() => setIsChatOpen(false)}
        authToken={authToken}
        onRequireAuth={handleOpenLogin}
        onViewGameDetails={(_game: GameRecommendation) => {}}
        onToggleLibrary={(gameId, nextSavedState, status, gameObj) =>
          handleToggleLibrary(gameId, nextSavedState, status, gameObj)
        }
      />

      {/* 4. Master Catalog Screen */}
      {currentScreen === 'catalog' && (
        <CatalogScreen
          authToken={authToken}
          onNavigateBack={() => setCurrentScreen('home')}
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

      {/* 6. Profile & Settings Screen (No FAB or Chat Overlay) */}
      {currentScreen === 'profile' && (
        <ProfileScreen
          authToken={authToken}
          onNavBack={() => setCurrentScreen('home')}
          onNavigateHome={() => setCurrentScreen('home')}
          onLogout={handleLogout}
        />
      )}

      {/* Global Authentication Modal */}
      <AuthModal
        visible={isAuthModalOpen}
        onClose={() => {
          setIsAuthModalOpen(false);
          setGuestSaveIntent(intent => intent?.ownerUid ? intent : null);
        }}
        onAuthAttemptStart={() => setLoginInProgress(true)}
        onAuthAttemptEnd={() => setLoginInProgress(false)}
        onLoginSuccess={handleLoginSuccess}
      />

      {/* Floating Action Button (FAB) with Vector Logo Emblem: Hidden on Admin and Profile screens */}
      {currentScreen !== 'status' && currentScreen !== 'profile' && (
        <Pressable
          style={({ hovered }: any) => [
            styles.chatFab,
            hovered && styles.chatFabHover,
          ]}
          onPress={() => setIsChatOpen(true)}
          accessibilityLabel="Open Vector recommendation assistant"
        >
          {/* Branded Vector Emblem */}
          <View style={styles.vectorAvatarCircle}>
            <View style={styles.vectorCoreDot} />
          </View>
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
    backgroundColor: colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.35,
    shadowRadius: 5,
    zIndex: 999,
    cursor: 'pointer',
    transitionProperty: 'transform, box-shadow, background-color',
    transitionDuration: '180ms',
    transitionTimingFunction: 'ease-out',
  } as any,
  chatFabHover: {
    transform: [{ scale: 1.08 }, { translateY: -2 }],
    backgroundColor: colors.primaryHover,
    boxShadow: '0 8px 24px -2px rgba(99, 102, 241, 0.55)',
  } as any,

  /* Vector Assistant Emblem Tokens */
  vectorAvatarCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.primarySubtle,
    borderWidth: 2,
    borderColor: colors.accentSky,
    justifyContent: 'center',
    alignItems: 'center',
    boxShadow: '0 0 10px rgba(56, 189, 248, 0.4)',
  } as any,
  vectorCoreDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.accentSky,
    boxShadow: '0 0 6px #38BDF8',
  } as any,
});
