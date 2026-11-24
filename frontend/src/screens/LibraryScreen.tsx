
import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  ActivityIndicator,
  StyleSheet,
  ScrollView,
  Pressable,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { gameDetailsUrl, gameSource } from '../utils/gameSource';
import GameCard from '../components/GameCard';
import GameDetailsModal, {
  DetailsActionButton,
  DetailsSectionLabel,
  StatusPicker,
} from '../components/GameDetailsModal';
import { detailsMatchGame, fromLibraryEntry } from '../utils/gameAdapter';
import { colors } from '../themes/colors';
import { FAB_CLEARANCE, TOUCH_TARGET } from '../themes/layout';
import { useToast } from '../components/Toast';
import { API_BASE_URL } from '../services/apiConfig';

export type LibraryStatus = 'backlog' | 'playing' | 'completed' | 'dropped';

export interface LibraryGame {
  library_id: number;
  game_id: number;
  external_api_id: string;
  api_source?: 'igdb' | 'rawg';
  title: string;
  description?: string;
  cover_image_url?: string;
  genres?: string;
  platforms?: string;
  playtime?: number;
  difficulty?: string | null;
  status: LibraryStatus;
  rating?: number | null;
  review_text?: string | null;
  is_review_public?: boolean | number;
  user_rating?: number | null;
  rawg_rating?: number | null;
}

interface LibraryScreenProps {
  authToken: string | null;
  onNavigateBack: () => void;
  initialMockGames?: LibraryGame[];
}

// Below this width the board shows one column at a time with tabs to switch.
const COMPACT_BOARD_WIDTH = 768;

const COLUMNS: { key: LibraryStatus; title: string; color: string; icon: string }[] = [
  { key: 'backlog', title: 'Backlog', color: colors.linkText, icon: '📥' },
  { key: 'playing', title: 'Playing', color: colors.success, icon: '🎮' },
  { key: 'completed', title: 'Completed', color: colors.ratingYellow, icon: '🏆' },
  { key: 'dropped', title: 'Dropped', color: colors.danger, icon: '🛑' },
];

