/*
This module defines an interface for Game cards
and a function to render Game cards in the catalog.

Its parent is the game catalog screen
*/
import React, { useState } from 'react';
import {
  StyleSheet, Text, View, Image,
  TouchableOpacity
} from 'react-native';
import { CatalogDisplayGame } from '../mocks/mockGames'; // Interface for game catalog entries

/**
 * Interface to define expected Game card properties
 * and the signature for actions
 */
interface GameCardProps {
  /** The game to display */
  game: CatalogDisplayGame;
  /** Function (signature only) to determine what action to take on interaction with game card*/
  onPressDetails?: (game: CatalogDisplayGame) => void;
  /** Function (signature only) to determine what action to take on bookmarking game */
  onToggleBookmark?: (gameId: number) => void;
}
