import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  FlatList,
  Image,
  ActivityIndicator,
  SafeAreaView,
  StyleSheet,
  ScrollView,
  Platform,
  Modal,
} from 'react-native';
import GameCard from '../components/GameCard';
import { CatalogGameCardItem } from '../types/schema';
import { normalizeToGameCard } from '../utils/gameAdapter';

export type LibraryStatus = 'backlog' | 'playing' | 'completed' | 'dropped';

interface CatalogGame {
  external_api_id: string;
  title: string;
  genre: string;
  platforms: string;
  cover_image_url: string | null;
  release_date: string | null;
  playtime?: number;
  age_rating?: string | null;
}

interface DetailedGame extends CatalogGame {
  description?: string;
  developers?: string;
}

interface CatalogScreenProps {
  authToken: string | null;
  onNavigateBack: () => void;
  onNavigateToLibrary: () => void;
  onRequireAuth: () => void;
}

const GENRE_LIST = [
  'Action',
  'Adventure',
  'RPG',
  'Shooter',
  'Strategy',
  'Sports',
  'Racing',
  'Puzzle',
  'Indie',
];

const PLAYTIME_FILTERS = [
  { label: 'All Playtimes', value: '' },
  { label: '⏱ Short (< 10h)', value: '1,10' },
  { label: '⏱ Medium (10-30h)', value: '10,30' },
  { label: '⏱ Long (30h+)', value: '30,100' },
];

const STATUS_OPTIONS: { label: string; value: LibraryStatus }[] = [
  { label: 'Backlog', value: 'backlog' },
  { label: 'Playing', value: 'playing' },
  { label: 'Completed', value: 'completed' },
  { label: 'Dropped', value: 'dropped' },
];

