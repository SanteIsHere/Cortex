import React, { useState, useEffect } from 'react';
import { StyleSheet, Text, View, Image, ActivityIndicator, Pressable } from 'react-native';
import { CatalogGameCardItem } from '../types/schema';
import { colors } from '../themes/colors';

interface GameCardProps {
  game: CatalogGameCardItem;
  initialIsSaved?: boolean;
  onPressDetails?: (game: CatalogGameCardItem) => void;
  onToggleLibrary?: (
    gameId: number | string,
    nextSavedState: boolean,
    gameObj?: CatalogGameCardItem
  ) => Promise<boolean | void> | boolean | void;
  compact?: boolean;
}

export default function GameCard({
  game,
  initialIsSaved,
  onPressDetails,
  onToggleLibrary,
  compact = false,
}: GameCardProps) {
  const resolvedSavedState = initialIsSaved !== undefined ? initialIsSaved : Boolean(game.in_library);
  const [isSaved, setIsSaved] = useState<boolean>(resolvedSavedState);
  const [isPending, setIsPending] = useState<boolean>(false);

  useEffect(() => {
    setIsSaved(initialIsSaved !== undefined ? initialIsSaved : Boolean(game.in_library));
  }, [initialIsSaved, game.in_library]);

  const handleLibraryToggle = async () => {
    if (isPending) return;

    const nextSavedState = !isSaved;
    setIsPending(true);

    try {
      if (onToggleLibrary) {
        // Resolve raw ID cleanly
        const rawId = game.external_api_id || game.id || game.game_id;
        const result = await onToggleLibrary(
          rawId,
          nextSavedState,
          game
        );
        if (result === false) {
          return;
        }
      }
      setIsSaved(nextSavedState);
    } catch (err) {
      console.error('Failed to update library state:', err);
    } finally {
      setIsPending(false);
    }
  };

  const primaryGenre = game.genres && game.genres.length > 0 ? game.genres.slice(0, 2).join(' • ') : 'General';
  const primaryPlatform = game.platforms && game.platforms.length > 0 ? game.platforms[0] : 'Multiplatform';

  return (
    <Pressable
      style={({ hovered }: any) => [
        styles.cardContainer,
        compact && styles.compactCardContainer,
        hovered && styles.cardContainerHover,
      ]}
      onPress={() => onPressDetails && onPressDetails(game)}
    >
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
          {game.rating ? (
            <View style={styles.ratingBadge}>
              <Text style={styles.ratingText}>★ {Number(game.rating).toFixed(1)}</Text>
            </View>
          ) : null}
        </View>

        {/* Genre Tags */}
        <Text style={styles.genreText} numberOfLines={1}>
          {primaryGenre}
        </Text>

        {/* Badges: Playtime & Platform */}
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

        {/* Action Row */}
        <View style={styles.actionRow}>
          <Pressable
            style={({ hovered }: any) => [
              styles.detailsButton,
              hovered && styles.detailsButtonHover,
            ]}
            onPress={(e) => {
              e.stopPropagation();
              onPressDetails && onPressDetails(game);
            }}
          >
            <Text style={styles.detailsButtonText}>Details</Text>
          </Pressable>

          {onToggleLibrary && (
            <Pressable
              style={({ hovered }: any) => [
                styles.saveButton,
                isSaved ? styles.removeButton : styles.addButton,
                hovered && (isSaved ? styles.removeButtonHover : styles.addButtonHover),
              ]}
              onPress={(e) => {
                e.stopPropagation();
                handleLibraryToggle();
              }}
              disabled={isPending}
            >
              {isPending ? (
                <ActivityIndicator size="small" color={colors.white} />
              ) : (
                <Text
                  style={[
                    styles.saveButtonText,
                    isSaved ? styles.removeButtonText : styles.addButtonText,
                  ]}
                  numberOfLines={1}
                >
                  {isSaved ? 'Remove' : '+ Library'}
                </Text>
              )}
            </Pressable>
          )}
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  cardContainer: {
    backgroundColor: colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: 16,
    overflow: 'hidden',
    width: '100%',
    cursor: 'pointer',
    transitionProperty: 'transform, border-color, box-shadow',
    transitionDuration: '200ms',
    transitionTimingFunction: 'ease-out',
  } as any,
  cardContainerHover: {
    transform: [{ scale: 1.03 }, { translateY: -4 }],
    borderColor: colors.primaryLight,
    boxShadow: '0 12px 24px -4px rgba(99, 102, 241, 0.25)',
    zIndex: 10,
  } as any,
  compactCardContainer: {
    width: 175,
    marginRight: 12,
    marginBottom: 0,
  },
  coverImage: {
    width: '100%',
    height: 140,
    backgroundColor: colors.surfaceModal,
  },
  compactCoverImage: {
    height: 110,
  },
  imagePlaceholder: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  placeholderText: {
    color: colors.textSubtle,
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
    color: colors.textPrimary,
    flex: 1,
    marginRight: 6,
  },
  ratingBadge: {
    backgroundColor: colors.primarySubtle,
    paddingVertical: 1,
    paddingHorizontal: 5,
    borderRadius: 4,
  },
  ratingText: {
    color: colors.ratingYellow,
    fontSize: 11,
    fontWeight: 'bold',
  },
  genreText: {
    fontSize: 12,
    color: colors.textMuted,
    marginBottom: 8,
  },
  badgeRow: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 10,
  },
  sessionBadge: {
    backgroundColor: colors.surfaceModal,
    borderColor: colors.borderLight,
    borderWidth: 1,
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: 4,
  },
  platformBadge: {
    backgroundColor: colors.surfaceModal,
    borderColor: colors.borderLight,
    borderWidth: 1,
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: 4,
    flexShrink: 1,
  },
  badgeLabel: {
    color: colors.accentSky,
    fontSize: 10,
    fontWeight: '600',
  },
  actionRow: {
    flexDirection: 'row',
    gap: 6,
  },
  detailsButton: {
    flex: 1,
    backgroundColor: colors.border,
    paddingVertical: 7,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  detailsButtonHover: {
    backgroundColor: colors.borderLight,
    transform: [{ translateY: -1 }],
  } as any,
  detailsButtonText: {
    color: colors.textPrimary,
    fontWeight: '600',
    fontSize: 12,
  },
  saveButton: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  addButton: {
    backgroundColor: colors.primary,
  },
  addButtonHover: {
    backgroundColor: colors.primaryHover,
    transform: [{ translateY: -1 }],
    boxShadow: '0 4px 12px rgba(99, 102, 241, 0.4)',
  } as any,
  removeButton: {
    backgroundColor: colors.dangerBg,
    borderWidth: 1,
    borderColor: colors.danger,
  },
  removeButtonHover: {
    backgroundColor: colors.dangerBgHover,
    borderColor: colors.dangerBorderHover,
    transform: [{ translateY: -1 }],
  } as any,
  saveButtonText: {
    fontWeight: 'bold',
    fontSize: 11,
  },
  addButtonText: {
    color: colors.white,
  },
  removeButtonText: {
    color: colors.dangerText,
  },
});
