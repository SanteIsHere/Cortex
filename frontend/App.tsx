import React, { useState } from 'react';
import { View, StyleSheet } from 'react-native';
import HomeScreen from './src/screens/HomeScreen';
import LibraryScreen from './src/screens/LibraryScreen';
import ChatScreen, { GameRecommendation } from './src/screens/ChatScreen';
import CatalogScreen from './src/screens/CatalogScreen';
import AdminStatusScreen from './src/screens/AdminStatusScreen';
import AuthModal from './src/components/AuthModal';

export type ScreenType = 'home' | 'library' | 'chat' | 'catalog' | 'status';

export default function App() {
  const [currentScreen, setCurrentScreen] = useState<ScreenType>('home');
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [userName, setUserName] = useState<string>('Gamer');
  const [isAuthModalOpen, setIsAuthModalOpen] = useState<boolean>(false);

  const handleOpenLogin = () => {
    setIsAuthModalOpen(true);
  };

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
    setCurrentScreen('home');
  };

  // Full-stack library save/remove handler used across screens (Chat, Catalog, Modals)
  const handleToggleLibrary = async (
    gameId: number,
    nextSavedState: boolean,
    status: string = 'backlog',
    gameObj?: any
  ) => {
    if (!authToken) {
      handleOpenLogin();
      return;
    }

    const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';

    try {
      if (!nextSavedState) {
        // DELETE from library
        await fetch(`${baseUrl}/library/${gameId}`, {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${authToken}`,
          },
        });
      } else {
        // POST to library with metadata for cache insertion
        const payloadGame = gameObj || {
          id: gameId,
          name: 'Game Entry',
        };

        await fetch(`${baseUrl}/library`, {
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
      }
    } catch (err) {
      console.error('[App] Failed to update library item:', err);
    }
  };

  return (
    <View style={styles.root}>
      {/* 1. Landing & Home Dashboard */}
      {currentScreen === 'home' && (
        <HomeScreen
          authToken={authToken}
          userName={userName}
          onNavigateToChat={() => setCurrentScreen('chat')}
          onNavigateToCatalog={() => setCurrentScreen('catalog')}
          onNavigateToLibrary={() => {
            if (!authToken) {
              handleOpenLogin();
            } else {
              setCurrentScreen('library');
            }
          }}
          onNavigateToLogin={handleOpenLogin}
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

      {/* 3. AI Chat Recommendation Screen */}
      {currentScreen === 'chat' && (
        <ChatScreen
          authToken={authToken}
          onNavigateBack={() => setCurrentScreen('home')}
          onRequireAuth={handleOpenLogin}
          onViewGameDetails={(_game: GameRecommendation) => {}}
          onToggleLibrary={handleToggleLibrary}
        />
      )}

      {/* 4. RAWG Master Catalog Screen */}
      {currentScreen === 'catalog' && (
        <CatalogScreen
          authToken={authToken}
          onNavigateBack={() => setCurrentScreen('home')}
          onNavigateToChat={() => setCurrentScreen('chat')}
          onNavigateToLibrary={() => setCurrentScreen('library')}
          onRequireAuth={handleOpenLogin}
        />
      )}

      {/* 5. System Status Diagnostic Screen */}
      {currentScreen === 'status' && (
        <AdminStatusScreen
          authToken={authToken}
          onNavigateBack={() => setCurrentScreen('home')}
        />
      )}

      {/* Global Authentication Modal */}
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
