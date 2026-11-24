import React, { useState, useRef, useEffect, useLayoutEffect, useMemo } from 'react';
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
  useWindowDimensions,
  Modal,
  ScrollView,
  Pressable,
} from 'react-native';
import { colors } from '../themes/colors';
import { TOUCH_TARGET } from '../themes/layout';
import { auth } from '../services/firebase';
import { API_BASE_URL } from '../services/apiConfig';


export type LibraryStatus = 'backlog' | 'playing' | 'completed' | 'dropped';

export type { GameRecommendation, ChatMessage } from '../types/chat';
import type { GameRecommendation, ChatMessage } from '../types/chat';
import { usePersistentChat } from '../hooks/usePersistentChat';
import { chatCanSend } from '../services/persistentChat';
import { persistentMessage, canSaveRecommendation, libraryPayload } from '../services/chatPresentation';
import { sendGuestChat } from '../services/guestChat';
import { RequestInterrupted, RequestScope } from '../services/boundedRequest';
import type { GuestSaveIntent } from '../services/guestSaveIntent';
import { confirmGuestLibrarySave } from '../services/guestLibrarySave';
import { ChatScrollPolicy } from '../services/chatScroll';
import { freshChatToken, isCurrentChatUser } from '../services/chatAuth';
import GameCard from './GameCard';
import GameDetailsModal, { DetailsActionButton } from './GameDetailsModal';
import { fromRecommendation } from '../utils/gameAdapter';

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

interface BannerAction { label: string; onPress: () => void; disabled?: boolean; primary?: boolean }