export default function CatalogScreen({
  authToken,
  onNavigateBack,
  onNavigateToLibrary,
  onRequireAuth,
}: CatalogScreenProps) {
  const [games, setGames] = useState<CatalogGame[]>([]);
  const [selectedGenres, setSelectedGenres] = useState<string[]>(['action']);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [playtimeFilter, setPlaytimeFilter] = useState<string>('');
  const [excludeAdult, setExcludeAdult] = useState<boolean>(true);
  const [officialOnly, setOfficialOnly] = useState<boolean>(true);

  // Pagination state
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [hasPrev, setHasPrev] = useState<boolean>(false);

  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Game Detail Modal state
  const [selectedGame, setSelectedGame] = useState<DetailedGame | null>(null);
  const [modalLoading, setModalLoading] = useState<boolean>(false);
  const [savedStatus, setSavedStatus] = useState<LibraryStatus | null>(null);

  const toggleGenre = (genreName: string) => {
    const slug = genreName.toLowerCase();
    setSelectedGenres((prev) => {
      if (prev.includes(slug)) {
        if (prev.length === 1) return prev;
        return prev.filter((g) => g !== slug);
      }
      return [...prev, slug];
    });
    setCurrentPage(1);
  };

  const fetchCatalogGames = async () => {
    setIsLoading(true);
    setErrorMsg(null);
    const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';

    try {
      const genresParam = selectedGenres.join(',');
      const params = new URLSearchParams({
        page: String(currentPage),
        page_size: '20',
        exclude_adult: String(excludeAdult),
        official_only: String(officialOnly),
      });

      if (playtimeFilter) {
        params.set('playtime', playtimeFilter);
      }

      let endpoint = '';
      if (searchQuery.trim()) {
        params.set('query', searchQuery.trim());
        endpoint = `${baseUrl}/games/search?${params.toString()}`;
      } else {
        params.set('genres', genresParam);
        endpoint = `${baseUrl}/games?${params.toString()}`;
      }

      const res = await fetch(endpoint);
      if (!res.ok) {
        throw new Error(`Catalog request failed with status ${res.status}`);
      }
      const data = await res.json();
      setGames(data.games || []);
      setHasMore(data.pagination?.hasMore || false);
      setHasPrev(data.pagination?.hasPrev || false);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to load catalog games.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchCatalogGames();
  }, [selectedGenres, excludeAdult, officialOnly, playtimeFilter, currentPage]);

  const handleOpenDetails = async (gameSummary: CatalogGame) => {
    setSelectedGame({
      ...gameSummary,
      description: 'Loading detailed game information...',
    });
    setSavedStatus(null);
    setModalLoading(true);

    try {
      const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
      const res = await fetch(`${baseUrl}/games/${gameSummary.external_api_id}`);
      if (res.ok) {
        const fullDetails = await res.json();
        setSelectedGame(fullDetails);
      }
    } catch {
      // Retain game summary on network failure
    } finally {
      setModalLoading(false);
    }
  };

  const handleSaveToLibrary = async (status: LibraryStatus = 'backlog') => {
    if (!authToken) {
      setSelectedGame(null);
      onRequireAuth();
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
            id: selectedGame.external_api_id,
            name: selectedGame.title,
            description_raw: selectedGame.description,
            background_image: selectedGame.cover_image_url,
            cover_image_url: selectedGame.cover_image_url,
            released: selectedGame.release_date,
            playtime: selectedGame.playtime,
            genres: selectedGame.genre ? selectedGame.genre.split(', ').map((name) => ({ name })) : [],
            platforms: selectedGame.platforms ? selectedGame.platforms.split(', ').map((name) => ({ platform: { name } })) : [],
          },
        }),
      });
    } catch (err) {
      console.warn('Failed to save to library:', err);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.container}>
        {/* Sidebar */}
        <View style={styles.sidebar}>
          <Text style={styles.brandTitle}>GameFinder</Text>

          <Text style={styles.navHeading}>DISCOVER</Text>
          <TouchableOpacity style={[styles.navItem, styles.navItemActive]}>
            <Text style={[styles.navText, styles.navTextActive]}>Browse Games</Text>
          </TouchableOpacity>


          <TouchableOpacity
            style={styles.navItem}
            onPress={() => (authToken ? onNavigateToLibrary() : onRequireAuth())}
          >
            <Text style={styles.navText}>{authToken ? 'My Library' : 'My Library 🔒'}</Text>
          </TouchableOpacity>

          <Text style={[styles.navHeading, { marginTop: 20 }]}>GENRES (MULTI-SELECT)</Text>
          <ScrollView style={styles.genreScroll} showsVerticalScrollIndicator={false}>
            {GENRE_LIST.map((genre) => {
              const slug = genre.toLowerCase();
              const isSelected = selectedGenres.includes(slug);
              return (
                <TouchableOpacity
                  key={genre}
                  style={[styles.genreItem, isSelected && styles.genreItemActive]}
                  onPress={() => toggleGenre(genre)}
                >
                  <Text style={[styles.genreText, isSelected && styles.genreTextActive]}>
                    {isSelected ? `✓ ${genre}` : genre}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          <TouchableOpacity onPress={onNavigateBack} style={styles.backBtn}>
            <Text style={styles.backBtnText}>‹ Back</Text>
          </TouchableOpacity>
        </View>

        {/* Main Content Pane */}
        <View style={styles.mainPane}>
          <Text style={styles.mainHeading}>Discover Games</Text>
          <Text style={styles.mainSub}>Search and explore games from the RAWG catalog.</Text>

          {/* Search Row */}
          <View style={styles.searchBarRow}>
            <TextInput
              style={styles.searchInput}
              placeholder="Search games..."
              placeholderTextColor="#64748B"
              value={searchQuery}
              onChangeText={setSearchQuery}
              onSubmitEditing={() => {
                setCurrentPage(1);
                fetchCatalogGames();
              }}
              returnKeyType="search"
            />
            <TouchableOpacity
              style={styles.searchBtn}
              onPress={() => {
                setCurrentPage(1);
                fetchCatalogGames();
              }}
            >
              <Text style={styles.searchBtnText}>Search</Text>
            </TouchableOpacity>
          </View>

          {/* Filters Row */}
          <View style={styles.filterTogglesRow}>
            <TouchableOpacity
              style={[styles.togglePill, excludeAdult && styles.togglePillActive]}
              onPress={() => {
                setExcludeAdult(!excludeAdult);
                setCurrentPage(1);
              }}
            >
              <Text style={[styles.toggleText, excludeAdult && styles.toggleTextActive]}>
                {excludeAdult ? '🛡️ SFW Only' : '⚠️ NSFW Included'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.togglePill, officialOnly && styles.togglePillActive]}
              onPress={() => {
                setOfficialOnly(!officialOnly);
                setCurrentPage(1);
              }}
            >
              <Text style={[styles.toggleText, officialOnly && styles.toggleTextActive]}>
                {officialOnly ? '🏆 Official Releases' : '👾 Fan Games Included'}
              </Text>
            </TouchableOpacity>

            {PLAYTIME_FILTERS.map((pt) => {
              const isSelected = playtimeFilter === pt.value;
              return (
                <TouchableOpacity
                  key={pt.label}
                  style={[styles.togglePill, isSelected && styles.togglePillActive]}
                  onPress={() => {
                    setPlaytimeFilter(pt.value);
                    setCurrentPage(1);
                  }}
                >
                  <Text style={[styles.toggleText, isSelected && styles.toggleTextActive]}>
                    {pt.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Games Grid */}
          {isLoading ? (
            <ActivityIndicator size="large" color="#4F46E5" style={{ marginTop: 40 }} />
          ) : errorMsg ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{errorMsg}</Text>
              <TouchableOpacity style={styles.retryBtn} onPress={fetchCatalogGames}>
                <Text style={styles.retryText}>Try Again</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <FlatList
              data={games}
              numColumns={Platform.OS === 'web' ? 4 : 2}
              keyExtractor={(item) => item.external_api_id}
              contentContainerStyle={styles.gridContent}
              style={{ flex: 1 }}
              renderItem={({ item }) => {
                const cardItem = normalizeToGameCard(item);
                return (
                  <View style={{ flex: 1, margin: 4, maxWidth: Platform.OS === 'web' ? '24%' : '48%' }}>
                    <GameCard
                      game={cardItem}
                      onPressDetails={() => handleOpenDetails(item)}
                      onToggleLibrary={async (gameId, isAdding) => {
                        if (!authToken) {
                          onRequireAuth();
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
                      }}
                    />
                  </View>
                );
              }}
              ListEmptyComponent={
                <Text style={styles.emptyText}>No games found matching your current filter.</Text>
              }
            />
          )}

          {/* Pagination Controls */}
          <View style={styles.paginationRow}>
            <TouchableOpacity
              style={[styles.pageBtn, (!hasPrev || currentPage === 1) && styles.pageBtnDisabled]}
              disabled={!hasPrev || currentPage === 1}
              onPress={() => setCurrentPage((p) => Math.max(1, p - 1))}
            >
              <Text style={styles.pageBtnText}>‹ Previous</Text>
            </TouchableOpacity>

            <Text style={styles.pageIndicator}>Page {currentPage}</Text>

            <TouchableOpacity
              style={[styles.pageBtn, !hasMore && styles.pageBtnDisabled]}
              disabled={!hasMore}
              onPress={() => setCurrentPage((p) => p + 1)}
            >
              <Text style={styles.pageBtnText}>Next ›</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>

      {/* Details Modal */}
      {selectedGame && (
        <Modal visible transparent animationType="fade" onRequestClose={() => setSelectedGame(null)}>
          <View style={styles.modalBackdrop}>
            <View style={styles.modalContent}>
              <View style={styles.modalHeaderRow}>
                <Text style={styles.modalTitle} numberOfLines={1}>{selectedGame.title}</Text>
                <TouchableOpacity onPress={() => setSelectedGame(null)}>
                  <Text style={styles.modalCloseText}>✕</Text>
                </TouchableOpacity>
              </View>

              <ScrollView style={{ maxHeight: 420 }} showsVerticalScrollIndicator={false}>
                {selectedGame.cover_image_url && (
                  <Image source={{ uri: selectedGame.cover_image_url }} style={styles.modalCover} resizeMode="cover" />
                )}

                {modalLoading ? <ActivityIndicator size="small" color="#4F46E5" style={{ marginVertical: 8 }} /> : null}

                <Text style={styles.modalSectionLabel}>Genres</Text>
                <Text style={styles.modalBodyText}>{selectedGame.genre || 'Action'}</Text>

                <Text style={styles.modalSectionLabel}>Platforms</Text>
                <Text style={styles.modalBodyText}>{selectedGame.platforms || 'Multiplatform'}</Text>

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
                            <Text style={[styles.statusPillText, isSelected && styles.statusPillTextSelected]}>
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
                      onRequireAuth();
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
  safeArea: { flex: 1, backgroundColor: '#090D16', width: '100%', height: '100%' },
  container: { flex: 1, flexDirection: 'row', width: '100%', height: '100%' },
  sidebar: { width: 220, backgroundColor: '#0B0F19', borderRightWidth: 1, borderRightColor: '#1E293B', padding: 16, height: '100%' },
  brandTitle: { color: '#F8FAFC', fontSize: 20, fontWeight: 'bold', marginBottom: 20 },
  navHeading: { color: '#64748B', fontSize: 10, fontWeight: 'bold', marginBottom: 8, letterSpacing: 0.8 },
  navItem: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8, marginBottom: 4 },
  navItemActive: { backgroundColor: '#1E293B' },
  navText: { color: '#94A3B8', fontSize: 13, fontWeight: '500' },
  navTextActive: { color: '#F8FAFC', fontWeight: 'bold' },
  genreScroll: { flex: 1, marginVertical: 4 },
  genreItem: { paddingVertical: 6, paddingHorizontal: 10, borderRadius: 6, marginBottom: 2 },
  genreItemActive: { backgroundColor: '#312E81' },
  genreText: { color: '#94A3B8', fontSize: 12 },
  genreTextActive: { color: '#C7D2FE', fontWeight: 'bold' },
  backBtn: { marginTop: 12, paddingVertical: 8 },
  backBtnText: { color: '#818CF8', fontSize: 14, fontWeight: '600' },
  mainPane: { flex: 1, padding: 20, height: '100%', overflow: 'hidden' },
  mainHeading: { color: '#F8FAFC', fontSize: 24, fontWeight: 'bold' },
  mainSub: { color: '#94A3B8', fontSize: 13, marginTop: 2, marginBottom: 14 },
  searchBarRow: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  searchInput: { flex: 1, backgroundColor: '#1E293B', borderRadius: 8, paddingHorizontal: 14, paddingVertical: 9, color: '#FFF', borderWidth: 1, borderColor: '#334155' },
  searchBtn: { backgroundColor: '#10B981', paddingHorizontal: 18, justifyContent: 'center', borderRadius: 8 },
  searchBtnText: { color: '#FFF', fontWeight: 'bold' },
  filterTogglesRow: { flexDirection: 'row', gap: 8, marginBottom: 14, flexWrap: 'wrap' },
  togglePill: { backgroundColor: '#1E293B', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, borderWidth: 1, borderColor: '#334155' },
  togglePillActive: { backgroundColor: '#312E81', borderColor: '#6366F1' },
  toggleText: { color: '#94A3B8', fontSize: 11, fontWeight: '600' },
  toggleTextActive: { color: '#C7D2FE' },
  gridContent: { gap: 10, paddingBottom: 10 },
  gameCard: { flex: 1, margin: 4, backgroundColor: '#1E293B', borderRadius: 8, padding: 8, borderWidth: 1, borderColor: '#334155' },
  cardCover: { width: '100%', height: 115, borderRadius: 6, backgroundColor: '#0F172A' },
  placeholderCover: { justifyContent: 'center', alignItems: 'center' },
  cardTitle: { color: '#F8FAFC', fontSize: 12, fontWeight: 'bold', marginTop: 6 },
  cardMeta: { color: '#94A3B8', fontSize: 10, marginTop: 1 },
  cardPlaytime: { color: '#38BDF8', fontSize: 10, fontWeight: '600', marginTop: 3 },
  paginationRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 16, paddingVertical: 10, borderTopWidth: 1, borderTopColor: '#1E293B' },
  pageBtn: { backgroundColor: '#1E293B', paddingHorizontal: 14, paddingVertical: 6, borderRadius: 6, borderWidth: 1, borderColor: '#334155' },
  pageBtnDisabled: { opacity: 0.4 },
  pageBtnText: { color: '#F8FAFC', fontSize: 12, fontWeight: 'bold' },
  pageIndicator: { color: '#94A3B8', fontSize: 12 },
  errorBox: { backgroundColor: '#1E293B', padding: 20, borderRadius: 10, alignItems: 'center', marginTop: 20 },
  errorText: { color: '#EF4444', marginBottom: 10 },
  retryBtn: { backgroundColor: '#10B981', paddingHorizontal: 16, paddingVertical: 8, borderRadius: 6 },
  retryText: { color: '#FFF', fontWeight: 'bold' },
  emptyText: { color: '#64748B', textAlign: 'center', marginTop: 40 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(5, 8, 15, 0.75)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  modalContent: { width: '100%', maxWidth: 440, backgroundColor: '#0F172A', borderRadius: 14, padding: 20, borderWidth: 1, borderColor: '#334155' },
  modalHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  modalTitle: { color: '#FFF', fontSize: 18, fontWeight: 'bold', flex: 1 },
  modalCloseText: { color: '#94A3B8', fontSize: 18, fontWeight: 'bold', padding: 4 },
  modalCover: { width: '100%', height: 160, borderRadius: 8, marginBottom: 12 },
  modalSectionLabel: { color: '#818CF8', fontSize: 12, fontWeight: 'bold', marginTop: 10, marginBottom: 4 },
  modalBodyText: { color: '#CBD5E1', fontSize: 13, lineHeight: 18 },
  statusPillGroup: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  statusPill: { backgroundColor: '#1E293B', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, borderWidth: 1, borderColor: '#334155' },
  statusPillSelected: { backgroundColor: '#4F46E5', borderColor: '#818CF8' },
  statusPillText: { color: '#94A3B8', fontSize: 12, fontWeight: '600' },
  statusPillTextSelected: { color: '#FFF' },
  guestStatusPrompt: { backgroundColor: '#1E293B', padding: 12, borderRadius: 8, marginTop: 14, alignItems: 'center', borderWidth: 1, borderColor: '#334155' },
  guestPromptText: { color: '#94A3B8', fontSize: 12 },
});
