import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  FlatList,
  TextInput,
  ActivityIndicator,
  SafeAreaView,
  StyleSheet,
  ScrollView,
  Image,
  Pressable,
} from 'react-native';
import GameCard from '../components/GameCard';
import { CatalogGameCardItem, LibraryStatus } from '../types/schema';
import { normalizeToGameCard } from '../utils/gameAdapter';
import { colors } from '../themes/colors';

interface CatalogScreenProps {
  authToken: string | null;
  onNavigateBack: () => void;
  onRequireAuth?: () => void;
  onNavigateToChat?: () => void;
  onNavigateToLibrary?: () => void;
}

const GENRES = [
  { label: 'All Genres', slug: '' },
  { label: 'Action', slug: 'action' },
  { label: 'RPG', slug: 'role-playing-games-rpg' },
  { label: 'Adventure', slug: 'adventure' },
  { label: 'Shooter', slug: 'shooter' },
  { label: 'Strategy', slug: 'strategy' },
  { label: 'Puzzle', slug: 'puzzle' },
  { label: 'Indie', slug: 'indie' },
  { label: 'Platformer', slug: 'platformer' },
  { label: 'Racing', slug: 'racing' },
  { label: 'Sports', slug: 'sports' },
];

const PLAYTIME_FILTERS = [
  { label: 'Any Playtime', value: '' },
  { label: '⏱ < 10 hrs', value: '1,10' },
  { label: '⏱ 10 - 30 hrs', value: '10,30' },
  { label: '⏱ 30+ hrs', value: '30,100' },
];

const STATUS_OPTIONS: { label: string; value: LibraryStatus }[] = [
  { label: 'Backlog', value: 'backlog' },
  { label: 'Playing', value: 'playing' },
  { label: 'Completed', value: 'completed' },
  { label: 'Dropped', value: 'dropped' },
];

function sanitizeNumericId(val: string | number): string {
  const str = String(val).replace(/^[^\d]+/, '').trim();
  const match = str.match(/\d+/);
  return match ? match[0] : '101';
}

function formatPlatformsPayload(platforms: string[] = []) {
  if (!Array.isArray(platforms) || platforms.length === 0) {
    return [{ platform: { name: 'PC' } }];
  }
  return platforms.map((name) => ({ platform: { name: String(name).trim() || 'PC' } }));
}

function formatGenresPayload(genres: string[] = []) {
  if (!Array.isArray(genres) || genres.length === 0) {
    return [{ name: 'Action' }];
  }
  return genres.map((name) => ({ name: String(name).trim() || 'Action' }));
}

