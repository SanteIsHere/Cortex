import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  Pressable,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { gameDetailsUrl, gameSource } from '../utils/gameSource';
import GameCard from '../components/GameCard';
import GameDetailsModal, {
  DetailsActionButton,
  DetailsSectionLabel,
  LIBRARY_STATUS_OPTIONS,
  StatusPicker,
} from '../components/GameDetailsModal';
import Carousel from '../components/Carousel';
import { CatalogGameCardItem, LibraryStatus } from '../types/schema';
import { detailsMatchGame, normalizeToGameCard } from '../utils/gameAdapter';
import { colors } from '../themes/colors';
import { FAB_CLEARANCE, TOUCH_TARGET } from '../themes/layout';
import { API_BASE_URL } from '../services/apiConfig';

interface HomeScreenProps {
  authToken: string | null;
  userName?: string;
  isAdmin?: boolean;
  onNavigateToCatalog: () => void;
  onNavigateToLibrary: () => void;
  onNavigateToLogin: () => void;
  onNavigateToAdmin?: () => void;
  onNavigateToProfile?: () => void;
  onOpenVector?: () => void;
  /** Bump this to make the Home screen refetch recent recommendations (e.g. after a Vector chat). */
  homeRefreshKey?: number;
  onLogout: () => void;
}

/** A recommendation card on the Home screen, with the reason Vector gave for it (US015). */
type RecentRecommendationCard = CatalogGameCardItem & {
  recommendationId: number;
  recommendedAt: string | null;
};

const GENRE_SECTIONS = [
  { label: '🔥 Top Action Games', slug: 'action' },
  { label: '⚔️ Top RPG Games', slug: 'role-playing-games-rpg' },
  { label: '🗺️ Top Adventure Games', slug: 'adventure' },
  { label: '🎯 Top Shooter Games', slug: 'shooter' },
  { label: '🧠 Top Strategy Games', slug: 'strategy' },
  { label: '✨ Top Indie Games', slug: 'indie' },
];

