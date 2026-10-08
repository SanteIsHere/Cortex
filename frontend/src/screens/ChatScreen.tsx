import React, { useState, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  FlatList,
  Image,
  ActivityIndicator,
  Modal,
  ScrollView,
  SafeAreaView,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';

export type LibraryStatus = 'backlog' | 'playing' | 'completed' | 'dropped';

export interface GameRecommendation {
  recommendationId?: number | null;
  gameId: number;
  title: string;
  rating?: number;
  coverUrl?: string;
  sessionLength: string;
  platforms: string[];
  matchRationale: string;
}

export interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  recommendation?: GameRecommendation;
  timestamp: string;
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
  onRequireAuth?: () => void;
  initialConstraint?: string;
}

const QUICK_FILTERS = [
  '< 30 Mins',
  '< 45 Mins',
  '1+ Hours',
  'Roguelike',
  'Casual',
  'Story-Rich',
  'Steam Deck',
];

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
  onRequireAuth,
  initialConstraint,
}: ChatScreenProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      sender: 'assistant',
      text: "Hey! What kind of gaming session do you have time for today? Tell me how much time you have or what mood you're in.",
      timestamp: 'Just now',
    },
  ]);
  const [inputText, setInputText] = useState<string>('');
  const [activeFilter, setActiveFilter] = useState<string | null>(initialConstraint || null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [savedGamesMap, setSavedGamesMap] = useState<Map<number, LibraryStatus>>(new Map());
  const [selectedGameForModal, setSelectedGameForModal] = useState<GameRecommendation | null>(null);

  const flatListRef = useRef<FlatList>(null);

  const handleToggleLibrary = async (gameId: number) => {
    if (!authToken) {
      if (onRequireAuth) {
        onRequireAuth();
      }
      return;
    }

    const isCurrentlySaved = savedGamesMap.has(gameId);
    const nextSavedState = !isCurrentlySaved;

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
            Authorization: `Bearer ${authToken}`,
          },
          body: nextSavedState ? JSON.stringify({ game_id: gameId, status: 'backlog' }) : undefined,
        });

        if (!res.ok) {
          console.warn(`[Library] Endpoint returned status ${res.status}.`);
        }
      }
    } catch (err) {
      console.warn('[Library] Failed to persist game to backend:', err);
    }
  };

  const handleChangeStatus = async (gameId: number, status: LibraryStatus) => {
    if (!authToken) {
      if (onRequireAuth) {
        onRequireAuth();
      }
      return;
    }

    setSavedGamesMap((prev) => {
      const updated = new Map(prev);
      updated.set(gameId, status);
      return updated;
    });

    try {
      if (onToggleLibrary) {
        await onToggleLibrary(gameId, true, status);
      } else {
        const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
        await fetch(`${baseUrl}/library`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({ game_id: gameId, status }),
        });
      }
    } catch (err) {
      console.warn('[Library] Failed to update game status:', err);
    }
  };

  const handleSendMessage = async (textToSend?: string) => {
    const prompt = (textToSend || inputText).trim();
    if (!prompt || isLoading) return;

    const userMessage: ChatMessage = {
      id: Date.now().toString(),
      sender: 'user',
      text: prompt,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setMessages((prev) => [...prev, userMessage]);
    if (!textToSend) setInputText('');
    setIsLoading(true);

    try {
      const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (authToken) headers['Authorization'] = `Bearer ${authToken}`;

      const response = await fetch(`${baseUrl}/recommendations/chat`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          message: prompt,
          filter: activeFilter,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || 'Failed to fetch recommendation.');
      }

      const assistantMessage: ChatMessage = {
        id: (Date.now() + 1).toString(),
        sender: 'assistant',
        text: data.reply || "Here's a title that matches your session:",
        recommendation: data.recommendation,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };

      setMessages((prev) => [...prev, assistantMessage]);
    } catch (err) {
      const errorMessage: ChatMessage = {
        id: (Date.now() + 1).toString(),
        sender: 'assistant',
        text: "I'm having trouble retrieving a recommendation right now. Please try again shortly.",
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };
      setMessages((prev) => [...prev, errorMessage]);
    } finally {
      setIsLoading(false);
    }
  };

  const renderRecommendationCard = (rec: GameRecommendation) => {
    const currentStatus = savedGamesMap.get(rec.gameId);
    const isSaved = !!currentStatus;

    return (
      <View style={styles.cardContainer}>
        {rec.coverUrl ? (
          <Image source={{ uri: rec.coverUrl }} style={styles.cardCover} resizeMode="cover" />
        ) : (
          <View style={[styles.cardCover, styles.placeholderCover]}>
            <Text style={{ fontSize: 32 }}>🎮</Text>
          </View>
        )}

        <View style={styles.cardDetails}>
          <View style={styles.cardHeaderRow}>
            <Text style={styles.cardTitle} numberOfLines={1}>{rec.title}</Text>
            {rec.rating !== undefined && (
              <Text style={styles.cardRating}>★ {rec.rating.toFixed(1)}</Text>
            )}
          </View>

          <View style={styles.tagRow}>
            <View style={styles.sessionBadge}>
              <Text style={styles.sessionBadgeText}>{rec.sessionLength}</Text>
            </View>
            {rec.platforms.slice(0, 2).map((plat) => (
              <View key={plat} style={styles.platformBadge}>
                <Text style={styles.platformBadgeText}>{plat}</Text>
              </View>
            ))}
          </View>

          <Text style={styles.rationaleText} numberOfLines={2}>
            {rec.matchRationale}
          </Text>

          <View style={styles.cardActionRow}>
            <TouchableOpacity
              style={styles.detailsBtn}
              onPress={() => {
                setSelectedGameForModal(rec);
                if (onViewGameDetails) onViewGameDetails(rec);
              }}
            >
              <Text style={styles.detailsBtnText}>Details</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.libraryBtn, isSaved && styles.libraryBtnSaved]}
              onPress={() => handleToggleLibrary(rec.gameId)}
            >
              <Text style={[styles.libraryBtnText, isSaved && styles.libraryBtnTextSaved]}>
                {isSaved ? `✓ ${currentStatus?.toUpperCase()}` : '+ Library'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    );
  };

  const renderMessageItem = ({ item }: { item: ChatMessage }) => {
    const isUser = item.sender === 'user';
    return (
      <View style={[styles.messageRow, isUser ? styles.userRow : styles.assistantRow]}>
        <View style={[styles.messageBubble, isUser ? styles.userBubble : styles.assistantBubble]}>
          <Text style={[styles.messageText, isUser ? styles.userText : styles.assistantText]}>
            {item.text}
          </Text>
          {item.recommendation && renderRecommendationCard(item.recommendation)}
          <Text style={styles.timestampText}>{item.timestamp}</Text>
        </View>
      </View>
    );
  };

  const isModalGameSaved = selectedGameForModal ? savedGamesMap.has(selectedGameForModal.gameId) : false;
  const modalCurrentStatus = selectedGameForModal ? savedGamesMap.get(selectedGameForModal.gameId) : undefined;

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.centerContainer}>
        {/* Header Bar */}
        <View style={styles.header}>
          <TouchableOpacity onPress={onNavigateBack} style={styles.backBtn}>
            <Text style={styles.backBtnText}>‹ Back</Text>
          </TouchableOpacity>
          <Text style={styles.headerTitle}>AI Recommendation Chat</Text>
          <View style={{ width: 40 }} />
        </View>

        {/* Chat History List */}
        <FlatList
          ref={flatListRef}
          data={messages}
          keyExtractor={(item) => item.id}
          renderItem={renderMessageItem}
          contentContainerStyle={styles.messageList}
          onContentSizeChange={() => flatListRef.current?.scrollToEnd({ animated: true })}
        />

        {/* Input Bar with Quick Filter Chips Anchored Right Above */}
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.bottomControls}>
            <View style={styles.filterBar}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterScroll}>
                {QUICK_FILTERS.map((filter) => {
                  const isSelected = activeFilter === filter;
                  return (
                    <TouchableOpacity
                      key={filter}
                      style={[styles.filterChip, isSelected && styles.filterChipSelected]}
                      onPress={() => setActiveFilter(isSelected ? null : filter)}
                    >
                      <Text style={[styles.filterChipText, isSelected && styles.filterChipTextSelected]}>
                        {filter}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>

            <View style={styles.inputContainer}>
              <TextInput
                style={styles.inputField}
                placeholder="Type your request (e.g. '30-minute rogue deckbuilder')..."
                placeholderTextColor="#64748B"
                value={inputText}
                onChangeText={setInputText}
                onSubmitEditing={() => handleSendMessage()}
                returnKeyType="send"
              />
              <TouchableOpacity
                style={[styles.sendBtn, (!inputText.trim() || isLoading) && styles.sendBtnDisabled]}
                onPress={() => handleSendMessage()}
                disabled={!inputText.trim() || isLoading}
              >
                {isLoading ? (
                  <ActivityIndicator color="#FFF" size="small" />
                ) : (
                  <Text style={styles.sendBtnText}>Send</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>

        {/* Details & Status Modal */}
        {selectedGameForModal && (
          <Modal visible transparent animationType="fade" onRequestClose={() => setSelectedGameForModal(null)}>
            <View style={styles.modalBackdrop}>
              <View style={styles.modalContent}>
                <View style={styles.modalHeaderRow}>
                  <Text style={styles.modalTitle} numberOfLines={1}>{selectedGameForModal.title}</Text>
                  <TouchableOpacity onPress={() => setSelectedGameForModal(null)}>
                    <Text style={styles.modalCloseText}>✕</Text>
                  </TouchableOpacity>
                </View>

                <ScrollView style={{ maxHeight: 420 }}>
                  {selectedGameForModal.coverUrl && (
                    <Image source={{ uri: selectedGameForModal.coverUrl }} style={styles.modalCover} resizeMode="cover" />
                  )}

                  <Text style={styles.modalSectionLabel}>Match Reason</Text>
                  <Text style={styles.modalBodyText}>{selectedGameForModal.matchRationale}</Text>

                  <Text style={styles.modalSectionLabel}>Platforms</Text>
                  <Text style={styles.modalBodyText}>{selectedGameForModal.platforms.join(', ')}</Text>

                  {/* Set Library Status is ONLY enabled for logged-in users */}
                  {authToken ? (
                    <>
                      <Text style={styles.modalSectionLabel}>Set Library Status</Text>
                      <View style={styles.statusPillGroup}>
                        {STATUS_OPTIONS.map((opt) => {
                          const isSelected = isModalGameSaved && modalCurrentStatus === opt.value;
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
                    </>
                  ) : (
                    <TouchableOpacity
                      style={styles.guestStatusPrompt}
                      onPress={() => {
                        setSelectedGameForModal(null);
                        onRequireAuth?.();
                      }}
                    >
                      <Text style={styles.guestPromptText}>
                        🔒 <Text style={{ color: '#818CF8', fontWeight: 'bold' }}>Sign in</Text> to track this game in your library
                      </Text>
                    </TouchableOpacity>
                  )}
                </ScrollView>
              </View>
            </View>
          </Modal>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#090D16', alignItems: 'center' },
  centerContainer: { flex: 1, width: '100%', maxWidth: 720, backgroundColor: '#090D16' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16 },
  backBtn: { padding: 4 },
  backBtnText: { color: '#818CF8', fontSize: 16, fontWeight: '600' },
  headerTitle: { fontSize: 18, fontWeight: 'bold', color: '#F8FAFC' },
  messageList: { padding: 16, gap: 12, flexGrow: 1 },
  messageRow: { flexDirection: 'row', width: '100%' },
  userRow: { justifyContent: 'flex-end' },
  assistantRow: { justifyContent: 'flex-start' },
  messageBubble: { maxWidth: '85%', padding: 12, borderRadius: 14 },
  userBubble: { backgroundColor: '#4F46E5', borderBottomRightRadius: 2 },
  assistantBubble: { backgroundColor: '#1E293B', borderBottomLeftRadius: 2 },
  messageText: { fontSize: 14, lineHeight: 20 },
  userText: { color: '#FFFFFF' },
  assistantText: { color: '#F8FAFC' },
  timestampText: { fontSize: 10, color: '#64748B', alignSelf: 'flex-end', marginTop: 4 },
  cardContainer: { backgroundColor: '#0F172A', borderRadius: 10, marginTop: 10, overflow: 'hidden', borderWidth: 1, borderColor: '#334155' },
  cardCover: { width: '100%', height: 130 },
  placeholderCover: { backgroundColor: '#1E293B', justifyContent: 'center', alignItems: 'center' },
  cardDetails: { padding: 12 },
  cardHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { color: '#F8FAFC', fontSize: 15, fontWeight: 'bold', flex: 1 },
  cardRating: { color: '#FBBF24', fontSize: 12, fontWeight: 'bold', marginLeft: 8 },
  tagRow: { flexDirection: 'row', gap: 6, marginVertical: 6 },
  sessionBadge: { backgroundColor: '#312E81', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  sessionBadgeText: { color: '#C7D2FE', fontSize: 10, fontWeight: 'bold' },
  platformBadge: { backgroundColor: '#334155', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 },
  platformBadgeText: { color: '#94A3B8', fontSize: 10 },
  rationaleText: { color: '#94A3B8', fontSize: 12, lineHeight: 16, marginBottom: 10 },
  cardActionRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
  detailsBtn: { flex: 1, backgroundColor: '#334155', paddingVertical: 8, borderRadius: 6, alignItems: 'center' },
  detailsBtnText: { color: '#F8FAFC', fontSize: 12, fontWeight: 'bold' },
  libraryBtn: { flex: 1, backgroundColor: '#4F46E5', paddingVertical: 8, borderRadius: 6, alignItems: 'center' },
  libraryBtnSaved: { backgroundColor: '#065F46' },
  libraryBtnText: { color: '#FFF', fontSize: 12, fontWeight: 'bold' },
  libraryBtnTextSaved: { color: '#34D399' },
  bottomControls: { backgroundColor: '#090D16', borderTopWidth: 1, borderTopColor: '#1E293B', paddingBottom: Platform.OS === 'ios' ? 8 : 4 },
  filterBar: { paddingHorizontal: 12, paddingVertical: 8 },
  filterScroll: { gap: 8 },
  filterChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, backgroundColor: '#1E293B', borderWidth: 1, borderColor: '#334155' },
  filterChipSelected: { backgroundColor: '#4F46E5', borderColor: '#6366F1' },
  filterChipText: { color: '#94A3B8', fontSize: 12, fontWeight: '600' },
  filterChipTextSelected: { color: '#FFF' },
  inputContainer: { flexDirection: 'row', paddingHorizontal: 12, paddingBottom: 8, gap: 8, alignItems: 'center' },
  inputField: { flex: 1, backgroundColor: '#1E293B', borderRadius: 20, paddingHorizontal: 16, paddingVertical: 10, color: '#FFF', fontSize: 14, borderWidth: 1, borderColor: '#334155' },
  sendBtn: { backgroundColor: '#4F46E5', paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20 },
  sendBtnDisabled: { opacity: 0.5 },
  sendBtnText: { color: '#FFF', fontWeight: 'bold', fontSize: 13 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(5, 8, 15, 0.75)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  modalContent: { width: '100%', maxWidth: 420, backgroundColor: '#0F172A', borderRadius: 14, padding: 18, borderWidth: 1, borderColor: '#334155' },
  modalHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  modalTitle: { color: '#FFF', fontSize: 18, fontWeight: 'bold', flex: 1 },
  modalCloseText: { color: '#94A3B8', fontSize: 18, fontWeight: 'bold', padding: 4 },
  modalCover: { width: '100%', height: 160, borderRadius: 8, marginBottom: 10 },
  modalSectionLabel: { color: '#818CF8', fontSize: 12, fontWeight: 'bold', marginTop: 10, marginBottom: 4 },
  modalBodyText: { color: '#CBD5E1', fontSize: 13, lineHeight: 18 },
  statusPillGroup: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  statusPill: { backgroundColor: '#1E293B', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, borderWidth: 1, borderColor: '#334155' },
  statusPillSelected: { backgroundColor: '#4F46E5', borderColor: '#818CF8' },
  statusPillText: { color: '#94A3B8', fontSize: 12, fontWeight: '600' },
  statusPillTextSelected: { color: '#FFF' },
  guestStatusPrompt: { backgroundColor: '#1E293B', padding: 12, borderRadius: 8, marginTop: 14, alignItems: 'center', borderWidth: 1, borderColor: '#334155' },
  guestPromptText: { color: '#94A3B8', fontSize: 12 },
});
