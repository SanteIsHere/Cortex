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

/** An array of quickly accessible filters for playtime, genre and platform */
const QUICK_FILTERS = ['< 30 Mins', '< 45 Mins', 'Roguelike', 'Casual', 'Steam Deck'];

/**
 * The function definition for the Chat Screen (component)
 */
export default function ChatScreen({
  authToken,
  onNavigateBack,
  onViewGameDetails,
  onSaveToBacklog,
  initialConstraint,
}: ChatScreenProps) {
  // 1. Component State
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome-msg',
      sender: 'assistant',
      text: 'Hello! How much time do you have to play tonight, and what kind of experience are you looking for?',
      timestamp: new Date(),
    },
  ]);
  const [inputText, setInputText] = useState<string>('');
  const [selectedFilter, setSelectedFilter] = useState<string | null>(initialConstraint || null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [savedGameIds, setSavedGameIds] = useState<Set<number>>(new Set());

  const flatListRef = useRef<FlatList>(null);

  // 2. Action: Send Prompt to Backend
  const handleSendMessage = async (textToSend?: string) => {
    const query = (textToSend || inputText).trim();
    if (!query || isLoading) return;

    const userMessage: ChatMessage = {
      id: Date.now().toString(),
      sender: 'user',
      text: query,
      timestamp: new Date(),
    };

    setMessages((prev) => [...prev, userMessage]);
    setInputText('');
    setIsLoading(true);

    try {
      const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (authToken) {
        headers['Authorization'] = `Bearer ${authToken}`;
      }

      const response = await fetch(`${baseUrl}/recommendations/chat`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          message: query,
          filter: selectedFilter,
        }),
      });

      if (!response.ok) {
        throw new Error(`Server returned ${response.status}`);
      }

      const data = await response.json();

      const aiMessage: ChatMessage = {
        id: (Date.now() + 1).toString(),
        sender: 'assistant',
        text: data.reply || 'Here is a recommendation that fits your schedule:',
        timestamp: new Date(),
        recommendation: data.recommendation || undefined,
      };

      setMessages((prev) => [...prev, aiMessage]);
    } catch (err: any) {
      // Fallback response for offline/pre-integration testing matching wireframe
      const fallbackAiMessage: ChatMessage = {
        id: (Date.now() + 1).toString(),
        sender: 'assistant',
        text: 'Here is a great match that fits your time window:',
        timestamp: new Date(),
        recommendation: {
          gameId: 101,
          title: 'BALATRO',
          rating: 4.8,
          sessionLength: '20 - 40 mins',
          platforms: ['PC', 'Switch', 'iOS'],
          matchRationale: 'Highly modular run-based structure with immediate save-and-quit functionality.',
        },
      };
      setMessages((prev) => [...prev, fallbackAiMessage]);
    } finally {
      setIsLoading(false);
      setTimeout(() => {
        flatListRef.current?.scrollToEnd({ animated: true });
      }, 100);
    }
  };

  // 3. Action: Save to Backlog
  const handleSaveToggle = async (gameId: number) => {
    if (onSaveToBacklog) {
      await onSaveToBacklog(gameId);
    }
    setSavedGameIds((prev) => {
      const updated = new Set(prev);
      updated.add(gameId);
      return updated;
    });
  };

  // 4. Action: Filter Chip Tap
  const handleFilterPress = (filter: string) => {
    const nextFilter = selectedFilter === filter ? null : filter;
    setSelectedFilter(nextFilter);
    if (nextFilter) {
      handleSendMessage(`Looking for something: ${nextFilter}`);
    }
  };

  // 5. Render Message Bubble & Card
  const renderMessageItem = ({ item }: { item: ChatMessage }) => {
    const isUser = item.sender === 'user';

    return (
      <View style={[styles.messageRow, isUser ? styles.userRow : styles.assistantRow]}>
        <View style={[styles.bubble, isUser ? styles.userBubble : styles.assistantBubble]}>
          <Text style={[styles.bubbleText, isUser ? styles.userBubbleText : styles.assistantBubbleText]}>
            {item.text}
          </Text>

          {/* Embedded Recommendation Card (Section 5.2 Wireframe) */}
          {item.recommendation && (
            <View style={styles.recommendationCard}>
              <View style={styles.cardHeader}>
                <View style={styles.cardCoverPlaceholder}>
                  <Text style={styles.cardCoverIcon}>🎮</Text>
                </View>
                <View style={styles.cardHeaderDetails}>
                  <Text style={styles.cardTitle}>{item.recommendation.title}</Text>
                  <Text style={styles.cardRating}>★ {item.recommendation.rating} / 5</Text>
                </View>
              </View>

              <View style={styles.cardMetaRow}>
                <Text style={styles.cardTag}>⏱ {item.recommendation.sessionLength}</Text>
                <Text style={styles.cardTag}>{item.recommendation.platforms.join(', ')}</Text>
              </View>

              <Text style={styles.cardRationale}>
                <Text style={styles.rationaleLabel}>Why it fits: </Text>
                {item.recommendation.matchRationale}
              </Text>

              <View style={styles.cardActions}>
                <TouchableOpacity
                  style={[styles.cardBtn, styles.detailsBtn]}
                  onPress={() => onViewGameDetails && onViewGameDetails(item.recommendation!)}
                >
                  <Text style={styles.detailsBtnText}>View Details</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.cardBtn,
                    savedGameIds.has(item.recommendation.gameId) ? styles.savedBtn : styles.saveBtn,
                  ]}
                  onPress={() => handleSaveToggle(item.recommendation!.gameId)}
                  disabled={savedGameIds.has(item.recommendation.gameId)}
                >
                  <Text style={styles.saveBtnText}>
                    {savedGameIds.has(item.recommendation.gameId) ? '✓ Saved' : '+ Backlog'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.screenWrapper}>
      <KeyboardAvoidingView
        style={styles.keyboardContainer}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* Top Header */}
        <View style={styles.header}>
          <TouchableOpacity style={styles.backButton} onPress={onNavigateBack}>
            <Text style={styles.backButtonText}>‹ Back</Text>
          </TouchableOpacity>
          <View style={styles.headerTitleGroup}>
            <Text style={styles.assistantAvatar}>🤖</Text>
            <Text style={styles.headerTitle}>AI Assistant</Text>
          </View>
          <View style={{ width: 48 }} />
        </View>

        {/* Message Stream */}
        <FlatList
          ref={flatListRef}
          data={messages}
          keyExtractor={(item) => item.id}
          renderItem={renderMessageItem}
          contentContainerStyle={styles.messageList}
        />

        {/* Quick Filter Chips */}
        <View style={styles.filterSection}>
          <FlatList
            horizontal
            showsHorizontalScrollIndicator={false}
            data={QUICK_FILTERS}
            keyExtractor={(item) => item}
            contentContainerStyle={styles.filterList}
            renderItem={({ item }) => (
              <TouchableOpacity
                style={[styles.filterChip, selectedFilter === item && styles.filterChipActive]}
                onPress={() => handleFilterPress(item)}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    selectedFilter === item && styles.filterChipTextActive,
                  ]}
                >
                  {item}
                </Text>
              </TouchableOpacity>
            )}
          />
        </View>

        {/* Bottom Input Row */}
        <View style={styles.inputContainer}>
          <TextInput
            style={styles.input}
            placeholder="Type your request or describe your mood..."
            placeholderTextColor="#64748B"
            value={inputText}
            onChangeText={setInputText}
            onSubmitEditing={() => handleSendMessage()}
          />
          <TouchableOpacity
            style={[styles.sendButton, (!inputText.trim() || isLoading) && styles.sendButtonDisabled]}
            onPress={() => handleSendMessage()}
            disabled={!inputText.trim() || isLoading}
          >
            {isLoading ? (
              <ActivityIndicator color="#FFFFFF" size="small" />
            ) : (
              <Text style={styles.sendButtonText}>Send</Text>
            )}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

