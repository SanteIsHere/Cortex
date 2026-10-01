import React, { useState, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  FlatList,
  ActivityIndicator,
  StyleSheet,
  SafeAreaView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';

/**
 * Interface/model for Game Recommendations - provided
 * by Gemini agent
 */
export interface GameRecommendation {
  gameId: number;
  title: string;
  rating: number;
  sessionLength: string;
  platforms: string[];
  matchRationale: string;
}

/**
 * Data model for Chat messages
 */
export interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant'; // Message sender
  text: string // Message content
  timestamp: Date;
  recommendation?: GameRecommendation;
}

/**
 * Interface for the Chat Screen
 */
export interface ChatScreenProps {
  authToken?: string | null;
  onNavigateBack?: () => void;
  onViewGameDetails?: (game: GameRecommendation) => void;
  onSaveToBacklog?: (gameId: number) => Promise<void> | void;
  initialConstraint?: string;
}

/** An array of quicly accessible filters for playtime, genre and platform */
const QUICK_FILTERS = ['< 30 Mins', '< 45 Mins', 'Roguelike', 'Casual', 'Steam Deck'];
