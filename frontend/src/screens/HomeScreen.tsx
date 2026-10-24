import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  FlatList,
  ScrollView,
  SafeAreaView,
  StyleSheet,
  ActivityIndicator,
  Modal,
  Image,
  Pressable,
} from 'react-native';
import GameCard from '../components/GameCard';
import { CatalogGameCardItem, LibraryStatus } from '../types/schema';
import { normalizeToGameCard } from '../utils/gameAdapter';
import { colors } from '../themes/colors';

interface HomeScreenProps {
  authToken: string | null;
  userName?: string;
  isAdmin?: boolean;
  onNavigateToCatalog: () => void;
  onNavigateToLibrary: () => void;
  onNavigateToLogin: () => void;
  onNavigateToAdmin?: () => void;
  onNavigateToProfile?: () => void;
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

export default function HomeScreen({
  authToken,
  userName = 'Gamer',
  isAdmin = false,
  onNavigateToCatalog,
  onNavigateToLibrary,
  onNavigateToLogin,
  onNavigateToAdmin,
  onNavigateToProfile,
  onLogout,
}: HomeScreenProps) {
  const [genreGamesMap, setGenreGamesMap] = useState<Record<string, CatalogGameCardItem[]>>({});
  const [loadingGenres, setLoadingGenres] = useState<Record<string, boolean>>({});
  const [userLibraryGames, setUserLibraryGames] = useState<CatalogGameCardItem[]>([]);
  const [loadingLibrary, setLoadingLibrary] = useState<boolean>(false);

  const [selectedGame, setSelectedGame] = useState<any | null>(null);
  const [modalLoading, setModalLoading] = useState<boolean>(false);
  const [savedStatus, setSavedStatus] = useState<LibraryStatus | null>(null);

  useEffect(() => {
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
        console.error(`Error fetching genre ${genre.slug}:`, err);
      } finally {
        setLoadingGenres((prev) => ({ ...prev, [genre.slug]: false }));
      }
    });

