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
  StatusBar
} from 'react-native';
import GameCard from '../components/GameCard'; // Import the custom GameCard component for game entry rendering
import { MOCK_GAMES, CatalogDisplayGame } from '../mocks/mockGames'; // Array of template games and interface

interface CatalogScreenProps {
  /** Function Handler for game selection */
  onSelectGame?: (game: CatalogDisplayGame) => void;
  /** Function handler for returning to previous screen or page */
  onNavigateBack?: () => void;
}

/** Component state and rendering logic */
export default function CatalogScreen({ onSelectGame, onNavigateBack }: CatalogScreenProps) {
  /* State variables and mutators for search query and session time filter */
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sessionFilter, setSessionFilter] = useState<number | null>(null);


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
              <Text style={[styles.filterChipText, sessionFilter === null && styles.activeFilterChipText]}>
                All Times
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.filterChip, sessionFilter === 30 && styles.activeFilterChip]}
              onPress={() => setSessionFilter(30)}
            >
              <Text style={[styles.filterChipText, sessionFilter === 30 && styles.activeFilterChipText]}>
                ⏱ &lt; 30m
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.filterChip, sessionFilter === 45 && styles.activeFilterChip]}
              onPress={() => setSessionFilter(45)}
            >
              <Text style={[styles.filterChipText, sessionFilter === 45 && styles.activeFilterChipText]}>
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
                onPressDetails={(game) => {
                  if (onSelectGame) onSelectGame(game);
                  else alert(`Selected: ${game.title}`);
                }}
                onToggleBookmark={(id, saved) => {
                  console.log(`Game ${id} bookmark status:`, saved);
                }}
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
        </View>
      </SafeAreaView>
    );
}

/** Stylesheet for the Game Catalog screen */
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
});
