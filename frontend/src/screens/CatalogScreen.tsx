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
  ScrollView,
  Image,
  Modal,
} from 'react-native';
import { colors } from '../themes/colors';
import GameCard from '../components/GameCard';
import { normalizeToGameCard } from '../utils/gameAdapter';
import { CatalogGameCardItem } from '../types/schema';


interface CatalogScreenProps {
  authToken?: string | null;
  onNavigateBack: () => void;
  onNavigateToLibrary?: () => void;
  onRequireAuth?: () => void;
  onToggleLibrary?: (
    gameId: number | string,
    nextSavedState: boolean,
    gameObj?: CatalogGameCardItem
  ) => Promise<boolean | void> | boolean | void;
}


const CATALOG_GENRES = [
  { label: 'Action', slug: 'action' },
  { label: 'RPG', slug: 'role-playing-games-rpg' },
  { label: 'Strategy', slug: 'strategy' },
  { label: 'Shooter', slug: 'shooter' },
  { label: 'Adventure', slug: 'adventure' },
  { label: 'Puzzle', slug: 'puzzle' },
  { label: 'Racing', slug: 'racing' },
  { label: 'Sports', slug: 'sports' },
  { label: 'Platformer', slug: 'platformer' },
  { label: 'Fighting', slug: 'fighting' },
  { label: 'Indie', slug: 'indie' },
];

