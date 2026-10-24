import React, { useState, useEffect } from 'react';
import { StyleSheet, View, Text, Pressable } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import { auth } from './src/services/firebase';

import HomeScreen from './src/screens/HomeScreen';
import CatalogScreen from './src/screens/CatalogScreen';
import LibraryScreen from './src/screens/LibraryScreen';
import ProfileScreen from './src/screens/ProfileScreen';
import AdminStatusScreen from './src/screens/AdminStatusScreen';
import AuthModal from './src/components/AuthModal';
import ChatModal from './src/components/ChatModal';
import { colors } from './src/themes/colors';

type ScreenName = 'home' | 'catalog' | 'library' | 'profile' | 'status';

export default function App() {
  const [currentScreen, setCurrentScreen] = useState<ScreenName>('home');
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [userName, setUserName] = useState<string>('Gamer');
  const [isAdmin, setIsAdmin] = useState<boolean>(false);
  const [authModalVisible, setAuthModalVisible] = useState<boolean>(false);
  const [chatModalVisible, setChatModalVisible] = useState<boolean>(false);

  useEffect(() => {
    if (!auth) return;

    const unsubscribe = onAuthStateChanged(auth, async (user: User | null) => {
      if (user) {
        try {
          const token = await user.getIdToken();
          setAuthToken(token);
          setUserName(user.displayName || user.email?.split('@')[0] || 'Gamer');

          // Check if admin
          const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
          const roleRes = await fetch(`${baseUrl}/auth/role`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (roleRes.ok) {
            const roleData = await roleRes.json();
            setIsAdmin(roleData.role === 'admin');
          }
        } catch (err) {
          console.warn('Auth token refresh error:', err);
        }
      } else {
        setAuthToken(null);
        setUserName('Gamer');
        setIsAdmin(false);
      }
    });

    return () => unsubscribe();
  }, []);

  const handleLogout = async () => {
    if (auth) {
      await signOut(auth);
    }
    setAuthToken(null);
    setUserName('Gamer');
    setIsAdmin(false);
    setCurrentScreen('home');
  };

  const handleLoginSuccess = async (token: string, resolvedName?: string) => {
    setAuthToken(token);
    if (resolvedName) setUserName(resolvedName);

    try {
      const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
      const roleRes = await fetch(`${baseUrl}/auth/role`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (roleRes.ok) {
        const roleData = await roleRes.json();
        setIsAdmin(roleData.role === 'admin');
      }
    } catch (err) {
      console.warn('Could not determine admin role upon login:', err);
    }
  };

  const handleAdminDirectAuth = async (token: string, displayName: string): Promise<boolean> => {
    try {
      const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
      const roleRes = await fetch(`${baseUrl}/auth/role`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (roleRes.ok) {
        const roleData = await roleRes.json();
        if (roleData.role === 'admin') {
          setAuthToken(token);
          setUserName(displayName);
          setIsAdmin(true);
          setCurrentScreen('status');
          return true;
        }
      }
    } catch (err) {
      console.warn('Admin verification check failed:', err);
    }
    return false;
  };

  return (
    <View style={styles.root}>
      <StatusBar style="light" />

      {/* Screen Router */}
      {currentScreen === 'home' && (
        <HomeScreen
          authToken={authToken}
          userName={userName}
          isAdmin={isAdmin}
          onNavigateToCatalog={() => setCurrentScreen('catalog')}
          onNavigateToLibrary={() => setCurrentScreen('library')}
          onNavigateToLogin={() => setAuthModalVisible(true)}
          onNavigateToAdmin={() => setCurrentScreen('status')}
          onNavigateToProfile={() => setCurrentScreen('profile')}
          onLogout={handleLogout}
        />
      )}

      {currentScreen === 'catalog' && (
        <CatalogScreen
          authToken={authToken}
          onNavigateBack={() => setCurrentScreen('home')}
          onRequireAuth={() => setAuthModalVisible(true)}
          onNavigateToChat={() => setChatModalVisible(true)}
          onNavigateToLibrary={() => setCurrentScreen('library')}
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

      {currentScreen === 'status' && (
        <AdminStatusScreen
          authToken={authToken}
          onNavigateBack={() => setCurrentScreen('home')}
        />
      )}

      {/* Floating Vector AI Chat FAB with Rounded Icon */}
      {currentScreen !== 'status' && (
        <Pressable
          style={({ hovered }: any) => [styles.chatFab, hovered && styles.chatFabHover]}
          onPress={() => setChatModalVisible(true)}
        >
          {/* Rounded Assistant Avatar Icon */}
          <View style={styles.fabAvatarCircle}>
            <View style={styles.fabCoreDot} />
          </View>
          <Text style={styles.chatFabText}>Vector</Text>
        </Pressable>
      )}

      {/* Auth Modal */}
      <AuthModal
        visible={authModalVisible}
        onClose={() => setAuthModalVisible(false)}
        onLoginSuccess={handleLoginSuccess}
        onAdminLogin={() => {
          setAuthModalVisible(false);
          setCurrentScreen('status');
        }}
        onAdminDirectAuth={handleAdminDirectAuth}
      />

      {/* Vector AI Chat Assistant Modal */}
      <ChatModal
        visible={chatModalVisible}
        authToken={authToken}
        onClose={() => setChatModalVisible(false)}
        onRequireAuth={() => {
          setChatModalVisible(false);
          setAuthModalVisible(true);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  chatFab: {
    position: 'absolute',
    bottom: 24,
    right: 24,
    backgroundColor: colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 30,
    elevation: 8,
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 10,
    cursor: 'pointer',
    transitionDuration: '200ms',
  } as any,
  chatFabHover: {
    backgroundColor: colors.primaryHover,
    transform: [{ translateY: -3 }, { scale: 1.05 }],
    boxShadow: '0 8px 20px rgba(79, 70, 229, 0.5)',
  } as any,
  fabAvatarCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.primarySubtle,
    borderWidth: 1.5,
    borderColor: colors.accentSky,
    justifyContent: 'center',
    alignItems: 'center',
  },
  fabCoreDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.accentSky,
  },
  chatFabText: {
    color: colors.white,
    fontWeight: 'bold',
    fontSize: 14,
    letterSpacing: 0.3,
  },
});
