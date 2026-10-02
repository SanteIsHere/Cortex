/**
 * This file defines the interface, component
 * state and rendering logic for the Game Catalog
 * screen of the application.
 */

import React, { useState, useMemo } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TextInput,
  FlatList,
  TouchableOpacity,
  SafeAreaView,
  StatusBar,
  Modal,
  Image,
  ScrollView,
} from 'react-native';
import GameCard from '../components/GameCard'; // Import the custom GameCard component for game entry rendering
import { MOCK_GAMES, CatalogDisplayGame } from '../mocks/mockGames'; // Array of template games and interface

export type LibraryStatus = 'backlog' | 'playing' | 'completed' | 'dropped';

interface CatalogScreenProps {
  /** Optional auth token for backend library synchronization */
  authToken?: string | null;
  /** Function Handler for game selection */
  onSelectGame?: (game: CatalogDisplayGame) => void;
  /** Function handler for returning to previous screen or page */
  onNavigateBack?: () => void;
  /** Custom handler for adding/removing games from the user's library */
  onToggleLibrary?: (
    gameId: number,
    isSaved: boolean,
    status: LibraryStatus
  ) => Promise<void> | void;
}

const STATUS_OPTIONS: { label: string; value: LibraryStatus }[] = [
  { label: 'Backlog', value: 'backlog' },
  { label: 'Playing', value: 'playing' },
  { label: 'Completed', value: 'completed' },
  { label: 'Dropped', value: 'dropped' },
];

