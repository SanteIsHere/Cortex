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
