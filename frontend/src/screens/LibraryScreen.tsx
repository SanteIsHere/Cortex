import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Image,
  ActivityIndicator,
  SafeAreaView,
  StyleSheet,
  Modal,
  ScrollView,
  Pressable,
} from 'react-native';
import { colors } from '../themes/colors';

export type LibraryStatus = 'backlog' | 'playing' | 'completed' | 'dropped';

interface LibraryGame {
  library_id: number;
  game_id: number;
  external_api_id: string;
  title: string;
  description?: string;
  cover_image_url?: string;
  genres?: string;
  platforms?: string;
  playtime?: number;
  status: LibraryStatus;
  rating?: number | null;
  user_rating?: number | null;
  rawg_rating?: number | null;
}

interface LibraryScreenProps {
  authToken: string | null;
  onNavigateBack: () => void;
}

const COLUMNS: { key: LibraryStatus; title: string; color: string; icon: string }[] = [
  { key: 'backlog', title: 'Backlog', color: colors.linkText, icon: '📥' },
  { key: 'playing', title: 'Playing', color: colors.success, icon: '🎮' },
  { key: 'completed', title: 'Completed', color: colors.ratingYellow, icon: '🏆' },
  { key: 'dropped', title: 'Dropped', color: colors.danger, icon: '🛑' },
];

