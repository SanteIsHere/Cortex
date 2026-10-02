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
  Modal,
  ScrollView,
} from 'react-native';

export type LibraryStatus = 'backlog' | 'playing' | 'completed' | 'dropped';

export interface GameRecommendation {
  gameId: number;
  title: string;
  rating: number;
  sessionLength: string;
  platforms: string[];
  matchRationale: string;
  description?: string;
  genre?: string;
}

export interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  timestamp: Date;
  recommendation?: GameRecommendation;
}

export interface ChatScreenProps {
  authToken?: string | null;
  onNavigateBack?: () => void;
  onViewGameDetails?: (game: GameRecommendation) => void;
  onToggleLibrary?: (
    gameId: number,
    nextSavedState: boolean,
    status: LibraryStatus
  ) => Promise<void> | void;
  initialConstraint?: string;
}

const QUICK_FILTERS = ['< 30 Mins', '< 45 Mins', 'Roguelike', 'Casual', 'Steam Deck'];
const STATUS_OPTIONS: { label: string; value: LibraryStatus }[] = [
  { label: 'Backlog', value: 'backlog' },
  { label: 'Playing', value: 'playing' },
  { label: 'Completed', value: 'completed' },
  { label: 'Dropped', value: 'dropped' },
];

export default function ChatScreen({
  authToken,
  onNavigateBack,
  onViewGameDetails,
  onToggleLibrary,
  initialConstraint,
}: ChatScreenProps) {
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

  // Map tracking games saved to library and their current status: { [gameId]: 'backlog' | 'playing' | ... }
  const [savedGamesMap, setSavedGamesMap] = useState<Map<number, LibraryStatus>>(new Map());

  // Modal State for Game Details
  const [selectedGameForModal, setSelectedGameForModal] = useState<GameRecommendation | null>(null);

  const flatListRef = useRef<FlatList>(null);

  // 1. Action: Send Prompt to Backend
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
    } catch {
      // Fallback matching Section 5.2 Wireframe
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
          genre: 'Roguelike, Deckbuilder',
          description:
            'A poker-themed roguelike deckbuilder where you play illegal hands, discover game-changing jokers, and trigger adrenaline-fueled combos.',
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

  // 2. Action: Toggle Save / Un-save (Defaults to 'backlog')
  const handleToggleLibrary = async (gameId: number) => {
    const isCurrentlySaved = savedGamesMap.has(gameId);
    const nextSavedState = !isCurrentlySaved;

    // Optimistic UI update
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
          body: nextSavedState ? JSON.stringify({ game_id: gameId, status: 'backlog' }) : undefined,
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

  // 3. Action: Change Status Tag for a Game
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

  // 4. Action: Filter Chip Tap
  const handleFilterPress = (filter: string) => {
    const nextFilter = selectedFilter === filter ? null : filter;
    setSelectedFilter(nextFilter);
    if (nextFilter) {
      handleSendMessage(`Looking for something: ${nextFilter}`);
    }
  };

  // 5. Action: Open Details Modal
  const handleOpenDetails = (game: GameRecommendation) => {
    setSelectedGameForModal(game);
    if (onViewGameDetails) {
      onViewGameDetails(game);
    }
  };

  // 6. Render Message Item
  const renderMessageItem = ({ item }: { item: ChatMessage }) => {
    const isUser = item.sender === 'user';
    const isSaved = item.recommendation ? savedGamesMap.has(item.recommendation.gameId) : false;

    return (
      <View style={[styles.messageRow, isUser ? styles.userRow : styles.assistantRow]}>
        <View style={[styles.bubble, isUser ? styles.userBubble : styles.assistantBubble]}>
          <Text style={[styles.bubbleText, isUser ? styles.userBubbleText : styles.assistantBubbleText]}>
            {item.text}
          </Text>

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
                  onPress={() => handleOpenDetails(item.recommendation!)}
                >
                  <Text style={styles.detailsBtnText}>View Details</Text>
                </TouchableOpacity>

                {/* Save / Un-save Button */}
                <TouchableOpacity
                  style={[styles.cardBtn, isSaved ? styles.savedBtn : styles.saveBtn]}
                  onPress={() => handleToggleLibrary(item.recommendation!.gameId)}
                >
                  <Text style={[styles.saveBtnText, isSaved && styles.savedBtnText]}>
                    {isSaved ? '✓ In Library' : '+ Library'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </View>
      </View>
    );
  };

  const isModalGameSaved = selectedGameForModal
    ? savedGamesMap.has(selectedGameForModal.gameId)
    : false;
  const modalGameStatus = selectedGameForModal
    ? savedGamesMap.get(selectedGameForModal.gameId) || 'backlog'
    : 'backlog';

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

      {/* Game Details Modal with Status Tag Selection */}
      <Modal
        visible={selectedGameForModal !== null}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setSelectedGameForModal(null)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            {selectedGameForModal && (
              <>
                <View style={styles.modalHeaderRow}>
                  <Text style={styles.modalTitle} numberOfLines={1}>
                    {selectedGameForModal.title}
                  </Text>
                  <Text style={styles.modalRating}>★ {selectedGameForModal.rating} / 5</Text>
                </View>

                <ScrollView style={styles.modalBody} showsVerticalScrollIndicator={false}>
                  {selectedGameForModal.genre && (
                    <Text style={styles.modalGenre}>{selectedGameForModal.genre}</Text>
                  )}

                  {/* Status Tag Selector */}
                  <Text style={styles.modalSectionLabel}>Library Status</Text>
                  <View style={styles.statusPillsRow}>
                    {STATUS_OPTIONS.map((opt) => {
                      const isSelected = isModalGameSaved && modalGameStatus === opt.value;
                      return (
                        <TouchableOpacity
                          key={opt.value}
                          style={[styles.statusPill, isSelected && styles.statusPillSelected]}
                          onPress={() => {
                            if (!isModalGameSaved) {
                              handleToggleLibrary(selectedGameForModal.gameId);
                            }
                            handleChangeStatus(selectedGameForModal.gameId, opt.value);
                          }}
                        >
                          <Text style={[styles.statusPillText, isSelected && styles.statusPillTextSelected]}>
                            {opt.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  {/* Playtime */}
                  <View style={styles.modalStatsRow}>
                    <View style={styles.modalStatBox}>
                      <Text style={styles.statBoxLabel}>Session Fit</Text>
                      <Text style={styles.statBoxValue}>{selectedGameForModal.sessionLength}</Text>
                    </View>
                  </View>

                  {/* Platforms */}
                  <Text style={styles.modalSectionLabel}>Supported Platforms</Text>
                  <Text style={styles.modalPlatformsText}>
                    {selectedGameForModal.platforms.join(', ')}
                  </Text>

                  {/* Match Rationale */}
                  <Text style={styles.modalSectionLabel}>Why It Fits Your Schedule</Text>
                  <View style={styles.modalRationaleBox}>
                    <Text style={styles.modalRationaleText}>
                      {selectedGameForModal.matchRationale}
                    </Text>
                  </View>

                  {/* Overview */}
                  {selectedGameForModal.description && (
                    <>
                      <Text style={styles.modalSectionLabel}>Overview</Text>
                      <Text style={styles.modalDescText}>{selectedGameForModal.description}</Text>
                    </>
                  )}
                </ScrollView>

                {/* Modal Footer Controls */}
                <View style={styles.modalFooter}>
                  <TouchableOpacity
                    style={[
                      styles.modalLibraryButton,
                      isModalGameSaved ? styles.modalRemoveBtn : styles.modalAddBtn,
                    ]}
                    onPress={() => handleToggleLibrary(selectedGameForModal.gameId)}
                  >
                    <Text style={styles.modalLibraryButtonText}>
                      {isModalGameSaved ? 'Remove from Library' : '+ Add to Library'}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.modalCloseButton}
                    onPress={() => setSelectedGameForModal(null)}
                  >
                    <Text style={styles.modalCloseButtonText}>Close</Text>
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
    paddingVertical: 8,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 40,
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
    backgroundColor: '#4F46E5',
  },
  savedBtn: {
    backgroundColor: '#064E3B',
    borderWidth: 1,
    borderColor: '#10B981',
  },
  saveBtnText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
  },
  savedBtnText: {
    color: '#6EE7B7',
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
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 380,
    maxHeight: '80%',
    backgroundColor: '#1E293B',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#334155',
    overflow: 'hidden',
  },
  modalHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#334155',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#F8FAFC',
    flex: 1,
    marginRight: 8,
  },
  modalRating: {
    color: '#F59E0B',
    fontSize: 14,
    fontWeight: '700',
  },
  modalBody: {
    padding: 16,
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
    paddingHorizontal: 8,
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
  modalStatsRow: {
    marginBottom: 14,
  },
  modalStatBox: {
    backgroundColor: '#0F172A',
    borderColor: '#334155',
    borderWidth: 1,
    borderRadius: 8,
    padding: 10,
    alignItems: 'center',
  },
  statBoxLabel: {
    fontSize: 10,
    color: '#64748B',
    textTransform: 'uppercase',
    fontWeight: '600',
    marginBottom: 2,
  },
  statBoxValue: {
    fontSize: 14,
    fontWeight: '700',
    color: '#38BDF8',
  },
  modalSectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#818CF8',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginTop: 6,
    marginBottom: 6,
  },
  modalPlatformsText: {
    color: '#CBD5E1',
    fontSize: 13,
    marginBottom: 8,
  },
  modalRationaleBox: {
    backgroundColor: '#0F172A',
    padding: 10,
    borderRadius: 8,
    borderLeftWidth: 3,
    borderLeftColor: '#818CF8',
    marginBottom: 10,
  },
  modalRationaleText: {
    color: '#CBD5E1',
    fontSize: 12,
    lineHeight: 18,
  },
  modalDescText: {
    color: '#94A3B8',
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 14,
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
  modalCloseButton: {
    backgroundColor: '#334155',
    paddingVertical: 10,
    alignItems: 'center',
  },
  modalCloseButtonText: {
    color: '#CBD5E1',
    fontWeight: '600',
    fontSize: 13,
  },
});
