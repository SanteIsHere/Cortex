// frontend/src/screens/LibraryScreen.tsx
import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  FlatList,
  TouchableOpacity,
  Image,
  ActivityIndicator,
  SafeAreaView,
  StyleSheet,
  Modal,
  ScrollView,
  Pressable,
} from 'react-native';
import {
  getDifficultyBadge,
  getEstimatedSessionTime,
  getPlatformBadgeInfo,
} from '../components/GameCard';
import { colors } from '../themes/colors';

export type LibraryStatus = 'backlog' | 'playing' | 'completed' | 'dropped';

export interface LibraryGame {
  library_id: number;
  game_id: number;
  external_api_id: string;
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

const COLUMNS: { key: LibraryStatus; title: string; color: string; icon: string }[] = [
  { key: 'backlog', title: 'Backlog', color: colors.linkText, icon: '📥' },
  { key: 'playing', title: 'Playing', color: colors.success, icon: '🎮' },
  { key: 'completed', title: 'Completed', color: colors.ratingYellow, icon: '🏆' },
  { key: 'dropped', title: 'Dropped', color: colors.danger, icon: '🛑' },
];

/**
 * 1-5 star selector. Purely presentational: it reports taps through `onChange`
 * (tapping the current rating again clears it) and previews the rating on hover.
 */
function StarRating({
  value,
  onChange,
}: {
  value: number | null;
  onChange: (rating: number | null) => void;
}) {
  const [hoverValue, setHoverValue] = useState<number | null>(null);
  const shown = hoverValue ?? value ?? 0;

  return (
    <View style={styles.starRow} accessibilityLabel={value ? `Your rating: ${value} of 5` : 'Not rated yet'}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Pressable
          key={n}
          style={({ hovered }: any) => [styles.starBtn, hovered && styles.starBtnHover]}
          onHoverIn={() => setHoverValue(n)}
          onHoverOut={() => setHoverValue(null)}
          onPress={(e) => {
            e.stopPropagation();
            onChange(n === value ? null : n);
          }}
          accessibilityLabel={`Rate ${n} star${n > 1 ? 's' : ''}`}
        >
          <Text style={[styles.star, n <= shown ? styles.starFilled : styles.starEmpty]}>★</Text>
        </Pressable>
      ))}
    </View>
  );
}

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
  const [isReviewPublic, setIsReviewPublic] = useState<boolean>(true);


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
    const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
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

  const handleOpenGameModal = async (game: LibraryGame) => {
    setSelectedGame(game);
    if (!game.external_api_id || initialMockGames) return;

    setModalLoading(true);
    try {
      const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
      const res = await fetch(`${baseUrl}/games/${game.external_api_id}`);
      if (res.ok) {
        const fullDetails = await res.json();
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
      setModalLoading(false);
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
      const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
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

  const getUserRating = (g: LibraryGame): number | null => {
    const local = userRatings[g.game_id];
    if (local !== undefined) return local;
    const raw = g.user_rating ?? g.rating;
    return raw != null && Number(raw) > 0 ? Number(raw) : null;
  };

  // TODO(backend): persist the rating. The user_game_library table already has a
  // `rating` column (1-5) that GET /api/library returns as `rating` / `user_rating`.
  // Suggested endpoint: PATCH /api/library/:gameId/rating  body: { rating: 1-5 | null }
  // Right now this only updates local UI state, so it resets on reload.
  const handleRateGame = (gameId: number, rating: number | null) => {
    setUserRatings((prev) => ({ ...prev, [gameId]: rating }));
  };

  const handleRemoveGame = async (gameId: number) => {
    setGames((prev) => prev.filter((g) => g.game_id !== gameId));
    setSelectedGame(null);

    if (initialMockGames || !authToken) return;

    try {
      const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
      await fetch(`${baseUrl}/library/${gameId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` },
      });
    } catch (err) {
      console.warn('Failed to remove from library:', err);
      fetchLibrary();
    }
  };

  
const handleEditGame = (game: LibraryGame) => {
  setSelectedGame(game);
  setReviewRating(game.rating ?? 0);
  setReviewText(game.review_text ?? '');
  setIsReviewPublic(Boolean(game.is_review_public ?? true));
};


const handleSaveReview = async () => {
  if (!selectedGame || !authToken) return;

  if (reviewRating < 1 || reviewRating > 5) {
    alert('Please select a star rating between 1 and 5.');
    return;
  }

  if (!reviewText.trim()) {
    alert('Please write a review before saving.');
    return;
  }

  try {
    const baseUrl =
      process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';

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
          reviewText: reviewText.trim(),
          isReviewPublic,
        }),
      }
    );

    if (!res.ok) {
      throw new Error(`Failed to save review (${res.status})`);
    }

    await fetchLibrary();
    setSelectedGame(null);
    alert('Review saved successfully!');
  } catch (error) {
    console.warn('Failed to save review:', error);
    alert('Could not save your review. Please try again.');
  }
};


  const filteredGames = games.filter((g) =>
    activeFilter === 'all' ? true : g.status === activeFilter
  );

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.header}>
        <Pressable
          style={({ hovered }: any) => [styles.backBtn, hovered && styles.backBtnHover]}
          onPress={onNavigateBack}
        >
          <Text style={styles.backBtnText}>‹ Back</Text>
        </Pressable>
        <Text style={styles.headerTitle}>Your Library</Text>
        <Text style={styles.gameCount}>{games.length} Games</Text>
      </View>

      {statusError ? (
        <Pressable
          style={({ hovered }: any) => [styles.errorBanner, hovered && styles.errorBannerHover]}
          onPress={() => setStatusError(null)}
        >
          <Text style={styles.errorBannerText}>{statusError}</Text>
          <Text style={styles.errorBannerDismiss}>✕</Text>
        </Pressable>
      ) : null}

      {isLoading ? (
        <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 40 }} />
      ) : (
        <View style={styles.kanbanBoardContainer}>
          {COLUMNS.map((col) => {
            const colGames = games.filter((g) => g.status === col.key);

            return (
              <View key={col.key} style={styles.kanbanColumn}>
                <View style={styles.columnHeader}>
                  <View style={styles.columnTitleRow}>
                    <Text style={styles.columnIcon}>{col.icon}</Text>
                    <Text style={styles.columnTitle}>{col.title}</Text>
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
                    colGames.map((game) => {
                      const userRating = getUserRating(game);

                      const rawgRating =
                        game.rawg_rating != null && Number(game.rawg_rating) > 0
                          ? Number(game.rawg_rating)
                          : null;

                      const diffBadge = getDifficultyBadge(game.difficulty);
                      const sessionTime = getEstimatedSessionTime(game.playtime, game.genres);
                      const totalPlaytimeStr = game.playtime
                        ? `~${game.playtime}h total`
                        : '~10h total';

                {/* Card Actions */}
                <View style={styles.cardActionsRow}>
                  <TouchableOpacity style={styles.manageBtn} onPress={() => handleEditGame(item)}>
                    <Text style={styles.manageBtnText}>Edit</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.trashBtn} onPress={() => handleRemoveGame(item.game_id)}>
                    <Text style={styles.trashBtnText}>🗑</Text>
                  </TouchableOpacity>
                </View>
                      const genresDisplay = game.genres
                        ? game.genres
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean)
                            .slice(0, 2)
                            .join(' • ')
                        : 'Action';

                      const rawPlatforms = game.platforms
                        ? game.platforms
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean)
                        : ['PC'];
                      const seenPlat = new Set<string>();
                      const platformsList: { label: string; icon?: string }[] = [];
                      for (const p of rawPlatforms) {
                        const info = getPlatformBadgeInfo(p);
                        if (!seenPlat.has(info.label)) {
                          seenPlat.add(info.label);
                          platformsList.push(info);
                        }
                      }

                      return (
                        <Pressable
                          key={game.library_id}
                          style={({ hovered }: any) => [
                            styles.kanbanCard,
                            hovered && styles.kanbanCardHover,
                          ]}
                          onPress={() => handleOpenGameModal(game)}
                        >
                          {game.cover_image_url ? (
                            <Image
                              source={{ uri: game.cover_image_url }}
                              style={styles.cardThumbnail}
                              resizeMode="cover"
                            />
                          ) : (
                            <View style={[styles.cardThumbnail, styles.placeholderThumb]}>
                              <Text style={{ fontSize: 22 }}>🎮</Text>
                            </View>
                          )}

                          <View style={styles.cardMeta}>
                            <View style={styles.cardTitleRatingRow}>
                              <Text style={styles.gameTitle} numberOfLines={1}>
                                {game.title}
                              </Text>
                              {rawgRating ? (
                                <View style={styles.rawgBadge}>
                                  <Text style={styles.rawgText}>★ {rawgRating.toFixed(1)}</Text>
                                </View>
                              ) : null}
                            </View>

                            <Text style={styles.gameSub} numberOfLines={1}>
                              {genresDisplay}
                            </Text>

                            <View style={styles.userRatingRow}>
                              <Text style={styles.userRatingLabel}>YOUR RATING</Text>
                              <StarRating
                                value={userRating}
                                onChange={(n) => handleRateGame(game.game_id, n)}
                              />
                            </View>

                            {/* Row 1: Difficulty & Avg Session Time Badges */}
                            <View style={styles.badgeRow}>
                              <View style={[styles.badgePill, { backgroundColor: diffBadge.bg }]}>
                                <Text style={[styles.badgeText, { color: diffBadge.color }]}>
                                  {diffBadge.icon} {diffBadge.label}
                                </Text>
                              </View>

                              <View style={styles.badgePill}>
                                <Text style={[styles.badgeText, { color: colors.accentSky }]}>
                                  ⏱ ~{sessionTime}
                                </Text>
                              </View>
                            </View>

                            {/* Row 2: Total Playtime & Platforms */}
                            <View style={styles.badgeRow}>
                              <View style={styles.badgePill}>
                                <Text style={[styles.badgeText, { color: colors.warning }]}>
                                  ⏳ {totalPlaytimeStr}
                                </Text>
                              </View>

                              {platformsList.slice(0, 3).map((pInfo, idx) => (
                                <View key={`${pInfo.label}-${idx}`} style={styles.badgePill}>
                                  <Text style={styles.badgeText}>
                                    {pInfo.icon ? `${pInfo.icon} ` : ''}
                                    {pInfo.label}
                                  </Text>
                                </View>
                              ))}
                            </View>
                          </View>

                          {/* Action Row: Details Button + Quick Move Status Buttons */}
                          <View style={styles.quickMoveRow}>
                            <Pressable
                              style={({ hovered }: any) => [
                                styles.detailsBtn,
                                hovered && styles.detailsBtnHover,
                              ]}
                              onPress={(e) => {
                                e.stopPropagation();
                                handleOpenGameModal(game);
                              }}
                            >
                              <Text style={styles.detailsBtnText}>Details</Text>
                            </Pressable>

                            <View style={styles.quickShiftGroup}>
                              {COLUMNS.filter((c) => c.key !== game.status).map((targetCol) => (
                                <Pressable
                                  key={targetCol.key}
                                  style={({ hovered }: any) => [
                                    styles.quickShiftBtn,
                                    hovered && styles.quickShiftBtnHover,
                                  ]}
                                  onPress={(e) => {
                                    e.stopPropagation();
                                    handleUpdateStatus(game.game_id, targetCol.key);
                                  }}
                                  accessibilityLabel={`Move to ${targetCol.title}`}
                                >
                                  <Text style={styles.quickShiftIcon}>{targetCol.icon}</Text>
                                </Pressable>
                              ))}
                            </View>
                          </View>
                        </Pressable>
                      );
                    })
                  )}
                </ScrollView>
              </View>
            );
          })}
        </View>
      )}

      {selectedGame && (() => {
        const diffBadge = getDifficultyBadge(selectedGame.difficulty);
        const sessionTime = getEstimatedSessionTime(selectedGame.playtime, selectedGame.genres);
        const totalPlaytimeStr = selectedGame.playtime
          ? `~${selectedGame.playtime}h total`
          : '~10h total';
        const rawgScore =
          selectedGame.rawg_rating != null && Number(selectedGame.rawg_rating) > 0
            ? Number(selectedGame.rawg_rating)
            : null;
        const userScore = getUserRating(selectedGame);

        return (
          <Modal
            visible
            transparent
            animationType="fade"
            onRequestClose={() => setSelectedGame(null)}
          >
            <View style={styles.modalBackdrop}>
              <View style={styles.modalCard}>
                <View style={styles.modalHeader}>
                  <Text style={styles.modalTitle} numberOfLines={1}>
                    {selectedGame.title}
                  </Text>
                  <Pressable
                    style={({ hovered }: any) => [
                      styles.modalCloseBtn,
                      hovered && styles.modalCloseBtnHover,
                    ]}
                    onPress={() => setSelectedGame(null)}
                  >
                    <Text style={styles.modalCloseText}>✕</Text>
                  </Pressable>
                </View>

                <ScrollView style={{ maxHeight: 450 }} showsVerticalScrollIndicator={false}>
                  {selectedGame.cover_image_url && (
                    <Image
                      source={{ uri: selectedGame.cover_image_url }}
                      style={styles.modalCover}
                      resizeMode="cover"
                    />
                  )}

                  {modalLoading ? (
                    <ActivityIndicator
                      size="small"
                      color={colors.primary}
                      style={{ marginVertical: 8 }}
                    />
                  ) : null}

                  {/* Ratings + Difficulty: three matching bordered boxes */}
                  <View style={styles.modalRatingsContainer}>
                    <View style={styles.modalRatingCard}>
                      <Text style={styles.modalRatingCardLabel}>RAWG COMMUNITY</Text>
                      <Text style={styles.modalRatingText}>
                        {rawgScore ? `★ ${rawgScore.toFixed(1)} / 5` : 'N/A'}
                      </Text>
                    </View>
                    <View style={styles.modalRatingCard}>
                      <Text style={styles.modalRatingCardLabel}>YOUR RATING</Text>
                      <Text style={styles.modalRatingText}>
                        {userScore ? `★ ${userScore} / 5` : 'Not rated yet'}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.modalRatingCard,
                        { backgroundColor: diffBadge.bg, borderColor: diffBadge.border },
                      ]}
                    >
                      <Text style={styles.modalRatingCardLabel}>DIFFICULTY</Text>
                      <Text style={[styles.modalRatingText, { color: diffBadge.color }]}>
                        {diffBadge.icon} {diffBadge.label}
                      </Text>
                    </View>
                  </View>

                  <Text style={styles.sectionLabel}>Time Commitment</Text>
                  <View style={styles.modalTimeBoxesRow}>
                    <View style={styles.modalTimeBox}>
                      <Text style={styles.modalTimeBoxLabel}>ESTIMATED SESSION</Text>
                      <Text style={styles.modalTimeBoxVal}>⏱ ~{sessionTime}</Text>
                      <Text style={styles.modalTimeBoxSub}>Typical play sitting</Text>
                    </View>
                    <View style={styles.modalTimeBox}>
                      <Text style={styles.modalTimeBoxLabel}>TOTAL COMPLETION</Text>
                      <Text style={styles.modalTimeBoxVal}>⏳ {totalPlaytimeStr}</Text>
                      <Text style={styles.modalTimeBoxSub}>Main storyline</Text>
                    </View>
                  </View>

                  {selectedGame.genres ? (
                    <>
                      <Text style={styles.sectionLabel}>Genres</Text>
                      <Text style={styles.metaText}>{selectedGame.genres}</Text>
                    </>
                  )}
                  
                  {/* Game Review Section */}
                      <Text style={styles.sectionLabel}>Your Review</Text>

                      <Text style={styles.metaText}>Your Rating</Text>

                      <View style={styles.ratingRow}>
                      {[1, 2, 3, 4, 5].map((star) => (
                        <TouchableOpacity
                          key={star}
                          onPress={() => setReviewRating(star)}
                        >
                          <Text
                            style={[
                              styles.ratingStar,
                              { color: star <= reviewRating ? '#FFD700' : '#777777' },
                            ]}
                          >
                            ★
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>

                    
{/* Written Review Input */}
<Text style={styles.metaText}>Write Your Review</Text>

<TextInput
  style={styles.reviewInput}
  placeholder="What did you think of this game?"
  placeholderTextColor={colors.textMuted}
  value={reviewText}
  onChangeText={setReviewText}
  multiline
  maxLength={5000}
  textAlignVertical="top"
/>
{/* Review Privacy Setting */}
<TouchableOpacity
  style={styles.privacyRow}
  onPress={() => setIsReviewPublic(!isReviewPublic)}
>
  <Text style={styles.metaText}>
    Make Review Public
  </Text>

  <Text style={styles.privacyCheckbox}>
    {isReviewPublic ? '☑' : '☐'}
  </Text>
</TouchableOpacity>


{/* Save Review Button */}
<TouchableOpacity
  style={styles.saveReviewBtn}
  onPress={handleSaveReview}
>
  <Text style={styles.saveReviewBtnText}>
    Save Review
  </Text>
</TouchableOpacity>



                  ) : null}

                  {selectedGame.platforms ? (
                    <>
                      <Text style={styles.sectionLabel}>Platforms</Text>
                      <Text style={styles.metaText}>{selectedGame.platforms}</Text>
                    </>
                  ) : null}

                  <Text style={styles.sectionLabel}>Move Status</Text>
                  <View style={styles.pillGroup}>
                    {COLUMNS.map((col) => {
                      const isSelected = selectedGame.status === col.key;
                      return (
                        <Pressable
                          key={col.key}
                          style={({ hovered }: any) => [
                            styles.statusPill,
                            isSelected && styles.statusPillActive,
                            hovered && !isSelected && styles.statusPillHover,
                          ]}
                          onPress={() => handleUpdateStatus(selectedGame.game_id, col.key)}
                        >
                          <Text
                            style={[
                              styles.statusPillText,
                              isSelected && styles.statusPillTextActive,
                            ]}
                          >
                            {col.icon} {col.title}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  {selectedGame.description ? (
                    <>
                      <Text style={styles.sectionLabel}>Overview</Text>
                      <Text style={styles.metaText}>{selectedGame.description}</Text>
                    </>
                  ) : null}

                  <Pressable
                    style={({ hovered }: any) => [
                      styles.deleteBtn,
                      hovered && styles.deleteBtnHover,
                    ]}
                    onPress={() => handleRemoveGame(selectedGame.game_id)}
                  >
                    <Text style={styles.deleteBtnText}>🗑 Remove from Library</Text>
                  </Pressable>
                </ScrollView>
              </View>
            </View>
          </Modal>
        );
      })()}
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
  cardListContent: { padding: 12, gap: 12 },
  emptyColBox: { padding: 24, alignItems: 'center', justifyContent: 'center' },
  emptyColText: { color: colors.textSubtle, fontSize: 12 },
  kanbanCard: {
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: colors.border,
    cursor: 'pointer',
    gap: 8,
    transitionProperty: 'transform, border-color, box-shadow, background-color',
    transitionDuration: '180ms',
  } as any,
  kanbanCardHover: {
    borderColor: colors.linkText,
    backgroundColor: colors.surfaceHover,
    transform: [{ translateY: -3 }],
    boxShadow: '0 0 20px rgba(99, 102, 241, 0.45), 0 8px 24px rgba(0, 0, 0, 0.5)',
  } as any,
  cardThumbnail: {
    width: '100%',
    height: 110,
    borderRadius: 8,
    backgroundColor: colors.surfaceModal,
  },
  placeholderThumb: { justifyContent: 'center', alignItems: 'center' },
  cardMeta: { gap: 4 },
  cardTitleRatingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 6,
  },
  gameTitle: { color: colors.textPrimary, fontSize: 13.5, fontWeight: 'bold', flex: 1 },
  rawgBadge: {
    backgroundColor: colors.surfaceModal,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.border,
  },
  rawgText: {
    color: colors.ratingYellow,
    fontSize: 10,
    fontWeight: 'bold',
  },
  gameSub: { color: colors.textMuted, fontSize: 11 },
  userRatingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    marginBottom: 2,
  },
  userRatingLabel: { color: colors.textSubtle, fontSize: 9, fontWeight: '800', letterSpacing: 0.5 },
  starRow: { flexDirection: 'row', alignItems: 'center' },
  starBtn: {
    paddingHorizontal: 1.5,
    cursor: 'pointer',
    transitionDuration: '120ms',
  } as any,
  starBtnHover: { transform: [{ scale: 1.2 }] } as any,
  star: { fontSize: 17, lineHeight: 20 },
  starFilled: { color: colors.ratingYellow },
  starEmpty: { color: colors.border },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
  },
  badgePill: {
    backgroundColor: colors.surfaceModal,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 4,
  },
  badgeText: {
    fontSize: 9.5,
    fontWeight: '600',
    color: colors.textBody,
  },
  quickMoveRow: {
    flexDirection: 'row',
    flexWrap: 'wrap', // if a narrow column can't fit everything, wrap instead of clipping
    justifyContent: 'space-between',
    alignItems: 'center',
    columnGap: 6,
    rowGap: 6,
    paddingTop: 4,
  },
  detailsBtn: {
    backgroundColor: colors.surfaceModal,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  detailsBtnHover: {
    backgroundColor: colors.border,
    borderColor: colors.linkText,
    transform: [{ translateY: -1 }],
  } as any,
  detailsBtnText: {
    color: colors.textPrimary,
    fontSize: 11,
    fontWeight: '600',
  },
  quickShiftGroup: {
    flexDirection: 'row',
    gap: 4,
    marginLeft: 'auto',
    flexShrink: 0,
  },
  quickShiftBtn: {
    backgroundColor: colors.surfaceModal,
    minWidth: 30,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.border,
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  quickShiftBtnHover: {
    borderColor: colors.linkText,
    backgroundColor: colors.surfaceHover,
    transform: [{ translateY: -1 }],
  } as any,
  quickShiftIcon: { fontSize: 12 },
  modalBackdrop: {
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
    borderRadius: 16,
    padding: 20,
    borderWidth: 1,
    borderColor: colors.border,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  modalTitle: { color: colors.white, fontSize: 18, fontWeight: 'bold', flex: 1 },
  modalCloseBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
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
  modalCloseText: { color: colors.textPrimary, fontSize: 13, fontWeight: 'bold' },
  modalCover: { width: '100%', height: 160, borderRadius: 8, marginBottom: 12 },
  modalRatingsContainer: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 6,
  },
  modalRatingCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    padding: 8,
  },
  modalRatingCardLabel: {
    color: colors.textSubtle,
    fontSize: 9,
    fontWeight: '800',
    marginBottom: 2,
  },
  modalRatingText: { color: colors.ratingYellow, fontSize: 13, fontWeight: 'bold' },
  modalTimeBoxesRow: { flexDirection: 'row', gap: 6, marginBottom: 6, marginTop: 4 },
  modalTimeBox: {
    flex: 1,
    backgroundColor: colors.surface,
    padding: 8,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.border,
  },
  modalTimeBoxLabel: { color: colors.textSubtle, fontSize: 9, fontWeight: '800' },
  modalTimeBoxVal: { color: colors.textPrimary, fontSize: 12.5, fontWeight: 'bold', marginTop: 2 },
  modalTimeBoxSub: { color: colors.textMuted, fontSize: 9.5, marginTop: 1 },
  sectionLabel: {
    color: colors.linkText,
    fontSize: 11,
    fontWeight: '800',
    marginTop: 10,
    marginBottom: 4,
  },
  metaText: { color: colors.textBody, fontSize: 12.5, lineHeight: 18 },
  pillGroup: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  statusPill: {
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  statusPillHover: {
    borderColor: colors.linkText,
    backgroundColor: colors.surfaceHover,
    transform: [{ translateY: -1 }],
  } as any,
  statusPillActive: { backgroundColor: colors.primary, borderColor: colors.linkText },
  statusPillText: { color: colors.textMuted, fontSize: 12, fontWeight: '600' },
  statusPillTextActive: { color: colors.white, fontWeight: '700' },
  deleteBtn: {
    marginTop: 18,
    backgroundColor: colors.dangerBg,
    borderWidth: 1,
    borderColor: colors.danger,
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  deleteBtnHover: {
    backgroundColor: colors.dangerBgHover,
    transform: [{ translateY: -1 }],
  } as any,
  deleteBtnText: { color: colors.dangerText, fontWeight: 'bold', fontSize: 13 },
  ratingRow: {
  flexDirection: 'row',
  gap: 8,
  marginTop: 6,
  marginBottom: 12,
},
ratingStar: {
  fontSize: 32,
},

  reviewInput: {
    backgroundColor: colors.surface,
    color: colors.textPrimary,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    padding: 12,
    minHeight: 100,
    marginTop: 8,
    marginBottom: 12,
    fontSize: 14,
  },

  privacyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
    marginBottom: 16,
  },

  
  privacyCheckbox: {
    fontSize: 24,
    color: colors.primary,
  },

  saveReviewBtn: {
    backgroundColor: colors.primary,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
    marginBottom: 16,
  },

  saveReviewBtnText: {
    color: colors.white,
    fontSize: 14,
    fontWeight: 'bold',
  },
});