function Banner({ text, tone = 'info', actions = [] }: { text: string; tone?: 'info' | 'warning' | 'danger'; actions?: BannerAction[] }) {
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[styles.banner, tone === 'warning' && styles.bannerWarning, tone === 'danger' && styles.bannerDanger]}
    >
      <Text style={styles.bannerText}>{text}</Text>
      {actions.length > 0 && (
        <View style={styles.bannerActions}>
          {actions.map((action) => (
            <Pressable
              key={action.label}
              accessibilityRole="button"
              disabled={action.disabled}
              onPress={action.onPress}
              style={({ hovered }: any) => [
                styles.bannerBtn,
                action.primary && styles.bannerBtnPrimary,
                hovered && !action.disabled && (action.primary ? styles.bannerBtnPrimaryHover : styles.bannerBtnHover),
                action.disabled && styles.bannerBtnDisabled,
              ]}
            >
              <Text style={[styles.bannerBtnText, action.primary && styles.bannerBtnTextPrimary]}>{action.label}</Text>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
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
  // Phones (either orientation) always get an edge-to-edge chat; the floating popup and the
  // wide two-column "full screen" layout are for tablets and desktops.
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const isPhone = windowWidth < 600 || windowHeight < 500;
  const isShortScreen = windowHeight < 500; // phone in landscape
  const wideLayout = isFullScreen && !isPhone;

  const { controller, state: chat } = usePersistentChat(authUid, visible && !authRestoring, loginRevision);
  // If saved chats can't be loaded (and it isn't an auth problem), Vector keeps working
  // through the stateless endpoint instead of leaving the user with a dead chat.
  const savedChatUnavailable = Boolean(authUid) && !authRestoring && !chat.loading && !chat.accountVerified && !!chat.error && !chat.fatal;
  const persistent = Boolean(authUid || authToken) && !savedChatUnavailable;
  const accountReady = chat.accountVerified || savedChatUnavailable;
  const savedWelcome = useMemo(createWelcomeMessage, [chat.active?.conversationId]);
  const savedMessages = chat.messages.map(persistentMessage);
  // Like guest chat, the greeting sits at the top of the thread once its first page is loaded.
  const messages = persistent
    ? (chat.loading ? savedMessages : chat.nextBeforeTurn ? savedMessages : [savedWelcome, ...savedMessages])
    : guestMessages;
  const isLoading = persistent ? chat.loading || chat.busy : guestLoading;
  const newChatDisabled = authRestoring || (persistent && (chat.loading || chat.busy || chat.fatal || (!chat.active && !chat.messages.length)));
  // The saved thread shows its own pending bubble once the server accepts the turn; before that, show a typing row.
  const awaitingReply = persistent && !!chat.pending && chat.pending.status !== 'failed' && !chat.pending.exhausted &&
    !chat.error && messages[messages.length - 1]?.sender === 'user';
  const sendEnabled = !authRestoring && (persistent ? !!controller && chatCanSend(chat) : !guestLoading);
  const [libraryError, setLibraryError] = useState<string | null>(null);

  // Screen readers: announce each new Vector reply as it arrives. The first reply seen
  // (welcome message or loaded history) only sets the baseline, so opening the chat
  // doesn't read out old messages.
  const lastReply = [...messages].reverse().find((m) => m.sender === 'assistant');
  const lastReplyId = useRef<string | undefined>(undefined);
  const [replyAnnouncement, setReplyAnnouncement] = useState('');
  useEffect(() => {
    const id = lastReply?.id;
    if (visible && id && lastReplyId.current !== undefined && id !== lastReplyId.current && lastReply) {
      const recCount = lastReply.recommendations?.length ?? 0;
      setReplyAnnouncement(
        `Vector: ${lastReply.text}${recCount ? ` ${recCount} game recommendation${recCount > 1 ? 's' : ''} below.` : ''}`
      );
    }
    if (id) lastReplyId.current = id;
  }, [lastReply?.id, visible]);
  const [showHistory, setShowHistory] = useState(false);
  // Which delete is waiting for confirmation: one chat from History, or the whole history.
  const [confirmDelete, setConfirmDelete] = useState<{ kind: 'one'; id: string; title: string } | { kind: 'all' } | null>(null);
  const identity = useRef(0);
  const guestAbort = useRef<AbortController | null>(null);
  const guestSaveRequests = useRef(new RequestScope());
  useEffect(() => {
    identity.current++; guestAbort.current?.abort();
    setMessages([createWelcomeMessage()]); setIsLoading(false); setInputText('');
    setSelectedFilter(initialConstraint || null); setSavedGameIds(new Set());
    setSavedInternalIds(new Map()); setSavingGameIds(new Set()); setSelectedGameForModal(null);
    setShowHistory(false); setConfirmDelete(null); setLibraryError(null); setIncognitoMode(false);
    return () => { identity.current++; guestAbort.current?.abort(); guestSaveRequests.current.cancel(); };
  }, [authUid]);
  useEffect(() => { setSelectedGameForModal(null); setConfirmDelete(null); setInputText(''); }, [chat.active?.conversationId]);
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
      authRestoring || !accountReady || chat.fatal) return;
    const epoch = identity.current, intent = guestSaveIntent;
    const attempt = guestSaveRequests.current.begin();
    ++libraryVersion.current; guestSaveBusy.current = true; setConfirmingGuestSave(true); setLibraryError(null);
    try {
      const result = await confirmGuestLibrarySave(intent, authUid,
        API_BASE_URL, () => freshChatToken(authUid),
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
  const historyDate = (iso: string) =>
    new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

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
    if (!authUid || !visible || authRestoring || !accountReady || chat.fatal) return;
    const epoch = identity.current;
    const abort = new AbortController();
    const version = libraryVersion.current;

    const fetchUserLibrary = async () => {
      try {
        const baseUrl = API_BASE_URL;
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
  }, [authUid, visible, authRestoring, accountReady, chat.fatal]);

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
      const started = await controller?.send(query, filterOverride, incognitoMode);
      if (!started) setInputText((current) => current || query);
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
      const baseUrl = API_BASE_URL;
      const options = authUid ? { token: await freshChatToken(authUid), ignoreUserPreferences: incognitoMode } : {};
      if (epoch !== identity.current || abort.signal.aborted) return;
      const aiMessage = await sendGuestChat(baseUrl, query, filterOverride, abort.signal, fetch, options);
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

    if (authRestoring || !accountReady || chat.fatal || confirmingGuestSave || savingGameIds.has(gameIdentifier)) return;

    ++libraryVersion.current;
    setSavingGameIds((prev) => new Set(prev).add(gameIdentifier));
    const isCurrentlySaved = savedGameIds.has(gameIdentifier);
    const baseUrl = API_BASE_URL;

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

    return (
      <GameCard
        key={`${rec.title}-${rec.rankPosition}`}
        variant="recommendation"
        game={fromRecommendation(rec)}
        // Short banners keep the cards compact inside chat bubbles
        coverAspectRatio={isShortScreen ? 3 : 21 / 9}
        onPressDetails={() => setSelectedGameForModal(rec)}
        isSaved={isSaved}
        isSaving={isSaving}
        saveUnavailable={!saveable}
        saveDisabled={!!authUid && (authRestoring || !accountReady || chat.fatal || confirmingGuestSave)}
        saveAccessibilityLabel={
          saveable ? (isSaved ? 'Remove from Library' : 'Save to Library') : 'Save unavailable: no RAWG identifier'
        }
        onToggleLibrary={() => handleSaveToggle(rec)}
        style={[styles.recommendationCard, wideLayout && styles.recommendationCardFullScreen]}
      />
    );
  };

  const renderMessageItem = ({ item }: { item: ChatMessage }) => {
    const isUser = item.sender === 'user';

    return (
      <View nativeID={`vector-message-${item.id}`} onLayout={scheduleScroll} style={[styles.messageRow, isUser ? styles.userRow : styles.assistantRow]}>
        {!isUser && !isPhone && (
          <View style={styles.assistantAvatarCircle}>
            <View style={styles.assistantCoreDot} />
          </View>
        )}

        <View
          style={[
            styles.bubble,
            isUser ? styles.userBubble : styles.assistantBubble,
            wideLayout && !isUser && styles.assistantBubbleFullScreen,
            isPhone && !isUser && styles.assistantBubblePhone,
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
            <View style={wideLayout ? styles.recCardsGridFullScreen : styles.recCardsGrid}>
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
        accessible={false}
        focusable={false}
        style={[
          styles.modalBackdrop,
          isFullScreen && styles.modalBackdropFullScreen,
          isPhone && styles.modalBackdropPhone,
        ]}
        activeOpacity={1}
        onPress={handleClose}
      >
        <TouchableOpacity
          accessible={false}
          focusable={false}
          activeOpacity={1}
          style={[
            styles.floatingChatPopup,
            isFullScreen && styles.floatingChatPopupFullScreen,
            isPhone && styles.floatingChatPopupPhone,
          ]}
        >
          <SafeAreaView style={styles.screenWrapper}>
            <KeyboardAvoidingView
              style={styles.keyboardContainer}
              behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            >
              <View style={[styles.header, isShortScreen && styles.headerShort]}>
                <View style={styles.headerTitleGroup}>
                  <View style={styles.assistantAvatarCircleSmall}>
                    <View style={styles.assistantCoreDotSmall} />
                  </View>
                  <View>
                    <Text accessibilityRole="header" style={styles.headerTitle}>Vector</Text>
                    {!isShortScreen && (
                      <Text style={styles.headerSub}>
                        {(savedChatUnavailable ? 'Not saved · ' : '') + (incognitoMode ? 'Incognito Mode' : 'Profile Mode')}
                      </Text>
                    )}
                  </View>
                </View>

                <View style={styles.headerActions}>
                  {authToken && (
                    <Pressable
                      accessibilityRole="button"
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

                  {/* Phones are always edge-to-edge, so the full-screen toggle only shows on larger screens */}
                  {!isPhone && (
                    <Pressable
                      accessibilityRole="button"
                      style={({ hovered }: any) => [
                        styles.actionIconBtn,
                        hovered && styles.actionIconBtnHover,
                      ]}
                      onPress={() => setIsFullScreen((prev) => !prev)}
                      accessibilityLabel={isFullScreen ? 'Exit Full Screen' : 'Enter Full Screen'}
                    >
                      <Text style={styles.actionIconBtnText}>{isFullScreen ? '❐' : '⛶'}</Text>
                    </Pressable>
                  )}

                  {!persistent && (
                    <Pressable
                      style={({ hovered }: any) => [styles.headerPill, hovered && styles.headerPillHover]}
                      accessibilityRole="button"
                      disabled={authRestoring}
                      onPress={handleClearChat}
                      accessibilityLabel="Clear chat conversation"
                    >
                      <Text style={styles.headerPillText}>Clear</Text>
                    </Pressable>
                  )}

                  <Pressable
                    accessibilityRole="button"
                    style={({ hovered }: any) => [styles.modalCloseBtn, hovered && styles.modalCloseBtnHover]}
                    onPress={handleClose}
                    accessibilityLabel="Close chat"
                  >
                    <Text style={styles.modalCloseText}>✕</Text>
                  </Pressable>
                </View>
              </View>

              {persistent && (
                <View style={styles.conversationBar}>
                  <Text style={styles.conversationTitle} numberOfLines={1}>
                    {chat.active?.title || 'New chat'}
                  </Text>
                  <View style={styles.conversationActions}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Conversation history"
                      disabled={authRestoring}
                      accessibilityState={{ expanded: showHistory }}
                      style={({ hovered }: any) => [
                        styles.headerPill,
                        showHistory && styles.headerPillActive,
                        hovered && styles.headerPillHover,
                      ]}
                      onPress={() => { setShowHistory(!showHistory); setConfirmDelete(null); }}
                    >
                      <Text style={[styles.headerPillText, showHistory && styles.headerPillTextActive]}>History</Text>
                    </Pressable>
                    <Pressable
                      style={({ hovered }: any) => [
                        styles.headerPill,
                        hovered && !newChatDisabled && styles.headerPillHover,
                        newChatDisabled && styles.headerPillDisabled,
                      ]}
                      accessibilityRole="button"
                      disabled={newChatDisabled}
                      onPress={() => { setShowHistory(false); setConfirmDelete(null); controller?.newChat(); }}
                      accessibilityLabel="Start a new chat"
                    >
                      <Text style={styles.headerPillText}>New Chat</Text>
                    </Pressable>
                  </View>
                </View>
              )}

              {persistent && showHistory && (
                <View style={styles.historyPanel} accessibilityLabel="Saved conversations">
                  <View style={styles.historyHeaderRow}>
                    <Text accessibilityRole="header" style={[styles.historyHeading, { marginBottom: 0 }]}>Recent chats</Text>
                    {chat.conversations.length > 0 && (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Delete all saved chats"
                        disabled={authRestoring || chat.busy || chat.loading || chat.fatal}
                        style={({ hovered }: any) => [styles.deleteBtn, hovered && styles.deleteBtnHover]}
                        onPress={() => setConfirmDelete({ kind: 'all' })}
                      >
                        <Text style={styles.deleteBtnText}>Clear all</Text>
                      </Pressable>
                    )}
                  </View>
                  <ScrollView style={styles.historyList}>
                    {chat.conversations.length === 0 ? (
                      <Text style={styles.historyEmpty}>
                        No saved chats yet. Ask Vector something below and the conversation will show up here.
                      </Text>
                    ) : (
                      chat.conversations.map((conversation) => {
                        const isActive = conversation.conversationId === chat.active?.conversationId;
                        return (
                          <View key={conversation.conversationId} style={styles.historyRow}>
                            <Pressable
                              accessibilityRole="button"
                              accessibilityState={{ selected: isActive }}
                              disabled={authRestoring}
                              style={({ hovered }: any) => [
                                styles.historyItem,
                                isActive && styles.historyItemActive,
                                hovered && !isActive && styles.historyItemHover,
                              ]}
                              onPress={() => {
                                setShowHistory(false);
                                if (!isActive) void controller?.open(conversation.conversationId);
                              }}
                            >
                              <Text style={[styles.historyTitle, isActive && styles.historyTitleActive]} numberOfLines={1}>
                                {conversation.title}
                              </Text>
                              <Text style={styles.historyMeta}>{historyDate(conversation.updatedAt)}</Text>
                            </Pressable>
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel={`Delete conversation ${conversation.title}`}
                              disabled={authRestoring || chat.busy || chat.loading || chat.fatal}
                              style={({ hovered }: any) => [styles.deleteBtn, hovered && styles.deleteBtnHover]}
                              onPress={() => setConfirmDelete({ kind: 'one', id: conversation.conversationId, title: conversation.title })}
                            >
                              <Text style={styles.deleteBtnText}>Delete</Text>
                            </Pressable>
                          </View>
                        );
                      })
                    )}
                    {!!chat.nextCursor && (
                      <Pressable
                        accessibilityRole="button"
                        disabled={authRestoring || chat.busy}
                        style={({ hovered }: any) => [styles.historyMore, hovered && styles.historyItemHover]}
                        onPress={() => void controller?.moreConversations()}
                      >
                        <Text style={styles.historyMoreText}>Load older chats</Text>
                      </Pressable>
                    )}
                  </ScrollView>
                  {confirmDelete?.kind === 'one' && (
                    <Banner
                      tone="danger"
                      text={`Delete "${confirmDelete.title}" permanently?`}
                      actions={[
                        { label: 'Delete', onPress: () => {
                          const { id } = confirmDelete; setConfirmDelete(null);
                          // Deleting the open chat closes History (as before); deleting another chat keeps it open.
                          if (id === chat.active?.conversationId) setShowHistory(false);
                          void controller?.deleteConversation(id);
                        } },
                        { label: 'Cancel', onPress: () => setConfirmDelete(null) },
                      ]}
                    />
                  )}
                  {confirmDelete?.kind === 'all' && (
                    <Banner
                      tone="danger"
                      text="Delete all of your saved chats permanently? This can't be undone."
                      actions={[
                        { label: 'Delete all', onPress: () => { setConfirmDelete(null); setShowHistory(false); void controller?.clearHistory(); } },
                        { label: 'Cancel', onPress: () => setConfirmDelete(null) },
                      ]}
                    />
                  )}
                </View>
              )}

              {authRestoring && <Banner text="Restoring your session…" />}
              {!!authUid && !controller && (
                <Banner tone="warning" text="Your account could not be identified. Sign in again to use saved chats."
                  actions={onRequireAuth ? [{ label: 'Sign in', onPress: onRequireAuth }] : []} />
              )}
              {chat.fatal && chat.error && (
                <Banner tone="warning" text={chat.error}
                  actions={onRequireAuth ? [{ label: 'Sign in', onPress: onRequireAuth }] : []} />
              )}
              {savedChatUnavailable && (
                <Banner tone="warning"
                  text="Saved chats couldn't be loaded, so this conversation won't be saved. You can keep chatting."
                  actions={[{ label: 'Try again', onPress: () => void controller?.start() }]} />
              )}
              {persistent && !chat.fatal && !chat.pending && chat.error && (
                <Banner tone="warning" text={chat.error}
                  actions={[{ label: 'Reload', disabled: chat.busy || chat.loading, onPress: () => void controller?.start() }]} />
              )}
              {libraryError && (
                <Banner tone="warning" text={libraryError} actions={[{ label: 'Dismiss', onPress: () => setLibraryError(null) }]} />
              )}
              {guestSaveIntent?.ownerUid === authUid && authUid && (
                <Banner
                  text={`Save ${guestSaveIntent.card.title} to your Library?`}
                  actions={[
                    { label: confirmingGuestSave ? 'Saving…' : 'Confirm Save', primary: true,
                      disabled: confirmingGuestSave || authRestoring || !accountReady || chat.fatal, onPress: () => void confirmGuestSave() },
                    { label: 'Cancel', onPress: cancelGuestSave },
                  ]}
                />
              )}
              {persistent && chat.loading && (
                <ActivityIndicator style={styles.threadSpinner} accessibilityLabel="Loading conversation" color={colors.primaryLight} />
              )}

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
                ListHeaderComponent={persistent && chat.nextBeforeTurn ? (
                  <Pressable
                    accessibilityRole="button"
                    disabled={authRestoring || chat.busy}
                    style={({ hovered }: any) => [styles.loadEarlierBtn, hovered && styles.headerPillHover]}
                    onPress={() => void loadOlderMessages()}
                  >
                    <Text style={styles.headerPillText}>Load earlier messages</Text>
                  </Pressable>
                ) : null}
                contentContainerStyle={[
                  styles.messageList,
                  wideLayout && styles.messageListFullScreen,
                  isPhone && styles.messageListPhone,
                ]}
              />

              {persistent && chat.pending && (chat.pending.status === 'failed' || chat.pending.exhausted || !!chat.error) && (
                <Banner
                  tone={chat.pending.status === 'failed' || chat.pending.exhausted ? 'danger' : 'warning'}
                  text={chat.pending.exhausted
                    ? "Vector couldn't answer that message after several tries. Send a new message or start a new chat."
                    : chat.pending.status === 'failed'
                      ? "Vector couldn't answer that message. Your message is saved, so you can retry it."
                      : 'Vector is taking longer than usual to confirm that reply.'}
                  actions={chat.pending.exhausted ? [] : [{
                    label: chat.pending.status === 'failed' ? 'Retry' : 'Check again',
                    primary: true,
                    disabled: authRestoring || chat.busy || chat.fatal,
                    onPress: () => void controller?.retry(),
                  }]}
                />
              )}
              <Text style={styles.srOnly} accessibilityLiveRegion="polite">
                {replyAnnouncement}
              </Text>
              {awaitingReply && (
                <View style={styles.typingRow} accessibilityLiveRegion="polite">
                  <ActivityIndicator accessibilityLabel="Loading" size="small" color={colors.primaryLight} />
                  <Text style={styles.typingText}>Vector is thinking…</Text>
                </View>
              )}

              {/* Landscape phones are short on height: the quick filters give way to the messages */}
              {!isShortScreen && (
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
                            hovered && !isSelected && sendEnabled && styles.filterChipHover,
                            !sendEnabled && styles.filterChipDisabled,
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
              )}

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
                  accessibilityRole="button"
                  style={[
                    styles.sendButton,
                    (!inputText.trim() || !sendEnabled) && styles.sendButtonDisabled,
                  ]}
                  onPress={() => handleSendMessage()}
                  disabled={!inputText.trim() || !sendEnabled}
                >
                  {isLoading ? (
                    <ActivityIndicator accessibilityLabel="Loading" color={colors.white} size="small" />
                  ) : (
                    <Text style={styles.sendButtonText}>Send</Text>
                  )}
                </TouchableOpacity>
              </View>
            </KeyboardAvoidingView>

            {/* Shared game details popup */}
            <GameDetailsModal
              game={selectedGameForModal ? fromRecommendation(selectedGameForModal) : null}
              hideUnknownDifficulty
              onClose={() => setSelectedGameForModal(null)}
            >
              {selectedGameForModal ? (() => {
                const saved = savedGameIds.has(
                  selectedGameForModal.external_api_id || String(selectedGameForModal.gameId || '')
                );
                const saveable = canSaveRecommendation(selectedGameForModal);
                return (
                  <DetailsActionButton
                    tone={saved ? 'success' : 'primary'}
                    label={!saveable ? 'Save unavailable' : saved ? '✓ In Library' : '+ Add to Library'}
                    accessibilityLabel={!saveable ? 'Save unavailable' : saved ? 'Remove from Library' : 'Add to Library'}
                    disabled={!saveable}
                    onPress={() => handleSaveToggle(selectedGameForModal)}
                  />
                );
              })() : null}
            </GameDetailsModal>
          </SafeAreaView>
        </TouchableOpacity>
      </TouchableOpacity>
    </Modal>
  );
}

const styles = StyleSheet.create({
  // Present for screen readers, invisible on screen
  srOnly: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0 },
  conversationBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  conversationTitle: { flex: 1, color: colors.textMuted, fontSize: 12, fontWeight: '600' },
  conversationActions: { flexDirection: 'row', gap: 8 },
  headerPill: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.surface,
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  headerPillHover: { backgroundColor: colors.surfaceHover, borderColor: colors.linkText },
  headerPillActive: { backgroundColor: colors.primarySubtle, borderColor: colors.primaryLight },
  headerPillDisabled: { opacity: 0.45, cursor: 'default' } as any,
  headerPillText: { color: colors.textBody, fontSize: 12, fontWeight: '600' },
  headerPillTextActive: { color: colors.white },

  historyPanel: {
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 12,
  },
  historyHeading: {
    color: colors.textSubtle,
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: 6,
  },
  historyHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  historyList: { maxHeight: 220 },
  historyEmpty: { color: colors.textMuted, fontSize: 13, paddingVertical: 8 },
  historyRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginVertical: 2 },
  historyItem: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'transparent',
    cursor: 'pointer',
  } as any,
  historyItemHover: { backgroundColor: colors.surfaceHover },
  historyItemActive: { backgroundColor: colors.primarySubtle, borderColor: colors.primaryLight },
  historyTitle: { flex: 1, color: colors.textBody, fontSize: 13, fontWeight: '600' },
  historyTitleActive: { color: colors.white },
  historyMeta: { color: colors.textSubtle, fontSize: 11 },
  historyMore: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, marginTop: 4, cursor: 'pointer' } as any,
  historyMoreText: { color: colors.linkText, fontSize: 12, fontWeight: '600' },
  deleteBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.danger,
    cursor: 'pointer',
  } as any,
  deleteBtnHover: { backgroundColor: colors.dangerBgHover },
  deleteBtnText: { color: colors.dangerText, fontSize: 12, fontWeight: '600' },

  banner: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginHorizontal: 16,
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.borderLight,
    backgroundColor: colors.surface,
  },
  bannerWarning: { borderColor: colors.warning },
  bannerDanger: { borderColor: colors.danger, backgroundColor: colors.dangerBg },
  bannerText: { flexShrink: 1, color: colors.textBody, fontSize: 13 },
  bannerActions: { flexDirection: 'row', gap: 8 },
  bannerBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.borderLight,
    cursor: 'pointer',
  } as any,
  bannerBtnHover: { backgroundColor: colors.surfaceHover, borderColor: colors.linkText },
  bannerBtnPrimary: { backgroundColor: colors.primary, borderColor: colors.primary },
  bannerBtnPrimaryHover: { backgroundColor: colors.primaryHover },
  bannerBtnDisabled: { opacity: 0.45, cursor: 'default' } as any,
  bannerBtnText: { color: colors.textBody, fontSize: 12, fontWeight: '600' },
  bannerBtnTextPrimary: { color: colors.white },

  threadSpinner: { marginTop: 16 },
  loadEarlierBtn: {
    alignSelf: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.borderLight,
    marginBottom: 8,
    cursor: 'pointer',
  } as any,
  typingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 20, paddingVertical: 6 },
  typingText: { color: colors.textMuted, fontSize: 12, fontStyle: 'italic' },
  filterChipDisabled: { opacity: 0.45, cursor: 'default' } as any,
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
  modalBackdropPhone: { padding: 0, paddingRight: 0, paddingBottom: 0, justifyContent: 'center', alignItems: 'stretch' },
  floatingChatPopupPhone: {
    width: '100%',
    maxWidth: '100%',
    height: '100%',
    maxHeight: '100%',
    borderRadius: 0,
    borderWidth: 0,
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
  headerShort: { paddingVertical: 6 },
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
    minHeight: 36,
    justifyContent: 'center',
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
    width: TOUCH_TARGET,
    height: TOUCH_TARGET,
    borderRadius: 8,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionIconBtnHover: { backgroundColor: colors.surfaceHover, borderColor: colors.linkText },
  actionIconBtnText: { color: colors.textMuted, fontSize: 13, fontWeight: 'bold' },
  modalCloseBtn: {
    width: TOUCH_TARGET,
    height: TOUCH_TARGET,
    borderRadius: TOUCH_TARGET / 2,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCloseBtnHover: { backgroundColor: colors.danger },
  modalCloseText: { color: colors.textMuted, fontSize: 14, fontWeight: 'bold' },
  messageList: { padding: 14, gap: 12 },
  messageListFullScreen: { paddingHorizontal: 28, paddingVertical: 18 },
  messageListPhone: { padding: 10 },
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
  assistantBubblePhone: { maxWidth: '100%' },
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
  // Glow and layout come from the shared GameCard; cards keep their natural height in the bubble
  recommendationCard: { flex: 0 },
  recommendationCardFullScreen: { width: '48%', minWidth: 280 },
  filterSection: { borderTopWidth: 1, borderTopColor: colors.surface, paddingVertical: 6, backgroundColor: colors.sidebarBackground },
  filterList: { paddingHorizontal: 12, gap: 6 },
  filterChip: {
    minHeight: 36,
    justifyContent: 'center',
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
    // On the web a text input won't shrink below its default width without this, which
    // pushed Send off-screen on phones at large text sizes.
    minWidth: 0,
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
    flexShrink: 0,
    minHeight: 44,
    backgroundColor: colors.primary,
    paddingHorizontal: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendButtonDisabled: { opacity: 0.5 },
  sendButtonText: { color: colors.white, fontSize: 13, fontWeight: 'bold' },
});
