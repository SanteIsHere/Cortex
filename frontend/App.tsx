// frontend/App.tsx
import React, { useState } from 'react';
import { View, StyleSheet } from 'react-native';
import HomeScreen from './src/screens/HomeScreen';
import LibraryScreen from './src/screens/LibraryScreen';
import ChatScreen, { GameRecommendation } from './src/screens/ChatScreen';
import CatalogScreen from './src/screens/CatalogScreen';
import AdminStatusScreen from './src/screens/AdminStatusScreen';
import AuthModal from './src/components/AuthModal';

export default function App() {
  const [currentScreen, setCurrentScreen] = useState<'home' | 'library' | 'chat' | 'catalog' | 'status'>('home');
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [userName, setUserName] = useState<string>('Gamer');
  const [isAuthModalOpen, setIsAuthModalOpen] = useState<boolean>(false);

  const handleOpenLogin = () => setIsAuthModalOpen(true);

  const handleLoginSuccess = (token: string, name?: string) => {
    setAuthToken(token);
    if (name && name.trim()) {
      setUserName(name.trim());
    }
    setIsAuthModalOpen(false);
  };

  const handleLogout = () => {
    setAuthToken(null);
    setUserName('Gamer');
  };

  return (
    <View style={styles.root}>
      {/* 1. Landing View */}
      {currentScreen === 'home' && (
        <HomeScreen
          authToken={authToken}
          userName={userName}
          onNavigateToChat={() => setCurrentScreen('chat')}
          onNavigateToCatalog={() => setCurrentScreen('catalog')}
          onNavigateToLibrary={() => {
            if (!authToken) handleOpenLogin();
            else setCurrentScreen('library');
          }}
          onNavigateToLogin={handleOpenLogin}
          onLogout={handleLogout}
        />
      )}

      {/* 2. User Library View */}
      {currentScreen === 'library' && (
        <LibraryScreen
          authToken={authToken}
          onNavigateBack={() => setCurrentScreen('home')}
        />
      )}

      {/* 3. AI Chat View */}
      {currentScreen === 'chat' && (
        <ChatScreen
          authToken={authToken}
          onNavigateBack={() => setCurrentScreen('home')}
          onRequireAuth={handleOpenLogin}
          onViewGameDetails={(_game: GameRecommendation) => {}}
          onToggleLibrary={async (gameId: number, _nextSavedState: boolean, status: string) => {
            if (!authToken) {
              handleOpenLogin();
              return;
            }
            console.log(`Saved game ${gameId} with status ${status}`);
          }}
        />
      )}

      {/* 4. Master Catalog View */}
      {currentScreen === 'catalog' && (
        <CatalogScreen
          authToken={authToken}
          onNavigateBack={() => setCurrentScreen('home')}
          onNavigateToChat={() => setCurrentScreen('chat')}
          onNavigateToLibrary={() => setCurrentScreen('library')}
          onRequireAuth={handleOpenLogin}
        />
      )}

      {/* 5. Admin Status View */}
      {currentScreen === 'status' && (
        <AdminStatusScreen
          authToken={authToken}
          onNavigateBack={() => setCurrentScreen('home')}
        />
      )}

      {/* Global Auth Modal */}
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
    width: '100%',
    height: '100%',
    backgroundColor: '#090D16',
  },
});
