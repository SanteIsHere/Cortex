// frontend/src/components/GameCard.tsx
import React, { useState } from 'react';
import { StyleSheet, Text, View, Image, TouchableOpacity, ActivityIndicator } from 'react-native';
import { CatalogDisplayGame } from '../mocks/mockGames';

interface GameCardProps {
  game: CatalogDisplayGame;
  initialIsSaved?: boolean;
  onPressDetails?: (game: CatalogDisplayGame) => void;
  /** Callback to add or remove game from the library */
  onToggleLibrary?: (gameId: number, nextSavedState: boolean) => Promise<void> | void;
}

export default function GameCard({
  game,
  initialIsSaved = false,
  onPressDetails,
  onToggleLibrary,
}: GameCardProps) {
  const [isSaved, setIsSaved] = useState<boolean>(initialIsSaved);
  const [isPending, setIsPending] = useState<boolean>(false);

  const handleLibraryToggle = async () => {
    if (isPending) return;

    // Optimistic toggle
    const nextSavedState = !isSaved;
    setIsSaved(nextSavedState);
    setIsPending(true);

    try {
      if (onToggleLibrary) {
        await onToggleLibrary(game.game_id, nextSavedState);
      }
    } catch (err) {
      console.error('Failed to update library state:', err);
      // Rollback on network failure
      setIsSaved(!nextSavedState);
    } finally {
      setIsPending(false);
    }
  };

  return (
    <View style={styles.cardContainer}>
      {game.cover_image_url ? (
        <Image
          source={{ uri: game.cover_image_url }}
          style={styles.coverImage}
          resizeMode="cover"
        />
      ) : (
        <View style={[styles.coverImage, styles.imagePlaceholder]}>
          <Text style={styles.placeholderText}>🎮 No Image</Text>
        </View>
      )}

      <View style={styles.contentContainer}>
        <View style={styles.headerRow}>
          <Text style={styles.title} numberOfLines={1}>
            {game.title}
          </Text>
          {game.rating && (
            <View style={styles.ratingBadge}>
              <Text style={styles.ratingText}>★ {game.rating.toFixed(1)}</Text>
            </View>
          )}
        </View>

        <Text style={styles.genreText} numberOfLines={1}>
          {game.genre}
        </Text>

        <View style={styles.badgeRow}>
          <View style={styles.sessionBadge}>
            <Text style={styles.badgeLabel}>
              ⏱ {game.avg_session_minutes ?? '30-45'}m session
            </Text>
          </View>
          <View style={styles.platformBadge}>
            <Text style={styles.badgeLabel} numberOfLines={1}>
              💻 {game.platforms ? game.platforms.split(',')[0] : 'Multiplatform'}
            </Text>
          </View>
        </View>

        {game.match_reason && (
          <View style={styles.reasonBox}>
            <Text style={styles.reasonText} numberOfLines={2}>
              💡 <Text style={styles.reasonHighlight}>Why it fits:</Text> {game.match_reason}
            </Text>
          </View>
        )}

        <View style={styles.actionRow}>
          <TouchableOpacity
            style={styles.detailsButton}
            onPress={() => onPressDetails && onPressDetails(game)}
          >
            <Text style={styles.detailsButtonText}>Details</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.saveButton, isSaved && styles.savedActiveButton]}
            onPress={handleLibraryToggle}
            disabled={isPending}
          >
            {isPending ? (
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text style={[styles.saveButtonText, isSaved && styles.savedActiveButtonText]}>
                {isSaved ? '✓ In Library' : '+ Library'}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  cardContainer: {
    backgroundColor: '#1E293B',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#334155',
    marginBottom: 16,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 3.84,
    elevation: 4,
  },
  coverImage: {
    width: '100%',
    height: 140,
    backgroundColor: '#0F172A',
  },
  imagePlaceholder: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  placeholderText: {
    color: '#64748B',
    fontSize: 14,
    fontWeight: '600',
  },
  contentContainer: {
    padding: 14,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: '#F8FAFC',
    flex: 1,
    marginRight: 8,
  },
  ratingBadge: {
    backgroundColor: '#312E81',
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: 6,
  },
  ratingText: {
    color: '#FBBF24',
    fontSize: 12,
    fontWeight: 'bold',
  },
  genreText: {
    fontSize: 13,
    color: '#94A3B8',
    marginBottom: 10,
  },
  badgeRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 10,
  },
  sessionBadge: {
    backgroundColor: '#0F172A',
    borderColor: '#475569',
    borderWidth: 1,
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 6,
  },
  platformBadge: {
    backgroundColor: '#0F172A',
    borderColor: '#475569',
    borderWidth: 1,
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 6,
    maxWidth: 140,
  },
  badgeLabel: {
    color: '#38BDF8',
    fontSize: 11,
    fontWeight: '600',
  },
  reasonBox: {
    backgroundColor: '#090D16',
    padding: 10,
    borderRadius: 8,
    borderLeftWidth: 3,
    borderLeftColor: '#818CF8',
    marginBottom: 12,
  },
  reasonText: {
    color: '#CBD5E1',
    fontSize: 12,
    lineHeight: 16,
  },
  reasonHighlight: {
    fontWeight: '700',
    color: '#818CF8',
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
  },
  detailsButton: {
    flex: 1,
    backgroundColor: '#334155',
    paddingVertical: 8,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 40,
  },
  detailsButtonText: {
    color: '#F8FAFC',
    fontWeight: '600',
    fontSize: 13,
  },
  saveButton: {
    flex: 1,
    backgroundColor: '#4F46E5',
    paddingVertical: 8,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 40,
  },
  savedActiveButton: {
    backgroundColor: '#064E3B',
    borderWidth: 1,
    borderColor: '#10B981',
  },
  saveButtonText: {
    color: '#FFFFFF',
    fontWeight: 'bold',
    fontSize: 13,
  },
  savedActiveButtonText: {
    color: '#6EE7B7',
  },
});
