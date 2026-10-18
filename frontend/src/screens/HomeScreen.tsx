// frontend/src/screens/HomeScreen.tsx
import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  ScrollView,
  SafeAreaView,
  StyleSheet,
  ActivityIndicator,
  Modal,
  Image,
} from 'react-native';
import GameCard from '../components/GameCard';
import { CatalogGameCardItem, LibraryStatus } from '../types/schema';
import { normalizeToGameCard } from '../utils/gameAdapter';

interface HomeScreenProps {
  authToken: string | null;
  userName?: string;
  onNavigateToCatalog: () => void;
  onNavigateToLibrary: () => void;
  onNavigateToLogin: () => void;
  onLogout: () => void;
}

const GENRE_SECTIONS = [
  { label: '🔥 Top Action Games', slug: 'action' },
  { label: '⚔️ Top RPG Games', slug: 'role-playing-games-rpg' },
  { label: '🗺️ Top Adventure Games', slug: 'adventure' },
  { label: '🎯 Top Shooter Games', slug: 'shooter' },
  { label: '🧠 Top Strategy Games', slug: 'strategy' },
  { label: '✨ Top Indie Games', slug: 'indie' },
];

const STATUS_OPTIONS: { label: string; value: LibraryStatus }[] = [
  { label: 'Backlog', value: 'backlog' },
  { label: 'Playing', value: 'playing' },
  { label: 'Completed', value: 'completed' },
  { label: 'Dropped', value: 'dropped' },
];