export default function LibraryScreen({
  authToken,
  onNavigateBack,
  initialMockGames,
}: LibraryScreenProps) {
  const [games, setGames] = useState<LibraryGame[]>(initialMockGames || []);
  const [isLoading, setIsLoading] = useState<boolean>(!initialMockGames);
  const [selectedGame, setSelectedGame] = useState<LibraryGame | null>(null);
  const [reviewRating, setReviewRating] = useState<number>(0);
  const [reviewText, setReviewText] = useState<string>('');
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [modalLoading, setModalLoading] = useState<boolean>(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const { showToast, toastElement } = useToast();

  const fetchLibrary = async () => {
    if (initialMockGames) {
      setGames(initialMockGames);
      setIsLoading(false);
      return;
    }
    if (!authToken) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    const baseUrl = API_BASE_URL;
    try {
      const res = await fetch(`${baseUrl}/library`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        setGames(data.library || []);
      }
    } catch (err) {
      console.warn('Failed to fetch library:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchLibrary();
  }, [authToken, initialMockGames]);

  // Bumped on every open so a late /games/:id response can't reopen a closed modal
  // or overwrite a different game that was opened while it was loading.
  const detailsRequest = useRef(0);

  const handleOpenGameModal = async (game: LibraryGame) => {
    const request = ++detailsRequest.current;
    setSelectedGame(game);
    setReviewRating(game.rating ?? 0);
    setReviewText(game.review_text ?? '');
    setReviewError(null);
    if (!game.external_api_id || initialMockGames) return;

    setModalLoading(true);
    try {
      const baseUrl = API_BASE_URL;
      const res = await fetch(gameDetailsUrl(baseUrl, game.external_api_id, gameSource(game)));
      if (res.ok) {
        const fullDetails = await res.json();
        if (request !== detailsRequest.current) return;
        // Wrong-provider lookups return another game; keep the card's own info instead
        if (!detailsMatchGame(game.title, fullDetails)) return;
        setSelectedGame((prev) => {
          if (!prev) return null;
          return {
            ...prev,
            description: fullDetails.description || fullDetails.description_raw || prev.description,
            playtime: fullDetails.playtime ?? prev.playtime,
            difficulty: fullDetails.difficulty || prev.difficulty,
            genres: fullDetails.genre || prev.genres,
            platforms: fullDetails.platforms || prev.platforms,
            rating: prev.rating,
            user_rating: prev.user_rating ?? prev.rating,
            rawg_rating:
              typeof fullDetails.rawg_rating === 'number' && fullDetails.rawg_rating > 0
                ? fullDetails.rawg_rating
                : typeof fullDetails.rating === 'number' && fullDetails.rating > 0
                ? fullDetails.rating
                : prev.rawg_rating,
          };
        });
      }
    } catch {
      // Keep cached library metadata when RAWG is down
    } finally {
      if (request === detailsRequest.current) setModalLoading(false);
    }
  };

  // Build a complete game payload from what the library already knows, so the server
  // can just flip the status without re-fetching (and possibly mixing in) outside metadata.
  const buildGamePayload = (g: LibraryGame) => {
    const splitList = (value?: string) =>
      (value || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    const genres = splitList(g.genres).map((name) => ({ name }));
    const platforms = splitList(g.platforms).map((name) => ({ platform: { name } }));
    const playtime = Number(g.playtime);
    const rating = Number(g.rawg_rating);

    return {
      id: g.external_api_id,
      name: g.title,
      api_source: gameSource(g),
      description_raw: g.description || null,
      background_image:
        g.cover_image_url && g.cover_image_url.length <= 500 ? g.cover_image_url : null,
      cover_image_url:
        g.cover_image_url && g.cover_image_url.length <= 500 ? g.cover_image_url : null,
      playtime: Number.isFinite(playtime) && playtime > 0 ? Math.round(playtime) : null,
      difficulty: ['Easy', 'Medium', 'Hard', 'Variable'].includes(g.difficulty || '')
        ? g.difficulty
        : null,
      rawg_rating: Number.isFinite(rating) && rating > 0 && rating <= 5 ? rating : null,
      ...(genres.length ? { genres } : {}),
      ...(platforms.length ? { platforms } : {}),
    };
  };

  const handleUpdateStatus = async (gameId: number, nextStatus: LibraryStatus) => {
    const target = games.find((g) => g.game_id === gameId);
    if (!target || target.status === nextStatus) return;

    setStatusError(null);

    // Optimistic update so the card moves immediately
    setGames((prev) =>
      prev.map((g) => (g.game_id === gameId ? { ...g, status: nextStatus } : g))
    );
    setSelectedGame((prev) =>
      prev && prev.game_id === gameId ? { ...prev, status: nextStatus } : prev
    );

    if (initialMockGames || !authToken) return;

    try {
      const baseUrl = API_BASE_URL;
      const res = await fetch(`${baseUrl}/library`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          status: nextStatus,
          game: buildGamePayload(target),
        }),
      });

      if (!res.ok) {
        const detail = await res.text().catch(() => '');
        throw new Error(`HTTP ${res.status}${detail ? ` - ${detail.slice(0, 160)}` : ''}`);
      }
    } catch (err: any) {
      console.warn('Failed to update status:', err);
      const label = COLUMNS.find((c) => c.key === nextStatus)?.title || nextStatus;
      setStatusError(`Couldn't move "${target.title}" to ${label} (${err?.message || 'network error'}).`);
      fetchLibrary(); // roll back to the server's truth
    }
  };

  const handleRemoveGame = async (gameId: number) => {
    setGames((prev) => prev.filter((g) => g.game_id !== gameId));
    setSelectedGame(null);

    if (initialMockGames || !authToken) return;

    try {
      const baseUrl = API_BASE_URL;
      await fetch(`${baseUrl}/library/${gameId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` },
      });
    } catch (err) {
      console.warn('Failed to remove from library:', err);
      fetchLibrary();
    }
  };


