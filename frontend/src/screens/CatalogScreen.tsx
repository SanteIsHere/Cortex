// frontend/src/screens/CatalogScreen.tsx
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
  Pressable,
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

  // Set of external_api_ids that the user has currently saved in library
  const [savedInternalIds, setSavedInternalIds] = useState<Map<string, number>>(new Map());
  const [savedExternalIds, setSavedExternalIds] = useState<Set<string>>(new Set());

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

  // Fetch the user's existing saved games to sync button states
  const fetchUserLibraryIds = async () => {
    if (!authToken) {
      setSavedExternalIds(new Set());
      setSavedInternalIds(new Map());
      return;
    }
    const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
    try {
      const res = await fetch(`${baseUrl}/library`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        const ids = new Set<string>();
        const internalIds = new Map<string, number>();
        (data.library || []).forEach((item: any) => {
          if (item.external_api_id) {
            ids.add(String(item.external_api_id));
            internalIds.set(String(item.external_api_id), item.game_id);
          }
        });
        setSavedExternalIds(ids);
        setSavedInternalIds(internalIds);
      }
    } catch (err) {
      console.warn('Failed to fetch user library ids:', err);
    }
  };

  useEffect(() => {
    fetchUserLibraryIds();
  }, [authToken]);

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
    setSavedStatus(savedExternalIds.has(String(gameSummary.external_api_id)) ? 'backlog' : null);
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

    try {
      const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
      const res = await fetch(`${baseUrl}/library`, {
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

      if (!res.ok) throw new Error(`Library save failed (${res.status})`);
      const saved = await res.json();
      setSavedStatus(status);
      setSavedInternalIds(prev => new Map(prev).set(String(selectedGame.external_api_id), saved.game_id));
      setSavedExternalIds((prev) => new Set(prev).add(String(selectedGame.external_api_id)));
    } catch (err) {
      console.warn('Failed to save to library:', err);
    }
  };

  const handleDirectToggleLibrary = async (
    gameId: number | string,
    nextSavedState: boolean,
    cardItem?: CatalogGameCardItem
  ): Promise<boolean> => {
    if (!authToken) {
      onRequireAuth();
      return false;
    }

    const extId = String(cardItem?.external_api_id || gameId);
    const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';

    try {
      if (!nextSavedState) {
        // DELETE always uses the internal games primary key.
        const internalId = savedInternalIds.get(extId);
        if (!internalId) return false;
        const res = await fetch(`${baseUrl}/library/${internalId}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${authToken}` },
        });
        if (res.ok) {
          setSavedExternalIds((prev) => {
            const next = new Set(prev);
            next.delete(extId);
            return next;
          });
          return true;
        }
        return false;
      } else {
        // POST with game metadata so backend cacheService doesn't reject it
        const res = await fetch(`${baseUrl}/library`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({
            status: 'backlog',
            game: {
              id: extId,
              name: cardItem?.title || 'Game Entry',
              background_image: cardItem?.cover_image_url || null,
              cover_image_url: cardItem?.cover_image_url || null,
              released: cardItem?.release_date || null,
              playtime: cardItem?.playtime || null,
              genres: (cardItem?.genres || []).map((name) => ({ name })),
              platforms: (cardItem?.platforms || []).map((name) => ({ platform: { name } })),
            },
          }),
        });

        if (res.ok) {
          const saved = await res.json();
          setSavedInternalIds(prev => new Map(prev).set(extId, saved.game_id));
          setSavedExternalIds((prev) => new Set(prev).add(extId));
          return true;
        }
        return false;
      }
    } catch (err) {
      console.error('Failed to toggle library item:', err);
      return false;
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.container}>
        {/* Sidebar */}
        <View style={styles.sidebar}>
          <Text style={styles.brandTitle}>The Cortex</Text>

          <Text style={styles.navHeading}>DISCOVER</Text>
          <Pressable
            style={({ hovered }: any) => [
              styles.navItem,
              styles.navItemActive,
              hovered && styles.navItemHover,
            ]}
          >
            <Text style={[styles.navText, styles.navTextActive]}>Browse Games</Text>
          </Pressable>

          <Pressable
            style={({ hovered }: any) => [
              styles.navItem,
              hovered && styles.navItemHover,
            ]}
            onPress={() => (authToken ? onNavigateToLibrary() : onRequireAuth())}
          >
            <Text style={styles.navText}>{authToken ? 'My Library' : 'My Library 🔒'}</Text>
          </Pressable>

          <Text style={[styles.navHeading, { marginTop: 20 }]}>GENRES (MULTI-SELECT)</Text>
          <ScrollView style={styles.genreScroll} showsVerticalScrollIndicator={false}>
            {GENRE_LIST.map((genre) => {
              const slug = genre.toLowerCase();
              const isSelected = selectedGenres.includes(slug);
              return (
                <Pressable
                  key={genre}
                  style={({ hovered }: any) => [
                    styles.genreItem,
                    isSelected && styles.genreItemActive,
                    hovered && !isSelected && styles.genreItemHover,
                  ]}
                  onPress={() => toggleGenre(genre)}
                >
                  <Text style={[styles.genreText, isSelected && styles.genreTextActive]}>
                    {isSelected ? `✓ ${genre}` : genre}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          <Pressable
            style={({ hovered }: any) => [
              styles.backBtn,
              hovered && styles.backBtnHover,
            ]}
            onPress={onNavigateBack}
          >
            <Text style={styles.backBtnText}>‹ Back</Text>
          </Pressable>
        </View>

        {/* Main Content Pane */}
        <View style={styles.mainPane}>
          <Text style={styles.mainHeading}>Discover Games</Text>
          <Text style={styles.mainSub}>Search and explore games from the master catalog.</Text>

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
            <Pressable
              style={({ hovered }: any) => [
                styles.searchBtn,
                hovered && styles.searchBtnHover,
              ]}
              onPress={() => {
                setCurrentPage(1);
                fetchCatalogGames();
              }}
            >
              <Text style={styles.searchBtnText}>Search</Text>
            </Pressable>
          </View>

          {/* Filter Toggles Row */}
          <View style={styles.filterTogglesRow}>
            <Pressable
              style={({ hovered }: any) => [
                styles.togglePill,
                excludeAdult && styles.togglePillActive,
                hovered && !excludeAdult && styles.togglePillHover,
              ]}
              onPress={() => {
                setExcludeAdult(!excludeAdult);
                setCurrentPage(1);
              }}
            >
              <Text style={[styles.toggleText, excludeAdult && styles.toggleTextActive]}>
                {excludeAdult ? '🛡️ SFW Only' : '⚠️ NSFW Included'}
              </Text>
            </Pressable>

            <Pressable
              style={({ hovered }: any) => [
                styles.togglePill,
                officialOnly && styles.togglePillActive,
                hovered && !officialOnly && styles.togglePillHover,
              ]}
              onPress={() => {
                setOfficialOnly(!officialOnly);
                setCurrentPage(1);
              }}
            >
              <Text style={[styles.toggleText, officialOnly && styles.toggleTextActive]}>
                {officialOnly ? '🏆 Official Releases' : '👾 Fan Games Included'}
              </Text>
            </Pressable>

            {PLAYTIME_FILTERS.map((pt) => {
              const isSelected = playtimeFilter === pt.value;
              return (
                <Pressable
                  key={pt.label}
                  style={({ hovered }: any) => [
                    styles.togglePill,
                    isSelected && styles.togglePillActive,
                    hovered && !isSelected && styles.togglePillHover,
                  ]}
                  onPress={() => {
                    setPlaytimeFilter(pt.value);
                    setCurrentPage(1);
                  }}
                >
                  <Text style={[styles.toggleText, isSelected && styles.toggleTextActive]}>
                    {pt.label}
                  </Text>
                </Pressable>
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
                const isSaved = savedExternalIds.has(String(item.external_api_id));

                return (
                  <View style={styles.cardCellWrapper}>
                    <GameCard
                      game={cardItem}
                      initialIsSaved={isSaved}
                      onPressDetails={() => handleOpenDetails(item)}
                      onToggleLibrary={handleDirectToggleLibrary}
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
            <Pressable
              style={({ hovered }: any) => [
                styles.pageBtn,
                (!hasPrev || currentPage === 1) && styles.pageBtnDisabled,
                hovered && hasPrev && currentPage !== 1 && styles.pageBtnHover,
              ]}
              disabled={!hasPrev || currentPage === 1}
              onPress={() => setCurrentPage((p) => Math.max(1, p - 1))}
            >
              <Text style={styles.pageBtnText}>‹ Previous</Text>
            </Pressable>

            <Text style={styles.pageIndicator}>Page {currentPage}</Text>

            <Pressable
              style={({ hovered }: any) => [
                styles.pageBtn,
                !hasMore && styles.pageBtnDisabled,
                hovered && hasMore && styles.pageBtnHover,
              ]}
              disabled={!hasMore}
              onPress={() => setCurrentPage((p) => p + 1)}
            >
              <Text style={styles.pageBtnText}>Next ›</Text>
            </Pressable>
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
                <Pressable
                  style={({ hovered }: any) => [
                    styles.modalCloseBtn,
                    hovered && styles.modalCloseBtnHover,
                  ]}
                  onPress={() => setSelectedGame(null)}
                >
                  <Text style={styles.modalCloseText}>✕</Text>
                </Pressable>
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
                          <Pressable
                            key={opt.value}
                            style={({ hovered }: any) => [
                              styles.statusPill,
                              isSelected && styles.statusPillSelected,
                              hovered && !isSelected && styles.statusPillHover,
                            ]}
                            onPress={() => handleSaveToLibrary(opt.value)}
                          >
                            <Text style={[styles.statusPillText, isSelected && styles.statusPillTextSelected]}>
                              {isSelected ? `✓ ${opt.label}` : opt.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </>
                ) : (
                  <Pressable
                    style={({ hovered }: any) => [
                      styles.guestStatusPrompt,
                      hovered && styles.guestStatusPromptHover,
                    ]}
                    onPress={() => {
                      setSelectedGame(null);
                      onRequireAuth();
                    }}
                  >
                    <Text style={styles.guestPromptText}>
                      🔒 <Text style={{ color: '#818CF8', fontWeight: 'bold' }}>Sign in</Text> to add to library
                    </Text>
                  </Pressable>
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
  navItem: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    marginBottom: 4,
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  navItemHover: {
    backgroundColor: '#1E293B',
    transform: [{ translateX: 3 }],
  } as any,
  navItemActive: { backgroundColor: '#1E293B' },
  navText: { color: '#94A3B8', fontSize: 13, fontWeight: '500' },
  navTextActive: { color: '#F8FAFC', fontWeight: 'bold' },
  genreScroll: { flex: 1, marginVertical: 4 },
  genreItem: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 6,
    marginBottom: 2,
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  genreItemHover: {
    backgroundColor: '#1E293B',
    transform: [{ translateX: 4 }],
  } as any,
  genreItemActive: { backgroundColor: '#312E81' },
  genreText: { color: '#94A3B8', fontSize: 12 },
  genreTextActive: { color: '#C7D2FE', fontWeight: 'bold' },
  backBtn: {
    marginTop: 12,
    paddingVertical: 8,
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  backBtnHover: {
    transform: [{ translateX: -2 }],
  } as any,
  backBtnText: { color: '#818CF8', fontSize: 14, fontWeight: '600' },
  mainPane: { flex: 1, padding: 20, height: '100%', overflow: 'hidden' },
  mainHeading: { color: '#F8FAFC', fontSize: 24, fontWeight: 'bold' },
  mainSub: { color: '#94A3B8', fontSize: 13, marginTop: 2, marginBottom: 14 },
  searchBarRow: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  searchInput: { flex: 1, backgroundColor: '#1E293B', borderRadius: 8, paddingHorizontal: 14, paddingVertical: 9, color: '#FFF', borderWidth: 1, borderColor: '#334155' },
  searchBtn: {
    backgroundColor: '#10B981',
    paddingHorizontal: 18,
    justifyContent: 'center',
    borderRadius: 8,
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  searchBtnHover: {
    backgroundColor: '#059669',
    transform: [{ translateY: -1 }],
    boxShadow: '0 4px 12px rgba(16, 185, 129, 0.4)',
  } as any,
  searchBtnText: { color: '#FFF', fontWeight: 'bold' },

  filterTogglesRow: { flexDirection: 'row', gap: 8, marginBottom: 14, flexWrap: 'wrap' },
  togglePill: {
    backgroundColor: '#1E293B',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#334155',
    cursor: 'pointer',
    transitionProperty: 'transform, border-color, background-color',
    transitionDuration: '150ms',
  } as any,
  togglePillHover: {
    borderColor: '#818CF8',
    transform: [{ translateY: -2 }],
    backgroundColor: '#243247',
  } as any,
  togglePillActive: { backgroundColor: '#312E81', borderColor: '#6366F1' },
  toggleText: { color: '#94A3B8', fontSize: 11, fontWeight: '600' },
  toggleTextActive: { color: '#C7D2FE' },

  gridContent: {
    gap: 12,
    paddingTop: 12,
    paddingBottom: 24,
    paddingHorizontal: 6,
  },
  cardCellWrapper: {
    flex: 1,
    margin: 4,
    maxWidth: Platform.OS === 'web' ? '24%' : '48%',
  },
  paginationRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 16, paddingVertical: 10, borderTopWidth: 1, borderTopColor: '#1E293B' },
  pageBtn: {
    backgroundColor: '#1E293B',
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#334155',
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  pageBtnHover: {
    borderColor: '#818CF8',
    backgroundColor: '#243247',
    transform: [{ translateY: -1 }],
  } as any,
  pageBtnDisabled: { opacity: 0.4, cursor: 'default' } as any,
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
  modalCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#1E293B',
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  modalCloseBtnHover: {
    backgroundColor: '#EF4444',
    transform: [{ scale: 1.15 }],
  } as any,
  modalCloseText: { color: '#F8FAFC', fontSize: 15, fontWeight: 'bold' },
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
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  statusPillHover: {
    borderColor: '#818CF8',
    backgroundColor: '#243247',
    transform: [{ translateY: -1 }],
  } as any,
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
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  guestStatusPromptHover: {
    backgroundColor: '#243247',
    borderColor: '#6366F1',
  } as any,
  guestPromptText: { color: '#94A3B8', fontSize: 12 },
});
