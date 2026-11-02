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
  review_text?: string | null;
  is_review_public?: boolean | number;
}

interface LibraryScreenProps {
  authToken: string | null;
  onNavigateBack: () => void;
}

const STATUS_FILTERS = [
  { label: 'All', value: 'all' },
  { label: 'Backlog', value: 'backlog' },
  { label: 'Playing', value: 'playing' },
  { label: 'Completed', value: 'completed' },
  { label: 'Dropped', value: 'dropped' },
];

const STATUS_OPTIONS: { label: string; value: LibraryStatus }[] = [
  { label: 'Backlog', value: 'backlog' },
  { label: 'Playing', value: 'playing' },
  { label: 'Completed', value: 'completed' },
  { label: 'Dropped', value: 'dropped' },
];

export default function LibraryScreen({ authToken, onNavigateBack }: LibraryScreenProps) {
  const [games, setGames] = useState<LibraryGame[]>([]);
  const [activeFilter, setActiveFilter] = useState<string>('all');
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [selectedGame, setSelectedGame] = useState<LibraryGame | null>(null);
  const [reviewRating, setReviewRating] = useState<number>(0);
  const [reviewText, setReviewText] = useState<string>('');
  const [isReviewPublic, setIsReviewPublic] = useState<boolean>(true);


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
      const res = await fetch(`${baseUrl}/library`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          status: nextStatus,
          game: {
            id: games.find(game => game.game_id === gameId)?.external_api_id,
            name: games.find(game => game.game_id === gameId)?.title,
          },
        }),
      });
      if (!res.ok) throw new Error(`Library update failed (${res.status})`);
      await fetchLibrary();
      if (selectedGame?.game_id === gameId) setSelectedGame({ ...selectedGame, status: nextStatus });
    } catch (err) {
      console.warn('Failed to update status:', err);
    }
  };

  const handleRemoveGame = async (gameId: number) => {
    try {
      const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
      const res = await fetch(`${baseUrl}/library/${gameId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (!res.ok) throw new Error(`Library removal failed (${res.status})`);
      setGames(prev => prev.filter(game => game.game_id !== gameId));
      setSelectedGame(null);
    } catch (err) {
      console.warn('Failed to remove from library:', err);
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
      <View style={styles.container}>
        {/* Header Bar */}
        <View style={styles.header}>
          <TouchableOpacity onPress={onNavigateBack} style={styles.backBtn}>
            <Text style={styles.backBtnText}>‹ Back</Text>
          </TouchableOpacity>
          <Text style={styles.headerTitle}>My Game Library</Text>
          <View style={{ width: 40 }} />
        </View>

        {/* Status Filters */}
        <View style={styles.tabBar}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabScroll}>
            {STATUS_FILTERS.map((tab) => {
              const isSelected = activeFilter === tab.value;
              return (
                <TouchableOpacity
                  key={tab.value}
                  style={[styles.tabChip, isSelected && styles.tabChipActive]}
                  onPress={() => setActiveFilter(tab.value)}
                >
                  <Text style={[styles.tabChipText, isSelected && styles.tabChipTextActive]}>
                    {tab.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>

        {/* Content List */}
        {isLoading ? (
          <ActivityIndicator size="large" color={colors.primary} style={{ marginTop: 40 }} />
        ) : (
          <FlatList
            data={filteredGames}
            keyExtractor={(item) => item.library_id.toString()}
            contentContainerStyle={styles.listContent}
            style={{ flex: 1 }}
            renderItem={({ item }) => (
              <View style={styles.libraryCard}>
                {item.cover_image_url ? (
                  <Image source={{ uri: item.cover_image_url }} style={styles.cardCover} resizeMode="cover" />
                ) : (
                  <View style={[styles.cardCover, styles.placeholder]}>
                    <Text style={{ fontSize: 24 }}>🎮</Text>
                  </View>
                )}

                <View style={styles.cardDetails}>
                  <View style={styles.titleRow}>
                    <Text style={styles.cardTitle} numberOfLines={1}>{item.title}</Text>
                    <Text style={styles.cardStatus}>{item.status.toUpperCase()}</Text>
                  </View>

                  <Text style={styles.cardMeta} numberOfLines={1}>
                    {item.genres || 'Action'} • {item.platforms || 'Multiplatform'}
                  </Text>

                  {item.description ? (
                    <Text style={styles.cardSynopsis} numberOfLines={2}>
                      {item.description}
                    </Text>
                  ) : null}

                  {item.playtime ? (
                    <Text style={styles.cardPlaytime}>⏱ ~{item.playtime} hrs</Text>
                  ) : null}
                </View>

                {/* Card Actions */}
                <View style={styles.cardActionsRow}>
                  <TouchableOpacity style={styles.manageBtn} onPress={() => handleEditGame(item)}>
                    <Text style={styles.manageBtnText}>Edit</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.trashBtn} onPress={() => handleRemoveGame(item.game_id)}>
                    <Text style={styles.trashBtnText}>🗑</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
            ListEmptyComponent={
              <Text style={styles.emptyText}>
                No games found in {activeFilter === 'all' ? 'your library' : activeFilter}.
              </Text>
            }
          />
        )}

        {/* Detail & Status Modal */}
        {selectedGame && (
          <Modal visible transparent animationType="fade" onRequestClose={() => setSelectedGame(null)}>
            <View style={styles.modalBackdrop}>
              <View style={styles.modalCard}>
                <View style={styles.modalHeader}>
                  <Text style={styles.modalTitle} numberOfLines={1}>{selectedGame.title}</Text>
                  <TouchableOpacity onPress={() => setSelectedGame(null)}>
                    <Text style={styles.modalCloseText}>✕</Text>
                  </TouchableOpacity>
                </View>

                <ScrollView style={{ maxHeight: 420 }} showsVerticalScrollIndicator={false}>
                  {selectedGame.cover_image_url && (
                    <Image source={{ uri: selectedGame.cover_image_url }} style={styles.modalCover} resizeMode="cover" />
                  )}

                  <Text style={styles.sectionLabel}>Genres</Text>
                  <Text style={styles.metaText}>{selectedGame.genres || 'Action'}</Text>

                  <Text style={styles.sectionLabel}>Platforms</Text>
                  <Text style={styles.metaText}>{selectedGame.platforms || 'Multiplatform'}</Text>

                  {selectedGame.description && (
                    <>
                      <Text style={styles.sectionLabel}>Overview / Synopsis</Text>
                      <Text style={styles.metaText}>{selectedGame.description}</Text>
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




                  <Text style={styles.sectionLabel}>Library Tag</Text>
                  <View style={styles.pillGroup}>
                    {STATUS_OPTIONS.map((opt) => {
                      const isSelected = selectedGame.status === opt.value;
                      return (
                        <TouchableOpacity
                          key={opt.value}
                          style={[styles.statusPill, isSelected && styles.statusPillActive]}
                          onPress={() => handleUpdateStatus(selectedGame.game_id, opt.value)}
                        >
                          <Text style={[styles.statusPillText, isSelected && styles.statusPillTextActive]}>
                            {isSelected ? `✓ ${opt.label}` : opt.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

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
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.background, alignItems: 'center' },
  container: { flex: 1, width: '100%', maxWidth: 760, backgroundColor: colors.background },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16 },
  backBtn: { padding: 4 },
  backBtnText: { color: colors.linkText, fontSize: 16, fontWeight: '600' },
  headerTitle: { fontSize: 18, fontWeight: 'bold', color: colors.textPrimary },
  tabBar: { paddingHorizontal: 12, paddingBottom: 10 },
  tabScroll: { gap: 8 },
  tabChip: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 16, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  tabChipActive: { backgroundColor: colors.primary, borderColor: colors.primaryLight },
  tabChipText: { color: colors.textMuted, fontSize: 12, fontWeight: '600' },
  tabChipTextActive: { color: colors.white },
  listContent: { padding: 16, gap: 12 },
  libraryCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: colors.surface,
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardCover: { width: 85, height: 110, borderRadius: 6, backgroundColor: colors.surfaceModal },
  placeholder: { justifyContent: 'center', alignItems: 'center' },
  cardDetails: { flex: 1, marginHorizontal: 12, justifyContent: 'center' },
  titleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { color: colors.textPrimary, fontSize: 15, fontWeight: 'bold', flex: 1 },
  cardStatus: { color: colors.success, fontSize: 10, fontWeight: 'bold', marginLeft: 8 },
  cardMeta: { color: colors.textMuted, fontSize: 11, marginTop: 2 },
  cardSynopsis: { color: colors.textBody, fontSize: 11, lineHeight: 15, marginTop: 4 },
  cardPlaytime: { color: colors.accentSky, fontSize: 10, fontWeight: '600', marginTop: 4 },
  cardActionsRow: { flexDirection: 'column', gap: 6, justifyContent: 'center' },
  manageBtn: { backgroundColor: colors.border, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, alignItems: 'center' },
  manageBtnText: { color: colors.textPrimary, fontSize: 11, fontWeight: '600' },
  trashBtn: { backgroundColor: colors.dangerBg, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, alignItems: 'center' },
  trashBtnText: { color: colors.dangerText, fontSize: 11 },
  emptyText: { color: colors.textSubtle, textAlign: 'center', marginTop: 40 },
  modalBackdrop: { flex: 1, backgroundColor: colors.overlayModal, justifyContent: 'center', alignItems: 'center', padding: 20 },
  modalCard: { width: '100%', maxWidth: 420, backgroundColor: colors.surfaceModal, borderRadius: 14, padding: 18, borderWidth: 1, borderColor: colors.border },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  modalTitle: { color: colors.white, fontSize: 18, fontWeight: 'bold', flex: 1 },
  modalCloseText: { color: colors.textMuted, fontSize: 18, fontWeight: 'bold' },
  modalCover: { width: '100%', height: 160, borderRadius: 8, marginBottom: 12 },
  sectionLabel: { color: colors.linkText, fontSize: 12, fontWeight: 'bold', marginTop: 8, marginBottom: 4 },
  metaText: { color: colors.textBody, fontSize: 13, lineHeight: 18 },
  pillGroup: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  statusPill: { backgroundColor: colors.surface, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, borderWidth: 1, borderColor: colors.border },
  statusPillActive: { backgroundColor: colors.primary, borderColor: colors.linkText },
  statusPillText: { color: colors.textMuted, fontSize: 12, fontWeight: '600' },
  statusPillTextActive: { color: colors.white },
  deleteBtn: { marginTop: 18, backgroundColor: colors.dangerBg, paddingVertical: 10, borderRadius: 8, alignItems: 'center' },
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
