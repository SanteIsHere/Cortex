// frontend/src/screens/LibraryScreen.tsx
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
  Platform,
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
  status: LibraryStatus;
  rating?: number | null;
}

interface LibraryScreenProps {
  authToken: string | null;
  onNavigateBack: () => void;
}

const STATUS_FILTERS: { label: string; value: string }[] = [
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
    setGames((prev) =>
      prev.map((g) => (g.game_id === gameId ? { ...g, status: nextStatus } : g))
    );
    if (selectedGame && selectedGame.game_id === gameId) {
      setSelectedGame({ ...selectedGame, status: nextStatus });
    }

    try {
      const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
      await fetch(`${baseUrl}/library`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          status: nextStatus,
          game: {
            id: selectedGame?.external_api_id || gameId,
            name: selectedGame?.title,
          },
        }),
      });
    } catch (err) {
      console.warn('Failed to update status:', err);
    }
  };

  const handleRemoveGame = async (gameId: number) => {
    setGames((prev) => prev.filter((g) => g.game_id !== gameId));
    setSelectedGame(null);

    try {
      const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
      await fetch(`${baseUrl}/library/${gameId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` },
      });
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
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity onPress={onNavigateBack} style={styles.backBtn}>
            <Text style={styles.backBtnText}>‹ Back</Text>
          </TouchableOpacity>
          <Text style={styles.headerTitle}>My Game Library</Text>
          <View style={{ width: 40 }} />
        </View>

        {/* Status Filter Tabs */}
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

        {/* Library Grid */}
        {isLoading ? (
          <ActivityIndicator size="large" color="#4F46E5" style={{ marginTop: 40 }} />
        ) : (
          <FlatList
            data={filteredGames}
            numColumns={Platform.OS === 'web' ? 4 : 2}
            keyExtractor={(item) => item.library_id.toString()}
            contentContainerStyle={styles.gridContent}
            style={{ flex: 1 }}
            renderItem={({ item }) => (
              <TouchableOpacity
                style={styles.gameCard}
                activeOpacity={0.8}
                onPress={() => setSelectedGame(item)}
              >
                {item.cover_image_url ? (
                  <Image source={{ uri: item.cover_image_url }} style={styles.cardCover} resizeMode="cover" />
                ) : (
                  <View style={[styles.cardCover, styles.placeholder]}>
                    <Text style={{ fontSize: 24 }}>🎮</Text>
                  </View>
                )}
                <Text style={styles.cardTitle} numberOfLines={1}>{item.title}</Text>
                <Text style={styles.cardStatus}>{item.status.toUpperCase()}</Text>
              </TouchableOpacity>
            )}
            ListEmptyComponent={
              <Text style={styles.emptyText}>
                No games found in {activeFilter === 'all' ? 'your library' : activeFilter}.
              </Text>
            }
          />
        )}

        {/* Selected Game Management Modal */}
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

                <ScrollView style={{ maxHeight: 380 }} showsVerticalScrollIndicator={false}>
                  {selectedGame.cover_image_url && (
                    <Image source={{ uri: selectedGame.cover_image_url }} style={styles.modalCover} resizeMode="cover" />
                  )}

                  <Text style={styles.sectionLabel}>Genres</Text>
                  <Text style={styles.metaText}>{selectedGame.genres || 'Action'}</Text>

                  <Text style={styles.sectionLabel}>Platforms</Text>
                  <Text style={styles.metaText}>{selectedGame.platforms || 'Multiplatform'}</Text>

                  {selectedGame.description && (
                    <>
                      <Text style={styles.sectionLabel}>Overview</Text>
                      <Text style={styles.metaText}>{selectedGame.description}</Text>
                    </>
                  )}

                  <Text style={styles.sectionLabel}>Change Status</Text>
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
  gridContent: { padding: 12, gap: 10 },
  gameCard: { flex: 1, margin: 4, backgroundColor: '#1E293B', borderRadius: 8, padding: 8, borderWidth: 1, borderColor: '#334155' },
  cardCover: { width: '100%', height: 130, borderRadius: 6, backgroundColor: '#0F172A' },
  placeholder: { justifyContent: 'center', alignItems: 'center' },
  cardTitle: { color: '#F8FAFC', fontSize: 12, fontWeight: 'bold', marginTop: 6 },
  cardStatus: { color: '#10B981', fontSize: 10, fontWeight: 'bold', marginTop: 2 },
  emptyText: { color: '#64748B', textAlign: 'center', marginTop: 40 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(5, 8, 15, 0.75)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  modalCard: { width: '100%', maxWidth: 420, backgroundColor: '#0F172A', borderRadius: 14, padding: 18, borderWidth: 1, borderColor: '#334155' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  modalTitle: { color: '#FFF', fontSize: 18, fontWeight: 'bold', flex: 1 },
  modalCloseText: { color: '#94A3B8', fontSize: 18, fontWeight: 'bold' },
  modalCover: { width: '100%', height: 160, borderRadius: 8, marginBottom: 10 },
  sectionLabel: { color: '#818CF8', fontSize: 12, fontWeight: 'bold', marginTop: 10, marginBottom: 4 },
  metaText: { color: '#CBD5E1', fontSize: 13, lineHeight: 18 },
  pillGroup: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  statusPill: { backgroundColor: '#1E293B', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, borderWidth: 1, borderColor: '#334155' },
  statusPillActive: { backgroundColor: '#4F46E5', borderColor: '#818CF8' },
  statusPillText: { color: '#94A3B8', fontSize: 12, fontWeight: '600' },
  statusPillTextActive: { color: '#FFF' },
  deleteBtn: { marginTop: 18, backgroundColor: '#334155', paddingVertical: 10, borderRadius: 8, alignItems: 'center' },
  deleteBtnText: { color: '#EF4444', fontWeight: 'bold', fontSize: 13 },
});