const handleSaveReview = async () => {
  if (!selectedGame || !authToken) return;

  if (reviewRating < 1 || reviewRating > 5) {
    setReviewError('Please select a star rating between 1 and 5.');
    return;
  }

  try {
    const baseUrl =
      API_BASE_URL;

    const res = await fetch(
      `${baseUrl}/reviews/${selectedGame.game_id}`,
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          rating: reviewRating,
          reviewText: reviewText.trim() || null,
        }),
      }
    );

    if (!res.ok) {
      throw new Error(`Failed to save review (${res.status})`);
    }

    await fetchLibrary();
    setSelectedGame(null);
    showToast("✓ Review saved!")
  } catch (error) {
    console.warn('Failed to save review:', error);
    setReviewError('Could not save your review. Please try again.');
  }
};


  const { width: windowWidth } = useWindowDimensions();
  const isCompact = windowWidth < COMPACT_BOARD_WIDTH;
  const [activeColumn, setActiveColumn] = useState<LibraryStatus>('backlog');
  const visibleColumns = isCompact ? COLUMNS.filter((c) => c.key === activeColumn) : COLUMNS;

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Back"
          style={({ hovered }: any) => [styles.backBtn, hovered && styles.backBtnHover]}
          onPress={onNavigateBack}
        >
          <Text style={styles.backBtnText}>‹ Back</Text>
        </Pressable>
        <Text accessibilityRole="header" style={styles.headerTitle}>Your Library</Text>
        <Text style={styles.gameCount}>{games.length} Games</Text>
      </View>

      {statusError ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${statusError} Dismiss.`}
          style={({ hovered }: any) => [styles.errorBanner, hovered && styles.errorBannerHover]}
          onPress={() => setStatusError(null)}
        >
          <Text style={styles.errorBannerText}>{statusError}</Text>
          <Text style={styles.errorBannerDismiss}>✕</Text>
        </Pressable>
      ) : null}

      {isLoading ? (
        <ActivityIndicator accessibilityLabel="Loading" size="large" color={colors.primary} style={{ marginTop: 40 }} />
      ) : (
        <>
        {isCompact && (
          <View style={styles.columnTabs} accessibilityRole="tablist">
            {COLUMNS.map((col) => {
              const isActive = col.key === activeColumn;
              const count = games.filter((g) => g.status === col.key).length;
              return (
                <Pressable
                  key={col.key}
                  style={[styles.columnTab, isActive && { borderColor: col.color, backgroundColor: col.color + '25' }]}
                  onPress={() => setActiveColumn(col.key)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: isActive }}
                  accessibilityLabel={`${col.title}, ${count} games`}
                >
                  <Text aria-hidden style={styles.columnTabIcon}>{col.icon}</Text>
                  <Text style={[styles.columnTabCount, { color: col.color }]}>{count}</Text>
                </Pressable>
              );
            })}
          </View>
        )}
        <View style={[styles.kanbanBoardContainer, isCompact && styles.kanbanBoardCompact]}>
          {visibleColumns.map((col) => {
            const colGames = games.filter((g) => g.status === col.key);

            return (
              <View key={col.key} style={[styles.kanbanColumn, isCompact && styles.kanbanColumnCompact]}>
                <View style={styles.columnHeader}>
                  <View style={styles.columnTitleRow}>
                    <Text aria-hidden style={styles.columnIcon}>{col.icon}</Text>
                    <Text accessibilityRole="header" style={styles.columnTitle}>{col.title}</Text>
                  </View>
                  <View style={[styles.columnBadge, { backgroundColor: col.color + '25' }]}>
                    <Text style={[styles.columnBadgeText, { color: col.color }]}>
                      {colGames.length}
                    </Text>
                  </View>
                </View>

                <ScrollView
                  style={styles.cardList}
                  showsVerticalScrollIndicator={false}
                  contentContainerStyle={styles.cardListContent}
                >
                  {colGames.length === 0 ? (
                    <View style={styles.emptyColBox}>
                      <Text style={styles.emptyColText}>No games</Text>
                    </View>
                  ) : (
                    colGames.map((game) => (
                      <GameCard
                        key={game.library_id}
                        variant="library"
                        game={fromLibraryEntry(game)}
                        onPressDetails={() => handleOpenGameModal(game)}
                        moveOptions={COLUMNS.filter((c) => c.key !== game.status).map((c) => ({
                          value: c.key,
                          label: c.title,
                          icon: c.icon,
                        }))}
                        onMoveStatus={(status) => handleUpdateStatus(game.game_id, status as LibraryStatus)}
                      />
                    ))
                  )}
                </ScrollView>
              </View>
            );
          })}
        </View>
        </>
      )}

      {/* Shared game details popup, with the review editor and status controls */}
      <GameDetailsModal
        game={selectedGame ? fromLibraryEntry(selectedGame) : null}
        loading={modalLoading}
        showUserRating
        onClose={() => setSelectedGame(null)}
      >
        {selectedGame ? (
          <>
            <DetailsSectionLabel>Library Status</DetailsSectionLabel>
            <StatusPicker
              options={COLUMNS.map((c) => ({ value: c.key, label: c.title, icon: c.icon }))}
              value={selectedGame.status}
              onChange={(status) => handleUpdateStatus(selectedGame.game_id, status as LibraryStatus)}
            />

            <DetailsSectionLabel>Your Review</DetailsSectionLabel>
            <View style={styles.ratingRow} accessibilityRole="radiogroup" accessibilityLabel="Your rating">
              {[1, 2, 3, 4, 5].map((star) => (
                <Pressable
                  key={star}
                  onPress={() => {
                    setReviewRating(star);
                    setReviewError(null);
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: star === reviewRating }}
                  accessibilityLabel={`${star} star${star > 1 ? 's' : ''}`}
                  style={styles.ratingStarBtn}
                >
                  <Text
                    aria-hidden
                    style={[styles.ratingStar, { color: star <= reviewRating ? colors.ratingYellow : colors.border }]}
                  >
                    ★
                  </Text>
                </Pressable>
              ))}
            </View>

            <TextInput
              accessibilityLabel="Write your review"
              style={styles.reviewInput}
              placeholder="What did you think of this game? (optional)"
              placeholderTextColor={colors.textMuted}
              value={reviewText}
              onChangeText={setReviewText}
              multiline
              maxLength={5000}
              textAlignVertical="top"
            />
            {reviewError ? (
              <Text accessibilityRole="alert" style={styles.reviewErrorText}>{reviewError}</Text>
            ) : null}

            <DetailsActionButton label="Save Review" onPress={handleSaveReview} />
            <DetailsActionButton
              tone="danger"
              label="🗑 Remove from Library"
              accessibilityLabel="Remove from Library"
              onPress={() => handleRemoveGame(selectedGame.game_id)}
            />
          </>
        ) : null}
      </GameDetailsModal>
      {toastElement}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background, width: '100%', height: '100%' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.surface,
    backgroundColor: colors.sidebarBackground,
  },
  backBtn: {
    minHeight: TOUCH_TARGET,
    justifyContent: 'center',
    minWidth: TOUCH_TARGET,
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 6,
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  backBtnHover: {
    transform: [{ translateX: -2 }],
    backgroundColor: colors.surface,
  } as any,
  backBtnText: { color: colors.linkText, fontSize: 15, fontWeight: '600' },
  headerTitle: { fontSize: 18, fontWeight: 'bold', color: colors.textPrimary },
  gameCount: { color: colors.textMuted, fontSize: 13, fontWeight: '600' },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    marginHorizontal: 16,
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.danger,
    backgroundColor: colors.dangerBg,
    cursor: 'pointer',
  } as any,
  errorBannerHover: { backgroundColor: colors.dangerBgHover } as any,
  errorBannerText: { color: colors.dangerText, fontSize: 12, fontWeight: '600', flex: 1 },
  errorBannerDismiss: { color: colors.dangerText, fontSize: 12, fontWeight: 'bold' },
  kanbanBoardContainer: {
    flex: 1,
    flexDirection: 'row',
    width: '100%',
    padding: 16,
    gap: 14,
  },
  kanbanBoardCompact: { paddingTop: 0 },
  kanbanColumnCompact: { width: '100%' },
  columnTabs: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
  },
  columnTab: {
    minHeight: TOUCH_TARGET,
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.sidebarBackground,
  },
  columnTabIcon: { fontSize: 16 },
  columnTabCount: { fontSize: 13, fontWeight: '800' },
  kanbanColumn: {
    flex: 1,
    width: '25%',
    minWidth: 0,
    backgroundColor: colors.sidebarBackground,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    height: '100%',
    overflow: 'hidden',
  },
  columnHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.surface,
  },
  columnTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  columnIcon: { fontSize: 16 },
  columnTitle: { color: colors.textPrimary, fontSize: 14, fontWeight: '700' },
  columnBadge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10 },
  columnBadgeText: { fontSize: 11, fontWeight: '800' },
  cardList: { flex: 1 },
  // Bottom padding lets each column's last card scroll out from under the Vector button
  cardListContent: { padding: 12, paddingBottom: FAB_CLEARANCE, gap: 12 },
  emptyColBox: { padding: 24, alignItems: 'center', justifyContent: 'center' },
  emptyColText: { color: colors.textSubtle, fontSize: 12 },
  ratingRow: { flexDirection: 'row', gap: 4, marginBottom: 8 },
  ratingStarBtn: {
    width: TOUCH_TARGET,
    height: TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
  } as any,
  ratingStar: { fontSize: 30, lineHeight: 34 },
  reviewErrorText: { color: colors.dangerText, fontSize: 12, marginBottom: 4 },

  reviewInput: {
    backgroundColor: colors.surface,
    color: colors.textPrimary,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    padding: 12,
    minHeight: 100,
    marginBottom: 4,
    fontSize: 14,
  },
});
