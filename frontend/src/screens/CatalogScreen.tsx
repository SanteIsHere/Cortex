/**
 * Game Catalog Screen
 *
 * Displays real game data retrieved from RAWG through
 * the application's Express backend.
 */

import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Image,
  Modal,
  SafeAreaView,
  StatusBar,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';

import { RawgCatalogGame } from '../types/rawg';
import { styles } from './CatalogScreen.styles';

interface CatalogScreenProps {
  authToken?: string | null;
  onSelectGame?: (game: RawgCatalogGame) => void;
  onNavigateBack?: () => void;
}

const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';

export default function CatalogScreen({
  onSelectGame,
  onNavigateBack,
}: CatalogScreenProps) {
  const { width } = useWindowDimensions();

  const [searchQuery, setSearchQuery] = useState('');
  const [games, setGames] = useState<RawgCatalogGame[]>([]);
  const [selectedGame, setSelectedGame] =
    useState<RawgCatalogGame | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);

  // Responsive layout
  const showSidebar = width >= 900;

  const numColumns =
    width >= 1300 ? 4 :
      width >= 950 ? 3 :
        width >= 600 ? 2 :
          1;

  /**
   * Search for games through our backend.
   * The frontend never communicates with RAWG directly.
   */
  const searchGames = useCallback(async (query: string) => {
    const cleanQuery = query.trim();

    if (!cleanQuery) {
      setGames([]);
      setError(null);
      setHasSearched(false);
      return;
    }

    setLoading(true);
    setError(null);
    setHasSearched(true);

    try {
      const response = await fetch(
        `${API_BASE_URL}/games/search?query=${encodeURIComponent(cleanQuery)}`
      );

      if (!response.ok) {
        throw new Error(`Game search failed with status ${response.status}`);
      }

      const data: RawgCatalogGame[] = await response.json();

      if (!Array.isArray(data)) {
        throw new Error('Unexpected response from game search');
      }

      setGames(data);
    } catch (err) {
      console.error('Catalog search error:', err);

      setGames([]);

      setError(
        err instanceof Error
          ? err.message
          : 'Unable to search for games right now.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  /**
   * Load a real set of games when the catalog first opens.
   *
   * This is only an initial catalog search until we add a dedicated
   * popular/trending backend endpoint.
   */
  useEffect(() => {
    searchGames('action');
  }, [searchGames]);

  const handleSearch = () => {
    searchGames(searchQuery);
  };

  const handleSelectGame = (game: RawgCatalogGame) => {
    setSelectedGame(game);
    onSelectGame?.(game);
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
        <TouchableOpacity
          style={styles.gameCard}
          activeOpacity={0.88}
          onPress={() => handleSelectGame(item)}
        >
          {item.cover_image_url ? (
            <Image
              source={{ uri: item.cover_image_url }}
              style={styles.gameImage}
              resizeMode="cover"
            />
          ) : (
            <View style={[styles.gameImage, styles.imagePlaceholder]}>
              <Text style={styles.placeholderIcon}>🎮</Text>
              <Text style={styles.placeholderText}>No image available</Text>
            </View>
          )}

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
        </TouchableOpacity>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="light-content" backgroundColor="#0B0B0D" />

      <View style={styles.page}>
        {/* Desktop sidebar */}
        {showSidebar && (
          <View style={styles.sidebar}>
            <Text style={styles.brand}>GameFinder</Text>

            <View style={styles.sidebarSection}>
              <Text style={styles.sidebarSectionTitle}>DISCOVER</Text>

              <TouchableOpacity style={styles.sidebarActiveItem}>
                <Text style={styles.sidebarActiveText}>Browse Games</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.sidebarItem}>
                <Text style={styles.sidebarItemText}>Recommendations</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.sidebarItem}>
                <Text style={styles.sidebarItemText}>My Library</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.sidebarSection}>
              <Text style={styles.sidebarSectionTitle}>GENRES</Text>

              <TouchableOpacity
                style={styles.sidebarItem}
                onPress={() => {
                  setSearchQuery('Action');
                  searchGames('Action');
                }}
              >
                <Text style={styles.sidebarItemText}>Action</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.sidebarItem}
                onPress={() => {
                  setSearchQuery('RPG');
                  searchGames('RPG');
                }}
              >
                <Text style={styles.sidebarItemText}>RPG</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.sidebarItem}
                onPress={() => {
                  setSearchQuery('Adventure');
                  searchGames('Adventure');
                }}
              >
                <Text style={styles.sidebarItemText}>Adventure</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.sidebarItem}
                onPress={() => {
                  setSearchQuery('Racing');
                  searchGames('Racing');
                }}
              >
                <Text style={styles.sidebarItemText}>Racing</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.sidebarItem}
                onPress={() => {
                  setSearchQuery('Strategy');
                  searchGames('Strategy');
                }}
              >
                <Text style={styles.sidebarItemText}>Strategy</Text>
              </TouchableOpacity>
            </View>

            {onNavigateBack && (
              <TouchableOpacity
                style={styles.backButton}
                onPress={onNavigateBack}
              >
                <Text style={styles.backButtonText}>← Back</Text>
              </TouchableOpacity>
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
                  <TouchableOpacity
                    style={styles.mobileBackButton}
                    onPress={onNavigateBack}
                  >
                    <Text style={styles.backButtonText}>← Back</Text>
                  </TouchableOpacity>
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

                  <TouchableOpacity
                    style={styles.searchButton}
                    onPress={handleSearch}
                    disabled={loading}
                  >
                    <Text style={styles.searchButtonText}>Search</Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.resultsHeader}>
                  <View>
                    <Text style={styles.resultsTitle}>
                      {searchQuery.trim()
                        ? `Results for "${searchQuery.trim()}"`
                        : 'Explore Games'}
                    </Text>

                    {!loading && games.length > 0 && (
                      <Text style={styles.resultsCount}>
                        {games.length} games found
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

                    <TouchableOpacity
                      style={styles.retryButton}
                      onPress={() =>
                        searchGames(searchQuery || 'action')
                      }
                    >
                      <Text style={styles.retryButtonText}>
                        Try Again
                      </Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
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
        animationType="fade"
        onRequestClose={() => setSelectedGame(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            {selectedGame && (
              <>
                {selectedGame.cover_image_url ? (
                  <Image
                    source={{ uri: selectedGame.cover_image_url }}
                    style={styles.modalImage}
                    resizeMode="cover"
                  />
                ) : (
                  <View
                    style={[
                      styles.modalImage,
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

                  <View style={styles.modalNotice}>
                    <Text style={styles.modalNoticeText}>
                      Library saving will be enabled after this game is
                      connected to the application database.
                    </Text>
                  </View>

                  <TouchableOpacity
                    style={styles.closeButton}
                    onPress={() => setSelectedGame(null)}
                  >
                    <Text style={styles.closeButtonText}>Close</Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}