/** Component state and rendering logic */
export default function CatalogScreen({
  authToken,
  onSelectGame,
  onNavigateBack,
  onToggleLibrary,
}: CatalogScreenProps) {
  /* State variables and mutators for search query and session time filter */
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sessionFilter, setSessionFilter] = useState<number | null>(null);

  // State to track the currently selected game for the details card modal
  const [selectedGame, setSelectedGame] = useState<CatalogDisplayGame | null>(null);

  // Map tracking games saved to library and their current status: { [gameId]: 'backlog' | 'playing' | ... }
  const [savedGamesMap, setSavedGamesMap] = useState<Map<number, LibraryStatus>>(new Map());

  /** Handler for filtered game searching */
  const filteredGames = useMemo(() => {
    return MOCK_GAMES.filter((game) => {
      const matchesSearch =
        game.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        game.genre.toLowerCase().includes(searchQuery.toLowerCase());

      const matchesSession =
        sessionFilter === null ||
        (game.avg_session_minutes && game.avg_session_minutes <= sessionFilter);

      return matchesSearch && matchesSession;
    });
  }, [searchQuery, sessionFilter]);

  /** Action: Add to or remove from Library */
  const handleToggleLibrary = async (gameId: number) => {
    const isCurrentlySaved = savedGamesMap.has(gameId);
    const nextSavedState = !isCurrentlySaved;

    // Optimistic state update
    setSavedGamesMap((prev) => {
      const updated = new Map(prev);
      if (nextSavedState) {
        updated.set(gameId, 'backlog');
      } else {
        updated.delete(gameId);
      }
      return updated;
    });

    try {
      if (onToggleLibrary) {
        await onToggleLibrary(gameId, nextSavedState, 'backlog');
      } else {
        const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
        const endpoint = `${baseUrl}/library${nextSavedState ? '' : `/${gameId}`}`;
        const res = await fetch(endpoint, {
          method: nextSavedState ? 'POST' : 'DELETE',
          headers: {
            'Content-Type': 'application/json',
            Authorization: authToken ? `Bearer ${authToken}` : '',
          },
          body: nextSavedState
            ? JSON.stringify({ game_id: gameId, status: 'backlog' })
            : undefined,
        });

        if (!res.ok) {
          console.warn(`[Mock Mode] Endpoint ${endpoint} returned status ${res.status}. Retaining local state.`);
        }
      }
    } catch (err) {
      console.warn('[Mock Mode] Backend unreachable. Keeping game state locally in session:', err);
      // Retain optimistic state during development
    }
  };

  /** Action: Change status tag for a saved title */
  const handleChangeStatus = async (gameId: number, newStatus: LibraryStatus) => {
    setSavedGamesMap((prev) => {
      const updated = new Map(prev);
      updated.set(gameId, newStatus);
      return updated;
    });

    try {
      const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
      await fetch(`${baseUrl}/library/${gameId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: authToken ? `Bearer ${authToken}` : '',
        },
        body: JSON.stringify({ status: newStatus }),
      });
    } catch (err) {
      console.warn('[Mock Mode] Failed to patch status on server. Retaining in local state:', err);
    }
  };

  const isModalGameSaved = selectedGame ? savedGamesMap.has(selectedGame.game_id) : false;
  const modalGameStatus = selectedGame
    ? savedGamesMap.get(selectedGame.game_id) || 'backlog'
    : 'backlog';

  /* =========== Component UI Logic ============== */
  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="light-content" backgroundColor="#090D16" />
      <View style={styles.container}>
        {/* Header Bar */}
        <View style={styles.header}>
          {onNavigateBack && (
            <TouchableOpacity onPress={onNavigateBack} style={styles.backButton}>
              <Text style={styles.backButtonText}>←</Text>
            </TouchableOpacity>
          )}
          <Text style={styles.headerTitle}>Game Catalog</Text>
        </View>

        {/* Search Input */}
        <View style={styles.searchWrapper}>
          <TextInput
            style={styles.searchInput}
            placeholder="Search titles, genres, or keywords..."
            placeholderTextColor="#64748B"
            value={searchQuery}
            onChangeText={setSearchQuery}
            clearButtonMode="while-editing"
          />
        </View>

        {/* Time Budget Quick Filters */}
        <View style={styles.filterRow}>
          <TouchableOpacity
            style={[styles.filterChip, sessionFilter === null && styles.activeFilterChip]}
            onPress={() => setSessionFilter(null)}
          >
            <Text
              style={[
                styles.filterChipText,
                sessionFilter === null && styles.activeFilterChipText,
              ]}
            >
              All Times
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.filterChip, sessionFilter === 30 && styles.activeFilterChip]}
            onPress={() => setSessionFilter(30)}
          >
            <Text
              style={[
                styles.filterChipText,
                sessionFilter === 30 && styles.activeFilterChipText,
              ]}
            >
              ⏱ &lt; 30m
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.filterChip, sessionFilter === 45 && styles.activeFilterChip]}
            onPress={() => setSessionFilter(45)}
          >
            <Text
              style={[
                styles.filterChipText,
                sessionFilter === 45 && styles.activeFilterChipText,
              ]}
            >
              ⏱ &lt; 45m
            </Text>
          </TouchableOpacity>
        </View>

        {/* Game Cards List */}
        <FlatList
          data={filteredGames}
          keyExtractor={(item) => item.game_id.toString()}
          renderItem={({ item }) => (
            <GameCard
              game={item}
              initialIsSaved={savedGamesMap.has(item.game_id)}
              onPressDetails={(game) => {
                setSelectedGame(game);
                if (onSelectGame) onSelectGame(game);
              }}
              onToggleLibrary={(gameId) => handleToggleLibrary(gameId)}
            />
          )}
          ListEmptyComponent={
            <View style={styles.emptyState}>
              <Text style={styles.emptyText}>No games match your current filter.</Text>
            </View>
          }
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
        />

        {/* Polished Game Details Card Modal */}
        <Modal
          visible={selectedGame !== null}
          transparent={true}
          animationType="fade"
          onRequestClose={() => setSelectedGame(null)}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.modalCard}>
              {selectedGame && (
                <>
                  {/* Modal Header & Cover */}
                  {selectedGame.cover_image_url ? (
                    <Image
                      source={{ uri: selectedGame.cover_image_url }}
                      style={styles.modalImage}
                      resizeMode="cover"
                    />
                  ) : (
                    <View style={[styles.modalImage, styles.modalImagePlaceholder]}>
                      <Text style={{ color: '#64748B', fontSize: 24 }}>🎮</Text>
                    </View>
                  )}

                  <ScrollView style={styles.modalBody} showsVerticalScrollIndicator={false}>
                    <View style={styles.modalHeaderRow}>
                      <Text style={styles.modalTitle} numberOfLines={1}>
                        {selectedGame.title}
                      </Text>
                      {selectedGame.rating && (
                        <Text style={styles.modalRating}>★ {selectedGame.rating.toFixed(1)}</Text>
                      )}
                    </View>

                    <Text style={styles.modalGenre}>{selectedGame.genre}</Text>

                    {/* Status Tag Selector */}
                    <Text style={styles.sectionHeader}>Library Status</Text>
                    <View style={styles.statusPillsRow}>
                      {STATUS_OPTIONS.map((opt) => {
                        const isSelected = isModalGameSaved && modalGameStatus === opt.value;
                        return (
                          <TouchableOpacity
                            key={opt.value}
                            style={[
                              styles.statusPill,
                              isSelected && styles.statusPillSelected,
                            ]}
                            onPress={() => {
                              if (!isModalGameSaved) {
                                handleToggleLibrary(selectedGame.game_id);
                              }
                              handleChangeStatus(selectedGame.game_id, opt.value);
                            }}
                          >
                            <Text
                              style={[
                                styles.statusPillText,
                                isSelected && styles.statusPillTextSelected,
                              ]}
                            >
                              {opt.label}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>

                    {/* Quick Stats Grid */}
                    <View style={styles.statsContainer}>
                      <View style={styles.statBox}>
                        <Text style={styles.statLabel}>Avg Session</Text>
                        <Text style={styles.statValue}>
                          {selectedGame.avg_session_minutes ?? 'N/A'}m
                        </Text>
                      </View>
                      <View style={styles.statBox}>
                        <Text style={styles.statLabel}>Main Story</Text>
                        <Text style={styles.statValue}>
                          {selectedGame.avg_completion_hours ?? 'N/A'}h
                        </Text>
                      </View>
                      <View style={styles.statBox}>
                        <Text style={styles.statLabel}>Difficulty</Text>
                        <Text style={styles.statValue}>{selectedGame.difficulty}</Text>
                      </View>
                    </View>

                    {/* Platforms */}
                    <Text style={styles.sectionHeader}>Supported Platforms</Text>
                    <Text style={styles.metadataText}>{selectedGame.platforms}</Text>

                    {/* Description */}
                    <Text style={styles.sectionHeader}>Overview</Text>
                    <Text style={styles.descriptionText}>
                      {selectedGame.description || 'No description provided.'}
                    </Text>

                    {/* Release & Dev Metadata */}
                    <View style={styles.metaRow}>
                      <Text style={styles.metaSubtext}>
                        Developer: {selectedGame.developer || 'N/A'}
                      </Text>
                      <Text style={styles.metaSubtext}>
                        Rating: {selectedGame.age_rating || 'N/A'}
                      </Text>
                    </View>
                  </ScrollView>

                  {/* Modal Footer Actions */}
                  <View style={styles.modalFooter}>
                    <TouchableOpacity
                      style={[
                        styles.modalLibraryButton,
                        isModalGameSaved ? styles.modalRemoveBtn : styles.modalAddBtn,
                      ]}
                      onPress={() => handleToggleLibrary(selectedGame.game_id)}
                    >
                      <Text style={styles.modalLibraryButtonText}>
                        {isModalGameSaved ? 'Remove from Library' : '+ Add to Library'}
                      </Text>
                    </TouchableOpacity>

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
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#090D16',
  },
  container: {
    flex: 1,
    paddingHorizontal: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
  },
  backButton: {
    paddingRight: 12,
  },
  backButtonText: {
    color: '#818CF8',
    fontSize: 22,
    fontWeight: 'bold',
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#F8FAFC',
  },
  searchWrapper: {
    marginVertical: 8,
  },
  searchInput: {
    backgroundColor: '#1E293B',
    borderColor: '#334155',
    borderWidth: 1,
    borderRadius: 8,
    paddingVertical: 10,
    paddingHorizontal: 14,
    color: '#F8FAFC',
    fontSize: 14,
  },
  filterRow: {
    flexDirection: 'row',
    gap: 8,
    marginVertical: 8,
  },
  filterChip: {
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 20,
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#334155',
  },
  activeFilterChip: {
    backgroundColor: '#4F46E5',
    borderColor: '#6366F1',
  },
  filterChipText: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '600',
  },
  activeFilterChipText: {
    color: '#FFFFFF',
  },
  listContent: {
    paddingTop: 8,
    paddingBottom: 24,
  },
  emptyState: {
    paddingVertical: 40,
    alignItems: 'center',
  },
  emptyText: {
    color: '#64748B',
    fontSize: 14,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 393,
    maxHeight: '82%',
    backgroundColor: '#1E293B',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#334155',
    overflow: 'hidden',
  },
  modalImage: {
    width: '100%',
    height: 150,
    backgroundColor: '#0F172A',
  },
  modalImagePlaceholder: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalBody: {
    padding: 18,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#F8FAFC',
    flex: 1,
    marginRight: 8,
  },
  modalRating: {
    color: '#FBBF24',
    fontSize: 14,
    fontWeight: 'bold',
  },
  modalGenre: {
    fontSize: 13,
    color: '#94A3B8',
    marginBottom: 12,
  },
  statusPillsRow: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 14,
  },
  statusPill: {
    flex: 1,
    paddingVertical: 6,
    paddingHorizontal: 6,
    borderRadius: 6,
    backgroundColor: '#0F172A',
    borderWidth: 1,
    borderColor: '#334155',
    alignItems: 'center',
  },
  statusPillSelected: {
    backgroundColor: '#4F46E5',
    borderColor: '#6366F1',
  },
  statusPillText: {
    fontSize: 11,
    color: '#94A3B8',
    fontWeight: '600',
  },
  statusPillTextSelected: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  statsContainer: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 16,
  },
  statBox: {
    flex: 1,
    backgroundColor: '#0F172A',
    borderColor: '#334155',
    borderWidth: 1,
    borderRadius: 8,
    padding: 8,
    alignItems: 'center',
  },
  statLabel: {
    fontSize: 10,
    color: '#64748B',
    textTransform: 'uppercase',
    fontWeight: '600',
    marginBottom: 2,
  },
  statValue: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#38BDF8',
  },
  sectionHeader: {
    fontSize: 11,
    fontWeight: '700',
    color: '#818CF8',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginTop: 6,
    marginBottom: 6,
  },
  metadataText: {
    color: '#CBD5E1',
    fontSize: 13,
    marginBottom: 8,
  },
  descriptionText: {
    color: '#94A3B8',
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 12,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#334155',
    marginBottom: 12,
  },
  metaSubtext: {
    fontSize: 11,
    color: '#64748B',
  },
  modalFooter: {
    borderTopWidth: 1,
    borderTopColor: '#334155',
  },
  modalLibraryButton: {
    paddingVertical: 10,
    alignItems: 'center',
  },
  modalAddBtn: {
    backgroundColor: '#4F46E5',
  },
  modalRemoveBtn: {
    backgroundColor: '#7F1D1D',
  },
  modalLibraryButtonText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13,
  },
  closeButton: {
    backgroundColor: '#334155',
    paddingVertical: 10,
    alignItems: 'center',
  },
  closeButtonText: {
    color: '#CBD5E1',
    fontWeight: '600',
    fontSize: 13,
  },
});
