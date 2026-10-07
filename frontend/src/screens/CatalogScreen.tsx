/**
 * Game Catalog Screen
 *
 * Displays real game data retrieved from RAWG through
 * the application's Express backend.
 */

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Animated,
  FlatList,
  Image,
  Linking,
  Modal,
  Pressable,
  PressableProps,
  SafeAreaView,
  ScrollView,
  StatusBar,
  Text,
  TextInput,
  StyleProp,
  ViewStyle,
  useWindowDimensions,
  View,
} from 'react-native';

import { RawgCatalogGame, RawgGameDetails, RawgCatalogResponse } from '../types/rawg';
import { styles } from './CatalogScreen.styles';

interface CatalogScreenProps {
  authToken?: string | null;
  onSelectGame?: (game: RawgCatalogGame) => void;
  onNavigateBack?: () => void;
}

const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';

const GENRES = [
  { label: 'Action', slug: 'action' },
  { label: 'Adventure', slug: 'adventure' },
  { label: 'RPG', slug: 'role-playing-games-rpg' },
  { label: 'Shooter', slug: 'shooter' },
  { label: 'Strategy', slug: 'strategy' },
  { label: 'Sports', slug: 'sports' },
  { label: 'Racing', slug: 'racing' },
  { label: 'Simulation', slug: 'simulation' },
  { label: 'Puzzle', slug: 'puzzle' },
  { label: 'Platformer', slug: 'platformer' },
  { label: 'Fighting', slug: 'fighting' },
  { label: 'Indie', slug: 'indie' },
  { label: 'Casual', slug: 'casual' },
] as const;

type CatalogFilter =
  | { kind: 'search'; query: string }
  | { kind: 'genre'; slug: string; label: string };

const INITIAL_FILTER: CatalogFilter = { kind: 'genre', ...GENRES[0] };

const ReduceMotionContext = createContext(false);
const DESCRIPTION_LINES = 6;
const DESCRIPTION_LINE_HEIGHT = 25;

interface CatalogButtonProps extends Omit<PressableProps, 'children' | 'style'> {
  style?: StyleProp<ViewStyle>;
  card?: boolean;
  children: React.ReactNode | ((hover: Animated.Value) => React.ReactNode);
}

// One small built-in interaction for catalog controls; mobile uses press feedback.
function CatalogButton({ style, card = false, children, disabled, ...props }: CatalogButtonProps) {
  const reduceMotion = useContext(ReduceMotionContext);
  const hover = useRef(new Animated.Value(0)).current;
  const press = useRef(new Animated.Value(0)).current;
  const [hovered, setHovered] = useState(false);
  const animate = (value: Animated.Value, toValue: number) => {
    Animated.timing(value, {
      toValue, duration: reduceMotion ? 0 : 150, useNativeDriver: true,
    }).start();
  };

  return (
    <Pressable
      {...props}
      disabled={disabled}
      accessibilityRole={props.accessibilityRole || 'button'}
      style={card ? styles.cardInteraction : undefined}
      onHoverIn={() => { setHovered(true); animate(hover, 1); }}
      onHoverOut={() => { setHovered(false); animate(hover, 0); }}
      onPressIn={() => animate(press, 1)}
      onPressOut={() => animate(press, 0)}
    >
      <Animated.View style={[
        style,
        hovered && (card ? styles.gameCardHovered : styles.controlHovered),
        {
          opacity: Animated.multiply(
            hover.interpolate({ inputRange: [0, 1], outputRange: [1, card ? 1 : 0.88] }),
            press.interpolate({ inputRange: [0, 1], outputRange: [1, 0.8] })
          ),
          transform: reduceMotion ? [] : [
            { translateY: hover.interpolate({ inputRange: [0, 1], outputRange: [0, card ? -3 : 0] }) },
            { scale: hover.interpolate({ inputRange: [0, 1], outputRange: [1, card ? 1.01 : 1] }) },
          ],
        },
      ]}>
        {typeof children === 'function' ? children(hover) : children}
      </Animated.View>
    </Pressable>
  );
}