export default function LibraryScreen({ authToken, onNavigateBack }: LibraryScreenProps) {
  const [games, setGames] = useState<LibraryGame[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [selectedGame, setSelectedGame] = useState<LibraryGame | null>(null);

  const fetchLibrary = async () => {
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
  }, [authToken]);

  const handleUpdateStatus = async (gameId: number, nextStatus: LibraryStatus) => {
    try {
      const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
      const target = games.find((g) => g.game_id === gameId);
      if (!target) return;

      setGames((prev) =>
        prev.map((g) => (g.game_id === gameId ? { ...g, status: nextStatus } : g))
      );
      if (selectedGame?.game_id === gameId) {
        setSelectedGame({ ...selectedGame, status: nextStatus });
      }

      await fetch(`${baseUrl}/library`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          status: nextStatus,
          game: {
            id: target.external_api_id,
            name: target.title,
          },
        }),
      });
    } catch (err) {
      console.warn('Failed to update status:', err);
      fetchLibrary();
    }
  };

  const handleRemoveGame = async (gameId: number) => {
    try {
      const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
      setGames((prev) => prev.filter((g) => g.game_id !== gameId));
      setSelectedGame(null);
      await fetch(`${baseUrl}/library/${gameId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` },
      });
    } catch (err) {
      console.warn('Failed to remove from library:', err);
      fetchLibrary();
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.header}>
        <TouchableOpacity onPress={onNavigateBack} style={styles.backBtn}>
          <Text style={styles.backBtnText}>‹ Back</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Game Board</Text>
        <Text style={styles.gameCount}>{games.length} Games</Text>
      </View>

      {isLoading ? (
        <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 40 }} />
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={true}
          contentContainerStyle={styles.kanbanScroll}
        >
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
                      const userRating = game.user_rating ?? game.rating;
                      const hasUserRating = typeof userRating === 'number' && userRating > 0;

                      return (
                        <Pressable
                          key={game.library_id}
                          style={({ hovered }: any) => [
                            styles.kanbanCard,
                            hovered && styles.kanbanCardHover,
                          ]}
                          onPress={() => setSelectedGame(game)}
                        >
                          {game.cover_image_url ? (
                            <Image
                              source={{ uri: game.cover_image_url }}
                              style={styles.cardThumbnail}
                              resizeMode="cover"
                            />
                          ) : (
                            <View style={[styles.cardThumbnail, styles.placeholderThumb]}>
                              <Text>🎮</Text>
                            </View>
                          )}

                          <View style={styles.cardMeta}>
                            <View style={styles.cardTitleRatingRow}>
                              <Text style={styles.gameTitle} numberOfLines={1}>
                                {game.title}
                              </Text>
                              {hasUserRating ? (
                                <View style={styles.ratingBadge}>
                                  <Text style={styles.ratingText}>★ {userRating}</Text>
                                </View>
                              ) : null}
                            </View>
                            <Text style={styles.gameSub} numberOfLines={1}>
                              {game.genres?.split(',')[0] || 'Game'}
                            </Text>
                          </View>

                          <View style={styles.quickMoveRow}>
                            {COLUMNS.filter((c) => c.key !== game.status).map((targetCol) => (
                              <TouchableOpacity
                                key={targetCol.key}
                                style={styles.quickShiftBtn}
                                onPress={() => handleUpdateStatus(game.game_id, targetCol.key)}
                                accessibilityLabel={`Move to ${targetCol.title}`}
                              >
                                <Text style={styles.quickShiftIcon}>{targetCol.icon}</Text>
                              </TouchableOpacity>
                            ))}
                          </View>
                        </Pressable>
                      );
                    })
                  )}
                </ScrollView>
              </View>
            );
          })}
        </ScrollView>
      )}

      {selectedGame && (
        <Modal visible transparent animationType="fade" onRequestClose={() => setSelectedGame(null)}>
          <View style={styles.modalBackdrop}>
            <View style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle} numberOfLines={1}>
                  {selectedGame.title}
                </Text>
                <TouchableOpacity onPress={() => setSelectedGame(null)}>
                  <Text style={styles.modalCloseText}>✕</Text>
                </TouchableOpacity>
              </View>

              <ScrollView style={{ maxHeight: 420 }} showsVerticalScrollIndicator={false}>
                {selectedGame.cover_image_url && (
                  <Image
                    source={{ uri: selectedGame.cover_image_url }}
                    style={styles.modalCover}
                    resizeMode="cover"
                  />
                )}

                <Text style={styles.sectionLabel}>Your Rating</Text>
                <Text style={styles.metaText}>
                  {typeof (selectedGame.user_rating ?? selectedGame.rating) === 'number' &&
                  (selectedGame.user_rating ?? selectedGame.rating)! > 0
                    ? `★ ${selectedGame.user_rating ?? selectedGame.rating} / 5`
                    : 'Not rated yet'}
                </Text>

                <Text style={styles.sectionLabel}>Move Status</Text>
                <View style={styles.pillGroup}>
                  {COLUMNS.map((col) => {
                    const isSelected = selectedGame.status === col.key;
                    return (
                      <TouchableOpacity
                        key={col.key}
                        style={[styles.statusPill, isSelected && styles.statusPillActive]}
                        onPress={() => handleUpdateStatus(selectedGame.game_id, col.key)}
                      >
                        <Text
                          style={[styles.statusPillText, isSelected && styles.statusPillTextActive]}
                        >
                          {col.icon} {col.title}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {selectedGame.description ? (
                  <>
                    <Text style={styles.sectionLabel}>Overview</Text>
                    <Text style={styles.metaText}>{selectedGame.description}</Text>
                  </>
                ) : null}

                <TouchableOpacity
                  style={styles.deleteBtn}
                  onPress={() => handleRemoveGame(selectedGame.game_id)}
                >
                  <Text style={styles.deleteBtnText}>🗑 Remove from Library</Text>
                </TouchableOpacity>
              </ScrollView>
            </View>
          </View>
        </Modal>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.surface,
  },
  backBtn: { padding: 4 },
  backBtnText: { color: colors.linkText, fontSize: 16, fontWeight: '600' },
  headerTitle: { fontSize: 18, fontWeight: 'bold', color: colors.textPrimary },
  gameCount: { color: colors.textMuted, fontSize: 13, fontWeight: '600' },
  kanbanScroll: { padding: 16, gap: 14, flexDirection: 'row' },
  kanbanColumn: {
    width: 280,
    backgroundColor: colors.sidebarBackground,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    maxHeight: '94%',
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
  cardListContent: { padding: 10, gap: 10 },
  emptyColBox: { padding: 24, alignItems: 'center', justifyContent: 'center' },
  emptyColText: { color: colors.textSubtle, fontSize: 12 },
  kanbanCard: {
    backgroundColor: colors.surface,
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: colors.border,
    cursor: 'pointer',
    gap: 8,
  } as any,
  kanbanCardHover: {
    borderColor: colors.linkText,
    backgroundColor: colors.surfaceHover,
    transform: [{ translateY: -2 }],
  } as any,
  cardThumbnail: { width: '100%', height: 95, borderRadius: 6, backgroundColor: colors.surfaceModal },
  placeholderThumb: { justifyContent: 'center', alignItems: 'center' },
  cardMeta: { gap: 2 },
  cardTitleRatingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 6,
  },
  gameTitle: { color: colors.textPrimary, fontSize: 13, fontWeight: '700', lineHeight: 17, flex: 1 },
  ratingBadge: {
    backgroundColor: colors.primarySubtle,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.primaryLight,
  },
  ratingText: {
    color: colors.ratingYellow,
    fontSize: 10,
    fontWeight: 'bold',
  },
  gameSub: { color: colors.textMuted, fontSize: 11 },
  quickMoveRow: { flexDirection: 'row', justifyContent: 'flex-end', gap: 6, paddingTop: 4 },
  quickShiftBtn: {
    backgroundColor: colors.surfaceModal,
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.border,
  },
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
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 },
  modalTitle: { color: colors.white, fontSize: 18, fontWeight: 'bold', flex: 1 },
  modalCloseText: { color: colors.textMuted, fontSize: 18, fontWeight: 'bold' },
  modalCover: { width: '100%', height: 160, borderRadius: 8, marginBottom: 12 },
  sectionLabel: { color: colors.linkText, fontSize: 12, fontWeight: 'bold', marginTop: 10, marginBottom: 6 },
  metaText: { color: colors.textBody, fontSize: 13, lineHeight: 18 },
  pillGroup: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  statusPill: {
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  statusPillActive: { backgroundColor: colors.primary, borderColor: colors.linkText },
  statusPillText: { color: colors.textMuted, fontSize: 12, fontWeight: '600' },
  statusPillTextActive: { color: colors.white },
  deleteBtn: { marginTop: 18, backgroundColor: colors.dangerBg, paddingVertical: 10, borderRadius: 8, alignItems: 'center' },
  deleteBtnText: { color: colors.dangerText, fontWeight: 'bold', fontSize: 13 },
});
