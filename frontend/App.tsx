import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  ActivityIndicator,
} from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { onIdTokenChanged, signOut } from 'firebase/auth';
import { auth } from './src/services/firebase';
import { chatMayStart } from './src/services/chatLogin';
import { bindGuestSaveIntent, createGuestSaveIntent, guestSaveForOwner, type GuestSaveIntent } from './src/services/guestSaveIntent';
import { newChatRequestId } from './src/services/chatStorage';
import HomeScreen from './src/screens/HomeScreen';
import CatalogScreen from './src/screens/CatalogScreen';
import LibraryScreen from './src/screens/LibraryScreen';
import AdminStatusScreen from './src/screens/AdminStatusScreen';
import ProfileScreen from './src/screens/ProfileScreen';
import ChatModal, { GameRecommendation } from './src/components/ChatModal';
import AuthModal from './src/components/AuthModal';
import { colors } from './src/themes/colors';
import { useToast } from './src/components/Toast';
import { API_BASE_URL } from './src/services/apiConfig';
import { installWebPageStyles } from './src/services/webPageStyles';

// Dark page background + dynamic viewport height, so no white gap shows on mobile web
installWebPageStyles();

export default function App() {
  const [currentScreen, setCurrentScreen] = useState<
    'home' | 'catalog' | 'library' | 'admin' | 'profile'
  >('home');

  // Session State
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [userName, setUserName] = useState<string>('Guest');
  const [isAdmin, setIsAdmin] = useState<boolean>(false);
  const [initializingAuth, setInitializingAuth] = useState<boolean>(true);
  const { showToast, toastElement } = useToast();

  // Chat identity state: saved Vector chats are scoped to the signed-in Firebase uid
  const [authUid, setAuthUid] = useState<string | null>(null);
  const [loginInProgress, setLoginInProgress] = useState(false);
  const [chatLoginRevision, setChatLoginRevision] = useState(0);
  const [guestSaveIntent, setGuestSaveIntent] = useState<GuestSaveIntent | null>(null);
  const identityEpoch = useRef(0);
  const identityUid = useRef<string | null>(null);

  // Modal Visibility State
  const [isAuthModalOpen, setIsAuthModalOpen] = useState<boolean>(false);
  const [isChatModalOpen, setIsChatModalOpen] = useState<boolean>(false);
  // Bumped whenever the Vector chat closes so the Home screen refreshes recent recommendations (US015)
  const [homeRefreshKey, setHomeRefreshKey] = useState<number>(0);

  const handleCloseChat = () => {
    setIsChatModalOpen(false);
    setHomeRefreshKey((key) => key + 1);
  };

  const handleOpenLogin = () => {
    setIsAuthModalOpen(true);
  };

  // 1. Session Persistence Listener
  // onIdTokenChanged also fires on token refresh; the epoch drops stale async results
  // when the signed-in identity changes mid-request.
  useEffect(() => {
    if (!auth) {
      setInitializingAuth(false);
      return;
    }

    return onIdTokenChanged(auth, async (user) => {
      const epoch = ++identityEpoch.current;
      const uid = user?.uid ?? null;
      if (identityUid.current !== uid) {
        if (identityUid.current !== null) setGuestSaveIntent(null);
        identityUid.current = uid;
        setAuthToken(null);
        setAuthUid(uid);
        setIsAdmin(false);
        setUserName(user ? user.displayName?.trim() || user.email?.split('@')[0] || 'Gamer' : 'Guest');
      }
      try {
        const token = user ? await user.getIdToken() : null;
        if (epoch !== identityEpoch.current) return;
        setAuthToken(token);

        if (token) {
          // Check if admin role
          const baseUrl = API_BASE_URL;
          const roleRes = await fetch(`${baseUrl}/auth/role`, {
            headers: { Authorization: `Bearer ${token}` },
          }).catch(() => null);

          if (roleRes && roleRes.ok) {
            const roleData = await roleRes.json();
            if (epoch === identityEpoch.current) setIsAdmin(roleData.role === 'admin');
          }
        }
      } catch (err) {
        console.warn('[App] Error re-authenticating session:', err);
        if (epoch === identityEpoch.current) setAuthToken(null);
      } finally {
        if (epoch === identityEpoch.current) setInitializingAuth(false);
      }
    });
  }, []);

  const handleLoginSuccess = async (token: string, name: string | undefined, uid: string) => {
    if (auth?.currentUser?.uid !== uid) return;
    // AuthModal invokes this only after explicit SQL synchronization succeeds.
    setGuestSaveIntent((intent) => bindGuestSaveIntent(intent, uid));
    setChatLoginRevision((revision) => revision + 1);
    setAuthUid(uid);
    setAuthToken(token);
    if (name && name.trim()) setUserName(name.trim());

    try {
      const baseUrl = API_BASE_URL;
      const roleRes = await fetch(`${baseUrl}/auth/role`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (roleRes.ok) {
        const data = await roleRes.json();
        if (auth?.currentUser?.uid !== uid) return;
        setIsAdmin(data.role === 'admin');
      }
    } catch {
      if (auth?.currentUser?.uid === uid) setIsAdmin(false);
    }

    if (auth?.currentUser?.uid === uid) setIsAuthModalOpen(false);
  };

  const handleLogout = async () => {
    ++identityEpoch.current;
    identityUid.current = null;
    setAuthUid(null);
    setGuestSaveIntent(null);
    setIsChatModalOpen(false);
    if (auth) {
      try {
        await signOut(auth);
      } catch (err) {
        console.warn('[App] Error signing out of Firebase:', err);
        // Alert.alert does nothing in a web browser, so use the in-app toast
        showToast('Sign out incomplete. Please try again.', 'error');
      }
    }
    setAuthToken(null);
    setUserName('Guest');
    setIsAdmin(false);
    setCurrentScreen('home');
  };

  if (initializingAuth) {
    return (
      <View style={styles.splashContainer}>
        <ActivityIndicator accessibilityLabel="Loading" size="large" color={colors.primaryLight} />
        <Text style={styles.splashText}>Restoring session...</Text>
      </View>
    );
  }

  return (
    <SafeAreaProvider>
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
            homeRefreshKey={homeRefreshKey}
            onNavigateToLogin={handleOpenLogin}
            onLogout={handleLogout}
            isAdmin={isAdmin}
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
          - Rendered on ALL screens, excluding the Profile and Admin Status screens
          */}
        {currentScreen !== 'profile' && currentScreen !== 'admin' && (
          <Pressable
            accessibilityRole="button"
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
          key={authUid ?? (initializingAuth ? 'restoring' : 'guest')}
          visible={isChatModalOpen}
          authToken={authToken}
          authUid={authUid}
          authRestoring={!chatMayStart(true, !initializingAuth, loginInProgress)}
          loginRevision={chatLoginRevision}
          guestSaveIntent={guestSaveForOwner(guestSaveIntent, authUid)}
          onGuestSaveRequested={(card) => {
            if (auth?.currentUser) return;
            setGuestSaveIntent(createGuestSaveIntent(card, newChatRequestId()));
            handleOpenLogin();
          }}
          onDismissGuestSave={(id) => setGuestSaveIntent((intent) => (intent?.id === id ? null : intent))}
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
          onClose={() => {
            setIsAuthModalOpen(false);
            setGuestSaveIntent((intent) => (intent?.ownerUid ? intent : null));
          }}
          onAuthAttemptStart={() => setLoginInProgress(true)}
          onAuthAttemptEnd={() => setLoginInProgress(false)}
          onLoginSuccess={handleLoginSuccess}
        />

        {/* 5. App-level toast (e.g. sign-out errors) */}
        {toastElement}
      </View>
    </SafeAreaProvider>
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