    if (authToken) {
      setLoadingLibrary(true);
      fetch(`${baseUrl}/library`, {
        headers: { Authorization: `Bearer ${authToken}` },
      })
        .then((r) => r.json())
        .then((data) => {
          const libItems = (data.library || []).map((entry: any) =>
            normalizeToGameCard(entry.game || entry)
          );
          setUserLibraryGames(libItems);
        })
        .catch((err) => console.error('Error fetching user library:', err))
        .finally(() => setLoadingLibrary(false));
    } else {
      setUserLibraryGames([]);
    }
  }, [authToken]);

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
      // Retain basic summary on failure
    } finally {
      setModalLoading(false);
    }
  };

  const handleSaveToLibrary = async (status: LibraryStatus = 'backlog') => {
    if (!authToken) {
      setSelectedGame(null);
      onNavigateToLogin();
      return;
    }

    if (!selectedGame) return;

    try {
      const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
      const rawExtId = selectedGame.external_api_id || selectedGame.id;
      const numericId = sanitizeNumericId(rawExtId);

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

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        console.error('[Library Save Error Payload]:', errJson);
        throw new Error(`Library save failed (${res.status})`);
      }

      const saved = await res.json();
      setSavedStatus(status);
      const extId = String(rawExtId);
      setUserLibraryGames((prev) => {
        const exists = prev.some((g) => String(g.external_api_id || g.id) === extId);
        if (exists) {
          return prev.map((g) =>
            String(g.external_api_id || g.id) === extId
              ? { ...g, game_id: saved.game_id, library_status: status }
              : g
          );
        }
        return [...prev, { ...selectedGame, game_id: saved.game_id, library_status: status }];
      });
    } catch (err) {
      console.warn('Failed to save to library:', err);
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
    const numericId = sanitizeNumericId(extId);
    const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';

    try {
      if (!nextSavedState) {
        const internalId =
          cardItem?.game_id ||
          userLibraryGames.find((game) => String(game.external_api_id) === extId)?.game_id;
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
        const payload = {
          status: 'backlog',
          game: {
            id: numericId,
            name: cardItem?.title || 'Game Entry',
            background_image: cardItem?.cover_image_url || null,
            cover_image_url: cardItem?.cover_image_url || null,
            released: cardItem?.release_date || null,
            playtime: cardItem?.playtime ? Number(cardItem.playtime) : null,
            genres: formatGenresPayload(cardItem?.genres),
            platforms: formatPlatformsPayload(cardItem?.platforms),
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
    } catch (err) {
      console.error('Failed to update library state:', err);
      return false;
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
            <Text style={styles.greeting}>{authToken ? userName : 'The Cortex'}</Text>
          </View>

          <View style={styles.headerActionGroup}>
            {isAdmin && onNavigateToAdmin && (
              <Pressable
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
            <Text style={styles.sectionTitle}>📚 My Library</Text>
            {authToken && (
              <Pressable
                style={({ hovered }: any) => [hovered && styles.seeAllHover]}
                onPress={onNavigateToLibrary}
              >
                <Text style={styles.seeAllText}>View all ›</Text>
              </Pressable>
            )}
          </View>

          {authToken ? (
            loadingLibrary ? (
              <ActivityIndicator size="small" color={colors.primary} style={{ marginVertical: 24 }} />
            ) : userLibraryGames.length > 0 ? (
              <FlatList
                horizontal
                showsHorizontalScrollIndicator={false}
                data={userLibraryGames}
                keyExtractor={(item) => `lib-${item.id}`}
                contentContainerStyle={styles.carouselList}
                renderItem={({ item }) => (
                  <View style={{ width: 220, marginRight: 12 }}>
                    <GameCard
                      game={item}
                      initialIsSaved={true}
                      onPressDetails={handleOpenDetails}
                      onToggleLibrary={handleToggleLibrary}
                    />
                  </View>
                )}
              />
            ) : (
              <View style={styles.emptyLibraryBox}>
                <Text style={styles.emptyLibraryTitle}>Your library is currently empty</Text>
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
                <Text style={styles.gateIcon}>🔒</Text>
                <Text style={styles.gateTitle}>Sign in to access your game library</Text>
                <Text style={styles.gateSub}>
                  Save titles, organize your backlog, and track ratings across all your devices.
                </Text>
                <Pressable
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

        {/* 2. Top Hottest Games by Genre Carousels */}
        {GENRE_SECTIONS.map((section) => {
          const games = genreGamesMap[section.slug] || [];
          const isLoading = loadingGenres[section.slug];

          return (
            <View key={section.slug} style={styles.section}>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>{section.label}</Text>
                <Pressable
                  style={({ hovered }: any) => [hovered && styles.seeAllHover]}
                  onPress={onNavigateToCatalog}
                >
                  <Text style={styles.seeAllText}>Browse all ›</Text>
                </Pressable>
              </View>

              {isLoading ? (
                <ActivityIndicator size="small" color={colors.primary} style={{ marginVertical: 24 }} />
              ) : (
                <FlatList
                  horizontal
                  showsHorizontalScrollIndicator={false}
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
                          initialIsSaved={isSaved}
                          onPressDetails={handleOpenDetails}
                          onToggleLibrary={handleToggleLibrary}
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

      {/* Unified Game Details Modal */}
      {selectedGame && (
        <Modal visible transparent animationType="fade" onRequestClose={() => setSelectedGame(null)}>
          <View style={styles.modalBackdrop}>
            <View style={styles.modalContent}>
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
                          <Pressable
                            key={opt.value}
                            style={({ hovered }: any) => [
                              styles.statusPill,
                              isSelected && styles.statusPillSelected,
                              hovered && !isSelected && styles.statusPillHover,
                            ]}
                            onPress={() => handleSaveToLibrary(opt.value)}
                          >
                            <Text
                              style={[styles.statusPillText, isSelected && styles.statusPillTextSelected]}
                            >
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
                      onNavigateToLogin();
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
        </Modal>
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
    paddingTop: 16,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.surface,
  },
  subGreeting: { color: colors.textMuted, fontSize: 13 },
  greeting: { color: colors.textPrimary, fontSize: 24, fontWeight: 'bold' },
  headerActionGroup: { flexDirection: 'row', alignItems: 'center', gap: 10 },

  adminNavPill: {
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
    paddingHorizontal: 20,
    marginBottom: 10,
  },
  sectionTitle: { fontSize: 18, fontWeight: 'bold', color: colors.textPrimary },
  seeAllText: { fontSize: 13, color: colors.linkText, fontWeight: '600' },
  seeAllHover: { transform: [{ translateX: 2 }] } as any,
  carouselList: { paddingHorizontal: 20 },
  emptyText: { color: colors.textMuted, fontSize: 13, marginHorizontal: 20 },

  emptyLibraryBox: {
    marginHorizontal: 20,
    padding: 24,
    backgroundColor: colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  emptyLibraryTitle: { color: colors.textPrimary, fontSize: 15, fontWeight: '700', marginBottom: 6 },
  emptyLibrarySub: { color: colors.textMuted, fontSize: 13, textAlign: 'center', lineHeight: 18 },

  guestGateContainer: {
    marginHorizontal: 20,
    borderRadius: 12,
    overflow: 'hidden',
    position: 'relative',
    borderWidth: 1,
    borderColor: colors.border,
  },
  blurredCardsRow: {
    flexDirection: 'row',
    padding: 16,
    gap: 12,
    opacity: 0.15,
  },
  skeletonCard: { width: 175, backgroundColor: colors.surface, borderRadius: 12, padding: 10 },
  skeletonCover: { width: '100%', height: 110, backgroundColor: colors.border, borderRadius: 8, marginBottom: 8 },
  skeletonLineShort: { width: '70%', height: 12, backgroundColor: colors.border, borderRadius: 4, marginBottom: 6 },
  skeletonLineTiny: { width: '40%', height: 10, backgroundColor: colors.border, borderRadius: 4 },

  guestGateOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.overlayGate,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  gateIcon: { fontSize: 32, marginBottom: 8 },
  gateTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: 'bold', marginBottom: 4, textAlign: 'center' },
  gateSub: { color: colors.textMuted, fontSize: 12, textAlign: 'center', maxWidth: 380, marginBottom: 14, lineHeight: 16 },
  gateSignInBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  gateSignInBtnHover: {
    backgroundColor: colors.primaryHover,
    transform: [{ translateY: -1 }],
    boxShadow: '0 4px 12px rgba(99, 102, 241, 0.4)',
  } as any,
  gateSignInBtnText: { color: colors.white, fontWeight: 'bold', fontSize: 13 },

  modalBackdrop: {
    flex: 1,
    backgroundColor: colors.overlayModal,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalContent: {
    width: '100%',
    maxWidth: 520,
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
  modalTitle: { color: colors.textPrimary, fontSize: 18, fontWeight: 'bold', flex: 1 },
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
  modalCover: { width: '100%', height: 200, borderRadius: 8, marginBottom: 12 },
  sectionLabel: { color: colors.linkText, fontSize: 12, fontWeight: 'bold', marginTop: 10, marginBottom: 2 },
  modalBodyText: { color: colors.textBody, fontSize: 13, lineHeight: 18 },

  statusPillGroup: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6 },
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
  statusPillSelected: { backgroundColor: colors.primary, borderColor: colors.primaryLight },
  statusPillText: { color: colors.textMuted, fontSize: 12, fontWeight: '600' },
  statusPillTextSelected: { color: colors.white, fontWeight: '700' },

  guestStatusPrompt: {
    marginTop: 14,
    backgroundColor: colors.surface,
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    cursor: 'pointer',
  } as any,
  guestStatusPromptHover: { borderColor: colors.linkText },
  guestPromptText: { color: colors.textMuted, fontSize: 12 },
});