export default function HomeScreen({
  authToken,
  userName = 'Gamer',
  onNavigateToCatalog,
  onNavigateToLibrary,
  onNavigateToLogin,
  onLogout,
}: HomeScreenProps) {
  const [genreGamesMap, setGenreGamesMap] = useState<Record<string, CatalogGameCardItem[]>>({});
  const [loadingGenres, setLoadingGenres] = useState<Record<string, boolean>>({});

  // Modal State
  const [selectedGame, setSelectedGame] = useState<any | null>(null);
  const [modalLoading, setModalLoading] = useState<boolean>(false);
  const [savedStatus, setSavedStatus] = useState<LibraryStatus | null>(null);

  useEffect(() => {
    const fetchAllGenres = async () => {
      const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';

      GENRE_SECTIONS.forEach(async (genre) => {
        setLoadingGenres((prev) => ({ ...prev, [genre.slug]: true }));
        try {
          const res = await fetch(
            `${baseUrl}/games?genres=${encodeURIComponent(genre.slug)}&page=1&page_size=10&official_only=true`
          );
          if (res.ok) {
            const data = await res.json();
            const items = data.games || data.results || [];
            setGenreGamesMap((prev) => ({
              ...prev,
              [genre.slug]: items.map(normalizeToGameCard),
            }));
          }
        } catch (err) {
          console.error(`Error fetching games for genre ${genre.slug}:`, err);
        } finally {
          setLoadingGenres((prev) => ({ ...prev, [genre.slug]: false }));
        }
      });
    };

    fetchAllGenres();
  }, []);

  // 1. Fetch full game details on click (Overview, description, media)
  const handleOpenDetails = async (cardItem: CatalogGameCardItem) => {
    setSelectedGame({
      ...cardItem,
      description: 'Loading detailed game information...',
    });
    setSavedStatus(cardItem.library_status || null);
    setModalLoading(true);

    try {
      const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
      const externalId = cardItem.external_api_id || cardItem.id;
      const res = await fetch(`${baseUrl}/games/${externalId}`);
      if (res.ok) {
        const fullDetails = await res.json();
        setSelectedGame((prev: any) => ({
          ...prev,
          ...fullDetails,
          genres: fullDetails.genre ? fullDetails.genre.split(', ') : prev.genres,
          platforms: fullDetails.platforms ? fullDetails.platforms.split(', ') : prev.platforms,
          description: fullDetails.description || fullDetails.description_raw || prev.description,
        }));
      }
    } catch {
      // Retain basic card summary on fetch failure
    } finally {
      setModalLoading(false);
    }
  };

  // 2. Library Status update handler
  const handleSaveToLibrary = async (status: LibraryStatus = 'backlog') => {
    if (!authToken) {
      setSelectedGame(null);
      onNavigateToLogin();
      return;
    }

    if (!selectedGame) return;
    setSavedStatus(status);

    try {
      const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
      await fetch(`${baseUrl}/library`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          status,
          game: {
            id: selectedGame.external_api_id || selectedGame.id,
            name: selectedGame.title,
            description_raw: selectedGame.description,
            background_image: selectedGame.cover_image_url,
            cover_image_url: selectedGame.cover_image_url,
            released: selectedGame.release_date,
            playtime: selectedGame.playtime,
            genres: Array.isArray(selectedGame.genres)
              ? selectedGame.genres.map((name: string) => ({ name }))
              : [{ name: 'Action' }],
            platforms: Array.isArray(selectedGame.platforms)
              ? selectedGame.platforms.map((name: string) => ({ platform: { name } }))
              : [{ platform: { name: 'PC' } }],
          },
        }),
      });
    } catch (err) {
      console.warn('Failed to save to library:', err);
    }
  };

  const handleToggleLibrary = async (gameId: number | string, isAdding: boolean) => {
    if (!authToken) {
      onNavigateToLogin();
      return;
    }
    const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
    try {
      await fetch(`${baseUrl}/library${isAdding ? '' : `/${gameId}`}`, {
        method: isAdding ? 'POST' : 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: isAdding ? JSON.stringify({ external_api_id: String(gameId), status: 'backlog' }) : undefined,
      });
    } catch (err) {
      console.error('Failed to update library state:', err);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView showsVerticalScrollIndicator={false}>
        {/* Header Bar */}
        <View style={styles.header}>
          <View>
            <Text style={styles.subGreeting}>
              {authToken ? 'Welcome back,' : 'Browsing as Guest'}
            </Text>
            <Text style={styles.greeting}>{authToken ? userName : 'GameFinder'}</Text>
          </View>

          <View style={styles.headerActionGroup}>
            {authToken ? (
              <TouchableOpacity style={styles.logoutBtn} onPress={onLogout}>
                <Text style={styles.logoutBtnText}>Log Out</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity style={styles.loginBtn} onPress={onNavigateToLogin}>
                <Text style={styles.loginBtnText}>Sign In</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* Quick Nav Row */}
        <View style={styles.navRow}>
          <TouchableOpacity style={[styles.navBtn, styles.catalogBtn]} onPress={onNavigateToCatalog}>
            <Text style={styles.navBtnIcon}>🎮</Text>
            <Text style={styles.navBtnTitle}>Catalog</Text>
            <Text style={styles.navBtnSub}>Browse Master Database</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.navBtn, styles.libraryBtn]}
            onPress={authToken ? onNavigateToLibrary : onNavigateToLogin}
          >
            <Text style={styles.navBtnIcon}>📚</Text>
            <Text style={styles.navBtnTitle}>Library</Text>
            <Text style={styles.navBtnSub}>{authToken ? 'View Backlog' : 'Sign in to access'}</Text>
          </TouchableOpacity>
        </View>

        {/* Genre Rows Sections */}
        {GENRE_SECTIONS.map((section) => {
          const games = genreGamesMap[section.slug] || [];
          const isLoading = loadingGenres[section.slug];

          return (
            <View key={section.slug} style={styles.section}>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>{section.label}</Text>
                <TouchableOpacity onPress={onNavigateToCatalog}>
                  <Text style={styles.seeAllText}>Browse all ›</Text>
                </TouchableOpacity>
              </View>

              {isLoading ? (
                <ActivityIndicator size="small" color="#4F46E5" style={{ marginVertical: 24 }} />
              ) : (
                <FlatList
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  data={games}
                  keyExtractor={(item) => `${section.slug}-${item.id}`}
                  contentContainerStyle={styles.carouselList}
                  renderItem={({ item }) => (
                    <View style={{ width: 220, marginRight: 12 }}>
                      <GameCard
                        game={item}
                        onPressDetails={() => handleOpenDetails(item)}
                        onToggleLibrary={handleToggleLibrary}
                      />
                    </View>
                  )}
                  ListEmptyComponent={
                    <Text style={styles.emptyText}>No games found for this genre.</Text>
                  }
                />
              )}
            </View>
          );
        })}
      </ScrollView>

      {/* Catalog-Matching Details Modal */}
      {selectedGame && (
        <Modal visible transparent animationType="fade" onRequestClose={() => setSelectedGame(null)}>
          <View style={styles.modalBackdrop}>
            <View style={styles.modalContent}>
              <View style={styles.modalHeaderRow}>
                <Text style={styles.modalTitle} numberOfLines={1}>
                  {selectedGame.title}
                </Text>
                <TouchableOpacity onPress={() => setSelectedGame(null)}>
                  <Text style={styles.modalCloseText}>✕</Text>
                </TouchableOpacity>
              </View>

              <ScrollView style={{ maxHeight: 420 }} showsVerticalScrollIndicator={false}>
                {selectedGame.cover_image_url && (
                  <Image
                    source={{ uri: selectedGame.cover_image_url }}
                    style={styles.modalCover}
                    resizeMode="cover"
                  />
                )}

                {modalLoading ? (
                  <ActivityIndicator size="small" color="#4F46E5" style={{ marginVertical: 8 }} />
                ) : null}

                <Text style={styles.modalSectionLabel}>Genres</Text>
                <Text style={styles.modalBodyText}>
                  {Array.isArray(selectedGame.genres) ? selectedGame.genres.join(', ') : selectedGame.genre || 'Action'}
                </Text>

                <Text style={styles.modalSectionLabel}>Platforms</Text>
                <Text style={styles.modalBodyText}>
                  {Array.isArray(selectedGame.platforms)
                    ? selectedGame.platforms.join(', ')
                    : selectedGame.platforms || 'Multiplatform'}
                </Text>

                {selectedGame.playtime ? (
                  <>
                    <Text style={styles.modalSectionLabel}>Estimated Playtime</Text>
                    <Text style={styles.modalBodyText}>{selectedGame.playtime} hours</Text>
                  </>
                ) : null}

                {selectedGame.description && (
                  <>
                    <Text style={styles.modalSectionLabel}>Overview</Text>
                    <Text style={styles.modalBodyText}>{selectedGame.description}</Text>
                  </>
                )}

                {authToken ? (
                  <>
                    <Text style={styles.modalSectionLabel}>Set Library Status</Text>
                    <View style={styles.statusPillGroup}>
                      {STATUS_OPTIONS.map((opt) => {
                        const isSelected = savedStatus === opt.value;
                        return (
                          <TouchableOpacity
                            key={opt.value}
                            style={[styles.statusPill, isSelected && styles.statusPillSelected]}
                            onPress={() => handleSaveToLibrary(opt.value)}
                          >
                            <Text
                              style={[styles.statusPillText, isSelected && styles.statusPillTextSelected]}
                            >
                              {isSelected ? `✓ ${opt.label}` : opt.label}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </>
                ) : (
                  <TouchableOpacity
                    style={styles.guestStatusPrompt}
                    onPress={() => {
                      setSelectedGame(null);
                      onNavigateToLogin();
                    }}
                  >
                    <Text style={styles.guestPromptText}>
                      🔒 <Text style={{ color: '#818CF8', fontWeight: 'bold' }}>Sign in</Text> to add to library
                    </Text>
                  </TouchableOpacity>
                )}
              </ScrollView>
            </View>
          </View>
        </Modal>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#090D16' },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 12,
  },
  subGreeting: { color: '#94A3B8', fontSize: 13 },
  greeting: { color: '#F8FAFC', fontSize: 22, fontWeight: 'bold' },
  headerActionGroup: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  loginBtn: {
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#475569',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
  },
  loginBtnText: { color: '#F8FAFC', fontWeight: '600', fontSize: 13 },
  logoutBtn: { backgroundColor: '#334155', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 20 },
  logoutBtnText: { color: '#EF4444', fontWeight: '600', fontSize: 13 },
  navRow: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, marginVertical: 16 },
  navBtn: { flex: 1, backgroundColor: '#1E293B', padding: 12, borderRadius: 12, alignItems: 'center' },
  catalogBtn: { borderTopWidth: 2, borderTopColor: '#38BDF8' },
  libraryBtn: { borderTopWidth: 2, borderTopColor: '#10B981' },
  navBtnIcon: { fontSize: 20, marginBottom: 4 },
  navBtnTitle: { color: '#F8FAFC', fontWeight: 'bold', fontSize: 13 },
  navBtnSub: { color: '#64748B', fontSize: 10, textAlign: 'center', marginTop: 2 },
  section: { marginVertical: 14 },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    marginBottom: 10,
  },
  sectionTitle: { color: '#F8FAFC', fontSize: 18, fontWeight: 'bold' },
  seeAllText: { color: '#818CF8', fontSize: 13, fontWeight: '600' },
  carouselList: { paddingHorizontal: 16 },
  emptyText: { color: '#64748B', fontSize: 12, paddingHorizontal: 16 },

  /* Modal Matching CatalogScreen */
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(5, 8, 15, 0.75)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalContent: {
    width: '100%',
    maxWidth: 440,
    backgroundColor: '#0F172A',
    borderRadius: 14,
    padding: 20,
    borderWidth: 1,
    borderColor: '#334155',
  },
  modalHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  modalTitle: { color: '#FFF', fontSize: 18, fontWeight: 'bold', flex: 1 },
  modalCloseText: { color: '#94A3B8', fontSize: 18, fontWeight: 'bold', padding: 4 },
  modalCover: { width: '100%', height: 160, borderRadius: 8, marginBottom: 12 },
  modalSectionLabel: { color: '#818CF8', fontSize: 12, fontWeight: 'bold', marginTop: 10, marginBottom: 4 },
  modalBodyText: { color: '#CBD5E1', fontSize: 13, lineHeight: 18 },
  statusPillGroup: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  statusPill: {
    backgroundColor: '#1E293B',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#334155',
  },
  statusPillSelected: { backgroundColor: '#4F46E5', borderColor: '#818CF8' },
  statusPillText: { color: '#94A3B8', fontSize: 12, fontWeight: '600' },
  statusPillTextSelected: { color: '#FFF' },
  guestStatusPrompt: {
    backgroundColor: '#1E293B',
    padding: 12,
    borderRadius: 8,
    marginTop: 14,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#334155',
  },
  guestPromptText: { color: '#94A3B8', fontSize: 12 },
});
