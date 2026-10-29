// frontend/src/components/GameCard.tsx
import React, { useState, useEffect, useMemo } from 'react';
import {
  StyleSheet,
  Text,
  View,
  Image,
  ActivityIndicator,
  Pressable,
} from 'react-native';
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
  showStatus?: boolean;
}

export function getPlatformBadgeInfo(platformName: string): { icon: string; label: string } {
  const p = platformName.trim();
  const lower = p.toLowerCase();

  // Steam Deck
  if (lower.includes('steam deck') || lower.includes('steamdeck')) {
    return { icon: '🕹️', label: 'Steam Deck' };
  }

  // PlayStation family
  if (lower.includes('playstation 5') || lower === 'ps5') return { icon: '🎮', label: 'PS5' };
  if (lower.includes('playstation 4') || lower === 'ps4') return { icon: '🎮', label: 'PS4' };
  if (lower.includes('playstation 3') || lower === 'ps3') return { icon: '🎮', label: 'PS3' };
  if (lower.includes('playstation') || lower.includes('ps vita') || lower.includes('psp')) {
    return { icon: '🎮', label: 'PlayStation' };
  }

  // Xbox family
  if (lower.includes('series x') || lower.includes('series s')) return { icon: '🎮', label: 'Xbox Series' };
  if (lower.includes('xbox one')) return { icon: '🎮', label: 'Xbox One' };
  if (lower.includes('xbox 360')) return { icon: '🎮', label: 'Xbox 360' };
  if (lower.includes('xbox')) return { icon: '🎮', label: 'Xbox' };

  // Nintendo family
  if (lower.includes('switch')) return { icon: '🕹️', label: 'Switch' };
  if (lower.includes('wii u')) return { icon: '🕹️', label: 'Wii U' };
  if (lower.includes('wii')) return { icon: '🕹️', label: 'Wii' };
  if (lower.includes('3ds')) return { icon: '🕹️', label: '3DS' };
  if (lower.includes('ds')) return { icon: '🕹️', label: 'DS' };
  if (lower.includes('game boy') || lower.includes('gba')) return { icon: '🕹️', label: 'GBA' };
  if (lower.includes('nintendo')) return { icon: '🕹️', label: 'Nintendo' };

  // Desktop OS
  if (lower === 'linux') return { icon: '🐧', label: 'Linux' };
  if (lower === 'pc' || lower.includes('windows')) return { icon: '💻', label: 'PC' };
  if (lower.includes('mac') || lower === 'macos') return { icon: '🍎', label: 'macOS' };

  // Mobile / Web
  if (lower === 'ios' || lower.includes('iphone') || lower.includes('ipad')) return { icon: '📱', label: 'iOS' };
  if (lower.includes('android')) return { icon: '📱', label: 'Android' };
  if (lower.includes('web')) return { icon: '🌐', label: 'Web' };

  return { icon: '🎮', label: p };
}

export function getDifficultyBadge(diff?: string | null): { label: string; icon: string; style: any; textStyle: any } {
  const lower = (diff || '').toLowerCase().trim();

  if (lower.includes('easy') || lower.includes('simple')) {
    return {
      label: 'Easy',
      icon: '🟢',
      style: styles.diffBadgeEasy,
      textStyle: styles.diffTextEasy,
    };
  }

  if (lower.includes('hard') || lower.includes('tough') || lower.includes('unforgiving')) {
    return {
      label: 'Hard',
      icon: '🔥',
      style: styles.diffBadgeHard,
      textStyle: styles.diffTextHard,
    };
  }

  return {
    label: 'Medium',
    icon: '⚡',
    style: styles.diffBadgeMedium,
    textStyle: styles.diffTextMedium,
  };
}

function formatStatus(status?: string | null): string | null {
  if (!status) return null;
  const lower = status.toLowerCase().trim();
  if (lower === 'backlog') return 'Backlog';
  if (lower === 'playing') return 'Playing';
  if (lower === 'completed') return 'Completed';
  if (lower === 'dropped') return 'Dropped';
  return status;
}

