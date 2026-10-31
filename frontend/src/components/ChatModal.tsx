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
import { auth } from '../services/firebase';
import { getDifficultyBadge } from './GameCard';

export type LibraryStatus = 'backlog' | 'playing' | 'completed' | 'dropped';

export interface GameRecommendation {
  gameId: number | null;
  rankPosition?: number;
  external_api_id?: string | null;
  title: string;
  rating: number;
  sessionLength: string;
  platforms: string[];
  matchRationale: string;
  description?: string;
  genre?: string;
  coverUrl?: string;
  difficulty?: string | null;
}

export interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  timestamp: Date;
  recommendations?: GameRecommendation[];
}

export interface ChatScreenProps {
  authToken?: string | null;
  visible: boolean;
  onNavigateBack?: () => void;
  onRequireAuth?: () => void;
  onClose?: () => void;
  onViewGameDetails?: (game: GameRecommendation) => void;
  initialConstraint?: string;
}

type InternalIdMap = Map<string, number>;
type StringSet = Set<string>;

const QUICK_FILTERS = ['< 30 Mins', '< 45 Mins', 'Roguelike', 'Casual', 'Steam Deck'];

const createWelcomeMessage = (): ChatMessage => ({
  id: `welcome-${Date.now()}`,
  sender: 'assistant',
  text: "Hello! I'm Vector, your Cortex recommendation assistant. What kind of game are you looking for today?",
  timestamp: new Date(),
});

function resolveDifficultyBadge(difficulty?: string | null) {
  if (typeof getDifficultyBadge === 'function') {
    try {
      const badge = getDifficultyBadge(difficulty);
      if (badge && badge.label) return badge;
    } catch {
      // Fallback to local badge resolution below
    }
  }

  const norm = (difficulty || 'Medium').toLowerCase();
  if (norm.includes('easy') || norm.includes('simple')) {
    return {
      label: 'Easy',
      icon: '🌱',
      style: { backgroundColor: colors.successBackground, borderColor: colors.success },
      textStyle: { color: colors.success },
    };
  }
  if (norm.includes('hard') || norm.includes('tough') || norm.includes('unforgiving')) {
    return {
      label: 'Hard',
      icon: '🔥',
      style: { backgroundColor: colors.dangerBg, borderColor: colors.danger },
      textStyle: { color: colors.dangerText },
    };
  }
  return {
    label: 'Medium',
    icon: '⚡',
    style: { backgroundColor: colors.surfaceHover, borderColor: colors.borderLight },
    textStyle: { color: colors.warning },
  };
}

