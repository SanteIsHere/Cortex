// frontend/src/components/ChatModal.tsx
import React, { useState, useRef, useEffect } from 'react';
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
  Image,
  Pressable,
} from 'react-native';
import { colors } from '../themes/colors';

export type LibraryStatus = 'backlog' | 'playing' | 'completed' | 'dropped';

export interface GameRecommendation {
  gameId: number | null;
  external_api_id?: string | null;
  title: string;
  rating: number;
  sessionLength: string;
  platforms: string[];
  matchRationale: string;
  description?: string;
  genre?: string;
  coverUrl?: string;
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
  visible: boolean;
  onNavigateBack?: () => void;
  onRequireAuth?: () => void;
  onClose?: () => void;
  onViewGameDetails?: (game: GameRecommendation) => void;
  onToggleLibrary?: (
    gameId: number,
    nextSavedState: boolean,
    status: LibraryStatus,
    gameObj?: any
  ) => Promise<boolean | void> | boolean | void;
  initialConstraint?: string;
}

const QUICK_FILTERS = ['< 30 Mins', '< 45 Mins', 'Roguelike', 'Casual', 'Steam Deck'];

export default function ChatScreen({
  authToken,
  onClose,
  visible,
  onRequireAuth,
  initialConstraint,
}: ChatScreenProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome-msg',
      sender: 'assistant',
      text: "Hello! I'm Vector, your Cortex recommendation assistant. How much time do you have to play today?",
      timestamp: new Date(),
    },
  ]);

  const [inputText, setInputText] = useState<string>('');
  const [selectedFilter, setSelectedFilter] = useState<string | null>(initialConstraint || null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [savedGameIds, setSavedGameIds] = useState<Set<string>>(new Set());
  const [savedInternalIds, setSavedInternalIds] = useState<Map<string, number>>(new Map());
  const [selectedGameForModal, setSelectedGameForModal] = useState<GameRecommendation | null>(null);

  const flatListRef = useRef<FlatList>(null);

  // Sync existing saved games from the user's library when modal mounts
  useEffect(() => {
    if (!authToken || !visible) return;

    const fetchUserLibrary = async () => {
      try {
        const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
        const res = await fetch(`${baseUrl}/library`, {
          headers: { Authorization: `Bearer ${authToken}` },
        });
        if (res.ok) {
          const data = await res.json();
          const lib: any[] = data.library || [];
          const extSet = new Set<string>();
          const idMap = new Map<string, number>();
          for (const g of lib) {
            if (g.external_api_id) {
              extSet.add(String(g.external_api_id));
              idMap.set(String(g.external_api_id), g.game_id);
            }
            if (g.game_id) {
              extSet.add(String(g.game_id));
              idMap.set(String(g.game_id), g.game_id);
            }
          }
          setSavedGameIds(extSet);
          setSavedInternalIds(idMap);
        }
      } catch (err) {
        console.warn('[ChatModal] Could not fetch user library:', err);
      }
    };

    fetchUserLibrary();
  }, [authToken, visible]);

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
      const endpoint = `${baseUrl}/recommendations/chat`;

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (authToken) {
        headers['Authorization'] = `Bearer ${authToken}`;
      }

      const response = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          message: query,
          filter: selectedFilter || undefined,
        }),
      });

      if (!response.ok) {
        throw new Error(`Server returned HTTP ${response.status}`);
      }

      const data = await response.json();

      const aiMessage: ChatMessage = {
        id: (Date.now() + 1).toString(),
        sender: 'assistant',
        text: data.reply || 'Here is a recommendation that fits your schedule:',
        timestamp: new Date(),
        recommendation: data.recommendation
          ? {
              gameId: data.recommendation.gameId ?? null,
              external_api_id: data.recommendation.external_api_id ?? (data.recommendation.gameId ? String(data.recommendation.gameId) : null),
              title: data.recommendation.title ?? 'Suggested Game',
              rating: data.recommendation.rating ?? 4.5,
              sessionLength: data.recommendation.sessionLength ?? (selectedFilter || 'Flexible'),
              platforms: Array.isArray(data.recommendation.platforms)
                ? data.recommendation.platforms
                : ['PC'],
              matchRationale:
                data.recommendation.matchRationale ?? 'Selected based on your preferences.',
              description: data.recommendation.description,
              genre: data.recommendation.genre,
              coverUrl: data.recommendation.coverUrl,
            }
          : undefined,
      };

      setMessages((prev) => [...prev, aiMessage]);
    } catch (err: any) {
      console.error('[ChatModal] Error:', err);
      const errorMessage: ChatMessage = {
        id: (Date.now() + 1).toString(),
        sender: 'assistant',
        text: `Unable to retrieve recommendation (${err.message}).`,
        timestamp: new Date(),
      };
      setMessages((prev) => [...prev, errorMessage]);
    } finally {
      setIsLoading(false);
      setTimeout(() => {
        flatListRef.current?.scrollToEnd({ animated: true });
      }, 100);
    }
  };

  const handleSaveToggle = async (rec: GameRecommendation) => {
    if (!authToken) {
      if (onRequireAuth) onRequireAuth();
      return;
    }

    const gameIdentifier = rec.external_api_id || (rec.gameId ? String(rec.gameId) : null);
    if (!gameIdentifier) {
      console.warn('[ChatModal] Game has no identifier to save.');
      return;
    }

    const isCurrentlySaved = savedGameIds.has(gameIdentifier);
    const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';

    try {
      if (isCurrentlySaved) {
        const internalId = savedInternalIds.get(gameIdentifier) || rec.gameId;
        if (!internalId) return;
        const response = await fetch(`${baseUrl}/library/${internalId}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${authToken}` },
        });
        if (!response.ok) throw new Error(`Library removal failed (${response.status})`);
        setSavedGameIds((prev) => {
          const updated = new Set(prev);
          updated.delete(gameIdentifier);
          return updated;
        });
      } else {
        const response = await fetch(`${baseUrl}/library`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({
            status: 'backlog',
            game: {
              id: gameIdentifier,
              name: rec.title,
              description_raw: rec.description || rec.matchRationale,
              background_image: rec.coverUrl || null,
              cover_image_url: rec.coverUrl || null,
              genres: rec.genre ? [{ name: rec.genre }] : [{ name: 'Action' }],
              platforms: (rec.platforms || ['PC']).map((p) => ({ platform: { name: p } })),
            },
          }),
        });

        if (!response.ok) throw new Error(`Library save failed (${response.status})`);
        const saved = await response.json();
        const createdId = saved.game_id || rec.gameId;
        if (createdId) {
          setSavedInternalIds((prev) => new Map(prev).set(gameIdentifier, createdId));
        }
        setSavedGameIds((prev) => {
          const updated = new Set(prev);
          updated.add(gameIdentifier);
          return updated;
        });
      }
    } catch (err) {
      console.error('[ChatModal] Failed to save/remove game:', err);
    }
  };

  const renderMessageItem = ({ item }: { item: ChatMessage }) => {
    const isUser = item.sender === 'user';
    const recKey =
      item.recommendation?.external_api_id ||
      (item.recommendation?.gameId ? String(item.recommendation.gameId) : '');
    const isSaved = Boolean(recKey && savedGameIds.has(recKey));

    return (
      <View style={[styles.messageRow, isUser ? styles.userRow : styles.assistantRow]}>
        {!isUser && (
          <View style={styles.assistantAvatarCircle}>
            <View style={styles.assistantCoreDot} />
          </View>
        )}

        <View style={[styles.bubble, isUser ? styles.userBubble : styles.assistantBubble]}>
          <Text style={[styles.bubbleText, isUser ? styles.userBubbleText : styles.assistantBubbleText]}>
            {item.text}
          </Text>

          {item.recommendation && (
            <View style={styles.recommendationCard}>
              <View style={styles.cardHeader}>
                {item.recommendation.coverUrl ? (
                  <Image source={{ uri: item.recommendation.coverUrl }} style={styles.cardCoverThumb} />
                ) : (
                  <View style={styles.cardCoverPlaceholder}>
                    <Text style={styles.cardCoverIcon}>🎮</Text>
                  </View>
                )}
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
                  onPress={() => setSelectedGameForModal(item.recommendation!)}
                >
                  <Text style={styles.detailsBtnText}>View Details</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.cardBtn, isSaved ? styles.savedBtn : styles.saveBtn]}
                  onPress={() => handleSaveToggle(item.recommendation!)}
                >
                  <Text style={styles.saveBtnText}>{isSaved ? '✓ Saved' : '+ Library'}</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </View>

        {isUser && (
          <View style={styles.userAvatarCircle}>
            <Text style={styles.userInitial}>U</Text>
          </View>
        )}
      </View>
    );
  };

  return (
    <Modal animationType="fade" onRequestClose={onClose} visible={visible} transparent={true}>
      <TouchableOpacity style={styles.modalBackdrop} activeOpacity={1} onPress={onClose}>
        <TouchableOpacity activeOpacity={1} style={styles.floatingChatPopup}>
          <SafeAreaView style={styles.screenWrapper}>
            <KeyboardAvoidingView
              style={styles.keyboardContainer}
              behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            >
              {/* Header */}
              <View style={styles.header}>
                <View style={styles.headerTitleGroup}>
                  <View style={styles.assistantAvatarCircleSmall}>
                    <View style={styles.assistantCoreDotSmall} />
                  </View>
                  <View>
                    <Text style={styles.headerTitle}>Vector</Text>
                    <Text style={styles.headerSub}>The Cortex Assistant</Text>
                  </View>
                </View>

                <Pressable
                  style={({ hovered }: any) => [
                    styles.modalCloseBtn,
                    hovered && styles.modalCloseBtnHover,
                  ]}
                  onPress={onClose}
                >
                  <Text style={styles.modalCloseText}>✕</Text>
                </Pressable>
              </View>

              {/* Chat Thread */}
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
                  renderItem={({ item }) => {
                    const isSelected = selectedFilter === item;
                    return (
                      <Pressable
                        style={({ hovered }: any) => [
                          styles.filterChip,
                          isSelected && styles.filterChipActive,
                          hovered && styles.filterChipHover,
                        ]}
                        onPress={() => {
                          const next = selectedFilter === item ? null : item;
                          setSelectedFilter(next);
                          if (next) handleSendMessage(`Looking for something: ${next}`);
                        }}
                      >
                        <Text
                          style={[
                            styles.filterChipText,
                            isSelected && styles.filterChipTextActive,
                          ]}
                        >
                          {item}
                        </Text>
                      </Pressable>
                    );
                  }}
                />
              </View>

              {/* Input Row */}
              <View style={styles.inputContainer}>
                <TextInput
                  style={styles.input}
                  placeholder="Ask Vector for games by playtime or mood..."
                  placeholderTextColor={colors.textSubtle}
                  value={inputText}
                  onChangeText={setInputText}
                  onSubmitEditing={() => handleSendMessage()}
                />
                <TouchableOpacity
                  style={[
                    styles.sendButton,
                    (!inputText.trim() || isLoading) && styles.sendButtonDisabled,
                  ]}
                  onPress={() => handleSendMessage()}
                  disabled={!inputText.trim() || isLoading}
                >
                  {isLoading ? (
                    <ActivityIndicator color={colors.white} size="small" />
                  ) : (
                    <Text style={styles.sendButtonText}>Send</Text>
                  )}
                </TouchableOpacity>
              </View>
            </KeyboardAvoidingView>

            {/* In-Chat Game Details Modal */}
            <Modal
              visible={selectedGameForModal !== null}
              transparent
              animationType="fade"
              onRequestClose={() => setSelectedGameForModal(null)}
            >
              <View style={styles.detailsModalOverlay}>
                <View style={styles.modalCard}>
                  {selectedGameForModal && (
                    <>
                      <View style={styles.modalHeaderRow}>
                        <Text style={styles.modalTitle}>{selectedGameForModal.title}</Text>
                        <Pressable
                          style={({ hovered }: any) => [
                            styles.modalCloseBtn,
                            hovered && styles.modalCloseBtnHover,
                          ]}
                          onPress={() => setSelectedGameForModal(null)}
                        >
                          <Text style={styles.modalCloseText}>✕</Text>
                        </Pressable>
                      </View>

                      <ScrollView style={styles.modalBody} showsVerticalScrollIndicator={false}>
                        {selectedGameForModal.genre && (
                          <Text style={styles.modalGenre}>{selectedGameForModal.genre}</Text>
                        )}

                        <Text style={styles.modalSectionLabel}>Supported Platforms</Text>
                        <Text style={styles.modalPlatformsText}>
                          {selectedGameForModal.platforms.join(', ')}
                        </Text>

                        <Text style={styles.modalSectionLabel}>Why It Fits Your Schedule</Text>
                        <View style={styles.modalRationaleBox}>
                          <Text style={styles.modalRationaleText}>
                            {selectedGameForModal.matchRationale}
                          </Text>
                        </View>

                        {selectedGameForModal.description && (
                          <>
                            <Text style={styles.modalSectionLabel}>Overview</Text>
                            <Text style={styles.modalDescText}>
                              {selectedGameForModal.description}
                            </Text>
                          </>
                        )}
                      </ScrollView>
                    </>
                  )}
                </View>
              </View>
            </Modal>
          </SafeAreaView>
        </TouchableOpacity>
      </TouchableOpacity>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screenWrapper: { flex: 1, backgroundColor: colors.background },
  keyboardContainer: { flex: 1, width: '100%', maxWidth: 600, alignSelf: 'center' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.surface,
  },
  headerTitleGroup: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  headerTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: '700' },
  headerSub: { color: colors.textMuted, fontSize: 11 },

  assistantAvatarCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.primarySubtle,
    borderWidth: 1.5,
    borderColor: colors.primaryLight,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8,
    marginTop: 2,
  },
  assistantCoreDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.accentSky,
  },
  assistantAvatarCircleSmall: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.primarySubtle,
    borderWidth: 1.5,
    borderColor: colors.primaryLight,
    justifyContent: 'center',
    alignItems: 'center',
  },
  assistantCoreDotSmall: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.accentSky,
  },
  userAvatarCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.border,
    borderWidth: 1.5,
    borderColor: colors.borderLight,
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 8,
    marginTop: 2,
  },
  userInitial: { color: colors.textPrimary, fontSize: 13, fontWeight: 'bold' },

  modalCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.surface,
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  modalCloseBtnHover: {
    backgroundColor: colors.danger,
    transform: [{ scale: 1.15 }],
  } as any,
  modalCloseText: { color: colors.textPrimary, fontSize: 14, fontWeight: 'bold' },

  messageList: { paddingHorizontal: 16, paddingVertical: 16, gap: 12 },
  messageRow: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 8 },
  userRow: { justifyContent: 'flex-end' },
  assistantRow: { justifyContent: 'flex-start' },
  bubble: { maxWidth: '80%', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10 },
  userBubble: { backgroundColor: colors.primary, borderBottomRightRadius: 2 },
  assistantBubble: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderBottomLeftRadius: 2 },
  bubbleText: { fontSize: 13, lineHeight: 19 },
  userBubbleText: { color: colors.white },
  assistantBubbleText: { color: colors.textPrimary },

  recommendationCard: { marginTop: 10, backgroundColor: colors.surfaceModal, borderRadius: 10, padding: 12, borderWidth: 1, borderColor: colors.border },
  cardHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  cardCoverThumb: { width: 38, height: 38, borderRadius: 6, marginRight: 10 },
  cardCoverPlaceholder: { width: 38, height: 38, borderRadius: 6, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  cardCoverIcon: { fontSize: 20 },
  cardHeaderDetails: { flex: 1 },
  cardTitle: { color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
  cardRating: { color: colors.warning, fontSize: 11, fontWeight: '600', marginTop: 2 },
  cardMetaRow: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  cardTag: { fontSize: 11, color: colors.textMuted, backgroundColor: colors.surface, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  cardRationale: { color: colors.textBody, fontSize: 12, lineHeight: 16, marginBottom: 10 },
  rationaleLabel: { fontWeight: '700', color: colors.linkText },
  cardActions: { flexDirection: 'row', gap: 8 },
  cardBtn: { flex: 1, paddingVertical: 7, borderRadius: 6, alignItems: 'center' },
  detailsBtn: { backgroundColor: colors.border },
  detailsBtnText: { color: colors.textPrimary, fontSize: 12, fontWeight: '600' },
  saveBtn: { backgroundColor: colors.successHover },
  savedBtn: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.successHover },
  saveBtnText: { color: colors.white, fontSize: 12, fontWeight: '600' },

  filterSection: { paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.surface },
  filterList: { paddingHorizontal: 16, gap: 8, paddingVertical: 4 },
  filterChip: {
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  filterChipHover: {
    borderColor: colors.linkText,
    transform: [{ translateY: -2 }],
  } as any,
  filterChipActive: { backgroundColor: colors.primary, borderColor: colors.primaryLight },
  filterChipText: { color: colors.textMuted, fontSize: 11, fontWeight: '500' },
  filterChipTextActive: { color: colors.white, fontWeight: '700' },

  inputContainer: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 16,
    backgroundColor: colors.background,
    borderTopWidth: 1,
    borderTopColor: colors.surface,
    gap: 8,
    alignItems: 'center',
  },
  input: {
    flex: 1,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 9,
    color: colors.textPrimary,
    fontSize: 13,
  },
  sendButton: {
    backgroundColor: colors.primary,
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
    minWidth: 64,
  },
  sendButtonDisabled: { backgroundColor: colors.border, opacity: 0.7 },
  sendButtonText: { color: colors.white, fontWeight: '700', fontSize: 13 },

  modalBackdrop: {
    flex: 1,
    backgroundColor: colors.overlayDim,
    justifyContent: 'flex-end',
    alignItems: 'flex-end',
    paddingBottom: 90,
    paddingRight: 24,
  },
  floatingChatPopup: {
    width: '100%',
    maxWidth: 420,
    height: '75%',
    backgroundColor: colors.background,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.surface,
    overflow: 'hidden',
    elevation: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.4,
    shadowRadius: 8,
  },
  detailsModalOverlay: {
    flex: 1,
    backgroundColor: colors.overlayModal,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 400,
    maxHeight: '80%',
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  modalHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  modalTitle: { fontSize: 16, fontWeight: '700', color: colors.textPrimary, flex: 1 },
  modalBody: { padding: 16 },
  modalGenre: { fontSize: 12, color: colors.textMuted, marginBottom: 10 },
  modalSectionLabel: { fontSize: 11, fontWeight: '700', color: colors.linkText, textTransform: 'uppercase', marginTop: 10, marginBottom: 4 },
  modalPlatformsText: { color: colors.textBody, fontSize: 12, marginBottom: 8 },
  modalRationaleBox: { backgroundColor: colors.surfaceModal, padding: 10, borderRadius: 8, borderLeftWidth: 3, borderLeftColor: colors.linkText, marginBottom: 10 },
  modalRationaleText: { color: colors.textBody, fontSize: 12, lineHeight: 18 },
  modalDescText: { color: colors.textMuted, fontSize: 12, lineHeight: 17, marginBottom: 14 },
});
