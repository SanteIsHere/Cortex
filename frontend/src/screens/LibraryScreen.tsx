import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  Image,
  ActivityIndicator,
  SafeAreaView,
  StyleSheet,
  Modal,
  ScrollView,
} from 'react-native';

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
          <ActivityIndicator size="large" color="#4F46E5" style={{ marginTop: 40 }} />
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

                  {/* Synopsis snippet */}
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
                  <TouchableOpacity style={styles.manageBtn} onPress={() => setSelectedGame(item)}>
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
  safeArea: { flex: 1, backgroundColor: '#090D16', alignItems: 'center' },
  container: { flex: 1, width: '100%', maxWidth: 760, backgroundColor: '#090D16' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16 },
  backBtn: { padding: 4 },
  backBtnText: { color: '#818CF8', fontSize: 16, fontWeight: '600' },
  headerTitle: { fontSize: 18, fontWeight: 'bold', color: '#F8FAFC' },
  tabBar: { paddingHorizontal: 12, paddingBottom: 10 },
  tabScroll: { gap: 8 },
  tabChip: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 16, backgroundColor: '#1E293B', borderWidth: 1, borderColor: '#334155' },
  tabChipActive: { backgroundColor: '#4F46E5', borderColor: '#6366F1' },
  tabChipText: { color: '#94A3B8', fontSize: 12, fontWeight: '600' },
  tabChipTextActive: { color: '#FFF' },
  listContent: { padding: 16, gap: 12 },
  libraryCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#1E293B',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: '#334155',
  },
  cardCover: { width: 85, height: 110, borderRadius: 6, backgroundColor: '#0F172A' },
  placeholder: { justifyContent: 'center', alignItems: 'center' },
  cardDetails: { flex: 1, marginHorizontal: 12, justifyContent: 'center' },
  titleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { color: '#F8FAFC', fontSize: 15, fontWeight: 'bold', flex: 1 },
  cardStatus: { color: '#10B981', fontSize: 10, fontWeight: 'bold', marginLeft: 8 },
  cardMeta: { color: '#94A3B8', fontSize: 11, marginTop: 2 },
  cardSynopsis: { color: '#CBD5E1', fontSize: 11, lineHeight: 15, marginTop: 4 },
  cardPlaytime: { color: '#38BDF8', fontSize: 10, fontWeight: '600', marginTop: 4 },
  cardActionsRow: { flexDirection: 'column', gap: 6, justifyContent: 'center' },
  manageBtn: { backgroundColor: '#334155', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, alignItems: 'center' },
  manageBtnText: { color: '#F8FAFC', fontSize: 11, fontWeight: '600' },
  trashBtn: { backgroundColor: '#7F1D1D', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, alignItems: 'center' },
  trashBtnText: { color: '#FCA5A5', fontSize: 11 },
  emptyText: { color: '#64748B', textAlign: 'center', marginTop: 40 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(5, 8, 15, 0.75)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  modalCard: { width: '100%', maxWidth: 420, backgroundColor: '#0F172A', borderRadius: 14, padding: 18, borderWidth: 1, borderColor: '#334155' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  modalTitle: { color: '#FFF', fontSize: 18, fontWeight: 'bold', flex: 1 },
  modalCloseText: { color: '#94A3B8', fontSize: 18, fontWeight: 'bold' },
  modalCover: { width: '100%', height: 160, borderRadius: 8, marginBottom: 12 },
  sectionLabel: { color: '#818CF8', fontSize: 12, fontWeight: 'bold', marginTop: 8, marginBottom: 4 },
  metaText: { color: '#CBD5E1', fontSize: 13, lineHeight: 18 },
  pillGroup: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  statusPill: { backgroundColor: '#1E293B', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, borderWidth: 1, borderColor: '#334155' },
  statusPillActive: { backgroundColor: '#4F46E5', borderColor: '#818CF8' },
  statusPillText: { color: '#94A3B8', fontSize: 12, fontWeight: '600' },
  statusPillTextActive: { color: '#FFF' },
  deleteBtn: { marginTop: 18, backgroundColor: '#7F1D1D', paddingVertical: 10, borderRadius: 8, alignItems: 'center' },
  deleteBtnText: { color: '#FCA5A5', fontWeight: 'bold', fontSize: 13 },
});
