// frontend/src/screens/CatalogScreen.tsx
import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  FlatList,
  ActivityIndicator,
  StyleSheet,
  SafeAreaView,
  Modal,
  ScrollView,
  Image,
  Pressable,
} from 'react-native';
import { colors } from '../themes/colors';
import GameCard, { getDifficultyBadge } from '../components/GameCard';
import { CatalogGameCardItem } from '../types/schema';
import { normalizeToGameCard } from '../utils/gameAdapter';

interface CatalogScreenProps {
  authToken?: string | null;
  onNavigateBack: () => void;
  onRequireAuth?: () => void;
}

const GENRE_LIST = [
  'Action',
  'RPG',
  'Strategy',
  'Shooter',
  'Adventure',
  'Puzzle',
  'Racing',
  'Sports',
  'Platformer',
  'Fighting',
  'Indie',
];

const PLATFORM_FILTERS = [
  'All',
  'PC',
  'PlayStation',
  'Xbox',
  'Nintendo',
  'iOS',
  'Android',
];

const DIFFICULTY_FILTERS = ['All', 'Easy', 'Medium', 'Hard'];

export default function CatalogScreen({
  authToken,
  onNavigateBack,
  onRequireAuth,
}: CatalogScreenProps) {
  const [games, setGames] = useState<CatalogGameCardItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeSearch, setActiveSearch] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const [hasMore, setHasMore] = useState<boolean>(true);

  // Toggleable Sidebar State
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(true);

  // Filter States
  const [selectedGenres, setSelectedGenres] = useState<string[]>(['Action']);
  const [selectedPlatform, setSelectedPlatform] = useState<string>('All');
  const [selectedDifficulty, setSelectedDifficulty] = useState<string>('All');
  const [officialOnly, setOfficialOnly] = useState<boolean>(true);
  const [sfwOnly, setSfwOnly] = useState<boolean>(true);

  // Library State
  const [savedGameIds, setSavedGameIds] = useState<Set<string>>(new Set());
  const [savedInternalIds, setSavedInternalIds] = useState<Map<string, number>>(new Map());
  const [selectedGame, setSelectedGame] = useState<CatalogGameCardItem | null>(null);
  const [fetchingDetails, setFetchingDetails] = useState<boolean>(false);

  const fetchLibrary = async () => {
    if (!authToken) {
      setSavedGameIds(new Set());
      setSavedInternalIds(new Map());
      return;
    }
    try {
      const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
      const res = await fetch(`${baseUrl}/library`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        const extSet = new Set<string>();
        const idMap = new Map<string, number>();
        for (const item of data.library || []) {
          if (item.external_api_id) {
            extSet.add(String(item.external_api_id));
            idMap.set(String(item.external_api_id), item.game_id);
          }
          if (item.game_id) {
            extSet.add(String(item.game_id));
            idMap.set(String(item.game_id), item.game_id);
          }
        }
        setSavedGameIds(extSet);
        setSavedInternalIds(idMap);
      }
    } catch (err) {
      console.warn('[CatalogScreen] Failed to fetch library:', err);
    }
  };

  useEffect(() => {
    fetchLibrary();
  }, [authToken]);

  const fetchGames = async (targetPage = 1) => {
    setLoading(true);
    const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
    const queryParams = new URLSearchParams();

    queryParams.set('page', String(targetPage));
    queryParams.set('page_size', '20');
    queryParams.set('official_only', officialOnly ? 'true' : 'false');
    queryParams.set('exclude_adult', sfwOnly ? 'true' : 'false');

    if (activeSearch.trim()) {
      queryParams.set('search', activeSearch.trim());
    } else if (selectedGenres.length > 0) {
      queryParams.set('genres', selectedGenres.map((g) => g.toLowerCase()).join(','));
    }

    if (selectedPlatform !== 'All') {
      queryParams.set('platform', selectedPlatform);
    }

    if (selectedDifficulty !== 'All') {
      queryParams.set('difficulty', selectedDifficulty);
    }

    try {
      const res = await fetch(`${baseUrl}/games?${queryParams.toString()}`);
      if (res.ok) {
        const data = await res.json();
        let normalized = (data.games || []).map((raw: any) => normalizeToGameCard(raw));

        if (selectedPlatform !== 'All') {
          const platLower = selectedPlatform.toLowerCase();
          normalized = normalized.filter((g: CatalogGameCardItem) =>
            g.platforms.some((p) => p.toLowerCase().includes(platLower))
          );
        }

        if (selectedDifficulty !== 'All') {
          normalized = normalized.filter(
            (g: CatalogGameCardItem) =>
              (g.difficulty || '').toLowerCase() === selectedDifficulty.toLowerCase()
          );
        }

        setGames(normalized);
        setHasMore(data.pagination?.hasMore ?? true);
        setPage(targetPage);
      }
    } catch (err) {
      console.error('[CatalogScreen] Error fetching games:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchGames(1);
  }, [selectedGenres, selectedPlatform, selectedDifficulty, officialOnly, sfwOnly, activeSearch]);

  const handleSearchSubmit = () => {
    setActiveSearch(searchQuery);
  };

  const handleResetSearch = () => {
    setSearchQuery('');
    setActiveSearch('');
    setSelectedGenres(['Action']);
    setSelectedPlatform('All');
    setSelectedDifficulty('All');
  };

  const toggleGenre = (genre: string) => {
    if (activeSearch) {
      setActiveSearch('');
      setSearchQuery('');
      setSelectedGenres([genre]);
      return;
    }

    setSelectedGenres((prev) =>
      prev.includes(genre)
        ? prev.length > 1
          ? prev.filter((g) => g !== genre)
          : prev
        : [...prev, genre]
    );
  };

  // Open modal and fetch full synopsis from RAWG
  const handleOpenDetails = async (game: CatalogGameCardItem) => {
    setSelectedGame(game);
    const externalId = game.external_api_id || game.id;
    if (!externalId) return;

    setFetchingDetails(true);
    try {
      const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
      const res = await fetch(`${baseUrl}/games/${encodeURIComponent(String(externalId))}`);
      if (res.ok) {
        const fullDetails = await res.json();
        setSelectedGame((prev) =>
          prev && String(prev.id) === String(game.id)
            ? {
                ...prev,
                description: fullDetails.description || fullDetails.description_raw || prev.description,
              }
            : prev
        );
      }
    } catch (err) {
      console.warn('[CatalogScreen] Failed to retrieve full details:', err);
    } finally {
      setFetchingDetails(false);
    }
  };

  const handleToggleLibrary = async (
    gameId: number | string,
    nextSavedState: boolean,
    gameObj?: CatalogGameCardItem
  ) => {
    if (!authToken) {
      if (onRequireAuth) onRequireAuth();
      return;
    }

    const key = String(gameId);
    const isCurrentlySaved = savedGameIds.has(key);
    const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';

    try {
      if (isCurrentlySaved) {
        const internalId = savedInternalIds.get(key) || gameObj?.game_id;
        if (!internalId) return;

        const res = await fetch(`${baseUrl}/library/${internalId}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${authToken}` },
        });

        if (!res.ok) throw new Error(`Library deletion failed (${res.status})`);

        setSavedGameIds((prev) => {
          const updated = new Set(prev);
          updated.delete(key);
          return updated;
        });
      } else {
        const payloadGame = {
          id: key,
          name: gameObj?.title || 'Unknown Title',
          description_raw: gameObj?.description || '',
          background_image: gameObj?.cover_image_url || null,
          cover_image_url: gameObj?.cover_image_url || null,
          difficulty: gameObj?.difficulty || 'Medium',
          genres: (gameObj?.genres || ['Action']).map((name) => ({ name })),
          platforms: (gameObj?.platforms || ['PC']).map((name) => ({ platform: { name } })),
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
        const saved = await res.json();
        const createdId = saved.game_id;
        if (createdId) {
          setSavedInternalIds((prev) => new Map(prev).set(key, createdId));
        }

        setSavedGameIds((prev) => {
          const updated = new Set(prev);
          updated.add(key);
          return updated;
        });
      }
    } catch (err) {
      console.error('[CatalogScreen] Error toggling library:', err);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.container}>
        {/* Top Header */}
        <View style={styles.topHeader}>
          <TouchableOpacity onPress={onNavigateBack} style={styles.backButton}>
            <Text style={styles.backButtonText}>‹ Back</Text>
          </TouchableOpacity>
          <Text style={styles.pageTitle}>Game Discovery Catalog</Text>
          <View style={{ width: 48 }} />
        </View>

        {/* Search & Actions Bar with Hamburger Toggle */}
        <View style={styles.searchBarRow}>
          <TouchableOpacity
            style={[styles.hamburgerBtn, isSidebarOpen && styles.hamburgerBtnActive]}
            onPress={() => setIsSidebarOpen(!isSidebarOpen)}
            accessibilityLabel="Toggle sidebar filters"
          >
            <Text style={styles.hamburgerIcon}>{isSidebarOpen ? '◀' : '☰'}</Text>
            <Text style={styles.hamburgerText}>{isSidebarOpen ? 'Hide' : 'Filters'}</Text>
          </TouchableOpacity>

          <View style={styles.searchInputWrap}>
            <Text style={styles.searchIcon}>🔍</Text>
            <TextInput
              style={styles.searchInput}
              placeholder="Search games (e.g. Witcher, Mario, Halo)..."
              placeholderTextColor={colors.textSubtle}
              value={searchQuery}
              onChangeText={setSearchQuery}
              onSubmitEditing={handleSearchSubmit}
            />
            {searchQuery.length > 0 && (
              <TouchableOpacity onPress={() => setSearchQuery('')}>
                <Text style={styles.clearSearchIcon}>✕</Text>
              </TouchableOpacity>
            )}
          </View>
          <TouchableOpacity style={styles.searchButton} onPress={handleSearchSubmit}>
            <Text style={styles.searchButtonText}>Search</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.resetButton} onPress={handleResetSearch}>
            <Text style={styles.resetButtonText}>Reset</Text>
          </TouchableOpacity>
        </View>

        {/* Active Search Banner */}
        {activeSearch ? (
          <View style={styles.searchBanner}>
            <Text style={styles.searchBannerText}>
              Showing search results for <Text style={styles.boldText}>"{activeSearch}"</Text>
            </Text>
          </View>
        ) : null}

        {/* Main Layout (Sidebar + Grid) */}
        <View style={styles.mainLayout}>
          {isSidebarOpen && (
            <ScrollView style={styles.sidebar} showsVerticalScrollIndicator={false}>
              <Text style={styles.sidebarHeading}>CONTENT CURATION</Text>
              <TouchableOpacity
                style={[styles.curationChip, officialOnly && styles.curationChipActive]}
                onPress={() => setOfficialOnly(!officialOnly)}
              >
                <Text style={[styles.curationChipText, officialOnly && styles.curationChipTextActive]}>
                  {officialOnly ? '✓ Official' : 'Official Retail'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.curationChip, sfwOnly && styles.curationChipActive]}
                onPress={() => setSfwOnly(!sfwOnly)}
              >
                <Text style={[styles.curationChipText, sfwOnly && styles.curationChipTextActive]}>
                  {sfwOnly ? '✓ SFW Only' : 'Safe for Work'}
                </Text>
              </TouchableOpacity>

              <Text style={[styles.sidebarHeading, { marginTop: 14 }]}>PLATFORMS</Text>
              <View style={styles.chipsWrap}>
                {PLATFORM_FILTERS.map((plat) => {
                  const isSelected = selectedPlatform === plat;
                  return (
                    <TouchableOpacity
                      key={plat}
                      style={[styles.smallChip, isSelected && styles.smallChipActive]}
                      onPress={() => setSelectedPlatform(plat)}
                    >
                      <Text style={[styles.smallChipText, isSelected && styles.smallChipTextActive]}>
                        {plat}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={[styles.sidebarHeading, { marginTop: 14 }]}>DIFFICULTY</Text>
              <View style={styles.chipsWrap}>
                {DIFFICULTY_FILTERS.map((diff) => {
                  const isSelected = selectedDifficulty === diff;
                  return (
                    <TouchableOpacity
                      key={diff}
                      style={[styles.smallChip, isSelected && styles.smallChipActive]}
                      onPress={() => setSelectedDifficulty(diff)}
                    >
                      <Text style={[styles.smallChipText, isSelected && styles.smallChipTextActive]}>
                        {diff}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={[styles.sidebarHeading, { marginTop: 14 }]}>GENRES</Text>
              <View style={styles.genreListWrap}>
                {GENRE_LIST.map((genre) => {
                  const isSelected = selectedGenres.includes(genre);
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
              </View>
            </ScrollView>
          )}

          {/* Catalog Grid Area */}
          <View style={styles.gridContainer}>
            {loading ? (
              <View style={styles.loadingContainer}>
                <ActivityIndicator size="large" color={colors.primaryLight} />
                <Text style={styles.loadingText}>Fetching more games...</Text>
              </View>
            ) : (
              <FlatList
                data={games}
                keyExtractor={(item) => String(item.id)}
                numColumns={isSidebarOpen ? 3 : 4}
                key={isSidebarOpen ? '3-col' : '4-col'}
                contentContainerStyle={styles.flatListContent}
                renderItem={({ item }) => {
                  const isSaved = savedGameIds.has(String(item.id));
                  return (
                    <View style={isSidebarOpen ? styles.cardWrapper3Col : styles.cardWrapper4Col}>
                      <GameCard
                        game={item}
                        initialIsSaved={isSaved}
                        onPressDetails={handleOpenDetails}
                        onToggleLibrary={handleToggleLibrary}
                      />
                    </View>
                  );
                }}
                ListEmptyComponent={
                  <View style={styles.emptyContainer}>
                    <Text style={styles.emptyEmoji}>🎮</Text>
                    <Text style={styles.emptyTitle}>No matching games found</Text>
                    <Text style={styles.emptySubtitle}>
                      Try adjusting your filters, searching for another keyword, or resetting your choices.
                    </Text>
                  </View>
                }
                ListFooterComponent={
                  games.length > 0 ? (
                    <View style={styles.paginationRow}>
                      <TouchableOpacity
                        style={[styles.pageButton, page === 1 && styles.pageButtonDisabled]}
                        disabled={page === 1}
                        onPress={() => fetchGames(page - 1)}
                      >
                        <Text style={styles.pageButtonText}>‹ Previous</Text>
                      </TouchableOpacity>
                      <Text style={styles.pageIndicatorText}>Page {page}</Text>
                      <TouchableOpacity
                        style={[styles.pageButton, !hasMore && styles.pageButtonDisabled]}
                        disabled={!hasMore}
                        onPress={() => fetchGames(page + 1)}
                      >
                        <Text style={styles.pageButtonText}>Next ›</Text>
                      </TouchableOpacity>
                    </View>
                  ) : null
                }
              />
            )}
          </View>
        </View>

        {/* Game Details Modal with Fallback Synopsis */}
        {selectedGame && (
          <Modal
            visible
            transparent
            animationType="fade"
            onRequestClose={() => setSelectedGame(null)}
          >
            <View style={styles.modalOverlay}>
              <View style={styles.modalCard}>
                <View style={styles.modalHeaderRow}>
                  <Text style={styles.modalTitle} numberOfLines={1}>
                    {selectedGame.title}
                  </Text>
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

                <ScrollView style={styles.modalBody} showsVerticalScrollIndicator={false}>
                  {selectedGame.cover_image_url ? (
                    <Image
                      source={{ uri: selectedGame.cover_image_url }}
                      style={styles.modalBanner}
                      resizeMode="cover"
                    />
                  ) : null}

                  <View style={styles.modalMetaRow}>
                    <Text style={styles.modalMetaTag}>
                      {selectedGame.genres.join(', ') || 'General'}
                    </Text>
                    {selectedGame.difficulty && (() => {
                      const diffBadge = getDifficultyBadge(selectedGame.difficulty);
                      return (
                        <View style={[styles.modalDiffBadge, diffBadge.style]}>
                          <Text style={[styles.modalDiffText, diffBadge.textStyle]}>
                            {diffBadge.icon} {diffBadge.label}
                          </Text>
                        </View>
                      );
                    })()}
                  </View>

                  <Text style={styles.modalSectionLabel}>Supported Platforms</Text>
                  <Text style={styles.modalBodyText}>
                    {selectedGame.platforms.join(', ') || 'PC'}
                  </Text>

                  {/* Guaranteed Synopsis Section with Activity Indicator & Fallback */}
                  <Text style={styles.modalSectionLabel}>Overview</Text>
                  {fetchingDetails ? (
                    <View style={styles.detailsLoadingRow}>
                      <ActivityIndicator size="small" color={colors.linkText} />
                      <Text style={styles.detailsLoadingText}>Loading synopsis...</Text>
                    </View>
                  ) : (
                    <Text style={styles.modalBodyText}>
                      {selectedGame.description || 'Could not find game synopsis'}
                    </Text>
                  )}

                  <View style={styles.modalActionsRow}>
                    <TouchableOpacity
                      style={[
                        styles.modalSaveBtn,
                        savedGameIds.has(String(selectedGame.id))
                          ? styles.modalSavedBtn
                          : styles.modalSaveBtnActive,
                      ]}
                      onPress={() =>
                        handleToggleLibrary(
                          selectedGame.id,
                          !savedGameIds.has(String(selectedGame.id)),
                          selectedGame
                        )
                      }
                    >
                      <Text style={styles.modalSaveBtnText}>
                        {savedGameIds.has(String(selectedGame.id))
                          ? '✓ In Library'
                          : '+ Add to Library'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </ScrollView>
              </View>
            </View>
          </Modal>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background },
  container: { flex: 1, backgroundColor: colors.background },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.surface,
  },
  backButton: { padding: 4 },
  backButtonText: { color: colors.linkText, fontSize: 14, fontWeight: '600' },
  pageTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: '700' },

  searchBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.surface,
  },
  hamburgerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surface,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  hamburgerBtnActive: {
    backgroundColor: colors.primarySubtle,
    borderColor: colors.primaryLight,
  },
  hamburgerIcon: { color: colors.textPrimary, fontSize: 12 },
  hamburgerText: { color: colors.textPrimary, fontSize: 12, fontWeight: '700' },

  searchInputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
  },
  searchIcon: { fontSize: 14, marginRight: 8 },
  searchInput: {
    flex: 1,
    color: colors.textPrimary,
    paddingVertical: 8,
    fontSize: 13,
  },
  clearSearchIcon: { color: colors.textSubtle, fontSize: 14, padding: 4 },
  searchButton: {
    backgroundColor: colors.primary,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 8,
  },
  searchButtonText: { color: colors.white, fontSize: 13, fontWeight: '700' },
  resetButton: {
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  resetButtonText: { color: colors.textBody, fontSize: 13, fontWeight: '600' },

  searchBanner: {
    backgroundColor: colors.surfaceModal,
    paddingVertical: 8,
    paddingHorizontal: 20,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  searchBannerText: { color: colors.textBody, fontSize: 13 },
  boldText: { fontWeight: '700', color: colors.textPrimary },

  mainLayout: { flex: 1, flexDirection: 'row' },
  sidebar: {
    flex: 0,
    width: '20%',
    minWidth: 175,
    maxWidth: 240,
    borderRightWidth: 1,
    borderRightColor: colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 14,
  },
  sidebarHeading: {
    fontSize: 9,
    fontWeight: '800',
    color: colors.textSubtle,
    letterSpacing: 0.8,
    marginBottom: 6,
  },
  curationChip: {
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 6,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 5,
  },
  curationChipActive: {
    backgroundColor: colors.primarySubtle,
    borderColor: colors.primaryLight,
  },
  curationChipText: { color: colors.textMuted, fontSize: 11, fontWeight: '600' },
  curationChipTextActive: { color: colors.badgeText },

  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  smallChip: {
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 12,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  smallChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primaryLight,
  },
  smallChipText: { color: colors.textMuted, fontSize: 10, fontWeight: '600' },
  smallChipTextActive: { color: colors.white },

  genreListWrap: { gap: 3 },
  genreItem: {
    paddingVertical: 5,
    paddingHorizontal: 8,
    borderRadius: 6,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  genreItemActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primaryLight,
  },
  genreText: { color: colors.textMuted, fontSize: 11, fontWeight: '600' },
  genreTextActive: { color: colors.white },

  gridContainer: { flex: 1, backgroundColor: colors.background },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadingText: { color: colors.textMuted, marginTop: 12, fontSize: 13, fontWeight: '500' },
  flatListContent: { padding: 12 },
  cardWrapper3Col: { flex: 1 / 3, padding: 6 },
  cardWrapper4Col: { flex: 1 / 4, padding: 6 },

  emptyContainer: { alignItems: 'center', justifyContent: 'center', paddingVertical: 80 },
  emptyEmoji: { fontSize: 44, marginBottom: 12 },
  emptyTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: '700', marginBottom: 6 },
  emptySubtitle: { color: colors.textMuted, fontSize: 13, textAlign: 'center', maxWidth: 360 },

  paginationRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 20,
    gap: 16,
  },
  pageButton: {
    backgroundColor: colors.surface,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pageButtonDisabled: { opacity: 0.4 },
  pageButtonText: { color: colors.textPrimary, fontSize: 12, fontWeight: '700' },
  pageIndicatorText: { color: colors.textMuted, fontSize: 13, fontWeight: '600' },

  modalOverlay: {
    flex: 1,
    backgroundColor: colors.overlayModal,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 480,
    maxHeight: '85%',
    backgroundColor: colors.surfaceModal,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 20,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  modalTitle: { color: colors.white, fontSize: 18, fontWeight: 'bold', flex: 1 },
  modalCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.surface,
  },
  modalCloseBtnHover: { backgroundColor: colors.danger, transform: [{ scale: 1.15 }] },
  modalCloseText: { color: colors.textPrimary, fontSize: 14, fontWeight: 'bold' },
  modalBody: { maxHeight: 460 },
  modalBanner: { width: '100%', height: 180, borderRadius: 8, marginBottom: 14 },
  modalMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  modalMetaTag: {
    fontSize: 12,
    color: colors.badgeText,
    backgroundColor: colors.primarySubtle,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    fontWeight: '700',
  },
  modalDiffBadge: {
    backgroundColor: colors.surfaceModal,
    borderWidth: 1,
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 6,
    flexDirection: 'row',
    alignItems: 'center',
  },
  modalDiffText: { fontSize: 12, fontWeight: '700' },
  modalSectionLabel: {
    color: colors.linkText,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
    marginTop: 10,
    marginBottom: 4,
  },
  modalBodyText: { color: colors.textBody, fontSize: 13, lineHeight: 18 },
  detailsLoadingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 },
  detailsLoadingText: { color: colors.textMuted, fontSize: 12, fontStyle: 'italic' },
  modalActionsRow: { marginTop: 20 },
  modalSaveBtn: { paddingVertical: 10, borderRadius: 8, alignItems: 'center' },
  modalSaveBtnActive: { backgroundColor: colors.primary },
  modalSavedBtn: {
    backgroundColor: colors.successBackground,
    borderWidth: 1,
    borderColor: colors.success,
  },
  modalSaveBtnText: { color: colors.white, fontWeight: '700', fontSize: 13 },
});
