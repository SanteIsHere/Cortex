import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  FlatList,
  ActivityIndicator,
  StyleSheet,
  ScrollView,
  Platform,
  Modal,
  Pressable,
  useWindowDimensions,
  type AccessibilityRole,
  type AccessibilityState,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { gameDetailsUrl, gameSource } from '../utils/gameSource';
import { colors } from '../themes/colors';
import CoverArt from '../components/CoverArt';
import Decorative from '../components/Decorative';
import { formatPlaytime, getDifficultyBadge, getEstimatedSessionTime} from '../components/GameCard';
import { API_BASE_URL } from '../services/apiConfig';

/**
 * Drop-in replacement for TouchableOpacity that adds web hover feedback.
 * - `hoverStyle` is applied while the pointer is over the element (default: subtle indigo highlight)
 * - nothing happens on hover while `disabled`
 */
interface HoverTouchableProps {
  style?: any;
  hoverStyle?: any;
  disabled?: boolean;
  onPress?: (e: any) => void;
  accessibilityLabel?: string;
  accessibilityRole?: AccessibilityRole;
  accessibilityState?: AccessibilityState;
  children?: React.ReactNode;
}

function HoverTouchable({ style, hoverStyle, disabled, children, ...rest }: HoverTouchableProps) {
  return (
    <Pressable
      accessibilityRole="button"
      {...rest}
      disabled={disabled}
      style={({ hovered, pressed }: any) => [
        styles.hoverBase,
        style,
        hovered && !disabled && (hoverStyle || styles.hoverDefault),
        pressed && !disabled && styles.pressedState,
      ]}
    >
      {children}
    </Pressable>
  );
}

// Horizontally scrollable on narrow screens so the filter pills take one row.
function ToggleRow({ compact, children }: { compact: boolean; children: React.ReactNode }) {
  if (!compact) return <View style={styles.filterTogglesRow}>{children}</View>;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.filterTogglesScroll}
      contentContainerStyle={styles.filterTogglesScrollContent}
    >
      {children}
    </ScrollView>
  );
}

export type LibraryStatus = 'backlog' | 'playing' | 'completed' | 'dropped';

interface CatalogGame {
  external_api_id: string;
  api_source?: 'igdb' | 'rawg';
  title: string;
  genre: string;
  platforms: string;
  cover_image_url: string | null;
  release_date: string | null;
  playtime?: number;
  age_rating?: string | null;
  difficulty?: string | null;
  rating?: number | null;
  rawg_rating?: number | null;
}

interface DetailedGame extends CatalogGame {
  description?: string;
  developers?: string;
}


interface CatalogScreenProps {
  authToken: string | null;
  onNavigateBack: () => void;
  onNavigateToChat?: () => void;
  onNavigateToLibrary?: () => void;
  onRequireAuth?: () => void;
}

const GENRE_LIST = [
  'All Genres',
  'Action',
  'Adventure',
  'RPG',
  'Shooter',
  'Strategy',
  'Sports',
  'Racing',
  'Puzzle',
  'Indie',
  'Platformer',
  'Fighting',
];

// Note: 'All Genres' intentionally has no slug - it omits the genre filter entirely.
const GENRE_SLUGS: Record<string, string> = {
  'Action': 'action',
  'Adventure': 'adventure',
  'RPG': 'role-playing-games-rpg',
  'Shooter': 'shooter',
  'Strategy': 'strategy',
  'Sports': 'sports',
  'Racing': 'racing',
  'Puzzle': 'puzzle',
  'Indie': 'indie',
  'Platformer': 'platformer',
  'Fighting': 'fighting',
};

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

