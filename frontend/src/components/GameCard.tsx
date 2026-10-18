// frontend/src/components/GameCard.tsx
import React, { useState } from 'react';
import { StyleSheet, Text, View, Image, TouchableOpacity, ActivityIndicator } from 'react-native';
import { CatalogGameCardItem } from '../types/schema';

interface GameCardProps {
  game: CatalogGameCardItem;
  initialIsSaved?: boolean;
  onPressDetails?: (game: CatalogGameCardItem) => void;
  onToggleLibrary?: (gameId: number | string, nextSavedState: boolean) => Promise<void> | void;
  compact?: boolean;
}

export default function GameCard({
  game,
  initialIsSaved = false,
  onPressDetails,
  onToggleLibrary,
  compact = false,
}: GameCardProps) {
  const [isSaved, setIsSaved] = useState<boolean>(initialIsSaved || Boolean(game.in_library));
  const [isPending, setIsPending] = useState<boolean>(false);

  const handleLibraryToggle = async () => {
    if (isPending) return;

    const nextSavedState = !isSaved;
    setIsSaved(nextSavedState);
    setIsPending(true);

    try {
      if (onToggleLibrary) {
        await onToggleLibrary(game.game_id || game.external_api_id || game.id, nextSavedState);
      }
    } catch (err) {
      console.error('Failed to update library state:', err);
      setIsSaved(!nextSavedState); // Rollback on failure
    } finally {
      setIsPending(false);
    }
  };

  const primaryGenre = game.genres.length > 0 ? game.genres.slice(0, 2).join(' • ') : 'General';
  const primaryPlatform = game.platforms.length > 0 ? game.platforms[0] : 'Multiplatform';

  return (
    <View style={[styles.cardContainer, compact && styles.compactCardContainer]}>
      {game.cover_image_url ? (
        <Image
          source={{ uri: game.cover_image_url }}
          style={[styles.coverImage, compact && styles.compactCoverImage]}
          resizeMode="cover"
        />
      ) : (
        <View style={[styles.coverImage, compact && styles.compactCoverImage, styles.imagePlaceholder]}>
          <Text style={styles.placeholderText}>🎮 No Image</Text>
        </View>
      )}

      <View style={styles.contentContainer}>
        {/* Title and Rating */}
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

        {/* Genre Tags */}
        <Text style={styles.genreText} numberOfLines={1}>
          {primaryGenre}
        </Text>

        {/* Metadata Badges: Playtime & Platform */}
        <View style={styles.badgeRow}>
          {game.playtime ? (
            <View style={styles.sessionBadge}>
              <Text style={styles.badgeLabel}>⏱ ~{game.playtime}h</Text>
            </View>
          ) : null}
          <View style={styles.platformBadge}>
            <Text style={styles.badgeLabel} numberOfLines={1}>
              💻 {primaryPlatform}
            </Text>
          </View>
        </View>

        {/* Action Buttons */}
        <View style={styles.actionRow}>
          <TouchableOpacity
            style={styles.detailsButton}
            onPress={() => onPressDetails && onPressDetails(game)}
          >
            <Text style={styles.detailsButtonText}>Details</Text>
          </TouchableOpacity>

          {onToggleLibrary && (
            <TouchableOpacity
              style={[styles.saveButton, isSaved && styles.savedActiveButton]}
              onPress={handleLibraryToggle}
              disabled={isPending}
            >
              {isPending ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={[styles.saveButtonText, isSaved && styles.savedActiveButtonText]}>
                  {isSaved ? '✓ Added' : '+ Library'}
                </Text>
              )}
            </TouchableOpacity>
          )}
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
    width: '100%',
  },
  compactCardContainer: {
    width: 175,
    marginRight: 12,
    marginBottom: 0,
  },
  coverImage: {
    width: '100%',
    height: 140,
    backgroundColor: '#0F172A',
  },
  compactCoverImage: {
    height: 110,
  },
  imagePlaceholder: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  placeholderText: {
    color: '#64748B',
    fontSize: 12,
    fontWeight: '600',
  },
  contentContainer: {
    padding: 10,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  title: {
    fontSize: 14,
    fontWeight: '700',
    color: '#F8FAFC',
    flex: 1,
    marginRight: 6,
  },
  ratingBadge: {
    backgroundColor: '#312E81',
    paddingVertical: 1,
    paddingHorizontal: 5,
    borderRadius: 4,
  },
  ratingText: {
    color: '#FBBF24',
    fontSize: 11,
    fontWeight: 'bold',
  },
  genreText: {
    fontSize: 12,
    color: '#94A3B8',
    marginBottom: 8,
  },
  badgeRow: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 10,
  },
  sessionBadge: {
    backgroundColor: '#0F172A',
    borderColor: '#475569',
    borderWidth: 1,
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: 4,
  },
  platformBadge: {
    backgroundColor: '#0F172A',
    borderColor: '#475569',
    borderWidth: 1,
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: 4,
    flexShrink: 1,
  },
  badgeLabel: {
    color: '#38BDF8',
    fontSize: 10,
    fontWeight: '600',
  },
  actionRow: {
    flexDirection: 'row',
    gap: 6,
  },
  detailsButton: {
    flex: 1,
    backgroundColor: '#334155',
    paddingVertical: 6,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailsButtonText: {
    color: '#F8FAFC',
    fontWeight: '600',
    fontSize: 12,
  },
  saveButton: {
    flex: 1,
    backgroundColor: '#4F46E5',
    paddingVertical: 6,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  savedActiveButton: {
    backgroundColor: '#064E3B',
    borderWidth: 1,
    borderColor: '#10B981',
  },
  saveButtonText: {
    color: '#FFFFFF',
    fontWeight: 'bold',
    fontSize: 12,
  },
  savedActiveButtonText: {
    color: '#6EE7B7',
  },
});
