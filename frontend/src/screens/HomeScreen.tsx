// frontend/src/screens/HomeScreen.tsx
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
} from 'react-native';

interface HomeScreenProps {
  authToken: string | null;
  userName?: string;
  onNavigateToChat: () => void;
  onNavigateToCatalog: () => void;
  onNavigateToLibrary: () => void;
  onNavigateToLogin: () => void;
  onLogout: () => void;
}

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

  useEffect(() => {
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

    loadHomeData();
  }, [authToken]);

  const renderCarouselItem = ({ item }: { item: any }) => (
    <View style={styles.carouselCard}>
      {item.cover_image_url ? (
        <Image source={{ uri: item.cover_image_url }} style={styles.carouselImage} resizeMode="cover" />
      ) : (
        <View style={[styles.carouselImage, styles.placeholder]}>
          <Text style={{ fontSize: 24 }}>🎮</Text>
        </View>
      )}
      <Text style={styles.carouselTitle} numberOfLines={1}>{item.title}</Text>
      {item.status ? (
        <Text style={styles.statusBadge}>{item.status.toUpperCase()}</Text>
      ) : item.recommendation_reason ? (
        <Text style={styles.recReason} numberOfLines={1}>{item.recommendation_reason}</Text>
      ) : null}
    </View>
  );

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.container}>
        <ScrollView showsVerticalScrollIndicator={false}>
          {/* Header Bar */}
          <View style={styles.header}>
            <View>
              <Text style={styles.subGreeting}>
                {authToken ? 'Welcome back,' : 'Browsing as Guest'}
              </Text>
              <Text style={styles.greeting}>
                {authToken ? (userName && userName.trim() ? userName : 'Gamer') : 'GameFinder'}
              </Text>
            </View>

            {/* Auth Actions in Header */}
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

          {/* Quick Nav Actions */}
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
              {/* 1. Recent AI Recommendations Carousel */}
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
                      keyExtractor={(item) => (item.recommendation_id || item.game_id).toString()}
                      renderItem={renderCarouselItem}
                      contentContainerStyle={styles.carouselList}
                    />
                  ) : (
                    <TouchableOpacity style={styles.emptyPromptCard} onPress={onNavigateToChat}>
                      <Text style={styles.emptyPromptTitle}>No recommendations yet!</Text>
                      <Text style={styles.emptyPromptSub}>Tap here to chat with the AI and get personalized suggestions.</Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}

              {/* 2. User Saved Library Carousel */}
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
                      keyExtractor={(item) => (item.library_id || item.game_id).toString()}
                      renderItem={renderCarouselItem}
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

              {/* 3. Master Game Catalog Carousel */}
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
                  keyExtractor={(item) => item.external_api_id.toString()}
                  renderItem={renderCarouselItem}
                  contentContainerStyle={styles.carouselList}
                />
              </View>
            </>
          )}
        </ScrollView>
      </View>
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
  carouselCard: { width: 130 },
  carouselImage: { width: 130, height: 170, borderRadius: 8, backgroundColor: '#1E293B' },
  placeholder: { justifyContent: 'center', alignItems: 'center' },
  carouselTitle: { color: '#E2E8F0', fontSize: 12, fontWeight: '600', marginTop: 6 },
  statusBadge: { color: '#10B981', fontSize: 10, fontWeight: 'bold', marginTop: 2 },
  recReason: { color: '#94A3B8', fontSize: 10, marginTop: 2 },
  emptyPromptCard: { marginHorizontal: 20, backgroundColor: '#1E293B', borderWidth: 1, borderColor: '#334155', borderRadius: 12, padding: 16, alignItems: 'center' },
  emptyPromptTitle: { color: '#F8FAFC', fontWeight: 'bold', fontSize: 14, marginBottom: 4 },
  emptyPromptSub: { color: '#94A3B8', fontSize: 12, textAlign: 'center' },
});