export default function GameCard({
  game,
  initialIsSaved = false,
  onPressDetails,
  onToggleLibrary,
  compact = false,
  showStatus = false,
}: GameCardProps) {
  const [isSaved, setIsSaved] = useState<boolean>(initialIsSaved || Boolean(game.in_library));
  const [isPending, setIsPending] = useState<boolean>(false);

  useEffect(() => {
    setIsSaved(initialIsSaved || Boolean(game.in_library));
  }, [initialIsSaved, game.in_library]);

  const diffBadge = useMemo(() => getDifficultyBadge(game.difficulty), [game.difficulty]);

  const displayedPlatforms = useMemo(() => {
    const rawList = game.platforms || [];
    const mapped = rawList.map(getPlatformBadgeInfo);
    const seen = new Set<string>();
    const unique: { icon: string; label: string }[] = [];
    for (const item of mapped) {
      if (!seen.has(item.label)) {
        seen.add(item.label);
        unique.push(item);
      }
    }
    return unique.slice(0, 5);
  }, [game.platforms]);

  const primaryGenre = useMemo(() => {
    if (game.genres && game.genres.length > 0) {
      return game.genres.slice(0, 2).join(' • ');
    }
    return 'Action';
  }, [game.genres]);

  const handleLibraryToggle = async () => {
    if (isPending) return;
    setIsPending(true);
    const nextSaved = !isSaved;
    setIsSaved(nextSaved);

    try {
      if (onToggleLibrary) {
        await onToggleLibrary(game.id, nextSaved, game);
      }
    } catch {
      setIsSaved(!nextSaved);
    } finally {
      setIsPending(false);
    }
  };

  const statusLabel = formatStatus(game.library_status);

  return (
    <Pressable
      style={({ hovered }: any) => [
        styles.cardContainer,
        compact && styles.cardCompact,
        hovered && styles.cardContainerHover,
      ]}
      onPress={() => onPressDetails && onPressDetails(game)}
    >
      {/* Cover Artwork Banner */}
      <View style={styles.imageContainer}>
        {game.cover_image_url ? (
          <Image
            source={{ uri: game.cover_image_url }}
            style={styles.coverImage}
            resizeMode="cover"
          />
        ) : (
          <View style={styles.placeholderContainer}>
            <Text style={styles.placeholderIcon}>🎮</Text>
          </View>
        )}

        {/* Status Tag on Carousel / Shelf */}
        {showStatus && statusLabel && (
          <View
            style={[
              styles.statusBadgeOverlay,
              statusLabel === 'Playing'
                ? styles.statusPlaying
                : statusLabel === 'Completed'
                ? styles.statusCompleted
                : statusLabel === 'Dropped'
                ? styles.statusDropped
                : styles.statusBacklog,
            ]}
          >
            <Text style={styles.statusBadgeText}>{statusLabel}</Text>
          </View>
        )}
      </View>

      {/* Content Details */}
      <View style={styles.contentContainer}>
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

        {/* Genre Subhead */}
        <Text style={styles.genreText} numberOfLines={1}>
          {primaryGenre}
        </Text>

        {/* Badges Row */}
        <View style={styles.badgeRow}>
          {diffBadge && (
            <View style={[styles.difficultyBadge, diffBadge.style]}>
              <Text style={[styles.badgeLabel, diffBadge.textStyle]}>
                {diffBadge.icon} {diffBadge.label}
              </Text>
            </View>
          )}

          {game.playtime ? (
            <View style={styles.sessionBadge}>
              <Text style={styles.badgeLabel}>⏱ ~{game.playtime}h</Text>
            </View>
          ) : null}

          {displayedPlatforms.map((p, idx) => (
            <View key={`${p.label}-${idx}`} style={styles.platformBadge}>
              <Text style={styles.badgeLabel}>
                {p.icon} {p.label}
              </Text>
            </View>
          ))}
        </View>

        {/* Action Row with Hoverable Buttons */}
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
                isSaved ? styles.removeButton : styles.saveButtonActive,
                hovered && (isSaved ? styles.removeButtonHover : styles.saveButtonHover),
                isPending && styles.saveButtonDisabled,
              ]}
              onPress={(e) => {
                e.stopPropagation();
                handleLibraryToggle();
              }}
              disabled={isPending}
            >
              {isPending ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={[styles.saveButtonText, isSaved && styles.removeButtonText]}>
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
    width: '100%',
    cursor: 'pointer',
    transitionProperty: 'transform, border-color, box-shadow',
    transitionDuration: '200ms',
    transitionTimingFunction: 'ease-out',
  } as any,
  cardCompact: {
    maxWidth: 240,
  },
  cardContainerHover: {
    transform: [{ scale: 1.03 }, { translateY: -4 }],
    borderColor: colors.primaryLight,
    boxShadow: '0 0 16px rgba(99, 102, 241, 0.35), 0 12px 28px rgba(0, 0, 0, 0.45)',
    zIndex: 10,
  } as any,
  imageContainer: {
    width: '100%',
    height: 140,
    backgroundColor: colors.surfaceModal,
    position: 'relative',
    borderTopLeftRadius: 11,
    borderTopRightRadius: 11,
    overflow: 'hidden',
  },
  coverImage: {
    width: '100%',
    height: '100%',
  },
  placeholderContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.surfaceModal,
  },
  placeholderIcon: {
    fontSize: 32,
  },
  statusBadgeOverlay: {
    position: 'absolute',
    top: 8,
    left: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    zIndex: 2,
  },
  statusPlaying: { backgroundColor: colors.successBackground },
  statusBacklog: { backgroundColor: colors.primarySubtle },
  statusCompleted: { backgroundColor: '#78350F' },
  statusDropped: { backgroundColor: colors.dangerBg },
  statusBadgeText: {
    color: colors.white,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  contentContainer: {
    padding: 12,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 2,
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.textPrimary,
    flex: 1,
    marginRight: 6,
  },
  ratingBadge: {
    backgroundColor: 'rgba(245, 158, 11, 0.15)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  ratingText: {
    color: colors.warning,
    fontSize: 11,
    fontWeight: '700',
  },
  genreText: {
    fontSize: 12,
    color: colors.textMuted,
    marginBottom: 8,
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    marginBottom: 12,
    alignItems: 'center',
  },
  difficultyBadge: {
    backgroundColor: colors.surfaceModal,
    borderWidth: 1,
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: 4,
    flexDirection: 'row',
    alignItems: 'center',
  },
  diffBadgeEasy: { borderColor: colors.successBackground },
  diffBadgeMedium: { borderColor: '#78350F' },
  diffBadgeHard: { borderColor: colors.dangerBg },

  diffTextEasy: { color: '#4ADE80' },
  diffTextMedium: { color: '#FDE047' },
  diffTextHard: { color: '#FCA5A5' },

  sessionBadge: {
    backgroundColor: colors.surfaceModal,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: 4,
  },
  platformBadge: {
    backgroundColor: colors.surfaceModal,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: 4,
  },
  badgeLabel: {
    fontSize: 10,
    fontWeight: '600',
    color: colors.textMuted,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 2,
  },
  detailsButton: {
    flex: 1,
    backgroundColor: colors.surfaceHover,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 7,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  detailsButtonHover: {
    backgroundColor: colors.border,
    borderColor: colors.linkText,
    transform: [{ translateY: -1 }],
  } as any,
  detailsButtonText: {
    color: colors.textPrimary,
    fontSize: 12,
    fontWeight: '600',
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
  saveButtonActive: {
    backgroundColor: colors.primary,
  },
  saveButtonHover: {
    backgroundColor: colors.primaryHover,
    transform: [{ translateY: -1 }],
  } as any,
  saveButtonDisabled: {
    opacity: 0.7,
  },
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
    color: colors.white,
    fontSize: 12,
    fontWeight: '700',
  },
  removeButtonText: {
    color: colors.dangerText,
  },
});
