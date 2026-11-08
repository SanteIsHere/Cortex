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
  Pressable,
} from 'react-native';
import { colors } from '../themes/colors';
import CoverArt from './CoverArt';
import { auth } from '../services/firebase';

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
  const badge = resolveBaseDifficultyBadge(difficulty);
  return { ...badge, label: chatDifficultyLabel(difficulty, badge.label) ?? badge.label };
}

function resolveBaseDifficultyBadge(difficulty?: string | null) {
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
  authUid = null,
  authRestoring = false,
  loginRevision = 0,
  guestSaveIntent = null,
  onGuestSaveRequested,
  onDismissGuestSave,
  onClose,
  onNavigateBack,
  visible,
  onRequireAuth,
  initialConstraint,
}: ChatScreenProps) {
  const [guestMessages, setMessages] = useState<ChatMessage[]>([createWelcomeMessage()]);
  const [inputText, setInputText] = useState<string>('');
  const [selectedFilter, setSelectedFilter] = useState<string | null>(initialConstraint || null);
  const [guestLoading, setIsLoading] = useState<boolean>(false);
  const [savedGameIds, setSavedGameIds] = useState<StringSet>(() => new Set());
  const [savedInternalIds, setSavedInternalIds] = useState<InternalIdMap>(() => new Map());
  const [savingGameIds, setSavingGameIds] = useState<StringSet>(() => new Set());
  const [selectedGameForModal, setSelectedGameForModal] = useState<GameRecommendation | null>(null);

  const [incognitoMode, setIncognitoMode] = useState<boolean>(false);
  const [isFullScreen, setIsFullScreen] = useState<boolean>(false);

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
    setShowHistory(false); setConfirmDelete(false); setLibraryError(null); setIncognitoMode(false);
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


  const handleClose = onClose || onNavigateBack || (() => {});

  const getUserInitial = (): string => {
    try {
      const displayName = auth?.currentUser?.displayName?.trim();
      if (displayName && displayName.length > 0) {
        return displayName.charAt(0).toUpperCase();
      }
    } catch {
      /* fallback */
    }
    return 'G';
  };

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
      const aiMessage = await sendGuestChat(baseUrl, query, filterOverride, abort.signal);
      if (epoch !== identity.current || abort.signal.aborted) return;

      setMessages((prev) => [...prev, aiMessage]);
    } catch {
      if (epoch !== identity.current || abort.signal.aborted) return;
      const errorMessage: ChatMessage = {
        id: (Date.now() + 1).toString(),
        sender: 'assistant',
        text: "Vector's encountering some issues, please try again later.",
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

  const renderSingleRecCard = (rec: GameRecommendation) => {
    const recKey = rec.external_api_id || '';
    const saveable = canSaveRecommendation(rec);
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
          <CoverArt uri={rec.coverUrl} style={[styles.cardBanner, isFullScreen && styles.cardBannerFullScreen]} />
        ) : null}

        <View style={styles.cardHeader}>
          <View style={styles.rankBadge}>
            <Text style={styles.rankBadgeText}>#{rec.rankPosition ?? 1}</Text>
          </View>
          <Text style={styles.cardTitle} numberOfLines={1}>
            {rec.title}
          </Text>
          <Text style={styles.cardRating}>
            {rec.rating ? `★ ${Number(rec.rating).toFixed(1)} / 5` : 'Rating unavailable'}
          </Text>
        </View>

        <View style={styles.cardMetaRow}>
          <Text style={styles.cardTag}>⏱ {rec.sessionLength || 'Session length unknown'}</Text>

          {diffBadge && (
            <View style={[styles.cardTag, diffBadge.style]}>
              <Text style={[styles.cardTagText, diffBadge.textStyle]}>
                {diffBadge.icon} {diffBadge.label}
              </Text>
            </View>
          )}

          <Text style={styles.cardTag}>{rec.platforms.join(', ') || 'Platforms unavailable'}</Text>
        </View>

        <Text style={styles.cardRationale}>
          <Text style={styles.rationaleLabel}>Why this is a good fit: </Text>
          {rec.matchRationale || 'Match details unavailable.'}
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
              (!saveable || isSaving) && styles.cardBtnPending,
            ]}
            disabled={isSaving || !saveable || (persistent && (authRestoring || !chat.accountVerified || chat.fatal || confirmingGuestSave))}
            accessibilityRole="button"
            accessibilityLabel={saveable ? (isSaved ? 'Remove from Library' : 'Save to Library') : 'Save unavailable: no RAWG identifier'}
            onPress={(e: any) => {
              e?.stopPropagation?.();
              handleSaveToggle(rec);
            }}
          >
            {isSaving ? (
              <ActivityIndicator size="small" color={colors.white} />
            ) : (
              <Text style={[styles.saveBtnText, isSaved && styles.savedBtnText]}>
                {!saveable ? 'Unavailable' : isSaved ? '✓ Saved' : '+ Library'}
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
      <View nativeID={`vector-message-${item.id}`} onLayout={scheduleScroll} style={[styles.messageRow, isUser ? styles.userRow : styles.assistantRow]}>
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
                      {persistent ? 'Saved Chat' : incognitoMode ? 'Incognito Mode' : 'Profile Mode'}
                    </Text>
                  </View>
                </View>

                <View style={styles.headerActions}>
                  {/* Saved chats always use profile preferences; the toggle applies to the stateless endpoint. */}
                  {authToken && !persistent && (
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

                  {persistent && (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Conversation history"
                      disabled={authRestoring}
                      accessibilityState={{ expanded: showHistory }}
                      style={({ hovered }: any) => [styles.clearBtn, hovered && styles.clearBtnHover]}
                      onPress={() => setShowHistory(!showHistory)}
                    >
                      <Text style={styles.clearBtnText}>History</Text>
                    </Pressable>
                  )}

                  <Pressable
                    style={({ hovered }: any) => [styles.clearBtn, hovered && styles.clearBtnHover]}
                    accessibilityRole="button"
                    disabled={authRestoring || (persistent && (chat.loading || chat.busy || chat.fatal))}
                    onPress={() => persistent ? void controller?.newChat() : handleClearChat()}
                    accessibilityLabel={persistent ? 'Start a new chat' : 'Clear chat conversation'}
                  >
                    <Text style={styles.clearBtnText}>{persistent ? 'New Chat' : 'Clear'}</Text>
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
                contentContainerStyle={[
                  styles.messageList,
                  isFullScreen && styles.messageListFullScreen,
                ]}
              />

              {persistent && chat.pending && <View accessibilityLiveRegion="polite" style={styles.recoveryPanel}>
                <Text style={styles.clearBtnText}>{chat.pending.exhausted ? 'Retry limit reached. Send a new message or start a new chat.'
                  : chat.pending.status === 'failed' ? 'This turn failed. Your original message and filters are preserved.'
                  : 'Checking this saved request. You can safely check or recover it using its original request ID.'}</Text>
                {!chat.pending.exhausted && <Pressable accessibilityRole="button" disabled={authRestoring || chat.busy || chat.fatal} onPress={() => void controller?.retry()}>
                  <Text style={styles.notice}>{chat.pending.status === 'failed' ? 'Retry original request' : 'Check / recover request'}</Text></Pressable>}
              </View>}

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
                        disabled={!sendEnabled}
                        accessibilityRole="button"
                        onPress={() => {
                          const next = selectedFilter === item ? null : item;
                          setSelectedFilter(next);
                          if (next) void handleSendMessage(`Looking for something: ${next}`, next);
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
                          <CoverArt uri={selectedGameForModal.coverUrl} style={styles.modalBanner} />
                        ) : null}

                        <View style={styles.modalMetaRow}>
                          <Text style={styles.modalRating}>
                            {selectedGameForModal.rating
                              ? `★ ${Number(selectedGameForModal.rating).toFixed(1)} / 5 (RAWG)`
                              : 'Rating unavailable'}
                          </Text>
                        </View>

                        {(() => {
                          const diff = resolveDifficultyBadge(selectedGameForModal.difficulty);
                          return (
                            <View style={styles.modalBadgesRow}>
                              <View style={[styles.modalMetricPill, diff.style]}>
                                <Text style={[styles.modalMetricText, diff.textStyle]}>
                                  {diff.icon} {diff.label}
                                </Text>
                              </View>
                            </View>
                          );
                        })()}

                        <Text style={styles.modalSectionLabel}>Time Commitment</Text>
                        <View style={styles.modalTimeBoxesRow}>
                          <View style={styles.modalTimeBox}>
                            <Text style={styles.modalTimeBoxLabel}>ESTIMATED SESSION</Text>
                            <Text style={[styles.modalTimeBoxVal, { color: colors.accentSky }]}>
                              {selectedGameForModal.sessionLength || 'Unknown'}
                            </Text>
                            <Text style={styles.modalTimeBoxSub}>per sitting</Text>
                          </View>
                          <View style={styles.modalTimeBox}>
                            <Text style={styles.modalTimeBoxLabel}>TOTAL COMPLETION</Text>
                            <Text style={[styles.modalTimeBoxVal, { color: colors.warning }]}>
                              {selectedGameForModal.playtime ? `~${selectedGameForModal.playtime}h` : '~10h'}
                            </Text>
                            <Text style={styles.modalTimeBoxSub}>main story</Text>
                          </View>
                        </View>

                        <Text style={styles.modalSectionLabel}>Supported Platforms</Text>
                        <Text style={styles.modalText}>{selectedGameForModal.platforms.join(', ') || 'Platforms unavailable'}</Text>

                        <Text style={styles.modalSectionLabel}>Why This Game Is A Good Fit For You</Text>
                        <Text style={styles.modalText}>{selectedGameForModal.matchRationale || 'Match details unavailable.'}</Text>

                        {selectedGameForModal.description ? (
                          <>
                            <Text style={styles.modalSectionLabel}>Overview</Text>
                            <Text style={styles.modalText}>{selectedGameForModal.description}</Text>
                          </>
                        ) : null}

                        <View style={styles.modalActions}>
                          <Pressable
                            style={({ hovered }: any) => [
                              styles.modalSaveBtn,
                              savedGameIds.has(
                                selectedGameForModal.external_api_id || String(selectedGameForModal.gameId || '')
                              )
                                ? styles.modalSavedBtn
                                : null,
                              hovered && styles.modalSaveBtnHover,
                            ]}
                            onPress={() => handleSaveToggle(selectedGameForModal)}
                          >
                            <Text style={styles.modalSaveBtnText}>
                              {savedGameIds.has(
                                selectedGameForModal.external_api_id || String(selectedGameForModal.gameId || '')
                              )
                                ? '✓ In Library'
                                : '+ Add to Library'}
                            </Text>
                          </Pressable>
                        </View>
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
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'transparent',
    justifyContent: 'flex-end',
    alignItems: 'flex-end',
    paddingRight: 24,
    paddingBottom: 90,
  },
  modalBackdropFullScreen: {
    paddingRight: 0,
    paddingBottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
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
    maxWidth: 960,
    height: '92%',
    maxHeight: '92%',
    borderRadius: 16,
  },
  screenWrapper: { flex: 1 },
  keyboardContainer: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.surface,
    backgroundColor: colors.sidebarBackground,
  },
  headerTitleGroup: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  assistantAvatarCircleSmall: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.primarySubtle,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.primaryLight,
  },
  assistantCoreDotSmall: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.accentSky },
  headerTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: 'bold' },
  headerSub: { color: colors.textMuted, fontSize: 11 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  toggleBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.surface,
  },
  toggleBtnTailored: { borderColor: colors.primaryLight, backgroundColor: colors.primarySubtle },
  toggleBtnIncognito: { borderColor: colors.warning, backgroundColor: colors.surfaceHover },
  toggleBtnHover: { opacity: 0.8 },
  toggleBtnText: { fontSize: 11, fontWeight: '700', color: colors.linkText },
  toggleBtnTextIncognito: { color: colors.warning },
  actionIconBtn: {
    width: 28,
    height: 28,
    borderRadius: 6,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionIconBtnHover: { backgroundColor: colors.surfaceHover, borderColor: colors.linkText },
  actionIconBtnText: { color: colors.textMuted, fontSize: 13, fontWeight: 'bold' },
  clearBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  clearBtnHover: { backgroundColor: colors.surfaceHover },
  clearBtnText: { color: colors.textMuted, fontSize: 11, fontWeight: '600' },
  modalCloseBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCloseBtnHover: { backgroundColor: colors.danger },
  modalCloseText: { color: colors.textMuted, fontSize: 14, fontWeight: 'bold' },
  messageList: { padding: 14, gap: 12 },
  messageListFullScreen: { paddingHorizontal: 28, paddingVertical: 18 },
  messageRow: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  userRow: { justifyContent: 'flex-end' },
  assistantRow: { justifyContent: 'flex-start' },
  assistantAvatarCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.primarySubtle,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.primaryLight,
  },
  assistantCoreDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: colors.accentSky },
  userAvatarCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  userInitial: { color: colors.white, fontSize: 13, fontWeight: 'bold' },
  bubble: { maxWidth: '82%', borderRadius: 12, padding: 12 },
  userBubble: { backgroundColor: colors.primary, borderBottomRightRadius: 2 },
  assistantBubble: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderBottomLeftRadius: 2,
    width: '100%',
  },
  assistantBubbleFullScreen: { maxWidth: '90%' },
  bubbleText: { fontSize: 13, lineHeight: 18 },
  userBubbleText: { color: colors.white },
  assistantBubbleText: { color: colors.textPrimary },
  recCardsGrid: { marginTop: 10, gap: 10 },
  recCardsGridFullScreen: {
    marginTop: 12,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  recommendationCard: {
    backgroundColor: colors.surfaceModal,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.borderLight,
    padding: 10,
    gap: 6,
    // Layered indigo glow: crisp 1px ring + tight bright halo + wide soft bloom.
    // (No black shadow underneath - it was darkening the area and cancelling the glow.)
    boxShadow:
      '0 0 0 1px rgba(129, 140, 248, 0.45), 0 0 14px 2px rgba(99, 102, 241, 0.6), 0 0 32px 6px rgba(99, 102, 241, 0.25)',
    transitionProperty: 'transform, border-color, box-shadow',
    transitionDuration: '180ms',
  } as any,
  recommendationCardFullScreen: { width: '48%', minWidth: 280 },
  recommendationCardHover: {
    borderColor: colors.linkText,
    transform: [{ translateY: -1 }],
    boxShadow:
      '0 0 0 1px rgba(165, 180, 252, 0.8), 0 0 20px 4px rgba(99, 102, 241, 0.85), 0 0 44px 10px rgba(99, 102, 241, 0.4)',
  } as any,
  cardBanner: { width: '100%', height: 100, borderRadius: 6, marginBottom: 4 },
  cardBannerFullScreen: { height: 120 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  rankBadge: {
    backgroundColor: colors.primarySubtle,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.primaryLight,
  },
  rankBadgeText: { color: colors.badgeText, fontSize: 10, fontWeight: 'bold' },
  cardTitle: { color: colors.white, fontSize: 13, fontWeight: 'bold', flex: 1 },
  cardRating: { color: colors.ratingYellow, fontSize: 11, fontWeight: 'bold' },
  cardMetaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center' },
  cardTag: {
    backgroundColor: colors.surface,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.border,
    fontSize: 10,
    color: colors.textMuted,
  },
  cardTagText: { fontSize: 10, fontWeight: 'bold' },
  cardRationale: { color: colors.textBody, fontSize: 12, lineHeight: 16 },
  rationaleLabel: { color: colors.linkText, fontWeight: 'bold' },
  cardActions: { flexDirection: 'row', gap: 8, marginTop: 4 },
  cardBtn: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardBtnPending: { opacity: 0.6 },
  detailsBtn: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  detailsBtnHover: { borderColor: colors.linkText },
  detailsBtnText: { color: colors.textPrimary, fontSize: 11, fontWeight: '600' },
  saveBtn: { backgroundColor: colors.primary },
  saveBtnHover: { backgroundColor: colors.primaryHover },
  saveBtnText: { color: colors.white, fontSize: 11, fontWeight: 'bold' },
  savedBtn: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.success },
  savedBtnHover: { borderColor: colors.danger, backgroundColor: colors.dangerBg },
  savedBtnText: { color: colors.success, fontSize: 11, fontWeight: 'bold' },
  filterSection: { borderTopWidth: 1, borderTopColor: colors.surface, paddingVertical: 6, backgroundColor: colors.sidebarBackground },
  filterList: { paddingHorizontal: 12, gap: 6 },
  filterChip: {
    backgroundColor: colors.surface,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
  },
  filterChipActive: { backgroundColor: colors.primary, borderColor: colors.linkText },
  filterChipHover: { borderColor: colors.linkText },
  filterChipText: { color: colors.textMuted, fontSize: 11, fontWeight: '600' },
  filterChipTextActive: { color: colors.white },
  inputContainer: {
    flexDirection: 'row',
    padding: 10,
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: colors.surface,
    backgroundColor: colors.sidebarBackground,
  },
  input: {
    flex: 1,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    color: colors.textPrimary,
    fontSize: 13,
  },
  sendButton: {
    backgroundColor: colors.primary,
    paddingHorizontal: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendButtonDisabled: { opacity: 0.5 },
  sendButtonText: { color: colors.white, fontSize: 13, fontWeight: 'bold' },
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
    backgroundColor: colors.surfaceModal,
    borderRadius: 14,
    padding: 18,
    borderWidth: 1,
    borderColor: colors.border,
    maxHeight: '80%',
  },
  modalHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  modalTitle: { color: colors.white, fontSize: 16, fontWeight: 'bold', flex: 1 },
  modalBody: { flexGrow: 0 },
  modalBanner: { width: '100%', aspectRatio: 16 / 9, borderRadius: 8, marginBottom: 10 },
  modalMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
  modalRating: { color: colors.ratingYellow, fontSize: 13, fontWeight: 'bold' },
  modalTag: { color: colors.textMuted, fontSize: 12 },
  modalBadgesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 6 },
  modalMetricPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.surfaceHover,
  },
  modalMetricText: { fontSize: 11, fontWeight: 'bold' },
  modalTimeBoxesRow: { flexDirection: 'row', gap: 10 },
  modalTimeBox: {
    flex: 1,
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.surfaceHover,
  },
  modalTimeBoxLabel: { color: colors.textMuted, fontSize: 10, fontWeight: 'bold', letterSpacing: 0.5 },
  modalTimeBoxVal: { fontSize: 16, fontWeight: 'bold', marginTop: 4 },
  modalTimeBoxSub: { color: colors.textMuted, fontSize: 10, marginTop: 2 },
  modalSectionLabel: { color: colors.linkText, fontSize: 12, fontWeight: 'bold', marginTop: 10, marginBottom: 4 },
  modalText: { color: colors.textBody, fontSize: 12, lineHeight: 18 },
  modalActions: { marginTop: 16 },
  modalSaveBtn: {
    backgroundColor: colors.primary,
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
  },
  modalSavedBtn: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.success },
  modalSaveBtnHover: { opacity: 0.9 },
  modalSaveBtnText: { color: colors.white, fontSize: 13, fontWeight: 'bold' },
});