// 6. Obsidian Theme Styles (Matching Login & Catalog)
const styles = StyleSheet.create({
  screenWrapper: {
    flex: 1,
    backgroundColor: '#090D16',
  },
  keyboardContainer: {
    flex: 1,
    width: '100%',
    maxWidth: 430,
    alignSelf: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#1E293B',
    backgroundColor: '#090D16',
  },
  backButton: {
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
  backButtonText: {
    color: '#818CF8',
    fontSize: 16,
    fontWeight: '600',
  },
  headerTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  assistantAvatar: {
    fontSize: 20,
  },
  headerTitle: {
    color: '#F8FAFC',
    fontSize: 17,
    fontWeight: '700',
  },
  messageList: {
    paddingHorizontal: 16,
    paddingVertical: 16,
    gap: 12,
  },
  messageRow: {
    flexDirection: 'row',
    marginBottom: 8,
  },
  userRow: {
    justifyContent: 'flex-end',
  },
  assistantRow: {
    justifyContent: 'flex-start',
  },
  bubble: {
    maxWidth: '85%',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  userBubble: {
    backgroundColor: '#4F46E5',
    borderBottomRightRadius: 2,
  },
  assistantBubble: {
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#334155',
    borderBottomLeftRadius: 2,
  },
  bubbleText: {
    fontSize: 14,
    lineHeight: 20,
  },
  userBubbleText: {
    color: '#FFFFFF',
  },
  assistantBubbleText: {
    color: '#F8FAFC',
  },
  recommendationCard: {
    marginTop: 10,
    backgroundColor: '#0F172A',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: '#334155',
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  cardCoverPlaceholder: {
    width: 38,
    height: 38,
    borderRadius: 6,
    backgroundColor: '#1E293B',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  cardCoverIcon: {
    fontSize: 20,
  },
  cardHeaderDetails: {
    flex: 1,
  },
  cardTitle: {
    color: '#F8FAFC',
    fontSize: 15,
    fontWeight: '700',
  },
  cardRating: {
    color: '#F59E0B',
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },
  cardMetaRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 8,
  },
  cardTag: {
    fontSize: 11,
    color: '#94A3B8',
    backgroundColor: '#1E293B',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  cardRationale: {
    color: '#CBD5E1',
    fontSize: 12,
    lineHeight: 16,
    marginBottom: 10,
  },
  rationaleLabel: {
    fontWeight: '700',
    color: '#818CF8',
  },
  cardActions: {
    flexDirection: 'row',
    gap: 8,
  },
  cardBtn: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 6,
    alignItems: 'center',
  },
  detailsBtn: {
    backgroundColor: '#334155',
  },
  detailsBtnText: {
    color: '#F8FAFC',
    fontSize: 12,
    fontWeight: '600',
  },
  saveBtn: {
    backgroundColor: '#059669',
  },
  savedBtn: {
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#059669',
  },
  saveBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
  },
  filterSection: {
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: '#1E293B',
  },
  filterList: {
    paddingHorizontal: 16,
    gap: 8,
  },
  filterChip: {
    backgroundColor: '#1E293B',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#334155',
  },
  filterChipActive: {
    backgroundColor: '#4F46E5',
    borderColor: '#6366F1',
  },
  filterChipText: {
    color: '#94A3B8',
    fontSize: 12,
    fontWeight: '500',
  },
  filterChipTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  inputContainer: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 16,
    backgroundColor: '#090D16',
    borderTopWidth: 1,
    borderTopColor: '#1E293B',
    gap: 8,
    alignItems: 'center',
  },
  input: {
    flex: 1,
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 10,
    color: '#F8FAFC',
    fontSize: 13,
  },
  sendButton: {
    backgroundColor: '#4F46E5',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
    minWidth: 64,
  },
  sendButtonDisabled: {
    backgroundColor: '#334155',
    opacity: 0.7,
  },
  sendButtonText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13,
  },
});