export default function CatalogScreen({
  authToken,
  onNavigateBack,
  onRequireAuth,
  onToggleLibrary,
}: CatalogScreenProps) {
  const [games, setGames] = useState<CatalogGameCardItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [page, setPage] = useState<number>(1);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [totalCount, setTotalCount] = useState<number>(0);

  // Filter States
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeSearch, setActiveSearch] = useState<string>('');
  const [selectedGenre, setSelectedGenre] = useState<string>('action');
  const [officialOnly, setOfficialOnly] = useState<boolean>(true);
  const [excludeAdult, setExcludeAdult] = useState<boolean>(true);

  // Modal State
  const [inspectedGame, setInspectedGame] = useState<CatalogGameCardItem | null>(null);
  const [loadingDetails, setLoadingDetails] = useState<boolean>(false);

  const fetchCatalog = async (targetPage: number = 1) => {
    setLoading(true);
    const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';

    try {
      let url = '';
      if (activeSearch.trim()) {
        url = `${baseUrl}/games/search?query=${encodeURIComponent(
          activeSearch.trim()
        )}&page=${targetPage}&page_size=20&exclude_adult=${excludeAdult}&official_only=${officialOnly}`;
      } else {
        url = `${baseUrl}/games?genres=${encodeURIComponent(
          selectedGenre
        )}&page=${targetPage}&page_size=20&exclude_adult=${excludeAdult}&official_only=${officialOnly}`;
      }

      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();

      const normalized = (data.games || []).map((g: any) => normalizeToGameCard(g));
      setGames(normalized);
      setPage(data.pagination?.page || targetPage);
      setHasMore(Boolean(data.pagination?.hasMore));
      setTotalCount(data.pagination?.total || 0);
    } catch (err) {
      console.warn('Failed to fetch catalog games:', err);
      setGames([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCatalog(1);
  }, [activeSearch, selectedGenre, officialOnly, excludeAdult]);

  const handleSearchSubmit = () => {
    setActiveSearch(searchQuery.trim());
    setPage(1);
  };

  const handleResetCatalog = () => {
    setSearchQuery('');
    setActiveSearch('');
    setSelectedGenre('action');
    setPage(1);
  };

  const handlePageChange = (newPage: number) => {
    if (newPage < 1) return;
    setPage(newPage);
    fetchCatalog(newPage);
  };

  // Open modal immediately and fetch the game's full synopsis from RAWG
  const handleOpenDetails = async (game: CatalogGameCardItem) => {
    setInspectedGame(game);

    if (game.description) return;

    const externalId = game.external_api_id || String(game.id);
    if (!externalId) return;

    setLoadingDetails(true);
    try {
      const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
      const res = await fetch(`${baseUrl}/games/${encodeURIComponent(externalId)}`);
      if (res.ok) {
        const details = await res.json();
        if (details?.description) {
          setInspectedGame((prev) =>
            prev && (prev.external_api_id === externalId || String(prev.id) === externalId)
              ? { ...prev, description: details.description }
              : prev
          );
        }
      }
    } catch (err) {
      console.warn('Failed to fetch detailed game synopsis:', err);
    } finally {
      setLoadingDetails(false);
    }
  };

  return (
    <SafeAreaView style={styles.root}>
      {/* Top Header Bar */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <TouchableOpacity onPress={onNavigateBack} style={styles.backBtn}>
            <Text style={styles.backBtnText}>‹ Back</Text>
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Game Discovery Catalog</Text>
        </View>

        {activeSearch || selectedGenre !== 'action' ? (
          <TouchableOpacity style={styles.resetHeaderBtn} onPress={handleResetCatalog}>
            <Text style={styles.resetHeaderBtnText}>🔄 Reset All</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <View style={styles.mainLayout}>
        {/* Left Sidebar: Curation & Genre Filters */}
        <View style={styles.sidebar}>
          <Text style={styles.filterSectionTitle}>Content Curation</Text>
          <View style={styles.curationButtonGroup}>
            <TouchableOpacity
              style={[styles.curationBtn, officialOnly && styles.curationBtnActive]}
              onPress={() => setOfficialOnly(!officialOnly)}
            >
              <Text
                style={[
                  styles.curationBtnText,
                  officialOnly && styles.curationBtnTextActive,
                ]}
              >
                {officialOnly ? '🏆 Official Only' : '👾 Fan Games Visible'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.curationBtn, excludeAdult && styles.curationBtnActive]}
              onPress={() => setExcludeAdult(!excludeAdult)}
            >
              <Text
                style={[
                  styles.curationBtnText,
                  excludeAdult && styles.curationBtnTextActive,
                ]}
              >
                {excludeAdult ? '🛡️ SFW Only' : '⚠️ Adult Visible'}
              </Text>
            </TouchableOpacity>
          </View>

          <Text style={[styles.filterSectionTitle, { marginTop: 18 }]}>Genres</Text>
          <ScrollView style={styles.genreListScroll} showsVerticalScrollIndicator={false}>
            {CATALOG_GENRES.map((g) => {
              const isSelected = selectedGenre === g.slug && !activeSearch;
              return (
                <TouchableOpacity
                  key={g.slug}
                  style={[styles.genreTab, isSelected && styles.genreTabActive]}
                  onPress={() => {
                    setActiveSearch('');
                    setSearchQuery('');
                    setSelectedGenre(g.slug);
                    setPage(1);
                  }}
                >
                  <Text
                    style={[styles.genreTabText, isSelected && styles.genreTabTextActive]}
                  >
                    {isSelected ? `✓ ${g.label}` : g.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>

        {/* Right Main Grid Container */}
        <View style={styles.contentArea}>
          {/* Search Bar Row with Clear & Reset Buttons */}
          <View style={styles.searchRow}>
            <View style={styles.searchInputContainer}>
              <Text style={styles.searchIcon}>🔍</Text>
              <TextInput
                style={styles.searchInput}
                placeholder="Search games (e.g. Witcher, Mario, Halo)..."
                placeholderTextColor={colors.textSubtle}
                value={searchQuery}
                onChangeText={setSearchQuery}
                onSubmitEditing={handleSearchSubmit}
                returnKeyType="search"
              />
              {searchQuery.length > 0 ? (
                <TouchableOpacity
                  style={styles.clearInputBtn}
                  onPress={() => {
                    setSearchQuery('');
                    if (activeSearch) {
                      setActiveSearch('');
                      setPage(1);
                    }
                  }}
                  accessibilityLabel="Clear search input"
                >
                  <Text style={styles.clearInputText}>✕</Text>
                </TouchableOpacity>
              ) : null}
            </View>

            <TouchableOpacity style={styles.searchSubmitBtn} onPress={handleSearchSubmit}>
              <Text style={styles.searchSubmitBtnText}>Search</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.resetBtn} onPress={handleResetCatalog}>
              <Text style={styles.resetBtnText}>🔄 Reset</Text>
            </TouchableOpacity>
          </View>

          {/* Active Search Banner */}
          {activeSearch ? (
            <View style={styles.activeQueryBanner}>
              <Text style={styles.activeQueryText}>
                Showing search results for <Text style={{ fontWeight: 'bold' }}>"{activeSearch}"</Text> ({totalCount} found)
              </Text>
              <TouchableOpacity onPress={handleResetCatalog}>
                <Text style={styles.clearSearchLink}>✕ Clear Search</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {/* Catalog Cards Grid */}
          {loading ? (
            <View style={styles.loadingBox}>
              <ActivityIndicator size="large" color={colors.primary} />
              <Text style={styles.loadingText}>Curating titles from RAWG...</Text>
            </View>
          ) : (
            <FlatList
              data={games}
              keyExtractor={(item) => String(item.external_api_id || item.id)}
              numColumns={3}
              columnWrapperStyle={styles.gridRow}
              contentContainerStyle={styles.gridContent}
              renderItem={({ item }) => (
                <View style={styles.gridCardWrapper}>
                  <GameCard
                    game={item}
                    onPressDetails={handleOpenDetails}
                    onToggleLibrary={onToggleLibrary}
                  />
                </View>
              )}
              ListEmptyComponent={
                <View style={styles.emptyContainer}>
                  <Text style={styles.emptyTitle}>No games found</Text>
                  <Text style={styles.emptySubText}>
                    {activeSearch
                      ? `We couldn't find any verified official releases matching "${activeSearch}".`
                      : 'No games match the current combination of filters.'}
                  </Text>
                  <TouchableOpacity style={styles.emptyResetBtn} onPress={handleResetCatalog}>
                    <Text style={styles.emptyResetBtnText}>Reset Search & Browse Catalog</Text>
                  </TouchableOpacity>
                </View>
              }
            />
          )}

          {/* Pagination Footer */}
          {!loading && games.length > 0 ? (
            <View style={styles.paginationBar}>
              <TouchableOpacity
                style={[styles.pageBtn, page <= 1 && styles.pageBtnDisabled]}
                disabled={page <= 1}
                onPress={() => handlePageChange(page - 1)}
              >
                <Text style={styles.pageBtnText}>‹ Previous</Text>
              </TouchableOpacity>

              <Text style={styles.pageIndicator}>Page {page}</Text>

              <TouchableOpacity
                style={[styles.pageBtn, !hasMore && styles.pageBtnDisabled]}
                disabled={!hasMore}
                onPress={() => handlePageChange(page + 1)}
              >
                <Text style={styles.pageBtnText}>Next ›</Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </View>
      </View>

      {/* Inspect Game Details Modal with Overview / Synopsis Section */}
      {inspectedGame && (
        <Modal visible transparent animationType="fade" onRequestClose={() => setInspectedGame(null)}>
          <View style={styles.modalOverlay}>
            <View style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle} numberOfLines={1}>
                  {inspectedGame.title}
                </Text>
                <TouchableOpacity onPress={() => setInspectedGame(null)}>
                  <Text style={styles.modalCloseText}>✕</Text>
                </TouchableOpacity>
              </View>

              <ScrollView style={{ maxHeight: 420 }} showsVerticalScrollIndicator={false}>
                {inspectedGame.cover_image_url && (
                  <Image
                    source={{ uri: inspectedGame.cover_image_url }}
                    style={styles.modalBanner}
                    resizeMode="cover"
                  />
                )}

                <Text style={styles.modalSectionLabel}>Platforms</Text>
                <Text style={styles.modalMetaText}>
                  {inspectedGame.platforms.join(', ') || 'Multiplatform'}
                </Text>

                <Text style={styles.modalSectionLabel}>Genres</Text>
                <Text style={styles.modalMetaText}>
                  {inspectedGame.genres.join(', ') || 'Action'}
                </Text>

                {inspectedGame.playtime ? (
                  <>
                    <Text style={styles.modalSectionLabel}>Average Completion</Text>
                    <Text style={styles.modalMetaText}>~{inspectedGame.playtime} hours</Text>
                  </>
                ) : null}

                {/* Restored Overview / Synopsis Section */}
                <Text style={styles.modalSectionLabel}>Overview / Synopsis</Text>
                {loadingDetails && !inspectedGame.description ? (
                  <View style={styles.synopsisLoadingRow}>
                    <ActivityIndicator size="small" color={colors.primary} />
                    <Text style={styles.synopsisLoadingText}>Fetching synopsis...</Text>
                  </View>
                ) : (
                  <Text style={styles.modalMetaText}>
                    {inspectedGame.description || 'No synopsis available for this title.'}
                  </Text>
                )}

                {inspectedGame.match_reason ? (
                  <>
                    <Text style={styles.modalSectionLabel}>Match Context</Text>
                    <Text style={styles.modalMetaText}>{inspectedGame.match_reason}</Text>
                  </>
                ) : null}
              </ScrollView>
            </View>
          </View>
        </Modal>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 14,
    backgroundColor: colors.sidebarBackground,
    borderBottomWidth: 1,
    borderBottomColor: colors.surface,
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  backBtn: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  backBtnText: { color: colors.linkText, fontSize: 13, fontWeight: '700' },
  headerTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: 'bold' },
  resetHeaderBtn: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: colors.surfaceModal,
    borderWidth: 1,
    borderColor: colors.borderLight,
  },
  resetHeaderBtnText: { color: colors.accentSky, fontSize: 12, fontWeight: '700' },

  mainLayout: { flex: 1, flexDirection: 'row' },

  // Left Sidebar
  sidebar: {
    width: 210,
    backgroundColor: colors.sidebarBackground,
    borderRightWidth: 1,
    borderRightColor: colors.surface,
    padding: 16,
  },
  filterSectionTitle: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  curationButtonGroup: { gap: 6 },
  curationBtn: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
  },
  curationBtnActive: { backgroundColor: colors.primarySubtle, borderColor: colors.primaryLight },
  curationBtnText: { color: colors.textMuted, fontSize: 11, fontWeight: '600' },
  curationBtnTextActive: { color: colors.badgeText, fontWeight: '700' },

  genreListScroll: { flex: 1, marginTop: 4 },
  genreTab: {
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    marginBottom: 4,
    backgroundColor: 'transparent',
  },
  genreTabActive: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.linkText },
  genreTabText: { color: colors.textMuted, fontSize: 12, fontWeight: '600' },
  genreTabTextActive: { color: colors.white, fontWeight: '700' },

  // Right Content Area
  contentArea: { flex: 1, padding: 16 },
  searchRow: { flexDirection: 'row', gap: 8, marginBottom: 12, alignItems: 'center' },
  searchInputContainer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
  },
  searchIcon: { fontSize: 14, marginRight: 6 },
  searchInput: {
    flex: 1,
    paddingVertical: 10,
    color: colors.textPrimary,
    fontSize: 13,
  },
  clearInputBtn: { padding: 4 },
  clearInputText: { color: colors.textSubtle, fontSize: 14, fontWeight: 'bold' },
  searchSubmitBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: 16,
    paddingVertical: 11,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  searchSubmitBtnText: { color: colors.white, fontSize: 13, fontWeight: '700' },
  resetBtn: {
    backgroundColor: colors.surfaceModal,
    borderWidth: 1,
    borderColor: colors.borderLight,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  resetBtnText: { color: colors.accentSky, fontSize: 13, fontWeight: '700' },

  activeQueryBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.surfaceModal,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    borderLeftWidth: 3,
    borderLeftColor: colors.accentSky,
    marginBottom: 12,
  },
  activeQueryText: { color: colors.textBody, fontSize: 12 },
  clearSearchLink: { color: colors.linkText, fontSize: 12, fontWeight: 'bold' },

  loadingBox: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 10 },
  loadingText: { color: colors.textMuted, fontSize: 13 },

  gridContent: { paddingBottom: 20 },
  gridRow: { gap: 12 },
  gridCardWrapper: { flex: 1 / 3 },

  emptyContainer: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 60, gap: 10 },
  emptyTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: 'bold' },
  emptySubText: { color: colors.textMuted, fontSize: 13, textAlign: 'center', maxWidth: 380, lineHeight: 18 },
  emptyResetBtn: {
    marginTop: 8,
    backgroundColor: colors.primary,
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 8,
  },
  emptyResetBtnText: { color: colors.white, fontSize: 13, fontWeight: '700' },

  paginationBar: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 12,
    gap: 16,
    borderTopWidth: 1,
    borderTopColor: colors.surface,
  },
  pageBtn: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 8,
  },
  pageBtnDisabled: { opacity: 0.4 },
  pageBtnText: { color: colors.textPrimary, fontSize: 12, fontWeight: '700' },
  pageIndicator: { color: colors.textMuted, fontSize: 12, fontWeight: '600' },

  modalOverlay: {
    flex: 1,
    backgroundColor: colors.overlayModal,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 440,
    backgroundColor: colors.surfaceModal,
    borderRadius: 14,
    padding: 20,
    borderWidth: 1,
    borderColor: colors.border,
  },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  modalTitle: { color: colors.textPrimary, fontSize: 17, fontWeight: 'bold', flex: 1, marginRight: 8 },
  modalCloseText: { color: colors.textMuted, fontSize: 16, fontWeight: 'bold' },
  modalBanner: { width: '100%', height: 160, borderRadius: 8, marginBottom: 12 },
  modalSectionLabel: { color: colors.linkText, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', marginTop: 8, marginBottom: 3 },
  modalMetaText: { color: colors.textBody, fontSize: 13, lineHeight: 18 },
  synopsisLoadingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginVertical: 4 },
  synopsisLoadingText: { color: colors.textMuted, fontSize: 12 },
});