export default function ChatModal({
  authToken,
  onClose,
  onNavigateBack,
  visible,
  onRequireAuth,
  initialConstraint,
}: ChatScreenProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([createWelcomeMessage()]);
  const [inputText, setInputText] = useState<string>('');
  const [selectedFilter, setSelectedFilter] = useState<string | null>(initialConstraint || null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [savedGameIds, setSavedGameIds] = useState<StringSet>(() => new Set());
  const [savedInternalIds, setSavedInternalIds] = useState<InternalIdMap>(() => new Map());
  const [savingGameIds, setSavingGameIds] = useState<StringSet>(() => new Set());
  const [selectedGameForModal, setSelectedGameForModal] = useState<GameRecommendation | null>(null);

  const [incognitoMode, setIncognitoMode] = useState<boolean>(false);
  const [isFullScreen, setIsFullScreen] = useState<boolean>(false);

  const flatListRef = useRef<FlatList>(null);
  const handleClose = onClose || onNavigateBack || (() => {});

  const getUserInitial = (): string => {
    try {
      const displayName = auth?.currentUser?.displayName?.trim();
      if (displayName && displayName.length > 0) {
        return displayName.charAt(0).toUpperCase();
      }
    } catch {
      // Fallback
    }
    return 'G';
  };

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

  const handleClearChat = () => {
    setMessages([createWelcomeMessage()]);
    setInputText('');
    setSelectedFilter(null);
  };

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

      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (authToken) headers['Authorization'] = `Bearer ${authToken}`;

      const response = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          message: query,
          filter: selectedFilter || undefined,
          ignoreUserPreferences: incognitoMode,
        }),
      });

      if (!response.ok) {
        throw new Error('SERVER_COMMUNICATION_ERROR');
      }

      const data = await response.json();
      const rawRecs: any[] = Array.isArray(data.recommendations)
        ? data.recommendations
        : data.recommendation
        ? [data.recommendation]
        : [];

      const parsedRecs: GameRecommendation[] = rawRecs.map((r: any, idx: number) => ({
        gameId: r.gameId ?? null,
        rankPosition: r.rankPosition ?? idx + 1,
        external_api_id: r.external_api_id ?? (r.gameId ? String(r.gameId) : null),
        title: r.title ?? 'Suggested Game',
        rating: r.rating ?? 4.5,
        sessionLength: r.sessionLength ?? (selectedFilter || 'Flexible'),
        platforms: Array.isArray(r.platforms) ? r.platforms : ['PC'],
        matchRationale: r.matchRationale ?? 'Selected based on your preferences.',
        description: r.description,
        genre: r.genre,
        coverUrl: r.coverUrl,
        difficulty: r.difficulty || 'Medium',
      }));

      const aiMessage: ChatMessage = {
        id: (Date.now() + 1).toString(),
        sender: 'assistant',
        text: data.reply || 'Here are ranked recommendations tailored for you:',
        timestamp: new Date(),
        recommendations: parsedRecs.length > 0 ? parsedRecs : undefined,
      };

      setMessages((prev) => [...prev, aiMessage]);
    } catch {
      const errorMessage: ChatMessage = {
        id: (Date.now() + 1).toString(),
        sender: 'assistant',
        text: "Vector's encountering some issues, please try again later.",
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
    const gameIdentifier = rec.external_api_id || (rec.gameId ? String(rec.gameId) : null);
    if (!gameIdentifier) return;

    if (!authToken) {
      if (onRequireAuth) onRequireAuth();
      return;
    }

    if (savingGameIds.has(gameIdentifier)) return;

    setSavingGameIds((prev: StringSet) => new Set(prev).add(gameIdentifier));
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
        setSavedGameIds((prev: StringSet) => {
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
              difficulty: rec.difficulty || 'Medium',
              genres: rec.genre ? [{ name: rec.genre }] : [{ name: 'Action' }],
              platforms: (rec.platforms || ['PC']).map((p) => ({ platform: { name: p } })),
            },
          }),
        });

        if (!response.ok) throw new Error(`Library save failed (${response.status})`);
        const saved = await response.json();
        const createdId = saved.game_id || rec.gameId;
        if (createdId) {
          setSavedInternalIds((prev: InternalIdMap) => {
            const next = new Map(prev);
            next.set(gameIdentifier, createdId);
            return next;
          });
        }
        setSavedGameIds((prev: StringSet) => {
          const updated = new Set(prev);
          updated.add(gameIdentifier);
          return updated;
        });
      }
    } catch (err) {
      console.error('[ChatModal] Failed to toggle library game:', err);
    } finally {
      setSavingGameIds((prev: StringSet) => {
        const updated = new Set(prev);
        updated.delete(gameIdentifier);
        return updated;
      });
    }
  };

  const renderSingleRecCard = (rec: GameRecommendation) => {
    const recKey = rec.external_api_id || (rec.gameId ? String(rec.gameId) : '');
    const isSaved = Boolean(recKey && savedGameIds.has(recKey));
    const isSaving = Boolean(recKey && savingGameIds.has(recKey));
    const diffBadge = rec.difficulty ? resolveDifficultyBadge(rec.difficulty) : null;

    return (
      <Pressable
        key={`${rec.title}-${rec.rankPosition}`}
        style={({ hovered }: any) => [
          styles.recommendationCard,
          isFullScreen && styles.recommendationCardFullScreen,
          hovered && styles.recommendationCardHover,
        ]}
        onPress={() => setSelectedGameForModal(rec)}
      >
        {rec.coverUrl ? (
          <Image
            source={{ uri: rec.coverUrl }}
            style={[styles.cardBanner, isFullScreen && styles.cardBannerFullScreen]}
            resizeMode="cover"
          />
        ) : null}

        <View style={styles.cardHeader}>
          <View style={styles.rankBadge}>
            <Text style={styles.rankBadgeText}>#{rec.rankPosition ?? 1}</Text>
          </View>
          <Text style={styles.cardTitle} numberOfLines={1}>
            {rec.title}
          </Text>
          <Text style={styles.cardRating}>
            {rec.rating ? `★ ${Number(rec.rating).toFixed(1)} / 5` : '★ Unrated'}
          </Text>
        </View>

        <View style={styles.cardMetaRow}>
          <Text style={styles.cardTag}>⏱ {rec.sessionLength}</Text>

          {diffBadge && (
            <View style={[styles.cardTag, diffBadge.style]}>
              <Text style={[styles.cardTagText, diffBadge.textStyle]}>
                {diffBadge.icon} {diffBadge.label}
              </Text>
            </View>
          )}

          <Text style={styles.cardTag}>{rec.platforms.join(', ')}</Text>
        </View>

        <Text style={styles.cardRationale}>
          <Text style={styles.rationaleLabel}>Why this is a good fit: </Text>
          {rec.matchRationale}
        </Text>

        <View style={styles.cardActions}>
          <Pressable
            style={({ hovered }: any) => [
              styles.cardBtn,
              styles.detailsBtn,
              hovered && styles.detailsBtnHover,
            ]}
            onPress={(e: any) => {
              e?.stopPropagation?.();
              setSelectedGameForModal(rec);
            }}
          >
            <Text style={styles.detailsBtnText}>View Details</Text>
          </Pressable>

          <Pressable
            style={({ hovered }: any) => [
              styles.cardBtn,
              isSaved ? styles.savedBtn : styles.saveBtn,
              hovered && (isSaved ? styles.savedBtnHover : styles.saveBtnHover),
              isSaving && styles.cardBtnPending,
            ]}
            disabled={isSaving}
            onPress={(e: any) => {
              e?.stopPropagation?.();
              handleSaveToggle(rec);
            }}
          >
            {isSaving ? (
              <ActivityIndicator size="small" color={colors.white} />
            ) : (
              <Text style={[styles.saveBtnText, isSaved && styles.savedBtnText]}>
                {isSaved ? '✓ Saved' : '+ Library'}
              </Text>
            )}
          </Pressable>
        </View>
      </Pressable>
    );
  };

  const renderMessageItem = ({ item }: { item: ChatMessage }) => {
    const isUser = item.sender === 'user';

    return (
      <View style={[styles.messageRow, isUser ? styles.userRow : styles.assistantRow]}>
        {!isUser && (
          <View style={styles.assistantAvatarCircle}>
            <View style={styles.assistantCoreDot} />
          </View>
        )}

        <View
          style={[
            styles.bubble,
            isUser ? styles.userBubble : styles.assistantBubble,
            isFullScreen && !isUser && styles.assistantBubbleFullScreen,
          ]}
        >
          <Text
            style={[
              styles.bubbleText,
              isUser ? styles.userBubbleText : styles.assistantBubbleText,
            ]}
          >
            {item.text}
          </Text>

          {item.recommendations && item.recommendations.length > 0 && (
            <View style={isFullScreen ? styles.recCardsGridFullScreen : styles.recCardsGrid}>
              {item.recommendations.map((rec) => renderSingleRecCard(rec))}
            </View>
          )}
        </View>

        {isUser && (
          <View style={styles.userAvatarCircle}>
            <Text style={styles.userInitial}>{getUserInitial()}</Text>
          </View>
        )}
      </View>
    );
  };

  return (
    <Modal animationType="fade" onRequestClose={handleClose} visible={visible} transparent={true}>
      <TouchableOpacity
        style={[styles.modalBackdrop, isFullScreen && styles.modalBackdropFullScreen]}
        activeOpacity={1}
        onPress={handleClose}
      >
        <TouchableOpacity
          activeOpacity={1}
          style={[
            styles.floatingChatPopup,
            isFullScreen && styles.floatingChatPopupFullScreen,
          ]}
        >
          <SafeAreaView style={styles.screenWrapper}>
            <KeyboardAvoidingView
              style={styles.keyboardContainer}
              behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            >
              <View style={styles.header}>
                <View style={styles.headerTitleGroup}>
                  <View style={styles.assistantAvatarCircleSmall}>
                    <View style={styles.assistantCoreDotSmall} />
                  </View>
                  <View>
                    <Text style={styles.headerTitle}>Vector</Text>
                    <Text style={styles.headerSub}>
                      {incognitoMode ? 'Incognito Mode' : 'Profile Mode'}
                    </Text>
                  </View>
                </View>

                <View style={styles.headerActions}>
                  {authToken && (
                    <Pressable
                      style={({ hovered }: any) => [
                        styles.toggleBtn,
                        incognitoMode ? styles.toggleBtnIncognito : styles.toggleBtnTailored,
                        hovered && styles.toggleBtnHover,
                      ]}
                      onPress={() => setIncognitoMode(!incognitoMode)}
                      accessibilityLabel="Toggle recommendation mode"
                    >
                      <Text
                        style={[
                          styles.toggleBtnText,
                          incognitoMode && styles.toggleBtnTextIncognito,
                        ]}
                      >
                        {incognitoMode ? '🕶️ Incognito' : '🎯 Tailored'}
                      </Text>
                    </Pressable>
                  )}

                  {/* Fullscreen Toggle (Uses ❐ for exit/restore and ⛶ for enter) */}
                  <Pressable
                    style={({ hovered }: any) => [
                      styles.actionIconBtn,
                      hovered && styles.actionIconBtnHover,
                    ]}
                    onPress={() => setIsFullScreen((prev) => !prev)}
                    accessibilityLabel={isFullScreen ? 'Exit Full Screen' : 'Enter Full Screen'}
                  >
                    <Text style={styles.actionIconBtnText}>{isFullScreen ? '❐' : '⛶'}</Text>
                  </Pressable>

                  <Pressable
                    style={({ hovered }: any) => [styles.clearBtn, hovered && styles.clearBtnHover]}
                    onPress={handleClearChat}
                    accessibilityLabel="Clear chat conversation"
                  >
                    <Text style={styles.clearBtnText}>Clear</Text>
                  </Pressable>

                  <Pressable
                    style={({ hovered }: any) => [styles.modalCloseBtn, hovered && styles.modalCloseBtnHover]}
                    onPress={handleClose}
                    accessibilityLabel="Close chat"
                  >
                    <Text style={styles.modalCloseText}>✕</Text>
                  </Pressable>
                </View>
              </View>

              <FlatList
                ref={flatListRef}
                data={messages}
                keyExtractor={(item) => item.id}
                renderItem={renderMessageItem}
                contentContainerStyle={[
                  styles.messageList,
                  isFullScreen && styles.messageListFullScreen,
                ]}
              />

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
                          hovered && !isSelected && styles.filterChipHover,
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
                        <Text style={styles.modalTitle} numberOfLines={1}>
                          {selectedGameForModal.title}
                        </Text>
                        <Pressable
                          style={({ hovered }: any) => [styles.modalCloseBtn, hovered && styles.modalCloseBtnHover]}
                          onPress={() => setSelectedGameForModal(null)}
                        >
                          <Text style={styles.modalCloseText}>✕</Text>
                        </Pressable>
                      </View>

                      <ScrollView style={styles.modalBody} showsVerticalScrollIndicator={false}>
                        {selectedGameForModal.coverUrl ? (
                          <Image
                            source={{ uri: selectedGameForModal.coverUrl }}
                            style={styles.modalBanner}
                            resizeMode="cover"
                          />
                        ) : null}

                        {selectedGameForModal.genre && (
                          <Text style={styles.modalGenre}>{selectedGameForModal.genre}</Text>
                        )}

                        {selectedGameForModal.difficulty && (() => {
                          const diffBadge = resolveDifficultyBadge(selectedGameForModal.difficulty);
                          return (
                            <>
                              <Text style={styles.modalSectionLabel}>Difficulty</Text>
                              <View style={[styles.modalDiffBadge, diffBadge.style]}>
                                <Text style={[styles.modalDiffText, diffBadge.textStyle]}>
                                  {diffBadge.icon} {diffBadge.label}
                                </Text>
                              </View>
                            </>
                          );
                        })()}

                        <Text style={styles.modalSectionLabel}>Supported Platforms</Text>
                        <Text style={styles.modalPlatformsText}>
                          {selectedGameForModal.platforms.join(', ')}
                        </Text>

                        <Text style={styles.modalSectionLabel}>
                          Why this game is a good fit for you
                        </Text>
                        <View style={styles.modalRationaleBox}>
                          <Text style={styles.modalRationaleText}>
                            {selectedGameForModal.matchRationale}
                          </Text>
                        </View>

                        <Text style={styles.modalSectionLabel}>Overview</Text>
                        <Text style={styles.modalDescText}>
                          {selectedGameForModal.description &&
                          selectedGameForModal.description.trim().length > 0
                            ? selectedGameForModal.description
                            : 'Could not find game synopsis'}
                        </Text>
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

export { ChatModal as ChatScreen };

const styles = StyleSheet.create({
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'transparent',
    justifyContent: 'flex-end',
    alignItems: 'flex-end',
    paddingRight: 24,
    paddingBottom: 90,
  },
  modalBackdropFullScreen: {
    justifyContent: 'center',
    alignItems: 'center',
    paddingRight: 0,
    paddingBottom: 0,
    backgroundColor: colors.overlayModal,
  },
  floatingChatPopup: {
    width: 440,
    maxWidth: '92%',
    height: 600,
    maxHeight: '80%',
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.background,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.45,
    shadowRadius: 16,
    elevation: 10,
  },
  floatingChatPopupFullScreen: {
    width: '95%',
    maxWidth: 1140,
    height: '92%',
    maxHeight: '92%',
    borderRadius: 18,
  },
  screenWrapper: { flex: 1, backgroundColor: colors.background },
  keyboardContainer: { flex: 1, width: '100%' },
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
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  toggleBtn: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  toggleBtnTailored: {
    backgroundColor: colors.primarySubtle,
    borderColor: colors.primaryLight,
  },
  toggleBtnIncognito: {
    backgroundColor: colors.surfaceHover,
    borderColor: colors.borderLight,
  },
  toggleBtnHover: { opacity: 0.85 },
  toggleBtnText: { fontSize: 11, fontWeight: '700', color: colors.badgeText },
  toggleBtnTextIncognito: { color: colors.textMuted },
  actionIconBtn: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  actionIconBtnHover: {
    backgroundColor: colors.surfaceHover,
    borderColor: colors.linkText,
  } as any,
  actionIconBtnText: { color: colors.textPrimary, fontSize: 13, fontWeight: 'bold' },
  clearBtn: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  clearBtnHover: { backgroundColor: colors.surfaceHover, borderColor: colors.linkText },
  clearBtnText: { color: colors.textMuted, fontSize: 11, fontWeight: '600' },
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
  assistantCoreDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.accentSky },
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
  assistantCoreDotSmall: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.accentSky },
  userAvatarCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.primary,
    borderWidth: 1.5,
    borderColor: colors.primaryLight,
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 8,
    marginTop: 2,
  },
  userInitial: { color: colors.white, fontSize: 13, fontWeight: 'bold' },
  modalCloseBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.surface,
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  modalCloseBtnHover: { backgroundColor: colors.danger, transform: [{ scale: 1.15 }] },
  modalCloseText: { color: colors.textPrimary, fontSize: 13, fontWeight: 'bold' },
  messageList: { paddingHorizontal: 16, paddingVertical: 16, gap: 12 },
  messageListFullScreen: { paddingHorizontal: 28, paddingVertical: 20 },
  messageRow: { flexDirection: 'row', alignItems: 'flex-start', marginBottom: 8 },
  userRow: { justifyContent: 'flex-end' },
  assistantRow: { justifyContent: 'flex-start' },
  bubble: { maxWidth: '85%', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10 },
  userBubble: { backgroundColor: colors.primary, borderBottomRightRadius: 2 },
  assistantBubble: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderBottomLeftRadius: 2,
  },
  assistantBubbleFullScreen: { maxWidth: '96%', width: '96%' },
  bubbleText: { fontSize: 13, lineHeight: 19 },
  userBubbleText: { color: colors.white },
  assistantBubbleText: { color: colors.textPrimary },
  recCardsGrid: { flexDirection: 'column', gap: 10, marginTop: 10 },
  recCardsGridFullScreen: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 14,
    marginTop: 12,
  },

  // Interactive Recommendation Card with Home & Catalog Hover Animation
  recommendationCard: {
    backgroundColor: colors.surfaceModal,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    cursor: 'pointer',
    transitionProperty: 'transform, border-color, box-shadow',
    transitionDuration: '200ms',
    transitionTimingFunction: 'ease-out',
  } as any,
  recommendationCardHover: {
    transform: [{ scale: 1.02 }, { translateY: -3 }],
    borderColor: colors.primaryLight,
    boxShadow: '0 12px 24px -4px rgba(99, 102, 241, 0.25)',
    zIndex: 10,
  } as any,
  recommendationCardFullScreen: {
    flex: 1,
    minWidth: 280,
    maxWidth: 340,
  },
  cardBanner: { width: '100%', height: 125, borderRadius: 8, marginBottom: 10, backgroundColor: colors.surface },
  cardBannerFullScreen: { height: 145 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  rankBadge: {
    backgroundColor: colors.primary,
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    marginRight: 8,
  },
  rankBadgeText: { color: colors.white, fontSize: 11, fontWeight: '800' },
  cardTitle: { color: colors.textPrimary, fontSize: 15, fontWeight: '700', flex: 1, marginRight: 6 },
  cardRating: { color: colors.warning, fontSize: 11, fontWeight: '700' },
  cardMetaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8, alignItems: 'center' },
  cardTag: {
    fontSize: 11,
    color: colors.textMuted,
    backgroundColor: colors.surface,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardTagText: { fontSize: 10, fontWeight: '700' },
  cardRationale: { color: colors.textBody, fontSize: 12, lineHeight: 16, marginBottom: 10 },
  rationaleLabel: { fontWeight: '700', color: colors.linkText },
  cardActions: { flexDirection: 'row', gap: 8, marginTop: 2 },
  cardBtn: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  cardBtnPending: { opacity: 0.7 },
  detailsBtn: {
    backgroundColor: colors.surfaceHover,
    borderWidth: 1,
    borderColor: colors.border,
  },
  detailsBtnHover: {
    backgroundColor: colors.border,
    borderColor: colors.linkText,
    transform: [{ translateY: -1 }],
  } as any,
  detailsBtnText: { color: colors.textPrimary, fontSize: 12, fontWeight: '600' },
  saveBtn: { backgroundColor: colors.primary },
  saveBtnHover: {
    backgroundColor: colors.primaryHover,
    transform: [{ translateY: -1 }],
    boxShadow: '0 4px 12px rgba(79, 70, 229, 0.35)',
  } as any,
  savedBtn: {
    backgroundColor: colors.successBackground,
    borderWidth: 1,
    borderColor: colors.success,
  },
  savedBtnHover: {
    backgroundColor: colors.successHover,
    borderColor: colors.success,
    transform: [{ translateY: -1 }],
  } as any,
  saveBtnText: { color: colors.white, fontSize: 12, fontWeight: '600' },
  savedBtnText: { color: colors.white },
  filterSection: { paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.surface },
  filterList: { paddingHorizontal: 16, gap: 8 },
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
    backgroundColor: colors.surfaceHover,
  } as any,
  filterChipActive: { backgroundColor: colors.primary, borderColor: colors.primaryLight },
  filterChipText: { color: colors.textMuted, fontSize: 12, fontWeight: '500' },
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
    paddingVertical: 10,
    color: colors.textPrimary,
    fontSize: 13,
  },
  sendButton: {
    backgroundColor: colors.primary,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
    minWidth: 64,
  },
  sendButtonDisabled: { backgroundColor: colors.surface, opacity: 0.6 },
  sendButtonText: { color: colors.white, fontWeight: '700', fontSize: 13 },
  detailsModalOverlay: {
    flex: 1,
    backgroundColor: colors.overlayModal,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '80%',
    backgroundColor: colors.surfaceModal,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 20,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  modalTitle: { color: colors.white, fontSize: 18, fontWeight: 'bold', flex: 1 },
  modalBody: { maxHeight: 420 },
  modalBanner: { width: '100%', height: 160, borderRadius: 8, marginBottom: 12 },
  modalGenre: { color: colors.textMuted, fontSize: 13, marginBottom: 10 },
  modalSectionLabel: { color: colors.linkText, fontSize: 12, fontWeight: 'bold', marginTop: 10, marginBottom: 4 },
  modalPlatformsText: { color: colors.textBody, fontSize: 12 },
  modalDiffBadge: {
    backgroundColor: colors.surfaceModal,
    borderWidth: 1,
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 6,
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    marginTop: 4,
  },
  modalDiffText: { fontSize: 13, fontWeight: '700' },
  modalRationaleBox: {
    backgroundColor: colors.surface,
    borderLeftWidth: 3,
    borderLeftColor: colors.primary,
    padding: 10,
    borderRadius: 4,
    marginTop: 4,
  },
  modalRationaleText: { color: colors.textBody, fontSize: 12, lineHeight: 18 },
  modalDescText: { color: colors.textMuted, fontSize: 12, lineHeight: 17, marginTop: 4 },
});