const RATING_FILTERS = [
  { label: 'All Ratings', value: 'All' },
  { label: '★ 4.5+', value: '4.5' },
  { label: '★ 4.0+', value: '4.0' },
  { label: '★ 3.5+', value: '3.5' },
  { label: '★ 3.0+', value: '3.0' },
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

function sanitizeNumericId(val: string | number): string {
  const str = String(val).replace(/^[^\d]+/, '').trim();
  const match = str.match(/\d+/);
  return match ? match[0] : '101';
}

function parsePlatforms(platforms: any): { label: string; icon: string }[] {
  let list: string[] = [];
  if (Array.isArray(platforms)) {
    list = platforms.map((p) => (typeof p === 'string' ? p : p?.platform?.name || p?.name || ''));
  } else if (typeof platforms === 'string') {
    list = platforms.split(',').map((s) => s.trim());
  }

  const seen = new Set<string>();
  const badges: { label: string; icon: string }[] = [];

  for (const raw of list) {
    if (!raw) continue;
    const lower = raw.toLowerCase();
    let badge: { label: string; icon: string } | null = null;
    if (lower.includes('pc') || lower.includes('windows') || lower.includes('linux')) {
      badge = { label: 'PC', icon: '💻' };
    } else if (lower.includes('playstation 5') || lower === 'ps5') {
      badge = { label: 'PS5', icon: '🎮' };
    } else if (lower.includes('playstation 4') || lower === 'ps4') {
      badge = { label: 'PS4', icon: '🎮' };
    } else if (lower.includes('playstation') || lower.includes('ps')) {
      badge = { label: 'PlayStation', icon: '🎮' };
    } else if (lower.includes('series') || lower.includes('xbox one') || lower.includes('xbox')) {
      badge = { label: 'Xbox', icon: '🎮' };
    } else if (lower.includes('switch') || lower.includes('nintendo') || lower.includes('3ds') || lower.includes('ds')) {
      badge = { label: 'Nintendo', icon: '🕹️' };
    } else if (lower.includes('ios') || lower.includes('iphone') || lower.includes('ipad')) {
      badge = { label: 'iOS', icon: '📱' };
    } else if (lower.includes('android')) {
      badge = { label: 'Android', icon: '📱' };
    }

    if (badge && !seen.has(badge.label)) {
      seen.add(badge.label);
      badges.push(badge);
    }
  }

  return badges.slice(0, 3);
}

function matchesPlatformFilter(platformStr: string = '', filter: string): boolean {
  if (filter === 'All') return true;
  const pLower = platformStr.toLowerCase();
  const fLower = filter.toLowerCase();

  if (fLower === 'playstation') {
    return pLower.includes('playstation') || pLower.includes('ps');
  }
  if (fLower === 'xbox') {
    return pLower.includes('xbox');
  }
  if (fLower === 'nintendo') {
    return (
      pLower.includes('nintendo') ||
      pLower.includes('switch') ||
      pLower.includes('wii') ||
      pLower.includes('ds') ||
      pLower.includes('3ds') ||
      pLower.includes('game boy') ||
      pLower.includes('gamecube') ||
      pLower.includes('n64')
    );
  }
  if (fLower === 'pc') {
    return pLower.includes('pc') || pLower.includes('windows') || pLower.includes('linux');
  }
  return pLower.includes(fLower);
}

// Target card width (px) for the catalog grid: large enough to read the banner art,
// small enough to fit 5-6 cards per row on a desktop screen.
const CATALOG_CARD_TARGET_WIDTH = 280;

// Below this width the filter sidebar becomes a slide-over drawer instead of a column.
const COMPACT_CATALOG_WIDTH = 768;

export default function CatalogScreen({
  authToken,
  onNavigateBack,
  onNavigateToChat,
  onNavigateToLibrary,
  onRequireAuth,
}: CatalogScreenProps) {
  const [games, setGames] = useState<CatalogGame[]>([]);
  // Filters start hidden; the "Filters" button opens them.
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(false);

  // Fit as many columns as the screen allows so cards stay close to the Home screen's
  // card size (~220px) instead of stretching across 3-4 fixed columns.
  const { width: windowWidth } = useWindowDimensions();
  const isCompact = windowWidth < COMPACT_CATALOG_WIDTH;
  // On compact screens the sidebar overlays the grid, so it takes no width from it.
  const sidebarWidth = isSidebarOpen && !isCompact ? Math.min(240, Math.max(190, windowWidth * 0.18)) : 0;
  const gridWidth = windowWidth - sidebarWidth - 32;
  const numColumns = Platform.OS === 'web' ? Math.max(2, Math.floor(gridWidth / CATALOG_CARD_TARGET_WIDTH)) : 2;

  // Filter States
  const [selectedGenre, setSelectedGenre] = useState<string>('All Genres');
  const [selectedPlatform, setSelectedPlatform] = useState<string>('All');
  const [selectedDifficulty, setSelectedDifficulty] = useState<string>('All');
  const [selectedRating, setSelectedRating] = useState<string>('All');
  const [playtimeFilter, setPlaytimeFilter] = useState<string>('');
  const [excludeAdult, setExcludeAdult] = useState<boolean>(true);
  const [officialOnly, setOfficialOnly] = useState<boolean>(true);

  // Search State
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [activeSearch, setActiveSearch] = useState<string>('');

  // Pagination State
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [hasPrev, setHasPrev] = useState<boolean>(false);

  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Modal State
  const [selectedGame, setSelectedGame] = useState<DetailedGame | null>(null);
  const [modalLoading, setModalLoading] = useState<boolean>(false);
  const [savedStatus, setSavedStatus] = useState<LibraryStatus | null>(null);

  const [savedExternalIds, setSavedExternalIds] = useState<Set<string>>(new Set());
  const [togglingIds, setTogglingIds] = useState<Set<string>>(new Set());

  const fetchUserLibraryIds = async () => {
    if (!authToken) {
      setSavedExternalIds(new Set());
      return;
    }
    const baseUrl = API_BASE_URL;
    try {
      const res = await fetch(`${baseUrl}/library`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        const ids = new Set<string>();
        (data.library || []).forEach((item: any) => {
          const extId = String(item.external_api_id || item.game?.external_api_id || '');
          if (extId) ids.add(extId);
        });
        setSavedExternalIds(ids);
      }
    } catch (err) {
      console.warn('Failed to fetch library IDs:', err);
    }
  };

  const fetchCatalogGames = async () => {
    setIsLoading(true);
    setErrorMsg(null);
    const baseUrl = API_BASE_URL;

    try {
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
      if (activeSearch.trim()) {
        params.set('query', activeSearch.trim());
        endpoint = `${baseUrl}/games/search?${params.toString()}`;
      } else {
        // "All Genres" omits the genre param so the backend returns games from every genre
        if (selectedGenre !== 'All Genres') {
          params.set('genres', GENRE_SLUGS[selectedGenre] || selectedGenre.toLowerCase());
        }
        endpoint = `${baseUrl}/games?${params.toString()}`;
      }

      const res = await fetch(endpoint);
      if (!res.ok) {
        throw new Error(`Catalog request failed with status ${res.status}`);
      }
      const data = await res.json();
      const rawList: CatalogGame[] = data.games || [];

      let filtered = rawList;
      if (selectedRating !== 'All') {
        const minRating = parseFloat(selectedRating);
        if (!isNaN(minRating)) {
          filtered = filtered.filter((g) => {
            const score = g.rawg_rating ?? g.rating;
            return typeof score === 'number' && score >= minRating;
          });
        }
      }

      if (selectedPlatform !== 'All') {
        filtered = filtered.filter((g) => matchesPlatformFilter(g.platforms, selectedPlatform));
      }

      if (selectedDifficulty !== 'All') {
        filtered = filtered.filter(
          (g) => (g.difficulty || 'Medium').toLowerCase() === selectedDifficulty.toLowerCase()
        );
      }

      setGames(filtered);
      setHasMore(data.pagination?.hasMore || false);
      setHasPrev(data.pagination?.hasPrev || false);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to load catalog games.');
      setGames([]);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchUserLibraryIds();
  }, [authToken]);

  useEffect(() => {
    fetchCatalogGames();
  }, [
    selectedGenre,
    selectedPlatform,
    selectedDifficulty,
    selectedRating,
    excludeAdult,
    officialOnly,
    playtimeFilter,
    activeSearch,
    currentPage,
  ]);

  const handleSearchSubmit = () => {
    setCurrentPage(1);
    setActiveSearch(searchQuery.trim());
  };

  const handleResetFilters = () => {
    setSearchQuery('');
    setActiveSearch('');
    setSelectedGenre('All Genres');
    setSelectedPlatform('All');
    setSelectedDifficulty('All');
    setSelectedRating('All');
    setPlaytimeFilter('');
    setExcludeAdult(true);
    setOfficialOnly(true);
    setCurrentPage(1);
  };

  // Bumped on every open so a late /games/:id response can't reopen a closed modal
  // or overwrite a different game that was opened while it was loading.
  const detailsRequest = useRef(0);

  const handleOpenDetails = async (gameSummary: CatalogGame) => {
    const request = ++detailsRequest.current;
    setSelectedGame({
      ...gameSummary,
      description: 'Loading detailed game information...',
    });
    setSavedStatus(savedExternalIds.has(String(gameSummary.external_api_id)) ? 'backlog' : null);
    setModalLoading(true);

    try {
      const baseUrl = API_BASE_URL;
      const res = await fetch(gameDetailsUrl(baseUrl, gameSummary.external_api_id, gameSource(gameSummary)));
      if (res.ok) {
        const fullDetails = await res.json();
        if (request !== detailsRequest.current) return;
        // prev is null if the user closed the modal while details were loading; keep it closed.
        setSelectedGame((prev) => (prev ? { ...prev, ...fullDetails } : prev));
      }
    } catch {
      // Retain card summary on lookup failure
    } finally {
      if (request === detailsRequest.current) setModalLoading(false);
    }
  };

  const handleSaveToLibrary = async (status: LibraryStatus = 'backlog') => {
    if (!authToken) {
      setSelectedGame(null);
      if (onRequireAuth) onRequireAuth();
      return;
    }

    if (!selectedGame) return;
    setSavedStatus(status);

    try {
      const baseUrl = API_BASE_URL;
      const numericId = sanitizeNumericId(selectedGame.external_api_id);
      await fetch(`${baseUrl}/library`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          status,
          game: {
            id: numericId,
            api_source: gameSource(selectedGame),
            name: selectedGame.title,
            description_raw: selectedGame.description || null,
            background_image: selectedGame.cover_image_url || null,
            cover_image_url: selectedGame.cover_image_url || null,
            released: selectedGame.release_date || null,
            playtime: selectedGame.playtime || null,
            rating: selectedGame.rawg_rating ?? selectedGame.rating ?? null,
            rawg_rating: selectedGame.rawg_rating ?? selectedGame.rating ?? null,
            genres: selectedGame.genre
              ? selectedGame.genre.split(', ').map((name) => ({ name }))
              : [{ name: 'Action' }],
            platforms: selectedGame.platforms
              ? selectedGame.platforms.split(', ').map((name) => ({ platform: { name } }))
              : [{ platform: { name: 'PC' } }],
          },
        }),
      });

      setSavedExternalIds((prev) => new Set(prev).add(String(selectedGame.external_api_id)));
    } catch (err) {
      console.warn('Failed to save to library:', err);
    }
  };

  const handleRemoveFromLibrary = async () => {
    if (!authToken || !selectedGame) return;
    const extId = String(selectedGame.external_api_id);

    try {
      const baseUrl = API_BASE_URL;
      const libRes = await fetch(`${baseUrl}/library`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (libRes.ok) {
        const libData = await libRes.json();
        const entry = (libData.library || []).find(
          (item: any) => String(item.external_api_id || item.game?.external_api_id) === extId
        );
        if (entry?.game_id) {
          await fetch(`${baseUrl}/library/${entry.game_id}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${authToken}` },
          });
          setSavedExternalIds((prev) => {
            const next = new Set(prev);
            next.delete(extId);
            return next;
          });
          setSavedStatus(null);
        }
      }
    } catch (err) {
      console.warn('Failed to remove from library:', err);
    }
  };

  // Quick add / remove directly from a catalog card
  const handleToggleLibrary = async (item: CatalogGame) => {
    if (!authToken) {
      onRequireAuth?.();
      return;
    }

    const extId = String(item.external_api_id);
    if (togglingIds.has(extId)) return;

    setTogglingIds((prev) => new Set(prev).add(extId));
    const baseUrl = API_BASE_URL;
    const headers = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${authToken}`,
    };

    try {
      if (savedExternalIds.has(extId)) {
        const libRes = await fetch(`${baseUrl}/library`, { headers });
        if (libRes.ok) {
          const libData = await libRes.json();
          const entry = (libData.library || []).find(
            (g: any) => String(g.external_api_id || g.game?.external_api_id) === extId
          );
          if (entry?.game_id) {
            const delRes = await fetch(`${baseUrl}/library/${entry.game_id}`, {
              method: 'DELETE',
              headers,
            });
            if (delRes.ok) {
              setSavedExternalIds((prev) => {
                const next = new Set(prev);
                next.delete(extId);
                return next;
              });
            }
          }
        }
      } else {
        const res = await fetch(`${baseUrl}/library`, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            status: 'backlog',
            game: {
              id: sanitizeNumericId(extId),
              api_source: gameSource(item),
              name: item.title,
              background_image: item.cover_image_url || null,
              cover_image_url: item.cover_image_url || null,
              released: item.release_date || null,
              playtime: item.playtime || null,
              rating: item.rawg_rating ?? item.rating ?? null,
              rawg_rating: item.rawg_rating ?? item.rating ?? null,
              genres: item.genre
                ? item.genre.split(', ').map((name) => ({ name }))
                : [{ name: 'Action' }],
              platforms: item.platforms
                ? item.platforms.split(', ').map((name) => ({ platform: { name } }))
                : [{ platform: { name: 'PC' } }],
            },
          }),
        });
        if (res.ok) {
          setSavedExternalIds((prev) => new Set(prev).add(extId));
        }
      }
    } catch (err) {
      console.warn('Failed to toggle library from catalog card:', err);
    } finally {
      setTogglingIds((prev) => {
        const next = new Set(prev);
        next.delete(extId);
        return next;
      });
    }
  };

  const handleLibraryClick = () => {
    if (!authToken) {
      onRequireAuth?.();
    } else {
      onNavigateToLibrary?.();
    }
  };

  const searchField = (
    <View style={styles.searchInputWrap}>
      <TextInput
        accessibilityLabel="Search games"
        style={styles.searchInput}
        placeholder="Search games..."
        placeholderTextColor={colors.textSubtle}
        value={searchQuery}
        onChangeText={setSearchQuery}
        onSubmitEditing={handleSearchSubmit}
        returnKeyType="search"
      />
      {searchQuery.length > 0 && (
        <HoverTouchable
          accessibilityLabel="Clear search"
          onPress={() => setSearchQuery('')}
          style={styles.clearSearchBtn}
          hoverStyle={styles.clearSearchBtnHover}
        >
          <Text style={styles.clearSearchIcon}>✕</Text>
        </HoverTouchable>
      )}
    </View>
  );

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.container}>
        {/* Top Header */}
        <View style={styles.topHeader}>
          <HoverTouchable
            accessibilityLabel="Back"
            onPress={onNavigateBack}
            style={styles.backButton}
            hoverStyle={styles.backHover}
          >
            <Text style={styles.backButtonText}>‹ Back</Text>
          </HoverTouchable>
          <Text accessibilityRole="header" style={styles.pageTitle}>Discovery Catalog</Text>
          <View style={{ width: 48 }} />
        </View>

        <View style={styles.contentLayout}>
          {/* Constrained 18% Left Sidebar */}
          {isSidebarOpen && isCompact && (
            // Tap-outside-to-close for pointer users; screen reader users get the Done button
            <Pressable
              style={styles.drawerBackdrop}
              onPress={() => setIsSidebarOpen(false)}
              accessible={false}
              focusable={false}
            />
          )}
          {isSidebarOpen && (
            <View style={[styles.sidebarContainer, isCompact && styles.sidebarDrawer]}>
              <ScrollView style={styles.sidebarScroll} showsVerticalScrollIndicator={false}>
                <View style={styles.sidebarTitleRow}>
                  <Text accessibilityRole="header" style={styles.brandTitle}>{isCompact ? 'Filters' : 'The Cortex'}</Text>
                  {isCompact && (
                    <View style={styles.drawerActions}>
                      <HoverTouchable style={styles.resetBtn} onPress={handleResetFilters}>
                        <Text style={styles.resetBtnText}>Reset</Text>
                      </HoverTouchable>
                      <HoverTouchable
                        style={styles.drawerDoneBtn}
                        onPress={() => setIsSidebarOpen(false)}
                        accessibilityLabel="Close filters"
                      >
                        <Text style={styles.drawerDoneText}>Done</Text>
                      </HoverTouchable>
                    </View>
                  )}
                </View>

                <Text accessibilityRole="header" style={styles.navHeading}>DISCOVER</Text>
                <HoverTouchable
                  style={[styles.navItem, styles.navItemActive]}
                  hoverStyle={styles.navItemHover}
                >
                  <Text style={[styles.navText, styles.navTextActive]}>Browse Games</Text>
                </HoverTouchable>

                {onNavigateToChat && (
                  <HoverTouchable
                    style={styles.navItem}
                    onPress={onNavigateToChat}
                    hoverStyle={styles.navItemHover}
                  >
                    <Text style={styles.navText}>Recommendations</Text>
                  </HoverTouchable>
                )}

                <HoverTouchable
                  style={styles.navItem}
                  onPress={handleLibraryClick}
                  hoverStyle={styles.navItemHover}
                  accessibilityLabel={authToken ? 'My Library' : 'My Library (sign in required)'}
                >
                  <Text style={styles.navText}>
                    {authToken ? 'My Library' : 'My Library 🔒'}
                  </Text>
                </HoverTouchable>

                {/* Minimum Rating Filters */}
                <Text accessibilityRole="header" style={[styles.navHeading, { marginTop: 18 }]}>MINIMUM RATING</Text>
                <View style={styles.pillStack}>
                  {RATING_FILTERS.map((rf) => {
                    const isSelected = selectedRating === rf.value;
                    return (
                      <HoverTouchable
                        accessibilityRole="radio"
                        accessibilityState={{ checked: isSelected }}
                        accessibilityLabel={rf.label}
                        key={rf.value}
                        style={[styles.smallPill, isSelected && styles.smallPillActive]}
                        hoverStyle={isSelected ? styles.hoverActive : styles.hoverDefault}
                        onPress={() => {
                          setCurrentPage(1);
                          setSelectedRating(rf.value);
                        }}
                      >
                        <Text
                          style={[
                            styles.smallPillText,
                            isSelected && styles.smallPillTextActive,
                          ]}
                        >
                          {isSelected ? `✓ ${rf.label}` : rf.label}
                        </Text>
                      </HoverTouchable>
                    );
                  })}
                </View>

                {/* Platform Filters */}
                <Text accessibilityRole="header" style={[styles.navHeading, { marginTop: 18 }]}>PLATFORMS</Text>
                <View style={styles.chipsWrap}>
                  {PLATFORM_FILTERS.map((plat) => {
                    const isSelected = selectedPlatform === plat;
                    return (
                      <HoverTouchable
                        accessibilityRole="radio"
                        accessibilityState={{ checked: isSelected }}
                        accessibilityLabel={plat}
                        key={plat}
                        style={[styles.smallChip, isSelected && styles.smallChipActive]}
                        hoverStyle={isSelected ? styles.hoverActive : styles.hoverDefault}
                        onPress={() => {
                          setCurrentPage(1);
                          setSelectedPlatform(plat);
                        }}
                      >
                        <Text
                          style={[
                            styles.smallChipText,
                            isSelected && styles.smallChipTextActive,
                          ]}
                        >
                          {isSelected ? `✓ ${plat}` : plat}
                        </Text>
                      </HoverTouchable>
                    );
                  })}
                </View>

                {/* Difficulty Filters */}
                <Text accessibilityRole="header" style={[styles.navHeading, { marginTop: 18 }]}>DIFFICULTY</Text>
                <View style={styles.chipsWrap}>
                  {DIFFICULTY_FILTERS.map((diff) => {
                    const isSelected = selectedDifficulty === diff;
                    return (
                      <HoverTouchable
                        accessibilityRole="radio"
                        accessibilityState={{ checked: isSelected }}
                        accessibilityLabel={diff}
                        key={diff}
                        style={[styles.smallChip, isSelected && styles.smallChipActive]}
                        hoverStyle={isSelected ? styles.hoverActive : styles.hoverDefault}
                        onPress={() => {
                          setCurrentPage(1);
                          setSelectedDifficulty(diff);
                        }}
                      >
                        <Text
                          style={[
                            styles.smallChipText,
                            isSelected && styles.smallChipTextActive,
                          ]}
                        >
                          {isSelected ? `✓ ${diff}` : diff}
                        </Text>
                      </HoverTouchable>
                    );
                  })}
                </View>

                {/* Genre Selection */}
                <Text accessibilityRole="header" style={[styles.navHeading, { marginTop: 18 }]}>GENRES</Text>
                <View style={styles.genreListScroll}>
                  {GENRE_LIST.map((genre) => {
                    const isSelected = selectedGenre === genre;
                    return (
                      <HoverTouchable
                        accessibilityRole="radio"
                        accessibilityState={{ checked: isSelected }}
                        accessibilityLabel={genre}
                        key={genre}
                        style={[styles.genreItem, isSelected && styles.genreItemActive]}
                        hoverStyle={isSelected ? styles.hoverActive : styles.hoverDefault}
                        onPress={() => {
                          setSearchQuery('');
                          setActiveSearch('');
                          setSelectedGenre(genre);
                          setCurrentPage(1);
                        }}
                      >
                        <Text
                          style={[
                            styles.genreText,
                            isSelected && styles.genreTextActive,
                          ]}
                        >
                          {isSelected ? `✓ ${genre}` : genre}
                        </Text>
                      </HoverTouchable>
                    );
                  })}
                </View>

                <HoverTouchable
                  accessibilityLabel="Back"
                  onPress={onNavigateBack}
                  style={styles.backBtn}
                  hoverStyle={styles.backHover}
                >
                  <Text style={styles.backBtnText}>‹ Back</Text>
                </HoverTouchable>
                <View style={{ height: 32 }} />
              </ScrollView>
            </View>
          )}

          {/* Main Content Pane */}
          <View style={[styles.mainPane, isCompact && styles.mainPaneCompact]}>
            {/* The top bar already says "Discovery Catalog", so phones skip this intro */}
            {!isCompact && (
              <>
                <Text accessibilityRole="header" style={styles.mainHeading}>Discover Games</Text>
                <Text style={styles.mainSub}>Search and explore games across the catalog.</Text>
              </>
            )}

            {/* Search Bar Row with Hamburger Toggle */}
            <View style={[styles.searchBarRow, isCompact && styles.searchBarRowCompact]}>
              {/* Hamburger Sidebar Toggle */}
              <HoverTouchable
                style={[styles.hamburgerBtn, isSidebarOpen && styles.hamburgerBtnActive]}
                hoverStyle={isSidebarOpen ? styles.hoverActive : styles.hoverDefault}
                onPress={() => setIsSidebarOpen((prev) => !prev)}
                accessibilityLabel={isSidebarOpen ? 'Hide filters' : 'Show filters'}
                accessibilityState={{ expanded: isSidebarOpen }}
              >
                <Text style={[styles.hamburgerIcon, isCompact && styles.hamburgerIconCompact]}>
                  {isSidebarOpen ? '◀' : '☰'}
                </Text>
                {!isCompact && (
                  <Text style={styles.hamburgerText}>{isSidebarOpen ? 'Hide' : 'Filters'}</Text>
                )}
              </HoverTouchable>

              {searchField}

              <HoverTouchable
                style={styles.searchBtn}
                onPress={handleSearchSubmit}
                hoverStyle={styles.searchBtnHover}
              >
                <Text style={styles.searchBtnText}>Search</Text>
              </HoverTouchable>

              {/* On phones, Reset lives in the filters drawer to keep this to one row */}
              {!isCompact && (
                <HoverTouchable style={styles.resetBtn} onPress={handleResetFilters}>
                  <Text style={styles.resetBtnText}>Reset</Text>
                </HoverTouchable>
              )}
            </View>

            {/* Content Filters (SFW, Official, Playtimes) */}
            <ToggleRow compact={isCompact}>
              <HoverTouchable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: excludeAdult }}
                accessibilityLabel="Safe for work only"
                style={[styles.togglePill, excludeAdult && styles.togglePillActive]}
                hoverStyle={excludeAdult ? styles.hoverActive : styles.hoverDefault}
                onPress={() => {
                  setExcludeAdult(!excludeAdult);
                  setCurrentPage(1);
                }}
              >
                <Text style={[styles.toggleText, excludeAdult && styles.toggleTextActive]}>
                  {excludeAdult ? '🛡️ SFW Only' : '⚠️ NSFW Visible'}
                </Text>
              </HoverTouchable>

              <HoverTouchable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: officialOnly }}
                accessibilityLabel="Official releases only"
                style={[styles.togglePill, officialOnly && styles.togglePillActive]}
                hoverStyle={officialOnly ? styles.hoverActive : styles.hoverDefault}
                onPress={() => {
                  setOfficialOnly(!officialOnly);
                  setCurrentPage(1);
                }}
              >
                <Text style={[styles.toggleText, officialOnly && styles.toggleTextActive]}>
                  {officialOnly ? '🏆 Official Releases' : '👾 Fan Games Included'}
                </Text>
              </HoverTouchable>

              {PLAYTIME_FILTERS.map((pt) => {
                const isSelected = playtimeFilter === pt.value;
                return (
                  <HoverTouchable
                    key={pt.label}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: isSelected }}
                    accessibilityLabel={pt.label.replace(/^[^\w]+/, '')}
                    style={[styles.togglePill, isSelected && styles.togglePillActive]}
                    hoverStyle={isSelected ? styles.hoverActive : styles.hoverDefault}
                    onPress={() => {
                      setPlaytimeFilter(pt.value);
                      setCurrentPage(1);
                    }}
                  >
                    <Text style={[styles.toggleText, isSelected && styles.toggleTextActive]}>
                      {pt.label}
                    </Text>
                  </HoverTouchable>
                );
              })}
            </ToggleRow>

            {/* Active Header Title */}
            <View style={styles.resultsHeaderRow}>
              <Text accessibilityRole="header" style={styles.genreHeading}>
                {activeSearch
                  ? `Search Results for "${activeSearch}"`
                  : selectedGenre === 'All Genres'
                  ? 'All Games'
                  : `${selectedGenre} Games`}
              </Text>
              <View style={styles.activeFiltersGroup}>
                {selectedPlatform !== 'All' && (
                  <Text style={styles.activeFilterNote}>🎮 {selectedPlatform}</Text>
                )}
                {selectedDifficulty !== 'All' && (
                  <Text style={styles.activeFilterNote}>⚡ {selectedDifficulty}</Text>
                )}
                {selectedRating !== 'All' && (
                  <Text style={styles.activeFilterNote}>★ {selectedRating}+</Text>
                )}
              </View>
            </View>

            {/* Games Grid (3 cols when open, 4 cols when maximized) */}
            {isLoading ? (
              <View style={styles.centerBox}>
                <ActivityIndicator accessibilityLabel="Loading" size="large" color={colors.primary} />
                <Text style={styles.loadingText}>Fetching more games...</Text>
              </View>
            ) : errorMsg ? (
              <View style={styles.errorBox}>
                <Text accessibilityRole="alert" style={styles.errorText}>{errorMsg}</Text>
                <HoverTouchable
                  style={styles.retryBtn}
                  onPress={fetchCatalogGames}
                  hoverStyle={styles.retryBtnHover}
                >
                  <Text style={styles.retryText}>Try Again</Text>
                </HoverTouchable>
              </View>
            ) : games.length === 0 ? (
              <View style={styles.centerBox}>
                <Text accessibilityRole="header" style={styles.emptyTitle}>No Games Found</Text>
                <Text style={styles.emptySub}>
                  Try adjusting your search terms, difficulty, or relaxing the rating filter.
                </Text>
              </View>
            ) : (
              <FlatList
                key={`catalog-grid-${numColumns}`}
                data={games}
                numColumns={numColumns}
                keyExtractor={(item) => String(item.external_api_id)}
                contentContainerStyle={styles.gridContent}
                style={styles.flatList}
                renderItem={({ item }) => {
                  const score = item.rawg_rating ?? item.rating;
                  const diffInfo = getDifficultyBadge(item.difficulty);
                  const platformsList = parsePlatforms(item.platforms);
                  const sessionTime = getEstimatedSessionTime(item.playtime, item.genre);
                  const totalCompletion = formatPlaytime(item.playtime);
                  const isSaved = savedExternalIds.has(String(item.external_api_id));
                  const isToggling = togglingIds.has(String(item.external_api_id));

                  return (
                    <View
                      style={[
                        styles.cardWrapper,
                        { flex: 1 / numColumns, maxWidth: `${100 / numColumns}%` },
                      ]}
                    >
                      <Pressable
                        accessible={false}
                        focusable={false}
                        style={({ hovered }: any) => [
                          styles.gameCard,
                          hovered && styles.gameCardHover,
                        ]}
                        onPress={() => handleOpenDetails(item)}
                      >
                        {item.cover_image_url ? (
                          <CoverArt uri={item.cover_image_url} style={styles.cardCover} />
                        ) : (
                          <View style={[styles.cardCover, styles.placeholderCover]}>
                            <Text aria-hidden style={{ fontSize: 24 }}>🎮</Text>
                          </View>
                        )}

                        <View style={styles.cardHeaderRow}>
                          <Text style={styles.cardTitle} numberOfLines={1}>
                            {item.title}
                          </Text>
                          {typeof score === 'number' && score > 0 ? (
                            <View style={styles.cardRatingBadge}>
                              <Text style={styles.cardRatingText}>★ {Number(score).toFixed(1)}</Text>
                            </View>
                          ) : null}
                        </View>

                        <Text style={styles.cardMeta} numberOfLines={1}>
                          {item.genre || 'Action'}
                        </Text>

                        {/* Tags Row */}
                        <View style={styles.cardTagsRow}>
                          <View style={[styles.cardTag, { backgroundColor: diffInfo.bg }]}>
                            <Text style={[styles.cardTagText, { color: diffInfo.color }]}>
                              <Decorative>{diffInfo.icon} </Decorative>{diffInfo.label}
                            </Text>
                          </View>

                          <View style={styles.cardTag}>
                            <Text style={[styles.cardTagText, { color: colors.accentSky }]}>
                              <Decorative>⏱ </Decorative>~{sessionTime} session
                            </Text>
                          </View>

                          <View style={styles.cardTag}>
                            <Text style={[styles.cardTagText, { color: colors.warning }]}>
                              ⌛ {totalCompletion}
                            </Text>
                          </View>

                          {platformsList.map((p) => (
                            <View key={p.label} style={styles.cardTag}>
                              <Text style={styles.cardTagText}>
                                <Decorative>{p.icon} </Decorative>{p.label}
                              </Text>
                            </View>
                          ))}
                        </View>

                        {/* Details + Library Actions */}
                        <View style={styles.cardActionsRow}>
                          <Pressable
                            accessibilityLabel={`View details for ${item.title}`}
                            accessibilityRole="button"
                            style={({ hovered }: any) => [
                              styles.cardDetailsBtn,
                              hovered && styles.cardDetailsBtnHover,
                            ]}
                            onPress={(e: any) => {
                              e?.stopPropagation?.();
                              handleOpenDetails(item);
                            }}
                          >
                            <Text style={styles.cardDetailsBtnText}>Details</Text>
                          </Pressable>

                          <Pressable
                            accessibilityLabel={isSaved ? `Remove ${item.title} from library` : `Add ${item.title} to library`}
                            accessibilityRole="button"
                            style={({ hovered }: any) => [
                              styles.cardLibraryBtn,
                              isSaved
                                ? styles.cardLibraryBtnSaved
                                : styles.cardLibraryBtnUnsaved,
                              hovered &&
                                (isSaved
                                  ? styles.cardLibraryBtnSavedHover
                                  : styles.cardLibraryBtnUnsavedHover),
                            ]}
                            disabled={isToggling}
                            onPress={(e: any) => {
                              e?.stopPropagation?.();
                              handleToggleLibrary(item);
                            }}
                          >
                            {isToggling ? (
                              <ActivityIndicator accessibilityLabel="Loading" size="small" color={colors.white} />
                            ) : (
                              <Text
                                style={[
                                  styles.cardLibraryBtnText,
                                  isSaved && styles.cardLibraryBtnSavedText,
                                ]}
                              >
                                {isSaved ? 'Remove' : '+ Library'}
                              </Text>
                            )}
                          </Pressable>
                        </View>
                      </Pressable>
                    </View>
                  );
                }}
              />
            )}

            {/* Pagination Controls */}
            <View style={[styles.paginationRow, isCompact && styles.paginationRowCompact]}>
              <HoverTouchable
                accessibilityLabel="Previous page"
                style={[styles.pageBtn, (!hasPrev || currentPage === 1) && styles.pageBtnDisabled]}
                disabled={!hasPrev || currentPage === 1 || isLoading}
                onPress={() => setCurrentPage((p) => Math.max(1, p - 1))}
              >
                <Text style={styles.pageBtnText}>‹ Previous</Text>
              </HoverTouchable>

              <Text style={styles.pageIndicator}>Page {currentPage}</Text>

              <HoverTouchable
                accessibilityLabel="Next page"
                style={[styles.pageBtn, !hasMore && styles.pageBtnDisabled]}
                disabled={!hasMore || isLoading}
                onPress={() => setCurrentPage((p) => p + 1)}
              >
                <Text style={styles.pageBtnText}>Next ›</Text>
              </HoverTouchable>
            </View>
          </View>
        </View>

        {/* Details Modal */}
        {selectedGame && (() => {
          const score = selectedGame.rawg_rating ?? selectedGame.rating;
          const diffInfo = getDifficultyBadge(selectedGame.difficulty);
          const sessionTime = getEstimatedSessionTime(selectedGame.playtime, selectedGame.genre);
          const totalCompletion = formatPlaytime(selectedGame.playtime);

          return (
            <Modal visible transparent animationType="fade" onRequestClose={() => setSelectedGame(null)}>
              <View style={styles.modalBackdrop}>
                <View style={styles.modalContent}>
                  <View style={styles.modalHeaderRow}>
                    <Text accessibilityRole="header" style={styles.modalTitle} numberOfLines={1}>
                      {selectedGame.title}
                    </Text>
                    <HoverTouchable
                      accessibilityLabel="Close"
                      onPress={() => setSelectedGame(null)}
                      style={styles.modalCloseBtn}
                      hoverStyle={styles.modalCloseBtnHover}
                    >
                      <Text style={styles.modalCloseText}>✕</Text>
                    </HoverTouchable>
                  </View>

                  <ScrollView style={{ maxHeight: 460 }} showsVerticalScrollIndicator={false}>
                    {selectedGame.cover_image_url ? (
                      <CoverArt uri={selectedGame.cover_image_url} style={styles.modalCover} />
                    ) : null}

                    {modalLoading ? (
                      <ActivityIndicator accessibilityLabel="Loading" size="small" color={colors.primary} style={{ marginVertical: 8 }} />
                    ) : null}

                    {/* Community Score & Difficulty Pill Row */}
                    <View style={styles.modalScoreDiffRow}>
                      {typeof score === 'number' && score > 0 ? (
                        <View style={styles.modalRatingRow}>
                          <Text style={styles.modalRatingText}>
                            ★ {Number(score).toFixed(1)} / 5
                          </Text>
                          <Text style={styles.modalRatingSource}>Community Score</Text>
                        </View>
                      ) : null}

                      <View style={[styles.modalDiffPill, { backgroundColor: diffInfo.bg }]}>
                        <Text style={[styles.modalDiffText, { color: diffInfo.color }]}>
                          <Decorative>{diffInfo.icon} </Decorative>{diffInfo.label} Difficulty
                        </Text>
                      </View>
                    </View>

                    {/* Time Commitment Section */}
                    <Text style={styles.modalSectionLabel}>Time Commitment</Text>
                    <View style={styles.modalTimeCommitmentRow}>
                      <View style={styles.modalTimeBox}>
                        <Text style={styles.modalTimeBoxLabel}>ESTIMATED SESSION</Text>
                        <Text style={styles.modalTimeBoxValue}><Decorative>⏱ </Decorative>~{sessionTime}</Text>
                        <Text style={styles.modalTimeBoxSub}>Typical play sitting</Text>
                      </View>
                      <View style={styles.modalTimeBox}>
                        <Text style={styles.modalTimeBoxLabel}>TOTAL COMPLETION</Text>
                        <Text style={styles.modalTimeBoxValue}>⌛ {totalCompletion}</Text>
                        <Text style={styles.modalTimeBoxSub}>Main storyline</Text>
                      </View>
                    </View>

                    <Text style={styles.modalSectionLabel}>Genres</Text>
                    <Text style={styles.modalBodyText}>{selectedGame.genre || 'Action'}</Text>

                    <Text style={styles.modalSectionLabel}>Platforms</Text>
                    <Text style={styles.modalBodyText}>{selectedGame.platforms || 'Multiplatform'}</Text>

                    {selectedGame.description ? (
                      <>
                        <Text style={styles.modalSectionLabel}>Overview</Text>
                        <Text style={styles.modalBodyText}>{selectedGame.description}</Text>
                      </>
                    ) : null}

                    {authToken ? (
                      <>
                        <Text style={styles.modalSectionLabel}>Set Library Status</Text>
                        <View style={styles.statusPillGroup}>
                          {STATUS_OPTIONS.map((opt) => {
                            const isSelected = savedStatus === opt.value;
                            return (
                              <HoverTouchable
                                accessibilityRole="radio"
                                accessibilityState={{ checked: isSelected }}
                                accessibilityLabel={opt.label}
                                key={opt.value}
                                style={[styles.statusPill, isSelected && styles.statusPillSelected]}
                                hoverStyle={isSelected ? styles.hoverActive : styles.hoverDefault}
                                onPress={() => handleSaveToLibrary(opt.value)}
                              >
                                <Text
                                  style={[
                                    styles.statusPillText,
                                    isSelected && styles.statusPillTextSelected,
                                  ]}
                                >
                                  {isSelected ? `✓ ${opt.label}` : opt.label}
                                </Text>
                              </HoverTouchable>
                            );
                          })}
                        </View>

                        {savedStatus && (
                          <HoverTouchable
                            accessibilityLabel="Remove from Library"
                            style={styles.removeBtn}
                            onPress={handleRemoveFromLibrary}
                            hoverStyle={styles.removeBtnHover}
                          >
                            <Text style={styles.removeBtnText}>🗑 Remove from Library</Text>
                          </HoverTouchable>
                        )}
                      </>
                    ) : (
                      <HoverTouchable
                        accessibilityLabel="Sign in to add to library"
                        style={styles.guestStatusPrompt}
                        onPress={() => {
                          setSelectedGame(null);
                          onRequireAuth?.();
                        }}
                      >
                        <Text style={styles.guestPromptText}>
                          🔒 <Text style={{ color: colors.linkText, fontWeight: 'bold' }}>Sign in</Text> to add to library
                        </Text>
                      </HoverTouchable>
                    )}
                  </ScrollView>
                </View>
              </View>
            </Modal>
          );
        })()}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background, width: '100%', height: '100%' },
  container: { flex: 1, backgroundColor: colors.background, width: '100%', height: '100%' },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.surface,
    backgroundColor: colors.sidebarBackground,
  },
  backButton: { padding: 4 },
  backButtonText: { color: colors.linkText, fontSize: 13, fontWeight: '600' },
  pageTitle: { color: colors.textPrimary, fontSize: 17, fontWeight: 'bold' },

  contentLayout: { flex: 1, flexDirection: 'row', width: '100%', height: '100%' },

  sidebarContainer: {
    width: '18%',
    minWidth: 190,
    maxWidth: 240,
    flexGrow: 0,
    flexShrink: 0,
    height: '100%',
    backgroundColor: colors.sidebarBackground,
    borderRightWidth: 1,
    borderRightColor: colors.surface,
  },
  // Compact: slide-over drawer above the grid
  sidebarDrawer: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    width: '85%',
    minWidth: 0,
    maxWidth: 320,
    zIndex: 20,
    elevation: 12,
  },
  drawerBackdrop: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    zIndex: 10,
    elevation: 11,
  },
  sidebarTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 18,
  },
  drawerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  drawerDoneBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: colors.primary,
  },
  drawerDoneText: { color: colors.white, fontSize: 13, fontWeight: '700' },
  sidebarScroll: {
    flex: 1,
    padding: 14,
  },
  brandTitle: { color: colors.textPrimary, fontSize: 20, fontWeight: 'bold' },
  navHeading: {
    color: colors.textSubtle,
    fontSize: 10,
    fontWeight: 'bold',
    marginBottom: 8,
    letterSpacing: 0.8,
  },
  navItem: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8, marginBottom: 4 },
  navItemActive: { backgroundColor: colors.surface },
  navText: { color: colors.textMuted, fontSize: 13, fontWeight: '500' },
  navTextActive: { color: colors.textPrimary, fontWeight: 'bold' },

  pillStack: { gap: 4, marginBottom: 6 },
  smallPill: {
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 6,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  smallPillActive: { backgroundColor: colors.primarySubtle, borderColor: colors.primaryLight },
  smallPillText: { color: colors.textMuted, fontSize: 11, fontWeight: '600' },
  smallPillTextActive: { color: colors.badgeText, fontWeight: 'bold' },

  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginBottom: 8 },
  smallChip: {
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 6,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  smallChipActive: { backgroundColor: colors.primary, borderColor: colors.primaryLight },
  smallChipText: { color: colors.textMuted, fontSize: 10, fontWeight: '600' },
  smallChipTextActive: { color: colors.white, fontWeight: 'bold' },

  genreListScroll: { gap: 2 },
  genreItem: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 6,
    marginBottom: 2,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  genreItemActive: { backgroundColor: colors.primarySubtle, borderColor: colors.primaryLight },
  genreText: { color: colors.textMuted, fontSize: 12 },
  genreTextActive: { color: colors.badgeText, fontWeight: 'bold' },
  backBtn: { marginTop: 14, paddingVertical: 8 },
  backBtnText: { color: colors.linkText, fontSize: 13, fontWeight: '600' },

  mainPane: { flex: 1, padding: 18, height: '100%', overflow: 'hidden' },
  mainPaneCompact: { padding: 14 },
  mainHeading: { color: colors.textPrimary, fontSize: 24, fontWeight: 'bold' },
  mainSub: { color: colors.textMuted, fontSize: 13, marginTop: 2, marginBottom: 14 },

  searchBarRow: { flexDirection: 'row', gap: 8, marginBottom: 10, alignItems: 'center' },
  searchBarRowCompact: { alignItems: 'stretch' },
  hamburgerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    cursor: 'pointer',
  } as any,
  hamburgerBtnActive: {
    backgroundColor: colors.primarySubtle,
    borderColor: colors.primaryLight,
  },
  hamburgerIcon: { color: colors.textPrimary, fontSize: 12 },
  hamburgerIconCompact: { fontSize: 15 },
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
  searchInput: {
    flex: 1,
    paddingVertical: 8,
    color: colors.white,
    fontSize: 13,
  },
  clearSearchIcon: { color: colors.textSubtle, fontSize: 14, padding: 4 },
  searchBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 8,
    cursor: 'pointer',
  } as any,
  searchBtnText: { color: colors.white, fontWeight: 'bold', fontSize: 13 },
  resetBtn: {
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    cursor: 'pointer',
  } as any,
  resetBtnText: { color: colors.textBody, fontSize: 12, fontWeight: '600' },

  filterTogglesRow: { flexDirection: 'row', gap: 8, marginBottom: 12, flexWrap: 'wrap' },
  filterTogglesScroll: { flexGrow: 0, flexShrink: 0, marginBottom: 10 },
  filterTogglesScrollContent: { flexDirection: 'row', gap: 8 },
  togglePill: {
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  togglePillActive: { backgroundColor: colors.primarySubtle, borderColor: colors.primaryLight },
  toggleText: { color: colors.textMuted, fontSize: 11, fontWeight: '600' },
  toggleTextActive: { color: colors.badgeText },

  resultsHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  genreHeading: { color: colors.textPrimary, fontSize: 16, fontWeight: 'bold' },
  activeFiltersGroup: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  activeFilterNote: {
    color: colors.ratingYellow,
    fontSize: 11,
    fontWeight: '700',
    backgroundColor: colors.primarySubtle,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },

  flatList: { flex: 1 },
  gridContent: { paddingBottom: 16 },

  cardWrapper: { padding: 4 },

  gameCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: 8,
    padding: 8,
    borderWidth: 1,
    borderColor: colors.border,
    cursor: 'pointer',
    transitionProperty: 'transform, border-color, box-shadow',
    transitionDuration: '180ms',
  } as any,
  gameCardHover: {
    borderColor: colors.linkText,
    transform: [{ translateY: -3 }],
    boxShadow: '0 8px 20px rgba(0, 0, 0, 0.45)',
  } as any,

  // Catalog art is mostly portrait box covers. A 4:3 frame keeps it large, and the
  // frame scales with the card instead of a fixed 115px height that cropped it.
  cardCover: {
    width: '100%',
    aspectRatio: 4 / 3,
    borderRadius: 6,
    backgroundColor: colors.surfaceModal,
  },
  placeholderCover: { justifyContent: 'center', alignItems: 'center' },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 6,
    gap: 4,
  },
  cardTitle: { color: colors.textPrimary, fontSize: 12, fontWeight: 'bold', flex: 1 },
  cardRatingBadge: {
    backgroundColor: colors.primarySubtle,
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.primaryLight,
  },
  cardRatingText: { color: colors.ratingYellow, fontSize: 10, fontWeight: 'bold' },
  cardMeta: { color: colors.textMuted, fontSize: 10, marginTop: 2 },

  cardTagsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 6, alignItems: 'center' },
  cardTag: {
    backgroundColor: colors.surfaceModal,
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardTagText: { fontSize: 9, fontWeight: '600', color: colors.textBody },

  cardActionsRow: { flexDirection: 'row', gap: 8, marginTop: 8 },
  cardDetailsBtn: {
    flex: 1,
    backgroundColor: colors.surfaceModal,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 6,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  cardDetailsBtnHover: {
    backgroundColor: colors.border,
    borderColor: colors.linkText,
  } as any,
  cardDetailsBtnText: { color: colors.textPrimary, fontSize: 11, fontWeight: '600' },
  cardLibraryBtn: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  cardLibraryBtnUnsaved: { backgroundColor: colors.primary },
  cardLibraryBtnUnsavedHover: { backgroundColor: colors.primaryHover } as any,
  cardLibraryBtnSaved: {
    backgroundColor: colors.dangerBg,
    borderWidth: 1,
    borderColor: colors.danger,
  },
  cardLibraryBtnSavedHover: { backgroundColor: colors.dangerBgHover } as any,
  cardLibraryBtnText: { color: colors.white, fontSize: 11, fontWeight: '700' },
  cardLibraryBtnSavedText: { color: colors.dangerText },

  centerBox: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingVertical: 40 },
  loadingText: { color: colors.textMuted, marginTop: 12, fontSize: 13 },
  emptyTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: 'bold', marginBottom: 4 },
  emptySub: { color: colors.textMuted, fontSize: 13, textAlign: 'center', maxWidth: 360 },

  errorBox: {
    backgroundColor: colors.surface,
    padding: 20,
    borderRadius: 10,
    alignItems: 'center',
    marginTop: 20,
  },
  errorText: { color: colors.danger, marginBottom: 10 },
  retryBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 6,
  },
  retryText: { color: colors.white, fontWeight: 'bold' },

  paginationRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 16,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: colors.surface,
  },
  // Keeps the buttons clear of the floating Vector chat button
  paginationRowCompact: { justifyContent: 'flex-start', gap: 10, paddingRight: 72 },
  pageBtn: {
    backgroundColor: colors.surface,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.border,
  },
  pageBtnDisabled: { opacity: 0.4 },
  pageBtnText: { color: colors.textPrimary, fontSize: 12, fontWeight: 'bold' },
  pageIndicator: { color: colors.textMuted, fontSize: 12 },

  // ---- Shared hover / press feedback ----
  hoverBase: { cursor: 'pointer', transitionDuration: '150ms' } as any,
  hoverDefault: { borderColor: colors.linkText, backgroundColor: colors.surfaceHover } as any,
  hoverActive: { borderColor: colors.linkText, transform: [{ translateY: -1 }] } as any,
  pressedState: { opacity: 0.85 },
  backHover: { backgroundColor: colors.surface, transform: [{ translateX: -2 }] } as any,
  navItemHover: { backgroundColor: colors.surfaceHover } as any,
  searchBtnHover: {
    backgroundColor: colors.primaryHover,
    transform: [{ translateY: -1 }],
    boxShadow: '0 4px 12px rgba(99, 102, 241, 0.45)',
  } as any,
  retryBtnHover: { backgroundColor: colors.primaryHover } as any,
  removeBtnHover: { backgroundColor: colors.dangerBgHover } as any,
  clearSearchBtn: { borderRadius: 10 },
  clearSearchBtnHover: { backgroundColor: colors.surfaceHover } as any,
  modalCloseBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.surface,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalCloseBtnHover: { backgroundColor: colors.danger, transform: [{ scale: 1.15 }] } as any,

  modalBackdrop: {
    flex: 1,
    backgroundColor: colors.overlayModal,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalContent: {
    width: '100%',
    maxWidth: 450,
    backgroundColor: colors.surfaceModal,
    borderRadius: 14,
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
  modalTitle: { color: colors.white, fontSize: 18, fontWeight: 'bold', flex: 1 },
  modalCloseText: { color: colors.textPrimary, fontSize: 13, fontWeight: 'bold' },
  modalCover: { width: '100%', aspectRatio: 16 / 9, borderRadius: 8, marginBottom: 12 },

  modalScoreDiffRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  modalRatingRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  modalRatingText: { color: colors.ratingYellow, fontWeight: 'bold', fontSize: 14 },
  modalRatingSource: { color: colors.textMuted, fontSize: 12 },

  modalDiffPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.border,
  },
  modalDiffText: { fontSize: 11, fontWeight: '700' },

  modalSectionLabel: {
    color: colors.linkText,
    fontSize: 11,
    fontWeight: 'bold',
    marginTop: 10,
    marginBottom: 4,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  modalBodyText: { color: colors.textBody, fontSize: 13, lineHeight: 18 },

  modalTimeCommitmentRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 6,
  },
  modalTimeBox: {
    flex: 1,
    backgroundColor: colors.surface,
    padding: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
  },
  modalTimeBoxLabel: {
    color: colors.textSubtle,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  modalTimeBoxValue: {
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: 'bold',
    marginTop: 2,
  },
  modalTimeBoxSub: {
    color: colors.textMuted,
    fontSize: 10,
    marginTop: 2,
  },

  statusPillGroup: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  statusPill: {
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  statusPillSelected: { backgroundColor: colors.primary, borderColor: colors.linkText },
  statusPillText: { color: colors.textMuted, fontSize: 12, fontWeight: '600' },
  statusPillTextSelected: { color: colors.white },
  removeBtn: {
    marginTop: 12,
    backgroundColor: colors.dangerBg,
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
  },
  removeBtnText: { color: colors.dangerText, fontWeight: 'bold', fontSize: 12 },
  guestStatusPrompt: {
    backgroundColor: colors.surface,
    padding: 12,
    borderRadius: 8,
    marginTop: 14,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  guestPromptText: { color: colors.textMuted, fontSize: 12 },
});