export default function HomeScreen({
  authToken,
  userName = 'Gamer',
  isAdmin = false,
  onNavigateToCatalog,
  onNavigateToLibrary,
  onNavigateToLogin,
  onNavigateToAdmin,
  onNavigateToProfile,
  onOpenVector,
  homeRefreshKey = 0,
  onLogout,
}: HomeScreenProps) {
  const [genreGamesMap, setGenreGamesMap] = useState<Record<string, CatalogGameCardItem[]>>({});
  const [loadingGenres, setLoadingGenres] = useState<Record<string, boolean>>({});
  const [userLibraryGames, setUserLibraryGames] = useState<CatalogGameCardItem[]>([]);
  const [loadingLibrary, setLoadingLibrary] = useState<boolean>(false);
  const [recentRecommendations, setRecentRecommendations] = useState<RecentRecommendationCard[]>([]);
  const [loadingRecommendations, setLoadingRecommendations] = useState<boolean>(false);
  const [recommendationsError, setRecommendationsError] = useState<boolean>(false);

  const [selectedGame, setSelectedGame] = useState<any | null>(null);
  const [modalLoading, setModalLoading] = useState<boolean>(false);
  const [savedStatus, setSavedStatus] = useState<LibraryStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  useEffect(() => {
    const baseUrl = API_BASE_URL;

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
        console.error(`Error fetching genre ${genre.slug}:`, err);
      } finally {
        setLoadingGenres((prev) => ({ ...prev, [genre.slug]: false }));
      }
    });

  }, [authToken]);

  // Handle library carousel refresh
  useEffect(() => {
    if (!authToken) {
      setUserLibraryGames([]);
      return;
    }
    let cancelled = false;
    const baseUrl = API_BASE_URL;
    setLoadingLibrary(true);
    fetch(`${baseUrl}/library`, { headers: { Authorization: `Bearer ${authToken}` } })
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        setUserLibraryGames((data.library || []).map((entry: any) => normalizeToGameCard(entry.game || entry)));
      })
      .catch((err) => console.error('Error fetching user library:', err))
      .finally(() => { if (!cancelled) setLoadingLibrary(false); });
    return () => { cancelled = true; };
  }, [authToken, homeRefreshKey]);


  // US015: the signed-in user's recent Vector recommendations.
  // Refetches when the user signs in/out or after a Vector chat closes.
  useEffect(() => {
    if (!authToken) {
      setRecentRecommendations([]);
      setRecommendationsError(false);
      return;
    }

    let cancelled = false;
    const baseUrl = API_BASE_URL;
    setLoadingRecommendations(true);
    setRecommendationsError(false);

    fetch(`${baseUrl}/recommendations/recent?limit=10`, {
      headers: { Authorization: `Bearer ${authToken}` },
    })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then((data) => {
        if (cancelled) return;
        const cards: RecentRecommendationCard[] = (data.recommendations || []).map((row: any) => ({
          ...normalizeToGameCard(row),
          recommendationId: row.recommendation_id,
          recommendedAt: row.created_at ?? null,
          recommended_at: row.created_at ?? null,
        }));
        setRecentRecommendations(cards);
      })
      .catch((err) => {
        console.error('Error fetching recent recommendations:', err);
        if (!cancelled) setRecommendationsError(true);
      })
      .finally(() => {
        if (!cancelled) setLoadingRecommendations(false);
      });

    return () => {
      cancelled = true;
    };
  }, [authToken, homeRefreshKey]);

  // Bumped on every open so a late /games/:id response can't reopen a closed modal
  // or overwrite a different game that was opened while it was loading.
  const detailsRequest = useRef(0);

  const handleOpenDetails = async (cardItem: CatalogGameCardItem) => {
    const request = ++detailsRequest.current;
    setSelectedGame({ ...cardItem });
    setSavedStatus(cardItem.library_status || null);
    setStatusError(null);
    setModalLoading(true);

    try {
      const baseUrl = API_BASE_URL;
      const externalId = cardItem.external_api_id || cardItem.id;
      // Don't let a slow metadata provider leave the modal spinning forever
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      const res = await fetch(gameDetailsUrl(baseUrl, externalId, gameSource(cardItem)), { signal: controller.signal }).finally(() =>
        clearTimeout(timer)
      );
      if (res.ok) {
        const fullDetails = await res.json();
        if (request !== detailsRequest.current) return;
        // Wrong-provider lookups return another game; keep the card's own info instead
        if (!detailsMatchGame(cardItem.title, fullDetails)) return;
        // prev is null if the user closed the modal while details were loading; keep it closed.
        setSelectedGame((prev: any) => prev && ({
          ...prev,
          ...fullDetails,
          rating: typeof fullDetails.rating === 'number' && fullDetails.rating > 0 ? fullDetails.rating : prev.rating,
          genres: fullDetails.genre ? fullDetails.genre.split(', ') : prev.genres,
          platforms: fullDetails.platforms ? fullDetails.platforms.split(', ') : prev.platforms,
          description: fullDetails.description || fullDetails.description_raw || prev.description,
        }));
      }
    } catch {
      // Retain cardItem summary on error
    } finally {
      if (request === detailsRequest.current) setModalLoading(false);
    }
  };

  const handleSaveToLibrary = async (status: LibraryStatus = 'backlog') => {
    if (!authToken) {
      setSelectedGame(null);
      onNavigateToLogin();
      return;
    }

    if (!selectedGame) return;

    const extId = String(selectedGame.external_api_id || selectedGame.id);
    const previousStatus = savedStatus;
    const wasInLibrary = userLibraryGames.some((g) => String(g.external_api_id || g.id) === extId);
    if (previousStatus === status) return;

    // Optimistic update: the pill and the My Library carousel react immediately
    setStatusError(null);
    setSavedStatus(status);
    setUserLibraryGames((prev) => {
      if (prev.some((g) => String(g.external_api_id || g.id) === extId)) {
        return prev.map((g) =>
          String(g.external_api_id || g.id) === extId ? { ...g, library_status: status } : g
        );
      }
      return [...prev, { ...selectedGame, library_status: status }];
    });

    // Send everything we already know so the server does not have to wait on an
    // external metadata lookup just to change a status.
    const toList = (value: any): string[] =>
      Array.isArray(value)
        ? value.map((v) => (typeof v === 'string' ? v : v?.name || '')).filter(Boolean)
        : typeof value === 'string'
        ? value.split(',').map((s) => s.trim()).filter(Boolean)
        : [];
    const uniq = (list: string[]) => [...new Set(list.map((s) => s.trim()))].filter(Boolean);
    const genres = uniq(toList(selectedGame.genres));
    const platforms = uniq(toList(selectedGame.platforms));
    const playtime = Number(selectedGame.playtime);
    const score = Number(selectedGame.rawg_rating ?? selectedGame.rating);
    const description =
      selectedGame.description && !String(selectedGame.description).startsWith('Loading detailed')
        ? selectedGame.description
        : null;

    try {
      const baseUrl = API_BASE_URL;
      const res = await fetch(`${baseUrl}/library`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          status,
          game: {
            id: selectedGame.external_api_id || selectedGame.id,
            api_source: gameSource(selectedGame),
            name: selectedGame.title,
            description_raw: description,
            background_image: selectedGame.cover_image_url || null,
            cover_image_url: selectedGame.cover_image_url || null,
            released: selectedGame.release_date || null,
            playtime: Number.isFinite(playtime) && playtime > 0 ? Math.round(playtime) : null,
            difficulty: ['Easy', 'Medium', 'Hard', 'Variable'].includes(selectedGame.difficulty)
              ? selectedGame.difficulty
              : null,
            rawg_rating: Number.isFinite(score) && score > 0 && score <= 5 ? score : null,
            genres: (genres.length ? genres : ['Action']).map((name) => ({ name })),
            platforms: (platforms.length ? platforms : ['PC']).map((name) => ({ platform: { name } })),
          },
        }),
      });

      if (!res.ok) {
        const detail = await res.text().catch(() => '');
        throw new Error(`HTTP ${res.status}${detail ? ` - ${detail.slice(0, 160)}` : ''}`);
      }
      const saved = await res.json();
      setUserLibraryGames((prev) =>
        prev.map((g) =>
          String(g.external_api_id || g.id) === extId
            ? { ...g, game_id: saved.game_id, library_status: status }
            : g
        )
      );
    } catch (err: any) {
      console.warn('Failed to save to library:', err);
      // Roll back the optimistic change
      setSavedStatus(previousStatus);
      setUserLibraryGames((prev) =>
        wasInLibrary
          ? prev.map((g) =>
              String(g.external_api_id || g.id) === extId ? { ...g, library_status: previousStatus } : g
            )
          : prev.filter((g) => String(g.external_api_id || g.id) !== extId)
      );
      setStatusError(`Couldn't update status (${err?.message || 'network error'}).`);
    }
  };

  const handleToggleLibrary = async (
    gameId: number | string,
    nextSavedState: boolean,
    cardItem?: CatalogGameCardItem
  ): Promise<boolean> => {
    if (!authToken) {
      onNavigateToLogin();
      return false;
    }

    const extId = String(cardItem?.external_api_id || gameId);
    const baseUrl = API_BASE_URL;

    try {
      if (!nextSavedState) {
        const internalId = cardItem?.game_id || userLibraryGames.find(game => String(game.external_api_id) === extId)?.game_id;
        if (!internalId) return false;
        const res = await fetch(`${baseUrl}/library/${internalId}`, {
          method: 'DELETE',
          headers: {
            Authorization: `Bearer ${authToken}`,
          },
        });
        if (res.ok) {
          setUserLibraryGames((prev) =>
            prev.filter((g) => String(g.external_api_id || g.id) !== extId)
          );
          return true;
        }
        return false;
      } else {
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
              api_source: gameSource(cardItem),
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
          if (cardItem) {
            setUserLibraryGames((prev) => {
              const exists = prev.some((g) => String(g.external_api_id || g.id) === extId);
              if (!exists) {
                return [...prev, { ...cardItem, game_id: saved.game_id, library_status: 'backlog' }];
              }
              return prev;
            });
          }
          return true;
        }
        return false;
      }
    } catch (err) {
      console.error('Failed to update library state:', err);
      return false;
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: FAB_CLEARANCE }}
      >
        <View style={styles.header}>
          <View>
            <Text style={styles.subGreeting}>
              {authToken ? 'Welcome back,' : 'Browsing as Guest'}
            </Text>
            <Text style={styles.greeting}>{authToken ? userName : 'The Cortex'}</Text>
          </View>

          <View style={styles.headerActionGroup}>
            {isAdmin && onNavigateToAdmin && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Diagnostics"
                style={({ hovered }: any) => [
                  styles.adminNavPill,
                  hovered && styles.adminNavPillHover,
                ]}
                onPress={onNavigateToAdmin}
              >
                <Text style={styles.adminNavPillText}>🛠️ Diagnostics</Text>
              </Pressable>
            )}

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Browse Catalog"
              style={({ hovered }: any) => [
                styles.catalogNavPill,
                hovered && styles.catalogNavPillHover,
              ]}
              onPress={onNavigateToCatalog}
            >
              <Text style={styles.catalogNavPillText}>Browse Catalog ›</Text>
            </Pressable>

            {authToken ? (
              <>
                {onNavigateToProfile && (
                  <Pressable
                    accessibilityLabel="Profile"
                    accessibilityRole="button"
                    style={({ hovered }: any) => [
                      styles.profileBtn,
                      hovered && styles.profileBtnHover,
                    ]}
                    onPress={onNavigateToProfile}
                  >
                    <View style={styles.avatarCircle}>
                      <Text style={styles.avatarText}>
                        {(userName && userName.trim() ? userName[0] : 'U').toUpperCase()}
                      </Text>
                    </View>
                    <Text style={styles.profileBtnText}>Profile</Text>
                  </Pressable>
                )}

                <Pressable
                  accessibilityRole="button"
                  style={({ hovered }: any) => [
                    styles.logoutBtn,
                    hovered && styles.logoutBtnHover,
                  ]}
                  onPress={onLogout}
                >
                  <Text style={styles.logoutBtnText}>Log Out</Text>
                </Pressable>
              </>
            ) : (
              <Pressable
                accessibilityRole="button"
                style={({ hovered }: any) => [
                  styles.loginBtn,
                  hovered && styles.loginBtnHover,
                ]}
                onPress={onNavigateToLogin}
              >
                <Text style={styles.loginBtnText}>Sign In</Text>
              </Pressable>
            )}
          </View>
        </View>

        {/* 1. User Library Carousel */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>My Library</Text>
            {authToken && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="View all library games"
                style={({ hovered }: any) => [styles.seeAllBtn, hovered && styles.seeAllHover]}
                onPress={onNavigateToLibrary}
              >
                <Text style={styles.seeAllText}>View all ›</Text>
              </Pressable>
            )}
          </View>

          {authToken ? (
            // Spinner only on the first load: a refresh (e.g. after closing Vector) keeps the current cards
            // on screen and swaps in the new data, so the row doesn't flash or jump.
            loadingLibrary && userLibraryGames.length === 0 ? (
              <ActivityIndicator accessibilityLabel="Loading" size="small" color={colors.primary} style={{ marginVertical: 24 }} />
            ) : userLibraryGames.length > 0 ? (
              <Carousel
                data={userLibraryGames}
                keyExtractor={(item) => `lib-${item.id}`}
                contentContainerStyle={styles.carouselList}
                renderItem={({ item }) => (
                  <View style={{ width: 220, marginRight: 12 }}>
                    <GameCard
                      variant="library"
                      game={item}
                      isSaved
                      onPressDetails={() => handleOpenDetails(item)}
                      onToggleLibrary={() => handleToggleLibrary(item.id, false, item)}
                    />
                  </View>
                )}
              />
            ) : (
              <View style={styles.emptyLibraryBox}>
                <Text accessibilityRole="header" style={styles.emptyLibraryTitle}>Your library is currently empty</Text>
                <Text style={styles.emptyLibrarySub}>
                  Explore the catalog below or open Vector to track titles in your backlog.
                </Text>
              </View>
            )
          ) : (
            <View style={styles.guestGateContainer}>
              <View style={styles.blurredCardsRow} pointerEvents="none">
                {[1, 2, 3, 4, 5].map((k) => (
                  <View key={k} style={styles.skeletonCard}>
                    <View style={styles.skeletonCover} />
                    <View style={styles.skeletonLineShort} />
                    <View style={styles.skeletonLineTiny} />
                  </View>
                ))}
              </View>

              <View style={styles.guestGateOverlay}>
                <Text aria-hidden style={styles.gateIcon}>🔒</Text>
                <Text accessibilityRole="header" style={styles.gateTitle}>Sign in to access your game library</Text>
                <Text style={styles.gateSub}>
                  Save titles, organize your backlog, and track ratings across all your devices.
                </Text>
                <Pressable
                  accessibilityRole="button"
                  style={({ hovered }: any) => [
                    styles.gateSignInBtn,
                    hovered && styles.gateSignInBtnHover,
                  ]}
                  onPress={onNavigateToLogin}
                >
                  <Text style={styles.gateSignInBtnText}>Sign In / Register</Text>
                </Pressable>
              </View>
            </View>
          )}
        </View>

        {/* 2. Recent Recommendations from Vector (US015) - signed-in users only */}
        {authToken && (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text accessibilityRole="header" style={styles.sectionTitle}>Recent Recommendations</Text>
              {onOpenVector && recentRecommendations.length > 0 && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Ask Vector"
                  style={({ hovered }: any) => [styles.seeAllBtn, hovered && styles.seeAllHover]}
                  onPress={onOpenVector}
                >
                  <Text style={styles.seeAllText}>Ask Vector ›</Text>
                </Pressable>
              )}
            </View>

            {/* Same as My Library: spinner/error only when there are no cards to keep showing. */}
            {loadingRecommendations && recentRecommendations.length === 0 ? (
              <ActivityIndicator accessibilityLabel="Loading" size="small" color={colors.primary} style={{ marginVertical: 24 }} />
            ) : recommendationsError && recentRecommendations.length === 0 ? (
              <Text style={styles.emptyText}>Couldn't load your recent recommendations. Try again later.</Text>
            ) : recentRecommendations.length > 0 ? (
              <Carousel
                data={recentRecommendations}
                keyExtractor={(item) => `rec-${item.recommendationId}`}
                contentContainerStyle={styles.carouselList}
                renderItem={({ item }) => {
                  const isSaved = userLibraryGames.some(
                    (libGame) =>
                      String(libGame.external_api_id || libGame.id) ===
                      String(item.external_api_id || item.id)
                  );
                  return (
                    <View style={{ width: 220, marginRight: 12 }}>
                      <GameCard
                        variant="recommendation"
                        game={item}
                        reasonLines={3}
                        isSaved={isSaved}
                        onPressDetails={() => handleOpenDetails(item)}
                        onToggleLibrary={() => handleToggleLibrary(item.id, !isSaved, item)}
                      />
                    </View>
                  );
                }}
              />
            ) : (
              <View style={styles.emptyLibraryBox}>
                <Text accessibilityRole="header" style={styles.emptyLibraryTitle}>No recommendations yet</Text>
                <Text style={styles.emptyLibrarySub}>
                  Ask Vector for a game, and your recommendations will show up here.
                </Text>
                {onOpenVector && (
                  <Pressable
                    accessibilityRole="button"
                    style={({ hovered }: any) => [styles.recAskBtn, hovered && styles.recAskBtnHover]}
                    onPress={onOpenVector}
                  >
                    <Text style={styles.recAskBtnText}>Ask Vector</Text>
                  </Pressable>
                )}
              </View>
            )}
          </View>
        )}

        {/* 3. Top Hottest Games by Genre Carousels */}
        {GENRE_SECTIONS.map((section) => {
          const games = genreGamesMap[section.slug] || [];
          const isLoading = loadingGenres[section.slug];

          return (
            <View key={section.slug} style={styles.section}>
              <View style={styles.sectionHeader}>
                <Text accessibilityRole="header" style={styles.sectionTitle}>{section.label}</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Browse all ${section.label}`}
                  style={({ hovered }: any) => [styles.seeAllBtn, hovered && styles.seeAllHover]}
                  onPress={onNavigateToCatalog}
                >
                  <Text style={styles.seeAllText}>Browse all ›</Text>
                </Pressable>
              </View>

              {isLoading ? (
                <ActivityIndicator accessibilityLabel="Loading" size="small" color={colors.primary} style={{ marginVertical: 24 }} />
              ) : (
                <Carousel
                  data={games}
                  keyExtractor={(item) => `${section.slug}-${item.id}`}
                  contentContainerStyle={styles.carouselList}
                  renderItem={({ item }) => {
                    const isSaved = userLibraryGames.some(
                      (libGame) =>
                        String(libGame.external_api_id || libGame.id) ===
                        String(item.external_api_id || item.id)
                    );

                    return (
                      <View style={{ width: 220, marginRight: 12 }}>
                        <GameCard
                          game={item}
                          isSaved={isSaved}
                          onPressDetails={() => handleOpenDetails(item)}
                          onToggleLibrary={() => handleToggleLibrary(item.id, !isSaved, item)}
                        />
                      </View>
                    );
                  }}
                  ListEmptyComponent={
                    <Text style={styles.emptyText}>No games found for this genre.</Text>
                  }
                />
              )}
            </View>
          );
        })}
      </ScrollView>

      {/* Shared game details popup */}
      <GameDetailsModal
        game={selectedGame}
        loading={modalLoading}
        showUserRating={Boolean(savedStatus)}
        onClose={() => setSelectedGame(null)}
      >
        {authToken ? (
          <>
            <DetailsSectionLabel>Library Status</DetailsSectionLabel>
            <StatusPicker
              options={LIBRARY_STATUS_OPTIONS}
              value={savedStatus}
              onChange={(status) => handleSaveToLibrary(status)}
            />
            {statusError ? <Text accessibilityRole="alert" style={styles.statusErrorText}>{statusError}</Text> : null}
          </>
        ) : (
          <DetailsActionButton
            tone="neutral"
            label="🔒 Sign in to add to library"
            accessibilityLabel="Sign in to add to library"
            onPress={() => {
              setSelectedGame(null);
              onNavigateToLogin();
            }}
          />
        )}
      </GameDetailsModal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    rowGap: 12,
    columnGap: 12,
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.surface,
  },
  subGreeting: { color: colors.textMuted, fontSize: 13 },
  greeting: { color: colors.textPrimary, fontSize: 24, fontWeight: 'bold' },
  // Wraps below the greeting (and onto extra rows) when the screen is too narrow
  headerActionGroup: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    flexShrink: 1,
    alignItems: 'center',
    gap: 10,
  },

  adminNavPill: {
    minHeight: TOUCH_TARGET,
    justifyContent: 'center',
    backgroundColor: colors.primarySubtle,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.primaryLight,
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  adminNavPillHover: {
    backgroundColor: colors.primarySubtleHover,
    transform: [{ translateY: -1 }],
    boxShadow: '0 4px 12px rgba(99, 102, 241, 0.4)',
  } as any,
  adminNavPillText: { color: colors.badgeText, fontWeight: '700', fontSize: 12 },

  catalogNavPill: {
    minHeight: TOUCH_TARGET,
    justifyContent: 'center',
    backgroundColor: colors.surface,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.accentSky,
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  catalogNavPillHover: {
    backgroundColor: colors.surfaceHover,
    transform: [{ translateY: -1 }],
    boxShadow: '0 4px 12px rgba(56, 189, 248, 0.3)',
  } as any,
  catalogNavPillText: { color: colors.accentSky, fontWeight: '600', fontSize: 12 },

  profileBtn: {
    minHeight: TOUCH_TARGET,
    justifyContent: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 20,
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  profileBtnHover: {
    backgroundColor: colors.surfaceHover,
    borderColor: colors.linkText,
    transform: [{ translateY: -1 }],
  } as any,
  avatarCircle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    color: colors.white,
    fontSize: 11,
    fontWeight: 'bold',
  },
  profileBtnText: {
    color: colors.textPrimary,
    fontSize: 12,
    fontWeight: '600',
  },

  loginBtn: {
    minHeight: TOUCH_TARGET,
    justifyContent: 'center',
    backgroundColor: colors.primary,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  loginBtnHover: {
    backgroundColor: colors.primaryHover,
    transform: [{ translateY: -1 }],
    boxShadow: '0 4px 12px rgba(99, 102, 241, 0.4)',
  } as any,
  loginBtnText: { color: colors.white, fontWeight: 'bold', fontSize: 13 },

  logoutBtn: {
    minHeight: TOUCH_TARGET,
    justifyContent: 'center',
    backgroundColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  logoutBtnHover: {
    backgroundColor: colors.borderLight,
    transform: [{ translateY: -1 }],
  } as any,
  logoutBtnText: { color: colors.danger, fontWeight: '600', fontSize: 13 },

  section: { marginVertical: 14 },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    marginBottom: 10,
  },
  sectionTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: 'bold' },
  seeAllText: { color: colors.linkText, fontSize: 13, fontWeight: '600' },
  // "View all" / "Browse all" links were 15px tall
  seeAllBtn: { minHeight: TOUCH_TARGET, minWidth: TOUCH_TARGET, justifyContent: 'center', paddingHorizontal: 8 },
  seeAllHover: {
    transform: [{ translateX: 2 }],
    opacity: 0.85,
    cursor: 'pointer',
  } as any,

  carouselList: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 16,
  },
  emptyText: { color: colors.textSubtle, fontSize: 12, paddingHorizontal: 16 },

  guestGateContainer: {
    position: 'relative',
    marginHorizontal: 16,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: colors.surfaceModal,
    borderWidth: 1,
    borderColor: colors.surface,
    minHeight: 210,
    justifyContent: 'center',
  },
  blurredCardsRow: {
    flexDirection: 'row',
    padding: 12,
    opacity: 0.15,
    filter: 'blur(5px)',
  } as any,
  skeletonCard: {
    width: 170,
    height: 190,
    backgroundColor: colors.surface,
    borderRadius: 10,
    marginRight: 12,
    padding: 10,
  },
  skeletonCover: {
    width: '100%',
    height: 110,
    backgroundColor: colors.border,
    borderRadius: 6,
    marginBottom: 10,
  },
  skeletonLineShort: {
    width: '70%',
    height: 12,
    backgroundColor: colors.border,
    borderRadius: 4,
    marginBottom: 6,
  },
  skeletonLineTiny: {
    width: '40%',
    height: 10,
    backgroundColor: colors.border,
    borderRadius: 4,
  },
  guestGateOverlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
    backgroundColor: colors.overlayGate,
  },
  gateIcon: { fontSize: 28, marginBottom: 6 },
  gateTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: 'bold', marginBottom: 4, textAlign: 'center' },
  gateSub: { color: colors.textMuted, fontSize: 12, textAlign: 'center', marginBottom: 14, maxWidth: 360 },
  gateSignInBtn: {
    minHeight: TOUCH_TARGET,
    justifyContent: 'center',
    backgroundColor: colors.primary,
    paddingHorizontal: 20,
    paddingVertical: 9,
    borderRadius: 8,
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  gateSignInBtnHover: {
    backgroundColor: colors.primaryHover,
    transform: [{ scale: 1.05 }],
    boxShadow: '0 4px 14px rgba(99, 102, 241, 0.5)',
  } as any,
  gateSignInBtnText: { color: colors.white, fontWeight: 'bold', fontSize: 13 },

  emptyLibraryBox: {
    backgroundColor: colors.surface,
    marginHorizontal: 16,
    padding: 24,
    borderRadius: 10,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  emptyLibraryTitle: { color: colors.textPrimary, fontSize: 15, fontWeight: 'bold', marginBottom: 4 },
  emptyLibrarySub: { color: colors.textMuted, fontSize: 12, textAlign: 'center' },

  recAskBtn: {
    minHeight: TOUCH_TARGET,
    justifyContent: 'center',
    marginTop: 12,
    backgroundColor: colors.primary,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
  },
  recAskBtnHover: {
    backgroundColor: colors.primaryHover,
    cursor: 'pointer',
  } as any,
  recAskBtnText: { color: colors.white, fontSize: 13, fontWeight: '600' },

  statusErrorText: { color: colors.dangerText, fontSize: 12, marginTop: 8 },
});
