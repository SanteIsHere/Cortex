// frontend/src/components/ChatModal.tsx
import React, { useState, useRef, useEffect, useLayoutEffect } from 'react';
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
import { getDifficultyBadge } from './GameCard';

export type LibraryStatus = 'backlog' | 'playing' | 'completed' | 'dropped';

export type { GameRecommendation, ChatMessage } from '../types/chat';
import type { GameRecommendation, ChatMessage } from '../types/chat';
import { usePersistentChat } from '../hooks/usePersistentChat';
import { chatCanSend } from '../services/persistentChat';
import { persistentMessage, canSaveRecommendation, libraryPayload, chatDifficultyLabel } from '../services/chatPresentation';
import { sendGuestChat } from '../services/guestChat';
import { RequestInterrupted, RequestScope } from '../services/boundedRequest';
import type { GuestSaveIntent } from '../services/guestSaveIntent';
import { confirmGuestLibrarySave } from '../services/guestLibrarySave';
import { ChatScrollPolicy } from '../services/chatScroll';
import { freshChatToken, isCurrentChatUser } from '../services/chatAuth';

export interface ChatScreenProps {
  authToken?: string | null;
  authUid?: string | null;
  authRestoring?: boolean;
  loginRevision?: number;
  guestSaveIntent?: GuestSaveIntent | null;
  onGuestSaveRequested?: (card: GameRecommendation) => void;
  onDismissGuestSave?: (id: string) => void;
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

const createWelcomeMessage = (): ChatMessage => ({
  id: `welcome-${Date.now()}`,
  sender: 'assistant',
  text: "Hello! I'm Vector, your Cortex recommendation assistant. What kind of game are you looking for today?",
  timestamp: new Date(),
});

export default function ChatScreen({
  authToken,
  authUid = null,
  authRestoring = false,
  loginRevision = 0,
  guestSaveIntent = null,
  onGuestSaveRequested,
  onDismissGuestSave,
  onClose,
  visible,
  onRequireAuth,
  initialConstraint,
}: ChatScreenProps) {
  const [guestMessages, setMessages] = useState<ChatMessage[]>([createWelcomeMessage()]);

  const [inputText, setInputText] = useState<string>('');
  const [selectedFilter, setSelectedFilter] = useState<string | null>(initialConstraint || null);
  const [guestLoading, setIsLoading] = useState<boolean>(false);
  const [savedGameIds, setSavedGameIds] = useState<Set<string>>(new Set());
  const [savedInternalIds, setSavedInternalIds] = useState<Map<string, number>>(new Map());
  const [savingGameIds, setSavingGameIds] = useState<Set<string>>(new Set());
  const [selectedGameForModal, setSelectedGameForModal] = useState<GameRecommendation | null>(null);

  const persistent = Boolean(authUid || authToken);
  const { controller, state: chat } = usePersistentChat(authUid, visible && !authRestoring, loginRevision);
  const messages = persistent ? chat.messages.map(persistentMessage) : guestMessages;
  const isLoading = persistent ? chat.loading || chat.busy : guestLoading;
  const sendEnabled = !authRestoring && (persistent ? !!controller && chatCanSend(chat) : !guestLoading);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const identity = useRef(0);
  const guestAbort = useRef<AbortController | null>(null);
  const guestSaveRequests = useRef(new RequestScope());
  useEffect(() => {
    identity.current++; guestAbort.current?.abort();
    setMessages([createWelcomeMessage()]); setIsLoading(false); setInputText('');
    setSelectedFilter(initialConstraint || null); setSavedGameIds(new Set());
    setSavedInternalIds(new Map()); setSavingGameIds(new Set()); setSelectedGameForModal(null);
    setShowHistory(false); setConfirmDelete(false); setLibraryError(null);
    return () => { identity.current++; guestAbort.current?.abort(); guestSaveRequests.current.cancel(); };
  }, [authUid]);
  useEffect(() => { setSelectedGameForModal(null); setConfirmDelete(false); setInputText(''); }, [chat.active?.conversationId]);
  const flatListRef = useRef<FlatList>(null);
  const scroll = useRef(new ChatScrollPolicy());
  const threadKey = persistent ? chat.active?.conversationId ?? 'saved-empty' : 'guest';
  const firstMessageId = messages[0]?.id;
  const latest = messages[messages.length - 1];
  const scrollThread = useRef(''), scrollLast = useRef('');
  // Virtualized rows/spacers can change total height independently of the visible row.
  // Keep a real row anchor on web; native continues using the measured-height policy.
  const webAnchor = useRef<{ id: string; top: number; seeks: number } | null>(null);
  const webScrollNode = (): HTMLElement | null => Platform.OS === 'web' ? flatListRef.current?.getScrollableNode() ?? null : null;
  const contentHeight = useRef(0);
  const scrollFrame = useRef<ReturnType<typeof requestAnimationFrame> | null>(null);
  const scheduleScroll = () => {
    if (scrollFrame.current !== null) cancelAnimationFrame(scrollFrame.current);
    scrollFrame.current = requestAnimationFrame(() => {
      scrollFrame.current = null;
      const action = scroll.current.onSize(contentHeight.current);
      // Use the measured boundary, not FlatList's estimate of variable-height rows.
      const node = webScrollNode(), anchor = webAnchor.current;
      const row = anchor && node ? document.getElementById(anchor.id) : null;
      if (row && node && node.contains(row)) {
        anchor!.seeks = 0;
        const delta = row.getBoundingClientRect().top - node.getBoundingClientRect().top - anchor!.top;
        if (Math.abs(delta) > 0.5) flatListRef.current?.scrollToOffset({ offset: node.scrollTop + delta, animated: false });
      } else if (anchor && node && anchor.seeks++ < 16) {
        // Prepending may temporarily unmount the anchor. Seek its new index to
        // materialize it, then correct with actual geometry on a later frame.
        const index = messages.findIndex(message => `vector-message-${message.id}` === anchor.id);
        if (index >= 0) flatListRef.current?.scrollToIndex({ index, animated: false, viewOffset: anchor.top });
        scheduleScroll();
      } else if (action?.kind === 'bottom') flatListRef.current?.scrollToOffset({ offset: node?.scrollHeight ?? contentHeight.current, animated: false });
      else if (action?.kind === 'offset') flatListRef.current?.scrollToOffset({ offset: action.offset, animated: false });
    });
  };
  useLayoutEffect(() => {
    const lastSignature = latest ? `${latest.id}:${latest.status ?? ''}:${latest.text}` : '';
    if (scrollThread.current !== threadKey || scrollLast.current !== lastSignature) webAnchor.current = null;
    scroll.current.update(threadKey, messages);
    scrollThread.current = threadKey; scrollLast.current = lastSignature;
    scheduleScroll();
  }, [threadKey, firstMessageId, latest?.id, latest?.status, latest?.text]);
  useEffect(() => () => { if (scrollFrame.current !== null) cancelAnimationFrame(scrollFrame.current); }, []);
  useEffect(() => {
    const node = webScrollNode();
    if (!node) return;
    const release = () => { webAnchor.current = null; scroll.current.onUserScroll(); };
    node.addEventListener('wheel', release, { passive: true });
    node.addEventListener('touchstart', release, { passive: true });
    node.addEventListener('pointerdown', release, { passive: true });
    node.addEventListener('keydown', release);
    return () => { node.removeEventListener('wheel', release); node.removeEventListener('touchstart', release); node.removeEventListener('pointerdown', release); node.removeEventListener('keydown', release); };
  }, [threadKey]);
  const loadOlderMessages = async () => {
    if (!controller || chat.busy) return;
    const node = webScrollNode();
    if (node) {
      const box = node.getBoundingClientRect();
      const row = Array.from(node.querySelectorAll<HTMLElement>('[id^="vector-message-"]')).find(row => {
        const rect = row.getBoundingClientRect(); return rect.bottom > box.top && rect.top < box.bottom;
      });
      webAnchor.current = row ? { id: row.id, top: row.getBoundingClientRect().top - box.top, seeks: 0 } : null;
    }
    scroll.current.beginPrepend();
    const before = controller.getSnapshot().messages[0]?.messageId;
    await controller.olderMessages();
    if (controller.getSnapshot().messages[0]?.messageId === before) { scroll.current.cancelPrepend(); webAnchor.current = null; }
  };
  const [confirmingGuestSave, setConfirmingGuestSave] = useState(false);
  const guestSaveBusy = useRef(false);
  const libraryVersion = useRef(0);
  const confirmGuestSave = async () => {
    if (!guestSaveIntent || guestSaveIntent.ownerUid !== authUid || !authUid || guestSaveBusy.current ||
      authRestoring || !chat.accountVerified || chat.fatal) return;
    const epoch = identity.current, intent = guestSaveIntent;
    const attempt = guestSaveRequests.current.begin();
    ++libraryVersion.current; guestSaveBusy.current = true; setConfirmingGuestSave(true); setLibraryError(null);
    try {
      const result = await confirmGuestLibrarySave(intent, authUid,
        process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api', () => freshChatToken(authUid),
        () => epoch === identity.current && guestSaveRequests.current.current(attempt) && isCurrentChatUser(authUid),
        undefined, { signal: attempt.signal });
      if (epoch !== identity.current || !guestSaveRequests.current.current(attempt)) return;
      const externalId = intent.card.external_api_id!;
      setSavedGameIds(ids => new Set(ids).add(externalId));
      if (result.gameId) setSavedInternalIds(ids => new Map(ids).set(externalId, result.gameId!));
      onDismissGuestSave?.(intent.id);
    } catch (error) {
      if (epoch === identity.current && guestSaveRequests.current.current(attempt)) setLibraryError(error instanceof RequestInterrupted
        ? 'Library save timed out. It may have completed. Confirm Save again to check Library before retrying.'
        : 'Could not confirm the Library save. Check Library before trying again.');
    } finally {
      if (guestSaveRequests.current.finish(attempt) && epoch === identity.current) { guestSaveBusy.current = false; setConfirmingGuestSave(false); }
    }
  };

  const cancelGuestSave = () => {
    if (guestSaveRequests.current.cancel()) {
      guestSaveBusy.current = false; setConfirmingGuestSave(false);
      setLibraryError('Save canceled. A request already sent may still complete; check Library before saving again.');
    }
    if (guestSaveIntent) onDismissGuestSave?.(guestSaveIntent.id);
  };
  useEffect(() => {
    if (!visible && guestSaveRequests.current.cancel()) {
      guestSaveBusy.current = false; setConfirmingGuestSave(false);
      setLibraryError('Save interrupted. Check Library or confirm again to verify its outcome.');
    }
  }, [visible]);

  useEffect(() => {
    // The legacy Library route can provision users. Never call it for an unverified/rejected chat account.
    if (!authUid || !visible || authRestoring || !chat.accountVerified || chat.fatal) return;
    const epoch = identity.current;
    const abort = new AbortController();
    const version = libraryVersion.current;

    const fetchUserLibrary = async () => {
      try {
        const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
        const token = await freshChatToken(authUid);
        const res = await fetch(`${baseUrl}/library`, {
          signal: abort.signal, headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const data = await res.json();
          if (epoch !== identity.current || abort.signal.aborted || version !== libraryVersion.current) return;
          const lib: any[] = data.library || [];
          const extSet = new Set<string>();
          const idMap = new Map<string, number>();
          for (const g of lib) {
            if (g.external_api_id) {
              extSet.add(String(g.external_api_id));
              idMap.set(String(g.external_api_id), g.game_id);
            }

          }
          setSavedGameIds(extSet);
          setSavedInternalIds(idMap);
        }
      } catch (err) {
        // Chat remains usable when the optional Library status lookup is unavailable.
      }
    };

    void fetchUserLibrary();
    return () => abort.abort();
  }, [authUid, visible, authRestoring, chat.accountVerified, chat.fatal]);

  const handleClearChat = () => {
    identity.current++; guestAbort.current?.abort(); setIsLoading(false);
    setMessages([createWelcomeMessage()]);
    setInputText('');
    setSelectedFilter(null);
  };

  const handleSendMessage = async (textToSend?: string, filterOverride = selectedFilter) => {
    const query = (textToSend || inputText).trim();
    if (!query || !sendEnabled) return;
    if (persistent) {
      setInputText('');
      await controller?.send(query, filterOverride);
      return;
    }
    const epoch = identity.current;
    const abort = new AbortController(); guestAbort.current = abort;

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
      const aiMessage = await sendGuestChat(baseUrl, query, selectedFilter, abort.signal);
      if (epoch !== identity.current || abort.signal.aborted) return;

      setMessages((prev) => [...prev, aiMessage]);
    } catch (err: any) {
      if (epoch !== identity.current || abort.signal.aborted) return;
      const errorMessage: ChatMessage = {
        id: (Date.now() + 1).toString(),
        sender: 'assistant',
        text: `Unable to retrieve recommendation (${err.message}).`,
        timestamp: new Date(),
      };
      setMessages((prev) => [...prev, errorMessage]);
    } finally {
      if (epoch !== identity.current || abort.signal.aborted) return;
      setIsLoading(false);
    }
  };

  const handleSaveToggle = async (rec: GameRecommendation) => {
    const gameIdentifier = canSaveRecommendation(rec) ? rec.external_api_id! : null;
    if (!gameIdentifier) {
      console.warn('[ChatModal] Game has no identifier to save.');
      return;
    }

    if (!authUid) {
      if (onGuestSaveRequested) onGuestSaveRequested(rec);
      else if (onRequireAuth) onRequireAuth();
      return;
    }

    if (authRestoring || !chat.accountVerified || chat.fatal || confirmingGuestSave || savingGameIds.has(gameIdentifier)) return;

    ++libraryVersion.current;
    setSavingGameIds((prev) => new Set(prev).add(gameIdentifier));
    const isCurrentlySaved = savedGameIds.has(gameIdentifier);
    const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';

    const epoch = identity.current;
    try {
      const token = await freshChatToken(authUid);
      if (epoch !== identity.current) return;
      if (isCurrentlySaved) {
        const internalId = savedInternalIds.get(gameIdentifier) || rec.gameId;
        if (!internalId) return;
        const response = await fetch(`${baseUrl}/library/${internalId}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!response.ok) throw new Error(`Library removal failed (${response.status})`);
        if (epoch !== identity.current) return;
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
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(libraryPayload(rec)),
        });

        if (!response.ok) throw new Error(`Library save failed (${response.status})`);
        const saved = await response.json();
        if (epoch !== identity.current) return;
        const createdId = saved.game_id || rec.gameId;
        if (createdId) {
          setSavedInternalIds((prev) => new Map(prev).set(gameIdentifier, createdId));
        }
        if (epoch !== identity.current) return;
        setSavedGameIds((prev) => {
          const updated = new Set(prev);
          updated.add(gameIdentifier);
          return updated;
        });
      }
    } catch (err) {
      if (epoch === identity.current) setLibraryError('Could not update Library. Please try again.');
    } finally {
      if (epoch !== identity.current) return;
      setSavingGameIds((prev) => {
        const updated = new Set(prev);
        updated.delete(gameIdentifier);
        return updated;
      });
    }
  };

  const renderMessageItem = ({ item }: { item: ChatMessage }) => {
    const isUser = item.sender === 'user';
    const recKey = item.recommendation?.external_api_id || '';
    const saveable = !!item.recommendation && canSaveRecommendation(item.recommendation);
    const isSaved = Boolean(recKey && savedGameIds.has(recKey));
    const isSaving = Boolean(recKey && savingGameIds.has(recKey));
    const difficultyBadge = item.recommendation?.difficulty
      ? { ...getDifficultyBadge(item.recommendation.difficulty),
          label: chatDifficultyLabel(item.recommendation.difficulty, getDifficultyBadge(item.recommendation.difficulty).label) }
      : null;

    return (
      <View nativeID={`vector-message-${item.id}`} onLayout={scheduleScroll} style={[styles.messageRow, isUser ? styles.userRow : styles.assistantRow]}>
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
              {/* Full Game Banner */}
              {item.recommendation.coverUrl ? (
                <Image
                  source={{ uri: item.recommendation.coverUrl }}
                  style={styles.cardBanner}
                  resizeMode="cover"
                />
              ) : null}

              <View style={styles.cardHeader}>
                <Text style={styles.cardTitle} numberOfLines={1}>
                  {item.recommendation.title}
                </Text>
                <Text style={styles.cardRating}>
                  {item.recommendation.rating === null ? 'Rating unavailable' : `★ ${item.recommendation.rating.toFixed(1)} / 5`}
                </Text>
              </View>

              <View style={styles.cardMetaRow}>
                <Text style={styles.cardTag}>⏱ {item.recommendation.sessionLength || 'Session length unknown'}</Text>

                {/* Difficulty Tag on AI Chat Recommendation Card */}
                {difficultyBadge && (
                  <View style={[styles.cardTag, difficultyBadge.style]}>
                    <Text style={[styles.cardTagText, difficultyBadge.textStyle]}>
                      {difficultyBadge.icon} {difficultyBadge.label}
                    </Text>
                  </View>
                )}

                <Text style={styles.cardTag}>{item.recommendation.platforms.join(', ') || 'Platforms unavailable'}</Text>
              </View>

              <Text style={styles.cardRationale}>
                <Text style={styles.rationaleLabel}>Why this is a good fit: </Text>
                {item.recommendation.matchRationale || 'Match details unavailable.'}
              </Text>

              <View style={styles.cardActions}>
                <TouchableOpacity
                  style={[styles.cardBtn, styles.detailsBtn]}
                  onPress={() => setSelectedGameForModal(item.recommendation!)}
                >
                  <Text style={styles.detailsBtnText}>View Details</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.cardBtn,
                    isSaved ? styles.savedBtn : styles.saveBtn,
                    (!saveable || isSaving) && styles.cardBtnPending,
                  ]}
                  disabled={isSaving || !saveable || (persistent && (authRestoring || !chat.accountVerified || chat.fatal || confirmingGuestSave))}
                  accessibilityRole="button"
                  accessibilityLabel={saveable ? (isSaved ? 'Remove from Library' : 'Save to Library') : 'Save unavailable: no RAWG identifier'}
                  onPress={() => handleSaveToggle(item.recommendation!)}
                >
                  {isSaving ? (
                    <ActivityIndicator size="small" color={colors.white} />
                  ) : (
                    <Text style={styles.saveBtnText}>{!saveable ? 'Unavailable' : isSaved ? '✓ Saved' : '+ Library'}</Text>
                  )}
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

                <View style={styles.headerActions}>
                  {persistent && <Pressable accessibilityRole="button" accessibilityLabel="Conversation history"
                    disabled={authRestoring} accessibilityState={{ expanded: showHistory }} style={styles.clearBtn} onPress={() => setShowHistory(!showHistory)}>
                    <Text style={styles.clearBtnText}>History</Text>
                  </Pressable>}
                  <Pressable
                    style={({ hovered }: any) => [styles.clearBtn, hovered && styles.clearBtnHover]}
                    accessibilityRole="button"
                    disabled={authRestoring || (persistent && (chat.loading || chat.busy || chat.fatal))}
                    onPress={() => persistent ? void controller?.newChat() : handleClearChat()}
                  >
                    <Text style={styles.clearBtnText}>{persistent ? 'New Chat' : 'Clear'}</Text>
                  </Pressable>

                  <Pressable
                    style={({ hovered }: any) => [styles.modalCloseBtn, hovered && styles.modalCloseBtnHover]}
                    onPress={onClose}
                  >
                    <Text style={styles.modalCloseText}>✕</Text>
                  </Pressable>
                </View>
              </View>

              {persistent && showHistory && <ScrollView style={styles.historyPanel} accessibilityLabel="Saved conversations">
                {chat.conversations.length === 0 && <Text style={styles.notice}>No saved conversations yet.</Text>}
                {chat.conversations.map(conversation => <Pressable key={conversation.conversationId} accessibilityRole="button"
                  accessibilityState={{ selected: conversation.conversationId === chat.active?.conversationId }}
                  style={[styles.historyItem, conversation.conversationId === chat.active?.conversationId && styles.filterChipActive]}
                  disabled={authRestoring}
                  onPress={() => { setShowHistory(false); void controller?.open(conversation.conversationId); }}>
                  <Text style={styles.clearBtnText}>{conversation.title} · {new Date(conversation.createdAt).toLocaleString()}</Text>
                </Pressable>)}
                {!!chat.nextCursor && <Pressable accessibilityRole="button" disabled={authRestoring || chat.busy} onPress={() => void controller?.moreConversations()}>
                  <Text style={styles.notice}>Load more conversations</Text></Pressable>}
              </ScrollView>}
              {persistent && !controller && <Text style={styles.notice}>Your account could not be identified. Sign in again to access saved chat.</Text>}
              {authRestoring && <Text style={styles.notice}>Restoring your session…</Text>}
              {persistent && chat.loading && <ActivityIndicator accessibilityLabel="Loading conversation" color={colors.primary} />}
              {persistent && chat.error && <View accessibilityLiveRegion="polite">
                <Text style={styles.notice}>{chat.error}</Text>
                {chat.fatal ? <Pressable accessibilityRole="button" onPress={onRequireAuth}><Text style={styles.notice}>Sign in</Text></Pressable>
                  : !chat.pending && <Pressable accessibilityRole="button" onPress={() => void controller?.start()}><Text style={styles.notice}>Reload conversations</Text></Pressable>}
              </View>}
              {libraryError && <Pressable accessibilityRole="button" onPress={() => setLibraryError(null)}><Text style={styles.notice}>{libraryError} Dismiss</Text></Pressable>}
              {persistent && chat.active && <View style={styles.conversationBar}>
                <Text style={styles.clearBtnText}>{chat.active.title}</Text>
                <Pressable accessibilityRole="button" disabled={authRestoring || chat.busy || chat.loading || chat.fatal} onPress={() => setConfirmDelete(true)}>
                  <Text style={styles.clearBtnText}>Delete chat</Text></Pressable>
              </View>}
              {confirmDelete && <View style={styles.conversationBar}>
                <Text style={styles.clearBtnText}>Delete this conversation permanently?</Text>
                <Pressable accessibilityRole="button" onPress={() => { setConfirmDelete(false); void controller?.deleteActive(); }}><Text style={styles.clearBtnText}>Delete</Text></Pressable>
                <Pressable accessibilityRole="button" onPress={() => setConfirmDelete(false)}><Text style={styles.clearBtnText}>Cancel</Text></Pressable>
              </View>}
              {guestSaveIntent?.ownerUid === authUid && authUid && <View style={styles.recoveryPanel} accessibilityLiveRegion="polite">
                <Text style={styles.clearBtnText}>Save {guestSaveIntent.card.title} to your Library?</Text>
                <View style={styles.headerActions}>
                  <Pressable accessibilityRole="button" disabled={confirmingGuestSave || authRestoring || !chat.accountVerified || chat.fatal}
                    style={styles.clearBtn} onPress={() => void confirmGuestSave()}>
                    <Text style={styles.clearBtnText}>{confirmingGuestSave ? 'Saving…' : 'Confirm Save'}</Text>
                  </Pressable>
                  <Pressable accessibilityRole="button" style={styles.clearBtn}
                    onPress={cancelGuestSave}><Text style={styles.clearBtnText}>Cancel</Text></Pressable>
                </View>
              </View>}
              {/* Chat Thread */}
              <FlatList
                key={threadKey}
                testID="vector-chat-messages"
                ref={flatListRef}
                data={messages}
                keyExtractor={(item) => item.id}
                onScroll={event => scroll.current.onScroll(event.nativeEvent.contentOffset.y, event.nativeEvent.layoutMeasurement.height)}
                onScrollBeginDrag={() => { webAnchor.current = null; scroll.current.onUserScroll(); }}
                onScrollToIndexFailed={({ index, averageItemLength }) => {
                  flatListRef.current?.scrollToOffset({ offset: index * averageItemLength, animated: false });
                }}
                scrollEventThrottle={16}
                onContentSizeChange={(_width, height) => {
                  contentHeight.current = height;
                  scheduleScroll();
                }}
                renderItem={renderMessageItem}
                ListHeaderComponent={persistent && chat.nextBeforeTurn ? <Pressable accessibilityRole="button" disabled={authRestoring || chat.busy} onPress={() => void loadOlderMessages()}>
                  <Text style={styles.notice}>Load earlier messages</Text></Pressable> : null}
                ListEmptyComponent={persistent && !chat.loading ? <Text style={styles.notice}>{chat.active
                  ? "Hello! I'm Vector. What kind of game are you looking for today?" : 'Choose a conversation from History or select New Chat to begin.'}</Text> : null}
                contentContainerStyle={styles.messageList}
              />

              {persistent && chat.pending && <View accessibilityLiveRegion="polite" style={styles.recoveryPanel}>
                <Text style={styles.clearBtnText}>{chat.pending.exhausted ? 'Retry limit reached. Send a new message or start a new chat.'
                  : chat.pending.status === 'failed' ? 'This turn failed. Your original message and filters are preserved.'
                  : 'Checking this saved request. You can safely check or recover it using its original request ID.'}</Text>
                {!chat.pending.exhausted && <Pressable accessibilityRole="button" disabled={authRestoring || chat.busy || chat.fatal} onPress={() => void controller?.retry()}>
                  <Text style={styles.notice}>{chat.pending.status === 'failed' ? 'Retry original request' : 'Check / recover request'}</Text></Pressable>}
              </View>}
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
                        disabled={!sendEnabled}
                        accessibilityRole="button"
                        onPress={() => {
                          const next = selectedFilter === item ? null : item;
                          setSelectedFilter(next);
                          if (next) void handleSendMessage(`Looking for something: ${next}`, persistent ? next : selectedFilter);
                        }}
                      >
                        <Text style={[styles.filterChipText, isSelected && styles.filterChipTextActive]}>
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
                  editable={sendEnabled}
                  maxLength={4000}
                  accessibilityLabel="Message Vector"
                  value={inputText}
                  onChangeText={setInputText}
                  onSubmitEditing={() => handleSendMessage()}
                />
                <TouchableOpacity
                  style={[
                    styles.sendButton,
                    (!inputText.trim() || !sendEnabled) && styles.sendButtonDisabled,
                  ]}
                  onPress={() => handleSendMessage()}
                  disabled={!inputText.trim() || !sendEnabled}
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

                        {/* Difficulty Section */}
                        {selectedGameForModal.difficulty && (
                          <>
                            <Text style={styles.modalSectionLabel}>Difficulty</Text>
                            <Text style={styles.modalPlatformsText}>
                              {getDifficultyBadge(selectedGameForModal.difficulty).icon}{' '}
                              {chatDifficultyLabel(selectedGameForModal.difficulty, getDifficultyBadge(selectedGameForModal.difficulty).label)}
                            </Text>
                          </>
                        )}

                        <Text style={styles.modalSectionLabel}>Supported Platforms</Text>
                        <Text style={styles.modalPlatformsText}>
                          {selectedGameForModal.platforms.join(', ') || 'Platforms unavailable'}
                        </Text>

                        <Text style={styles.modalSectionLabel}>
                          Why this game is a good fit for you
                        </Text>
                        <View style={styles.modalRationaleBox}>
                          <Text style={styles.modalRationaleText}>
                            {selectedGameForModal.matchRationale || 'Match details unavailable.'}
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
  historyPanel: { maxHeight: 160, paddingHorizontal: 12, backgroundColor: colors.surface },
  historyItem: { padding: 10, borderRadius: 8, marginVertical: 2 },
  notice: { color: colors.textMuted, padding: 10, fontSize: 12 },
  conversationBar: { padding: 10, flexDirection: 'row', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between' },
  recoveryPanel: { padding: 10, backgroundColor: colors.surface },
  screenWrapper: { flex: 1, backgroundColor: colors.background },
  keyboardContainer: { flex: 1, width: '100%', maxWidth: 600, alignSelf: 'center' },
  header: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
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
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },

  clearBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    justifyContent: 'center',
    alignItems: 'center',
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  clearBtnHover: {
    backgroundColor: colors.surfaceHover,
    borderColor: colors.linkText,
  } as any,
  clearBtnText: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '600',
  },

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
  bubble: { maxWidth: '85%', borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10 },
  userBubble: { backgroundColor: colors.primary, borderBottomRightRadius: 2 },
  assistantBubble: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderBottomLeftRadius: 2,
  },
  bubbleText: { fontSize: 13, lineHeight: 19 },
  userBubbleText: { color: colors.white },
  assistantBubbleText: { color: colors.textPrimary },

  recommendationCard: {
    marginTop: 10,
    backgroundColor: colors.surfaceModal,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  cardBanner: {
    width: '100%',
    height: 125,
    borderRadius: 8,
    marginBottom: 10,
    backgroundColor: colors.surface,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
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

  diffBadgeEasy: { borderColor: colors.successBackground },
  diffBadgeMedium: { borderColor: '#78350F' },
  diffBadgeHard: { borderColor: colors.dangerBg },

  diffTextEasy: { color: colors.success },
  diffTextMedium: { color: colors.warning },
  diffTextHard: { color: colors.dangerText },

  cardRationale: { color: colors.textBody, fontSize: 12, lineHeight: 16, marginBottom: 10 },
  rationaleLabel: { fontWeight: '700', color: colors.linkText },
  cardActions: { flexDirection: 'row', gap: 8 },
  cardBtn: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 32,
  },
  cardBtnPending: { opacity: 0.8 },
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
    maxWidth: 440,
    maxHeight: '85%',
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
  modalTitle: { fontSize: 17, fontWeight: '700', color: colors.textPrimary, flex: 1, marginRight: 8 },
  modalBody: { padding: 16 },
  modalBanner: {
    width: '100%',
    height: 160,
    borderRadius: 8,
    marginBottom: 12,
    backgroundColor: colors.surfaceModal,
  },
  modalGenre: { fontSize: 12, color: colors.textMuted, marginBottom: 10 },
  modalSectionLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.linkText,
    textTransform: 'uppercase',
    marginTop: 10,
    marginBottom: 4,
  },
  modalPlatformsText: { color: colors.textBody, fontSize: 12, marginBottom: 8 },
  modalRationaleBox: {
    backgroundColor: colors.surfaceModal,
    padding: 12,
    borderRadius: 8,
    borderLeftWidth: 3,
    borderLeftColor: colors.linkText,
    marginBottom: 10,
  },
  modalRationaleText: { color: colors.textBody, fontSize: 12, lineHeight: 18 },
  modalDescText: { color: colors.textMuted, fontSize: 12, lineHeight: 17, marginBottom: 14 },
});
