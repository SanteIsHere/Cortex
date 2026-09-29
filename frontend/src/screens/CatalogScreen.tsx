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
export default CatalogScreen({ onSelectGame, onNavigateBack }: ScreenCatalogProps) {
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

}
