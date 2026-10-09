import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  Image,
  ScrollView,
  SafeAreaView,
  StyleSheet,
  ActivityIndicator,
  Modal,
} from 'react-native';

export type LibraryStatus = 'backlog' | 'playing' | 'completed' | 'dropped';

interface HomeScreenProps {
  authToken: string | null;
  userName?: string;
  onNavigateToChat: () => void;
  onNavigateToCatalog: () => void;
  onNavigateToLibrary: () => void;
  onNavigateToLogin: () => void;
  onLogout: () => void;
}

const STATUS_OPTIONS: { label: string; value: LibraryStatus }[] = [
  { label: 'Backlog', value: 'backlog' },
  { label: 'Playing', value: 'playing' },
  { label: 'Completed', value: 'completed' },
  { label: 'Dropped', value: 'dropped' },
];

export default function HomeScreen({
  authToken,
  userName = 'Gamer',
  onNavigateToChat,
  onNavigateToCatalog,
  onNavigateToLibrary,
  onNavigateToLogin,
  onLogout,
}: HomeScreenProps) {
  const [libraryGames, setLibraryGames] = useState<any[]>([]);
  const [recommendations, setRecommendations] = useState<any[]>([]);
  const [catalogGames, setCatalogGames] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [selectedGame, setSelectedGame] = useState<any | null>(null);

  const loadHomeData = async () => {
    setIsLoading(true);
    const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
    try {
      const [libRes, recRes, catRes] = await Promise.all([
        authToken
          ? fetch(`${baseUrl}/library`, { headers: { Authorization: `Bearer ${authToken}` } }).catch(() => null)
          : Promise.resolve(null),
        authToken
          ? fetch(`${baseUrl}/recommendations/recent`, { headers: { Authorization: `Bearer ${authToken}` } }).catch(() => null)
          : Promise.resolve(null),
        fetch(`${baseUrl}/games/search?query=action&page=1&page_size=10&exclude_adult=true&official_only=true`).catch(() => null),
      ]);

      if (libRes && libRes.ok) {
        const libData = await libRes.json();
        setLibraryGames(libData.library || []);
      }

      if (recRes && recRes.ok) {
        const recData = await recRes.json();
        setRecommendations(recData.recommendations || []);
      }

      if (catRes && catRes.ok) {
        const catData = await catRes.json();
        setCatalogGames(catData.games || []);
      }
    } catch (err) {
      console.error('Error fetching home screen data:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadHomeData();
  }, [authToken]);

  const getCleanCover = (item: any) => {
    const rawImage = item?.cover_image_url || item?.coverUrl || item?.background_image;
    if (rawImage && typeof rawImage === 'string' && rawImage.startsWith('http')) {
      return rawImage;
    }
    if (item?.title?.toLowerCase().includes('balatro')) {
      return 'https://media.rawg.io/media/games/043/043231454ec200923055d72ef4e9e03c.jpg';
    }
    return null;
  };

  const handleUpdateStatus = async (item: any, status: LibraryStatus) => {
    if (!authToken) {
      onNavigateToLogin();
      return;
    }

    const gameId = item.game_id || item.id || item.external_api_id;
    const coverUri = getCleanCover(item);

    // Update in local state
    setLibraryGames((prev) => {
      const existing = prev.find((g) => (g.game_id || g.external_api_id) === gameId);
      if (existing) {
        return prev.map((g) => ((g.game_id || g.external_api_id) === gameId ? { ...g, status } : g));
      }
      return [...prev, { ...item, status, cover_image_url: coverUri }];
    });

    if (selectedGame) {
      setSelectedGame({ ...selectedGame, status });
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
          status,
          game: {
            id: item.external_api_id || item.game_id || item.id,
            name: item.title || item.name,
            description_raw: item.description,
            background_image: coverUri,
            cover_image_url: coverUri,
            released: item.release_date,
            playtime: item.playtime,
          },
        }),
      });
    } catch (err) {
      console.warn('Update status failed:', err);
    }
  };

  const handleRemoveFromLibrary = async (item: any) => {
    const gameId = item.game_id;
    setLibraryGames((prev) => prev.filter((g) => g.game_id !== gameId));
    setSelectedGame(null);

    try {
      const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
      await fetch(`${baseUrl}/library/${gameId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` },
      });
    } catch (err) {
      console.warn('Delete failed:', err);
    }
  };

  const renderCarouselCard = (item: any, isLibrary: boolean = false) => {
    const coverUri = getCleanCover(item);
    const genreText = item.genres || item.genre || 'Action';

    return (
      <TouchableOpacity
        style={styles.carouselCard}
        activeOpacity={0.8}
        onPress={() => setSelectedGame(item)}
      >
        {coverUri ? (
          <Image source={{ uri: coverUri }} style={styles.carouselImage} resizeMode="cover" />
        ) : (
          <View style={[styles.carouselImage, styles.placeholder]}>
            <Text style={{ fontSize: 28 }}>🎮</Text>
            <Text style={styles.placeholderLabel}>{item.title}</Text>
          </View>
        )}
        <Text style={styles.carouselTitle} numberOfLines={1}>{item.title}</Text>

        {isLibrary && item.status ? (
          <Text style={styles.statusBadge}>{item.status.toUpperCase()}</Text>
        ) : item.recommendation_reason ? (
          <Text style={styles.recReason} numberOfLines={1}>{item.recommendation_reason}</Text>
        ) : (
          <Text style={styles.cardGenreSub} numberOfLines={1}>{genreText}</Text>
        )}
      </TouchableOpacity>
    );
  };

  const isSelectedInLibrary = selectedGame && libraryGames.some(
    (g) => (g.game_id || g.external_api_id) === (selectedGame.game_id || selectedGame.external_api_id)
  );
  const selectedStatus = selectedGame?.status || libraryGames.find(
    (g) => (g.game_id || g.external_api_id) === (selectedGame?.game_id || selectedGame?.external_api_id)
  )?.status;

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.container}>
        <ScrollView showsVerticalScrollIndicator={false}>
          {/* Header */}
          <View style={styles.header}>
            <View>
              <Text style={styles.subGreeting}>
                {authToken ? 'Welcome back,' : 'Browsing as Guest'}
              </Text>
              <Text style={styles.greeting}>
                {authToken ? (userName && userName.trim() ? userName : 'Test User') : 'GameFinder'}
              </Text>
            </View>

            <View style={styles.headerActions}>
              {!authToken ? (
                <TouchableOpacity style={styles.loginBtn} onPress={onNavigateToLogin}>
                  <Text style={styles.loginBtnText}>Sign In</Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity style={styles.logoutBtn} onPress={onLogout}>
                  <Text style={styles.logoutBtnText}>Log Out</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity style={styles.chatShortcut} onPress={onNavigateToChat}>
                <Text style={styles.chatShortcutText}>💬 Ask AI</Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Quick Nav */}
          <View style={styles.navRow}>
            <TouchableOpacity style={[styles.navBtn, styles.chatBtn]} onPress={onNavigateToChat}>
              <Text style={styles.navBtnIcon}>🤖</Text>
              <Text style={styles.navBtnTitle}>Get Recs</Text>
              <Text style={styles.navBtnSub}>Time & mood matching</Text>
            </TouchableOpacity>

            <TouchableOpacity style={[styles.navBtn, styles.catalogBtn]} onPress={onNavigateToCatalog}>
              <Text style={styles.navBtnIcon}>🎮</Text>
              <Text style={styles.navBtnTitle}>Catalog</Text>
              <Text style={styles.navBtnSub}>Browse RAWG</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.navBtn, styles.libraryBtn]}
              onPress={authToken ? onNavigateToLibrary : onNavigateToLogin}
            >
              <Text style={styles.navBtnIcon}>📚</Text>
              <Text style={styles.navBtnTitle}>Library</Text>
              <Text style={styles.navBtnSub}>{authToken ? 'View Backlog' : 'Sign in to view'}</Text>
            </TouchableOpacity>
          </View>

          {isLoading ? (
            <ActivityIndicator size="large" color="#4F46E5" style={{ marginTop: 40 }} />
          ) : (
            <>
              {/* Recommendations Carousel */}
              {authToken && (
                <View style={styles.section}>
                  <View style={styles.sectionHeader}>
                    <Text style={styles.sectionTitle}>Recent Recommendations</Text>
                    <TouchableOpacity onPress={onNavigateToChat}>
                      <Text style={styles.seeAllText}>Ask AI 💬</Text>
                    </TouchableOpacity>
                  </View>
                  {recommendations.length > 0 ? (
                    <FlatList
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      data={recommendations}
                      keyExtractor={(item) => (item.recommendation_id || item.game_id || Math.random()).toString()}
                      renderItem={({ item }) => renderCarouselCard(item, false)}
                      contentContainerStyle={styles.carouselList}
                    />
                  ) : (
                    <TouchableOpacity style={styles.emptyPromptCard} onPress={onNavigateToChat}>
                      <Text style={styles.emptyPromptTitle}>No recommendations yet!</Text>
                      <Text style={styles.emptyPromptSub}>Tap here to chat with the AI for custom suggestions.</Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}

              {/* Your Library Carousel */}
              {authToken && (
                <View style={styles.section}>
                  <View style={styles.sectionHeader}>
                    <Text style={styles.sectionTitle}>Your Library</Text>
                    <TouchableOpacity onPress={onNavigateToLibrary}>
                      <Text style={styles.seeAllText}>See all</Text>
                    </TouchableOpacity>
                  </View>
                  {libraryGames.length > 0 ? (
                    <FlatList
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      data={libraryGames}
                      keyExtractor={(item) => (item.library_id || item.game_id || Math.random()).toString()}
                      renderItem={({ item }) => renderCarouselCard(item, true)}
                      contentContainerStyle={styles.carouselList}
                    />
                  ) : (
                    <TouchableOpacity style={styles.emptyPromptCard} onPress={onNavigateToCatalog}>
                      <Text style={styles.emptyPromptTitle}>Your library is empty</Text>
                      <Text style={styles.emptyPromptSub}>Browse the catalog to add games to your backlog.</Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}

              {/* Master Catalog Carousel */}
              <View style={styles.section}>
                <View style={styles.sectionHeader}>
                  <Text style={styles.sectionTitle}>Popular in Catalog</Text>
                  <TouchableOpacity onPress={onNavigateToCatalog}>
                    <Text style={styles.seeAllText}>Browse all</Text>
                  </TouchableOpacity>
                </View>
                <FlatList
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  data={catalogGames}
                  keyExtractor={(item) => (item.external_api_id || item.id || Math.random()).toString()}
                  renderItem={({ item }) => renderCarouselCard(item, false)}
                  contentContainerStyle={styles.carouselList}
                />
              </View>
            </>
          )}
        </ScrollView>
      </View>

      {/* Shared Full Details & Library Management Modal */}
      {selectedGame && (
        <Modal visible transparent animationType="fade" onRequestClose={() => setSelectedGame(null)}>
          <View style={styles.modalOverlay}>
            <View style={styles.modalContent}>
              <View style={styles.modalHeaderRow}>
                <Text style={styles.modalTitle} numberOfLines={1}>{selectedGame.title}</Text>
                <TouchableOpacity onPress={() => setSelectedGame(null)}>
                  <Text style={styles.closeBtnText}>✕</Text>
                </TouchableOpacity>
              </View>

              <ScrollView style={{ maxHeight: 420 }} showsVerticalScrollIndicator={false}>
                {getCleanCover(selectedGame) ? (
                  <Image source={{ uri: getCleanCover(selectedGame)! }} style={styles.modalCover} resizeMode="cover" />
                ) : null}

                {/* Genre & Platforms */}
                <Text style={styles.modalSectionLabel}>Genres</Text>
                <Text style={styles.modalBodyText}>{selectedGame.genres || selectedGame.genre || 'Action'}</Text>

                <Text style={styles.modalSectionLabel}>Platforms</Text>
                <Text style={styles.modalBodyText}>{selectedGame.platforms || 'Multiplatform'}</Text>

                {selectedGame.recommendation_reason && (
                  <View style={styles.reasonBox}>
                    <Text style={styles.reasonHeading}>Why recommended:</Text>
                    <Text style={styles.reasonBody}>{selectedGame.recommendation_reason}</Text>
                  </View>
                )}

                {/* Library Status Selection */}
                {authToken ? (
                  <>
                    <Text style={styles.modalSectionLabel}>Library Tag</Text>
                    <View style={styles.statusPillsRow}>
                      {STATUS_OPTIONS.map((opt) => {
                        const isSelected = selectedStatus === opt.value;
                        return (
                          <TouchableOpacity
                            key={opt.value}
                            style={[styles.statusPill, isSelected && styles.statusPillActive]}
                            onPress={() => handleUpdateStatus(selectedGame, opt.value)}
                          >
                            <Text style={[styles.statusPillText, isSelected && styles.statusPillTextActive]}>
                              {isSelected ? `✓ ${opt.label}` : opt.label}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>

                    {isSelectedInLibrary && (
                      <TouchableOpacity
                        style={styles.removeLibraryBtn}
                        onPress={() => handleRemoveFromLibrary(selectedGame)}
                      >
                        <Text style={styles.removeLibraryBtnText}>🗑 Remove from Library</Text>
                      </TouchableOpacity>
                    )}
                  </>
                ) : (
                  <TouchableOpacity
                    style={styles.guestPrompt}
                    onPress={() => {
                      setSelectedGame(null);
                      onNavigateToLogin();
                    }}
                  >
                    <Text style={styles.guestPromptText}>
                      🔒 <Text style={{ color: '#818CF8', fontWeight: 'bold' }}>Sign in</Text> to add this game to your library
                    </Text>
                  </TouchableOpacity>
                )}
              </ScrollView>
            </View>
          </View>
        </Modal>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#090D16', alignItems: 'center' },
  container: { flex: 1, width: '100%', maxWidth: 760, backgroundColor: '#090D16' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 20 },
  subGreeting: { color: '#94A3B8', fontSize: 13 },
  greeting: { color: '#F8FAFC', fontSize: 22, fontWeight: 'bold' },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  loginBtn: { backgroundColor: '#1E293B', borderWidth: 1, borderColor: '#4F46E5', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20 },
  loginBtnText: { color: '#F8FAFC', fontWeight: 'bold', fontSize: 13 },
  logoutBtn: { backgroundColor: '#334155', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 20 },
  logoutBtnText: { color: '#EF4444', fontWeight: '600', fontSize: 13 },
  chatShortcut: { backgroundColor: '#4F46E5', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20 },
  chatShortcutText: { color: '#FFF', fontWeight: 'bold', fontSize: 13 },
  navRow: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, marginBottom: 24 },
  navBtn: { flex: 1, backgroundColor: '#1E293B', padding: 12, borderRadius: 12, alignItems: 'center', borderWidth: 1, borderColor: '#334155' },
  chatBtn: { borderTopWidth: 2, borderTopColor: '#6366F1' },
  catalogBtn: { borderTopWidth: 2, borderTopColor: '#38BDF8' },
  libraryBtn: { borderTopWidth: 2, borderTopColor: '#10B981' },
  navBtnIcon: { fontSize: 20, marginBottom: 4 },
  navBtnTitle: { color: '#F8FAFC', fontWeight: 'bold', fontSize: 13 },
  navBtnSub: { color: '#64748B', fontSize: 10, textAlign: 'center', marginTop: 2 },
  section: { marginBottom: 28 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, marginBottom: 12 },
  sectionTitle: { color: '#F8FAFC', fontSize: 17, fontWeight: 'bold' },
  seeAllText: { color: '#818CF8', fontSize: 13, fontWeight: '600' },
  carouselList: { paddingHorizontal: 16, gap: 12 },
  carouselCard: { width: 140 },
  carouselImage: { width: 140, height: 180, borderRadius: 8, backgroundColor: '#1E293B' },
  placeholder: { justifyContent: 'center', alignItems: 'center', padding: 8 },
  placeholderLabel: { color: '#94A3B8', fontSize: 11, textAlign: 'center', marginTop: 6, fontWeight: 'bold' },
  carouselTitle: { color: '#E2E8F0', fontSize: 13, fontWeight: '600', marginTop: 6 },
  statusBadge: { color: '#10B981', fontSize: 11, fontWeight: 'bold', marginTop: 2 },
  recReason: { color: '#94A3B8', fontSize: 11, marginTop: 2 },
  cardGenreSub: { color: '#64748B', fontSize: 11, marginTop: 2 },
  emptyPromptCard: { marginHorizontal: 20, backgroundColor: '#1E293B', borderWidth: 1, borderColor: '#334155', borderRadius: 12, padding: 16, alignItems: 'center' },
  emptyPromptTitle: { color: '#F8FAFC', fontWeight: 'bold', fontSize: 14, marginBottom: 4 },
  emptyPromptSub: { color: '#94A3B8', fontSize: 12, textAlign: 'center' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(5, 8, 15, 0.75)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  modalContent: { width: '100%', maxWidth: 440, backgroundColor: '#0F172A', borderRadius: 14, padding: 20, borderWidth: 1, borderColor: '#334155' },
  modalHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  modalTitle: { color: '#FFF', fontSize: 18, fontWeight: 'bold', flex: 1 },
  closeBtnText: { color: '#94A3B8', fontSize: 18, fontWeight: 'bold' },
  modalCover: { width: '100%', height: 160, borderRadius: 8, marginBottom: 12 },
  modalSectionLabel: { color: '#818CF8', fontSize: 12, fontWeight: 'bold', marginTop: 10, marginBottom: 4 },
  modalBodyText: { color: '#CBD5E1', fontSize: 13, lineHeight: 18 },
  reasonBox: { backgroundColor: '#1E293B', padding: 10, borderRadius: 8, marginTop: 10, marginBottom: 4 },
  reasonHeading: { color: '#818CF8', fontSize: 11, fontWeight: 'bold' },
  reasonBody: { color: '#CBD5E1', fontSize: 12, marginTop: 2 },
  statusPillsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  statusPill: { backgroundColor: '#1E293B', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, borderWidth: 1, borderColor: '#334155' },
  statusPillActive: { backgroundColor: '#4F46E5', borderColor: '#818CF8' },
  statusPillText: { color: '#94A3B8', fontSize: 12, fontWeight: '600' },
  statusPillTextActive: { color: '#FFF' },
  removeLibraryBtn: { backgroundColor: '#7F1D1D', paddingVertical: 10, borderRadius: 8, alignItems: 'center', marginTop: 16 },
  removeLibraryBtnText: { color: '#FCA5A5', fontWeight: 'bold', fontSize: 13 },
  guestPrompt: { backgroundColor: '#1E293B', padding: 12, borderRadius: 8, marginTop: 14, alignItems: 'center', borderWidth: 1, borderColor: '#334155' },
  guestPromptText: { color: '#94A3B8', fontSize: 12 },
});