export default function CatalogScreen({
  authToken,
  onNavigateBack,
  onRequireAuth,
  onNavigateToChat,
  onNavigateToLibrary,
}: CatalogScreenProps) {
  const [games, setGames] = useState<CatalogGameCardItem[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedGenres, setSelectedGenres] = useState<string[]>([]);
  const [selectedPlaytime, setSelectedPlaytime] = useState<string>('');
  const [sfwOnly, setSfwOnly] = useState<boolean>(true);
  const [officialOnly, setOfficialOnly] = useState<boolean>(true);

  const [savedInternalIds, setSavedInternalIds] = useState<Map<string, number>>(new Map());
  const [savedExternalIds, setSavedExternalIds] = useState<Set<string>>(new Set());

  const [page, setPage] = useState<number>(1);
  const [hasMore, setHasMore] = useState<boolean>(true);
  const [hasPrev, setHasPrev] = useState<boolean>(false);
  const [totalCount, setTotalCount] = useState<number>(0);

  const [selectedGame, setSelectedGame] = useState<any | null>(null);
  const [modalLoading, setModalLoading] = useState<boolean>(false);
  const [savedStatus, setSavedStatus] = useState<LibraryStatus | null>(null);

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
        const internalMap = new Map<string, number>();
        (data.library || []).forEach((item: any) => {
          const extId = String(item.external_api_id || item.game?.external_api_id || '');
          const intId = Number(item.game_id || item.game?.game_id || item.library_id);
          if (extId) ids.add(extId);
          if (extId && intId) internalMap.set(extId, intId);
        });
        setSavedExternalIds(ids);
        setSavedInternalIds(internalMap);
      }
    } catch (err) {
      console.warn('Failed to fetch library IDs:', err);
    }
  };

  const fetchGames = async (targetPage = page) => {
    setIsLoading(true);
    const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';

    try {
      const params = new URLSearchParams({
        page: targetPage.toString(),
        page_size: '20',
      });

      if (searchQuery.trim().length > 0) {
        params.set('query', searchQuery.trim());
      }
      if (selectedGenres.length > 0) {
        params.set('genres', selectedGenres.join(','));
      }
      if (selectedPlaytime) {
        params.set('playtime', selectedPlaytime);
      }
      if (sfwOnly) {
        params.set('exclude_adult', 'true');
      }
      if (officialOnly) {
        params.set('official_only', 'true');
      }

      const res = await fetch(`${baseUrl}/games/search?${params.toString()}`);
      if (!res.ok) throw new Error(`Catalog query failed (${res.status})`);

      const data = await res.json();
      const rawGames = data.games || data.results || [];
      const normalized = rawGames.map((raw: any) => {
        const card = normalizeToGameCard(raw);
        const extId = String(card.external_api_id || card.id);
        const isSaved = savedExternalIds.has(extId);
        return {
          ...card,
          in_library: isSaved,
          game_id: savedInternalIds.get(extId) || card.game_id,
        };
      });

      setGames(normalized);

      if (data.pagination) {
        setHasMore(data.pagination.hasMore);
        setHasPrev(data.pagination.hasPrev);
        setTotalCount(data.pagination.total);
      } else {
        setHasMore(rawGames.length === 20);
        setHasPrev(targetPage > 1);
      }
    } catch (err) {
      console.error('Failed to fetch catalog:', err);
      setGames([]);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchUserLibraryIds();
  }, [authToken]);

  useEffect(() => {
    fetchGames(page);
  }, [page, selectedGenres, selectedPlaytime, sfwOnly, officialOnly]);

  const handleSearchSubmit = () => {
    setPage(1);
    fetchGames(1);
  };

  const toggleGenre = (slug: string) => {
    if (!slug) {
      setSelectedGenres([]);
      setPage(1);
      return;
    }
    setPage(1);
    setSelectedGenres((prev) =>
      prev.includes(slug) ? prev.filter((s) => s !== slug) : [...prev, slug]
    );
  };

  const handleOpenDetails = async (cardItem: CatalogGameCardItem) => {
    const extId = String(cardItem.external_api_id || cardItem.id);
    setSelectedGame({
      ...cardItem,
      description: 'Loading detailed game information...',
    });
    setSavedStatus(savedExternalIds.has(extId) ? 'backlog' : null);
    setModalLoading(true);

    try {
      const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
      const res = await fetch(`${baseUrl}/games/${extId}`);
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
      // Retain card summary
    } finally {
      setModalLoading(false);
    }
  };

  const handleToggleLibrary = async (
    gameId: number | string,
    nextSavedState: boolean,
    cardItem?: CatalogGameCardItem
  ): Promise<boolean> => {
    if (!authToken) {
      if (onRequireAuth) onRequireAuth();
      return false;
    }

    const item = cardItem || games.find((g) => String(g.external_api_id || g.id) === String(gameId));
    const extId = String(item?.external_api_id || gameId);
    const numericId = sanitizeNumericId(extId);
    const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';

    try {
      if (!nextSavedState) {
        const internalId = item?.game_id || savedInternalIds.get(extId);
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
          setSavedInternalIds((prev) => {
            const next = new Map(prev);
            next.delete(extId);
            return next;
          });
          setGames((prev) =>
            prev.map((g) => (String(g.external_api_id || g.id) === extId ? { ...g, in_library: false } : g))
          );
          if (selectedGame && String(selectedGame.external_api_id || selectedGame.id) === extId) {
            setSavedStatus(null);
          }
          return true;
        }
        return false;
      } else {
        const payload = {
          status: 'backlog',
          game: {
            id: numericId,
            name: item?.title || 'Game Title',
            description_raw: item?.match_reason || null,
            background_image: item?.cover_image_url || null,
            cover_image_url: item?.cover_image_url || null,
            released: item?.release_date || null,
            playtime: item?.playtime ? Number(item.playtime) : null,
            genres: formatGenresPayload(item?.genres),
            platforms: formatPlatformsPayload(item?.platforms),
          },
        };

        const res = await fetch(`${baseUrl}/library`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify(payload),
        });

        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          console.error('[Library Save Error Payload]:', errData);
          return false;
        }

        const savedData = await res.json();
        const internalGameId = savedData.game_id;

        setSavedExternalIds((prev) => new Set(prev).add(extId));
        setSavedInternalIds((prev) => new Map(prev).set(extId, internalGameId));
        setGames((prev) =>
          prev.map((g) =>
            String(g.external_api_id || g.id) === extId
              ? { ...g, in_library: true, game_id: internalGameId, library_status: 'backlog' }
              : g
          )
        );
        if (selectedGame && String(selectedGame.external_api_id || selectedGame.id) === extId) {
          setSavedStatus('backlog');
        }
        return true;
      }
    } catch (err) {
      console.error('Failed to update library state from Catalog:', err);
      return false;
    }
  };

  const handleModalSaveStatus = async (status: LibraryStatus) => {
    if (!authToken) {
      setSelectedGame(null);
      if (onRequireAuth) onRequireAuth();
      return;
    }
    if (!selectedGame) return;

    const extId = String(selectedGame.external_api_id || selectedGame.id);
    const numericId = sanitizeNumericId(extId);
    const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';

    try {
      const payload = {
        status,
        game: {
          id: numericId,
          name: selectedGame.title,
          description_raw: selectedGame.description || null,
          background_image: selectedGame.cover_image_url || null,
          cover_image_url: selectedGame.cover_image_url || null,
          released: selectedGame.release_date || null,
          playtime: selectedGame.playtime ? Number(selectedGame.playtime) : null,
          genres: formatGenresPayload(selectedGame.genres),
          platforms: formatPlatformsPayload(selectedGame.platforms),
        },
      };

      const res = await fetch(`${baseUrl}/library`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        const data = await res.json();
        setSavedStatus(status);
        setSavedExternalIds((prev) => new Set(prev).add(extId));
        setSavedInternalIds((prev) => new Map(prev).set(extId, data.game_id));
        setGames((prev) =>
          prev.map((g) =>
            String(g.external_api_id || g.id) === extId
              ? { ...g, in_library: true, game_id: data.game_id, library_status: status }
              : g
          )
        );
      }
    } catch (err) {
      console.warn('Failed to set library status in modal:', err);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      {/* Header Bar */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Pressable
            style={({ hovered }: any) => [styles.backBtn, hovered && styles.backBtnHover]}
            onPress={onNavigateBack}
          >
            <Text style={styles.backBtnText}>‹ Back</Text>
          </Pressable>
          <Text style={styles.headerTitle}>Master Catalog</Text>
        </View>

        <View style={styles.searchContainer}>
          <TextInput
            style={styles.searchInput}
            placeholder="Search games across RAWG..."
            placeholderTextColor={colors.textSubtle}
            value={searchQuery}
            onChangeText={setSearchQuery}
            onSubmitEditing={handleSearchSubmit}
          />
          <Pressable
            style={({ hovered }: any) => [styles.searchBtn, hovered && styles.searchBtnHover]}
            onPress={handleSearchSubmit}
          >
            <Text style={styles.searchBtnText}>Search</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.contentLayout}>
        {/* Left Filter Rail */}
        <ScrollView style={styles.sidebar} showsVerticalScrollIndicator={false}>
          <Text style={styles.sidebarHeading}>Navigation</Text>
          {onNavigateToChat && (
            <Pressable
              style={({ hovered }: any) => [styles.navLink, hovered && styles.navLinkHover]}
              onPress={onNavigateToChat}
            >
              <Text style={styles.navLinkText}>🤖 Recommendations</Text>
            </Pressable>
          )}

          {onNavigateToLibrary && (
            <Pressable
              style={({ hovered }: any) => [styles.navLink, hovered && styles.navLinkHover]}
              onPress={() => {
                if (!authToken) {
                  onRequireAuth?.();
                } else {
                  onNavigateToLibrary();
                }
              }}
            >
              <Text style={styles.navLinkText}>📚 My Library</Text>
            </Pressable>
          )}

          <Text style={[styles.sidebarHeading, { marginTop: 18 }]}>Content Curation</Text>
          <Pressable
            style={({ hovered }: any) => [
              styles.filterPill,
              sfwOnly && styles.filterPillActive,
              hovered && styles.filterPillHover,
            ]}
            onPress={() => {
              setPage(1);
              setSfwOnly(!sfwOnly);
            }}
          >
            <Text style={[styles.filterPillText, sfwOnly && styles.filterPillTextActive]}>
              {sfwOnly ? '✓ SFW Only' : 'SFW Content Only'}
            </Text>
          </Pressable>

          <Pressable
            style={({ hovered }: any) => [
              styles.filterPill,
              officialOnly && styles.filterPillActive,
              hovered && styles.filterPillHover,
            ]}
            onPress={() => {
              setPage(1);
              setOfficialOnly(!officialOnly);
            }}
          >
            <Text style={[styles.filterPillText, officialOnly && styles.filterPillTextActive]}>
              {officialOnly ? '✓ Official Releases' : 'Official Games Only'}
            </Text>
          </Pressable>

          <Text style={[styles.sidebarHeading, { marginTop: 18 }]}>Playtime Filter</Text>
          {PLAYTIME_FILTERS.map((pt) => {
            const isSelected = selectedPlaytime === pt.value;
            return (
              <Pressable
                key={pt.value}
                style={({ hovered }: any) => [
                  styles.filterPill,
                  isSelected && styles.filterPillActive,
                  hovered && styles.filterPillHover,
                ]}
                onPress={() => {
                  setPage(1);
                  setSelectedPlaytime(pt.value);
                }}
              >
                <Text style={[styles.filterPillText, isSelected && styles.filterPillTextActive]}>
                  {isSelected ? `✓ ${pt.label}` : pt.label}
                </Text>
              </Pressable>
            );
          })}

          <Text style={[styles.sidebarHeading, { marginTop: 18 }]}>Genres</Text>
          {GENRES.map((g) => {
            const isSelected =
              g.slug === '' ? selectedGenres.length === 0 : selectedGenres.includes(g.slug);
            return (
              <Pressable
                key={g.slug || 'all'}
                style={({ hovered }: any) => [
                  styles.genrePill,
                  isSelected && styles.genrePillActive,
                  hovered && styles.genrePillHover,
                ]}
                onPress={() => toggleGenre(g.slug)}
              >
                <Text style={[styles.genrePillText, isSelected && styles.genrePillTextActive]}>
                  {g.label}
                </Text>
              </Pressable>
            );
          })}
          <View style={{ height: 40 }} />
        </ScrollView>

        {/* Right Content Area */}
        <View style={styles.gridArea}>
          {isLoading ? (
            <View style={styles.centerBox}>
              <ActivityIndicator size="large" color={colors.primary} />
            </View>
          ) : games.length === 0 ? (
            <View style={styles.centerBox}>
              <Text style={styles.emptyTitle}>No Games Found</Text>
              <Text style={styles.emptySub}>
                Try adjusting your search terms or relaxing the filters.
              </Text>
            </View>
          ) : (
            <FlatList
              data={games}
              keyExtractor={(item) => String(item.external_api_id || item.id)}
              numColumns={4}
              key={'grid-4-cols'}
              columnWrapperStyle={styles.rowWrapper}
              contentContainerStyle={styles.gridContent}
              renderItem={({ item }) => (
                <View style={styles.cardWrapper}>
                  <GameCard
                    game={item}
                    initialIsSaved={savedExternalIds.has(String(item.external_api_id || item.id))}
                    onPressDetails={handleOpenDetails}
                    onToggleLibrary={handleToggleLibrary}
                  />
                </View>
              )}
            />
          )}

          {/* Pagination Footer */}
          <View style={styles.paginationBar}>
            <Pressable
              style={({ hovered }: any) => [
                styles.pageBtn,
                !hasPrev && styles.pageBtnDisabled,
                hovered && hasPrev && styles.pageBtnHover,
              ]}
              disabled={!hasPrev || isLoading}
              onPress={() => setPage((p) => Math.max(1, p - 1))}
            >
              <Text style={[styles.pageBtnText, !hasPrev && styles.pageBtnTextDisabled]}>
                ‹ Previous
              </Text>
            </Pressable>

            <Text style={styles.pageIndicator}>
              Page {page} {totalCount ? `of ${Math.ceil(totalCount / 20)}` : ''}
            </Text>

            <Pressable
              style={({ hovered }: any) => [
                styles.pageBtn,
                !hasMore && styles.pageBtnDisabled,
                hovered && hasMore && styles.pageBtnHover,
              ]}
              disabled={!hasMore || isLoading}
              onPress={() => setPage((p) => p + 1)}
            >
              <Text style={[styles.pageBtnText, !hasMore && styles.pageBtnTextDisabled]}>
                Next ›
              </Text>
            </Pressable>
          </View>
        </View>
      </View>

      {/* Details Modal */}
      {selectedGame && (
        <View style={styles.modalBackdrop}>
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

            <ScrollView style={{ maxHeight: 420 }} showsVerticalScrollIndicator={false}>
              {selectedGame.cover_image_url && (
                <Image
                  source={{ uri: selectedGame.cover_image_url }}
                  style={styles.modalCover}
                  resizeMode="cover"
                />
              )}

              {modalLoading ? (
                <ActivityIndicator size="small" color={colors.primary} style={{ marginVertical: 8 }} />
              ) : null}

              <Text style={styles.sectionLabel}>Genres</Text>
              <Text style={styles.metaText}>
                {Array.isArray(selectedGame.genres)
                  ? selectedGame.genres.join(', ')
                  : selectedGame.genre || 'Action'}
              </Text>

              <Text style={styles.sectionLabel}>Platforms</Text>
              <Text style={styles.metaText}>
                {Array.isArray(selectedGame.platforms)
                  ? selectedGame.platforms.join(', ')
                  : selectedGame.platforms || 'Multiplatform'}
              </Text>

              {selectedGame.playtime ? (
                <>
                  <Text style={styles.sectionLabel}>Estimated Playtime</Text>
                  <Text style={styles.metaText}>{selectedGame.playtime} hours</Text>
                </>
              ) : null}

              {selectedGame.description && (
                <>
                  <Text style={styles.sectionLabel}>Overview</Text>
                  <Text style={styles.metaText}>{selectedGame.description}</Text>
                </>
              )}

              {authToken ? (
                <>
                  <Text style={styles.sectionLabel}>Set Library Status</Text>
                  <View style={styles.pillGroup}>
                    {STATUS_OPTIONS.map((opt) => {
                      const isSelected = savedStatus === opt.value;
                      return (
                        <Pressable
                          key={opt.value}
                          style={({ hovered }: any) => [
                            styles.statusPill,
                            isSelected && styles.statusPillActive,
                            hovered && !isSelected && styles.statusPillHover,
                          ]}
                          onPress={() => handleModalSaveStatus(opt.value)}
                        >
                          <Text
                            style={[
                              styles.statusPillText,
                              isSelected && styles.statusPillTextActive,
                            ]}
                          >
                            {isSelected ? `✓ ${opt.label}` : opt.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  {savedStatus && (
                    <Pressable
                      style={styles.removeBtn}
                      onPress={() => handleToggleLibrary(selectedGame.external_api_id || selectedGame.id, false, selectedGame)}
                    >
                      <Text style={styles.removeBtnText}>🗑 Remove from Library</Text>
                    </Pressable>
                  )}
                </>
              ) : (
                <Pressable
                  style={styles.guestPrompt}
                  onPress={() => {
                    setSelectedGame(null);
                    onRequireAuth?.();
                  }}
                >
                  <Text style={styles.guestPromptText}>
                    🔒 <Text style={{ color: colors.linkText, fontWeight: 'bold' }}>Sign in</Text> to add to library
                  </Text>
                </Pressable>
              )}
            </ScrollView>
          </View>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.surface,
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  backBtn: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    cursor: 'pointer',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  } as any,
  backBtnHover: { backgroundColor: colors.surfaceHover, borderColor: colors.linkText } as any,
  backBtnText: { color: colors.linkText, fontSize: 13, fontWeight: '600' },
  headerTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: 'bold' },

  searchContainer: { flexDirection: 'row', alignItems: 'center', gap: 8, width: 340 },
  searchInput: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 7,
    color: colors.textPrimary,
    fontSize: 13,
  },
  searchBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    cursor: 'pointer',
  } as any,
  searchBtnHover: { backgroundColor: colors.primaryHover } as any,
  searchBtnText: { color: colors.white, fontSize: 12, fontWeight: 'bold' },

  contentLayout: { flex: 1, flexDirection: 'row' },
  sidebar: {
    width: 210,
    backgroundColor: colors.sidebarBackground,
    borderRightWidth: 1,
    borderRightColor: colors.surface,
    padding: 16,
  },
  sidebarHeading: {
    color: colors.textSubtle,
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  navLink: {
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 6,
    marginBottom: 4,
    cursor: 'pointer',
  } as any,
  navLinkHover: { backgroundColor: colors.surfaceHover, transform: [{ translateX: 4 }] } as any,
  navLinkText: { color: colors.textBody, fontSize: 13, fontWeight: '500' },

  filterPill: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 6,
    cursor: 'pointer',
  } as any,
  filterPillHover: { borderColor: colors.linkText } as any,
  filterPillActive: { backgroundColor: colors.primary, borderColor: colors.primaryLight },
  filterPillText: { color: colors.textMuted, fontSize: 11, fontWeight: '600' },
  filterPillTextActive: { color: colors.white, fontWeight: '700' },

  genrePill: {
    paddingVertical: 5,
    paddingHorizontal: 8,
    borderRadius: 6,
    marginBottom: 4,
    cursor: 'pointer',
  } as any,
  genrePillHover: { backgroundColor: colors.surfaceHover, transform: [{ translateX: 3 }] } as any,
  genrePillActive: { backgroundColor: colors.primarySubtle },
  genrePillText: { color: colors.textMuted, fontSize: 12 },
  genrePillTextActive: { color: colors.badgeText, fontWeight: '700' },

  gridArea: { flex: 1, padding: 16 },
  centerBox: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  emptyTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: 'bold', marginBottom: 4 },
  emptySub: { color: colors.textMuted, fontSize: 13 },

  gridContent: { paddingTop: 12, paddingBottom: 24 },
  rowWrapper: { justifyContent: 'space-between', gap: 12 },
  cardWrapper: { flex: 1, maxWidth: '24%' },

  paginationBar: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 16,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.surface,
  },
  pageBtn: {
    backgroundColor: colors.surface,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    cursor: 'pointer',
  } as any,
  pageBtnHover: { borderColor: colors.linkText } as any,
  pageBtnDisabled: { opacity: 0.4 },
  pageBtnText: { color: colors.textPrimary, fontSize: 12, fontWeight: '600' },
  pageBtnTextDisabled: { color: colors.textMuted },
  pageIndicator: { color: colors.textMuted, fontSize: 12, fontWeight: '500' },

  modalBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.overlayModal,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
    zIndex: 100,
  },
  modalCard: {
    width: '100%',
    maxWidth: 480,
    backgroundColor: colors.surfaceModal,
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    borderColor: colors.border,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  modalTitle: { color: colors.textPrimary, fontSize: 17, fontWeight: 'bold', flex: 1 },
  modalCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.surface,
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  modalCloseBtnHover: {
    backgroundColor: colors.danger,
    transform: [{ scale: 1.15 }],
  } as any,
  modalCloseText: { color: colors.textPrimary, fontSize: 14, fontWeight: 'bold' },
  modalCover: { width: '100%', height: 180, borderRadius: 8, marginBottom: 12 },
  sectionLabel: { color: colors.linkText, fontSize: 12, fontWeight: 'bold', marginTop: 10, marginBottom: 3 },
  metaText: { color: colors.textBody, fontSize: 13, lineHeight: 18 },

  pillGroup: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
  statusPill: {
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    cursor: 'pointer',
  } as any,
  statusPillHover: { borderColor: colors.linkText },
  statusPillActive: { backgroundColor: colors.primary, borderColor: colors.primaryLight },
  statusPillText: { color: colors.textMuted, fontSize: 12, fontWeight: '600' },
  statusPillTextActive: { color: colors.white, fontWeight: '700' },

  removeBtn: {
    marginTop: 14,
    backgroundColor: colors.dangerBg,
    paddingVertical: 9,
    borderRadius: 8,
    alignItems: 'center',
    cursor: 'pointer',
  } as any,
  removeBtnText: { color: colors.dangerText, fontWeight: '700', fontSize: 12 },

  guestPrompt: {
    marginTop: 14,
    backgroundColor: colors.surface,
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    cursor: 'pointer',
  } as any,
  guestPromptText: { color: colors.textMuted, fontSize: 12 },
});