function GameDescription({ description }: { description: string }) {
  const [expanded, setExpanded] = useState(false);
  const [isLong, setIsLong] = useState(false);
  const text = description || 'Description unavailable';

  return (
    <View>
      <View style={styles.descriptionContainer}>
        {/* Measure full text at the same width/font on both native and web. */}
        <Text
          style={[styles.modalDescription, styles.descriptionMeasurement]}
          accessible={false}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          aria-hidden
          onLayout={(event) => setIsLong(
            event.nativeEvent.layout.height > DESCRIPTION_LINES * DESCRIPTION_LINE_HEIGHT + 1
          )}
        >
          {text}
        </Text>
        <Text
          style={styles.modalDescription}
          numberOfLines={expanded ? undefined : DESCRIPTION_LINES}
        >
          {text}
        </Text>
      </View>
      {isLong && (
        <CatalogButton
          style={styles.readMoreButton}
          accessibilityState={{ expanded }}
          onPress={() => setExpanded((value) => !value)}
        >
          <Text style={styles.readMoreText}>{expanded ? 'Show Less' : 'Read More'}</Text>
        </CatalogButton>
      )}
    </View>
  );
}

export default function CatalogScreen({
  onSelectGame,
  onNavigateBack,
}: CatalogScreenProps) {
  const { width, height } = useWindowDimensions();
  const [reduceMotion, setReduceMotion] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [games, setGames] = useState<RawgCatalogGame[]>([]);
  const [selectedGame, setSelectedGame] =
    useState<RawgCatalogGame | null>(null);
  const [gameDetails, setGameDetails] = useState<RawgGameDetails | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState<string | null>(null);
  const detailsRequestId = useRef(0);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);

  const [activeFilter, setActiveFilter] = useState<CatalogFilter | null>(INITIAL_FILTER);
  const [pagination, setPagination] = useState<RawgCatalogResponse['pagination'] | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [showAllGenres, setShowAllGenres] = useState(false);
  const catalogRequestId = useRef(0);
  const catalogController = useRef<AbortController | null>(null);
  const catalogBusy = useRef(false);

  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (active) setReduceMotion(enabled);
    }).catch(() => {});
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => { active = false; subscription.remove(); };
  }, []);

  // Responsive layout
  const showSidebar = width >= 900;

  const numColumns =
    width >= 1300 ? 4 :
      width >= 950 ? 3 :
        width >= 600 ? 2 :
          1;

  const loadCatalog = useCallback(async (filter: CatalogFilter, page = 1) => {
    catalogController.current?.abort();
    const controller = new AbortController();
    catalogController.current = controller;
    const requestId = ++catalogRequestId.current;
    const isCurrent = () =>
      !controller.signal.aborted && requestId === catalogRequestId.current;
    catalogBusy.current = true;
    setLoadMoreError(null);

    if (page === 1) {
      setActiveFilter(filter);
      setPagination(null);
      setGames([]);
      setError(null);
      setHasSearched(true);
      setLoading(true);
      setLoadingMore(false);
    } else {
      setLoadingMore(true);
    }

    const path = filter.kind === 'search'
      ? `/games/search?query=${encodeURIComponent(filter.query)}`
      : `/games?genre=${encodeURIComponent(filter.slug)}`;
    try {
      const response = await fetch(`${API_BASE_URL}${path}&page=${page}&page_size=20`, {
        signal: controller.signal,
        // Genre ordering changed from popularity to release date at this same URL.
        // Bypass cached genre pages while leaving text-search request behavior intact.
        ...(filter.kind === 'genre' ? { cache: 'no-store' as const } : {}),
      });
      if (!response.ok) {
        throw new Error(`Game catalog request failed with status ${response.status}`);
      }
      const data: RawgCatalogResponse = await response.json();
      if (!Array.isArray(data.games) || !data.pagination ||
          data.pagination.page !== page || typeof data.pagination.hasMore !== 'boolean') {
        throw new Error('Unexpected response from game catalog');
      }
      if (!isCurrent()) return;
      setGames((previous) => {
        const combined = page === 1 ? data.games : [...previous, ...data.games];
        const seen = new Set<string>();
        return combined.filter((game) => {
          const key = `${game.api_source}-${game.external_api_id}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
      });
      setPagination(data.pagination);
    } catch (err) {
      if (!isCurrent()) return;
      const message = err instanceof Error ? err.message : 'Unable to load games right now.';
      if (page === 1) setError(message);
      else setLoadMoreError(message);
    } finally {
      if (isCurrent()) {
        catalogBusy.current = false;
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, []);

  useEffect(() => {
    loadCatalog(INITIAL_FILTER);
    return () => catalogController.current?.abort();
  }, [loadCatalog]);

  const handleSearch = () => {
    const query = searchQuery.trim();
    if (query) {
      loadCatalog({ kind: 'search', query });
      return;
    }
    catalogController.current?.abort();
    catalogRequestId.current += 1;
    catalogBusy.current = false;
    setActiveFilter(null);
    setGames([]);
    setPagination(null);
    setError(null);
    setLoadMoreError(null);
    setLoading(false);
    setLoadingMore(false);
    setHasSearched(false);
  };

  const browseGenre = (genre: typeof GENRES[number]) => {
    setSearchQuery('');
    loadCatalog({ kind: 'genre', ...genre });
  };

  const loadMore = () => {
    if (catalogBusy.current || !activeFilter || !pagination?.hasMore) return;
    loadCatalog(activeFilter, pagination.page + 1);
  };

  const renderGenreButtons = (compact = false) =>
    (compact || showAllGenres ? GENRES : GENRES.slice(0, 6)).map((genre) => {
      const selected = activeFilter?.kind === 'genre' && activeFilter.slug === genre.slug;
      return (
        <CatalogButton
          key={genre.slug}
          style={compact ? [styles.genreChip, selected && styles.genreChipSelected]
            : selected ? styles.sidebarActiveItem : styles.sidebarItem}
          accessibilityRole="button"
          accessibilityState={{ selected }}
          onPress={() => browseGenre(genre)}
        >
          <Text style={selected ? styles.sidebarActiveText : styles.sidebarItemText}>
            {genre.label}
          </Text>
        </CatalogButton>
      );
    });

  const handleSelectGame = (game: RawgCatalogGame) => {
    detailsRequestId.current += 1;
    setGameDetails(null);
    setDetailsError(null);
    setDetailsLoading(true);
    setSelectedGame(game);
    onSelectGame?.(game);
  };

  const closeDetails = () => {
    detailsRequestId.current += 1;
    setSelectedGame(null);
    setGameDetails(null);
    setDetailsLoading(false);
    setDetailsError(null);
  };

  useEffect(() => {
    if (!selectedGame) return;

    const controller = new AbortController();
    const requestId = detailsRequestId.current;
    const isCurrent = () =>
      !controller.signal.aborted && requestId === detailsRequestId.current;

    const loadDetails = async () => {
      try {
        const response = await fetch(
          `${API_BASE_URL}/games/${encodeURIComponent(selectedGame.external_api_id)}`,
          { signal: controller.signal }
        );
        if (!response.ok) {
          throw new Error(`Game details failed with status ${response.status}`);
        }
        const data: RawgGameDetails = await response.json();
        if (isCurrent()) setGameDetails(data);
      } catch (err) {
        if (isCurrent()) {
          setDetailsError(
            err instanceof Error ? err.message : 'Unable to load game details.'
          );
        }
      } finally {
        if (isCurrent()) setDetailsLoading(false);
      }
    };

    loadDetails();
    return () => controller.abort();
  }, [selectedGame]);

  const openWebsite = async (website: string) => {
    const requestId = detailsRequestId.current;
    try {
      await Linking.openURL(website);
    } catch {
      if (requestId === detailsRequestId.current) {
        setDetailsError('Unable to open the official website.');
      }
    }
  };

  const formatReleaseDate = (date: string | null) => {
    if (!date) {
      return 'Release date unavailable';
    }

    const parsedDate = new Date(`${date}T00:00:00`);

    if (Number.isNaN(parsedDate.getTime())) {
      return date;
    }

    return parsedDate.toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  };

  const renderGameCard = ({ item }: { item: RawgCatalogGame }) => {
    return (
      <View
        style={[
          styles.cardColumn,
          numColumns === 1 && styles.cardColumnSingle,
        ]}
      >
        <CatalogButton
          style={styles.gameCard}
          card
          onPress={() => handleSelectGame(item)}
        >
          {(hover) => (
            <>
              <View style={styles.gameImageFrame}>
                {item.cover_image_url ? (
                  <Animated.Image
                    source={{ uri: item.cover_image_url }}
                    style={[
                      styles.gameImage,
                      !reduceMotion && { transform: [{ scale: hover.interpolate({
                        inputRange: [0, 1], outputRange: [1, 1.035],
                      }) }] },
                    ]}
                    resizeMode="cover"
                  />
                ) : (
                  <View style={[styles.gameImage, styles.imagePlaceholder]}>
                    <Text style={styles.placeholderIcon}>🎮</Text>
                    <Text style={styles.placeholderText}>No image available</Text>
                  </View>
                )}
              </View>

              <View style={styles.gameContent}>
                <Text style={styles.gameTitle} numberOfLines={2}>
                  {item.title}
                </Text>

                <Text style={styles.gameGenre} numberOfLines={1}>
                  {item.genre || 'Genre unavailable'}
                </Text>

                <Text style={styles.platformText} numberOfLines={2}>
                  {item.platforms || 'Platform information unavailable'}
                </Text>

                <View style={styles.cardFooter}>
                  <Text style={styles.releaseDate} numberOfLines={1}>
                    {formatReleaseDate(item.release_date)}
                  </Text>

                  <View style={styles.sourceBadge}>
                    <Text style={styles.sourceBadgeText}>RAWG</Text>
                  </View>
                </View>
              </View>
            </>
          )}
        </CatalogButton>
      </View>
    );
  };

  return (
    <ReduceMotionContext.Provider value={reduceMotion}>
      <SafeAreaView style={styles.safeArea}>
        <StatusBar barStyle="light-content" backgroundColor="#0B0B0D" />

        <View style={styles.page}>
          {/* Desktop sidebar */}
          {showSidebar && (
            <View style={styles.sidebar}>
              <Text style={styles.brand}>GameFinder</Text>

              <View style={styles.sidebarSection}>
                <Text style={styles.sidebarSectionTitle}>DISCOVER</Text>

                <CatalogButton style={styles.sidebarActiveItem}>
                  <Text style={styles.sidebarActiveText}>Browse Games</Text>
                </CatalogButton>

                <CatalogButton style={styles.sidebarItem}>
                  <Text style={styles.sidebarItemText}>Recommendations</Text>
                </CatalogButton>

                <CatalogButton style={styles.sidebarItem}>
                  <Text style={styles.sidebarItemText}>My Library</Text>
                </CatalogButton>
              </View>

              <ScrollView style={styles.sidebarGenres}>
                <View style={styles.sidebarSection}>
                  <Text style={styles.sidebarSectionTitle}>GENRES</Text>
                  {renderGenreButtons()}
                  <CatalogButton
                    style={styles.sidebarItem}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: showAllGenres }}
                    onPress={() => setShowAllGenres((value) => !value)}
                  >
                    <Text style={styles.genreToggleText}>
                      {showAllGenres ? 'Show Less' : 'Show More'}
                    </Text>
                  </CatalogButton>
                </View>
              </ScrollView>

              {onNavigateBack && (
                <CatalogButton
                  style={styles.backButton}
                  onPress={onNavigateBack}
                >
                  <Text style={styles.backButtonText}>← Back</Text>
                </CatalogButton>
              )}
            </View>
          )}

          {/* Main catalog */}
          <View style={styles.mainContent}>
            <FlatList
              key={numColumns}
              data={games}
              numColumns={numColumns}
              keyExtractor={(item) =>
                `${item.api_source}-${item.external_api_id}`
              }
              renderItem={renderGameCard}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.catalogContent}
              columnWrapperStyle={
                numColumns > 1 ? styles.columnWrapper : undefined
              }
              ListHeaderComponent={
                <View>
                  {!showSidebar && onNavigateBack && (
                    <CatalogButton
                      style={styles.mobileBackButton}
                      onPress={onNavigateBack}
                    >
                      <Text style={styles.backButtonText}>← Back</Text>
                    </CatalogButton>
                  )}

                  <View style={styles.hero}>
                    <Text style={styles.pageTitle}>Discover Games</Text>

                    <Text style={styles.pageSubtitle}>
                      Search and explore games from the RAWG catalog.
                    </Text>
                  </View>

                  <View style={styles.searchRow}>
                    <TextInput
                      style={styles.searchInput}
                      placeholder="Search games..."
                      placeholderTextColor="#71717A"
                      value={searchQuery}
                      onChangeText={setSearchQuery}
                      onSubmitEditing={handleSearch}
                      returnKeyType="search"
                      clearButtonMode="while-editing"
                    />

                    <CatalogButton
                      style={styles.searchButton}
                      onPress={handleSearch}
                    >
                      <Text style={styles.searchButtonText}>Search</Text>
                    </CatalogButton>
                  </View>

                  {!showSidebar && (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false}
                      style={styles.mobileGenres}>
                      {renderGenreButtons(true)}
                    </ScrollView>
                  )}

                  <View style={styles.resultsHeader}>
                    <View>
                      <Text style={styles.resultsTitle}>
                        {activeFilter?.kind === 'search'
                          ? `Results for "${activeFilter.query}"`
                          : activeFilter?.kind === 'genre'
                            ? `${activeFilter.label} Games`
                            : 'Explore Games'}
                      </Text>

                      {!loading && games.length > 0 && (
                        <Text style={styles.resultsCount}>
                          {games.length} games loaded{pagination ? ` of ${pagination.total.toLocaleString()} results` : ''}
                        </Text>
                      )}
                    </View>
                  </View>

                  {loading && (
                    <View style={styles.stateContainer}>
                      <ActivityIndicator size="large" color="#22C55E" />
                      <Text style={styles.stateText}>
                        Searching for games...
                      </Text>
                    </View>
                  )}

                  {error && !loading && (
                    <View style={styles.errorContainer}>
                      <Text style={styles.errorTitle}>
                        We couldn't load the games.
                      </Text>

                      <Text style={styles.errorText}>
                        {error}
                      </Text>

                      <CatalogButton
                        style={styles.retryButton}
                        onPress={() =>
                          activeFilter && loadCatalog(activeFilter)
                        }
                      >
                        <Text style={styles.retryButtonText}>
                          Try Again
                        </Text>
                      </CatalogButton>
                    </View>
                  )}
                </View>
              }
              ListFooterComponent={
                !loading && pagination?.hasMore ? (
                  <View style={styles.loadMoreContainer}>
                    {loadMoreError && (
                      <Text style={styles.detailsError} accessibilityRole="alert">
                        {loadMoreError}
                      </Text>
                    )}
                    <CatalogButton
                      style={[styles.loadMoreButton, loadingMore && styles.loadMoreDisabled]}
                      onPress={loadMore}
                      disabled={loadingMore}
                      accessibilityRole="button"
                    >
                      {loadingMore ? <ActivityIndicator color="#07110A" /> : (
                        <Text style={styles.searchButtonText}>
                          {loadMoreError ? 'Retry Load More' : 'Load More'}
                        </Text>
                      )}
                    </CatalogButton>
                  </View>
                ) : null
              }
              ListEmptyComponent={
                !loading && !error && hasSearched ? (
                  <View style={styles.stateContainer}>
                    <Text style={styles.emptyTitle}>No games found</Text>

                    <Text style={styles.stateText}>
                      Try another title or keyword.
                    </Text>
                  </View>
                ) : null
              }
            />
          </View>
        </View>

        {/* Game details */}
        <Modal
          visible={selectedGame !== null}
          transparent
          animationType={reduceMotion ? 'none' : 'fade'}
          onRequestClose={closeDetails}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.modalCard}>
              {selectedGame && (
                <ScrollView style={styles.modalScroll}>
                  {selectedGame.cover_image_url ? (
                    <Image
                      source={{ uri: selectedGame.cover_image_url }}
                      style={[styles.modalImage, { height: Math.min(240, height * 0.25) }]}
                      resizeMode="cover"
                    />
                  ) : (
                    <View
                      style={[
                        styles.modalImage,
                        { height: Math.min(240, height * 0.25) },
                        styles.imagePlaceholder,
                      ]}
                    >
                      <Text style={styles.placeholderIcon}>🎮</Text>
                    </View>
                  )}

                  <View style={styles.modalContent}>
                    <Text style={styles.modalTitle}>
                      {selectedGame.title}
                    </Text>

                    <Text style={styles.modalGenre}>
                      {selectedGame.genre || 'Genre unavailable'}
                    </Text>

                    <Text style={styles.modalLabel}>Platforms</Text>

                    <Text style={styles.modalValue}>
                      {selectedGame.platforms ||
                        'Platform information unavailable'}
                    </Text>

                    <Text style={styles.modalLabel}>Release Date</Text>

                    <Text style={styles.modalValue}>
                      {formatReleaseDate(selectedGame.release_date)}
                    </Text>

                    <Text style={styles.modalLabel}>Catalog Source</Text>

                    <Text style={styles.modalValue}>RAWG</Text>

                    {detailsLoading && (
                      <View style={styles.detailsLoading}>
                        <ActivityIndicator size="small" color="#22C55E" />
                        <Text style={styles.detailsLoadingText}>Loading game details...</Text>
                      </View>
                    )}

                    {detailsError && (
                      <Text style={styles.detailsError} accessibilityRole="alert">
                        {detailsError}
                      </Text>
                    )}

                    {gameDetails && (
                      <>
                        <Text style={styles.modalLabel}>Developer(s)</Text>
                        <Text style={styles.modalValue}>
                          {gameDetails.developers || 'Developer information unavailable'}
                        </Text>
                        <Text style={styles.modalLabel}>Publisher(s)</Text>
                        <Text style={styles.modalValue}>
                          {gameDetails.publishers || 'Publisher information unavailable'}
                        </Text>
                        {gameDetails.age_rating && (
                          <>
                            <Text style={styles.modalLabel}>Age Rating</Text>
                            <Text style={styles.modalValue}>{gameDetails.age_rating}</Text>
                          </>
                        )}
                        {gameDetails.metacritic !== null && (
                          <>
                            <Text style={styles.modalLabel}>Metacritic</Text>
                            <Text style={styles.modalValue}>{gameDetails.metacritic}/100</Text>
                          </>
                        )}
                        <Text style={styles.modalLabel}>About the Game</Text>
                        <GameDescription
                          key={gameDetails.external_api_id}
                          description={gameDetails.description}
                        />
                        {!!gameDetails.website.trim() && (
                          <CatalogButton
                            style={styles.websiteButton}
                            accessibilityRole="link"
                            onPress={() => openWebsite(gameDetails.website)}
                          >
                            <Text style={styles.websiteButtonText}>Official Website ↗</Text>
                          </CatalogButton>
                        )}
                      </>
                    )}

                    <View style={styles.modalNotice}>
                      <Text style={styles.modalNoticeText}>
                        Library saving will be enabled after this game is
                        connected to the application database.
                      </Text>
                    </View>

                    <CatalogButton
                      style={styles.closeButton}
                      onPress={closeDetails}
                    >
                      <Text style={styles.closeButtonText}>Close</Text>
                    </CatalogButton>
                  </View>
                </ScrollView>
              )}
            </View>
          </View>
        </Modal>
      </SafeAreaView>
    </ReduceMotionContext.Provider>
  );
}
