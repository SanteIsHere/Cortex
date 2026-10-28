// frontend/src/components/GameCard.tsx
import React, { useState, useEffect, useMemo } from 'react';
import {
  StyleSheet,
  Text,
  View,
  Image,
  ActivityIndicator,
  Pressable,
  TouchableOpacity,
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

  // Desktop
  if (lower === 'pc' || lower.includes('windows')) return { icon: '💻', label: 'PC' };
  if (lower.includes('mac') || lower === 'macos') return { icon: '🍎', label: 'macOS' };
  if (lower.includes('linux')) return { icon: '🐧', label: 'Linux' };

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
  if (lower === 'bookmarked') return 'Bookmarked';
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function getStatusTheme(status: string) {
  switch (status) {
    case 'Playing':
      return { badge: styles.statusBadgePlaying, dot: styles.statusDotPlaying, text: styles.statusTextPlaying };
    case 'Completed':
      return { badge: styles.statusBadgeCompleted, dot: styles.statusDotCompleted, text: styles.statusTextCompleted };
    case 'Dropped':
      return { badge: styles.statusBadgeDropped, dot: styles.statusDotDropped, text: styles.statusTextDropped };
    case 'Bookmarked':
      return { badge: styles.statusBadgeBookmarked, dot: styles.statusDotBookmarked, text: styles.statusTextBookmarked };
    case 'Backlog':
    default:
      return { badge: styles.statusBadgeBacklog, dot: styles.statusDotBacklog, text: styles.statusTextBacklog };
  }
}

export default function GameCard({
  game,
  initialIsSaved,
  onPressDetails,
  onToggleLibrary,
  compact = false,
  showStatus = true,
}: GameCardProps) {
  const resolvedSavedState =
    initialIsSaved !== undefined ? initialIsSaved : Boolean(game.in_library);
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
        const result = await onToggleLibrary(
          game.game_id || game.external_api_id || game.id,
          nextSavedState,
          game
        );
        if (result === false) return;
      }
      setIsSaved(nextSavedState);
    } catch (err) {
      console.error('Failed to update library state:', err);
    } finally {
      setIsPending(false);
    }
  };

  const primaryGenre =
    game.genres && game.genres.length > 0 ? game.genres.slice(0, 2).join(' • ') : 'General';

  // Normalize, deduplicate, and limit platforms to a max of 5
  const platformBadges = useMemo(() => {
    if (!game.platforms || game.platforms.length === 0) {
      return [{ icon: '🎮', label: 'Multiplatform' }];
    }
    const seen = new Set<string>();
    const badges: { icon: string; label: string }[] = [];

    for (const rawName of game.platforms) {
      if (!rawName) continue;
      const info = getPlatformBadgeInfo(rawName);
      if (!seen.has(info.label)) {
        seen.add(info.label);
        badges.push(info);
      }
    }
    return badges.length > 0 ? badges : [{ icon: '🎮', label: 'Multiplatform' }];
  }, [game.platforms]);

  const displayedPlatforms = platformBadges.slice(0, 5);
  const extraPlatformsCount = platformBadges.length - displayedPlatforms.length;

  const rawStatus = game.library_status || (game as any).status;
  const formattedStatus = formatStatus(rawStatus);
  const statusTheme = formattedStatus ? getStatusTheme(formattedStatus) : null;
  const difficultyBadge = getDifficultyBadge(game.difficulty);

  return (
    <Pressable
      style={({ hovered }: any) => [
        styles.cardContainer,
        compact && styles.compactCardContainer,
        hovered && styles.cardContainerHover,
      ]}
      onPress={() => onPressDetails && onPressDetails(game)}
    >
      {/* Cover Image with Status Overlay Badge */}
      <View style={styles.imageWrapper}>
        {game.cover_image_url ? (
          <Image
            source={{ uri: game.cover_image_url }}
            style={[styles.coverImage, compact && styles.compactCoverImage]}
            resizeMode="cover"
          />
        ) : (
          <View
            style={[
              styles.coverImage,
              compact && styles.compactCoverImage,
              styles.imagePlaceholder,
            ]}
          >
            <Text style={styles.placeholderText}>🎮 No Image</Text>
          </View>
        )}

        {/* Life-cycle Status Pill (Backlog, Playing, Completed, Dropped) */}
        {showStatus && formattedStatus && statusTheme ? (
          <View style={[styles.statusOverlayBadge, statusTheme.badge]}>
            <View style={[styles.statusDot, statusTheme.dot]} />
            <Text style={[styles.statusOverlayText, statusTheme.text]}>
              {formattedStatus}
            </Text>
          </View>
        ) : null}
      </View>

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

        {/* Badges: Playtime, Difficulty & Platform Badges */}
        <View style={styles.badgeRow}>
          {game.playtime ? (
            <View style={styles.sessionBadge}>
              <Text style={styles.badgeLabel}>⏱ ~{game.playtime}h</Text>
            </View>
          ) : null}

          {/* Difficulty Badge */}
          <View style={[styles.difficultyBadge, difficultyBadge.style]}>
            <Text style={[styles.badgeLabel, difficultyBadge.textStyle]} numberOfLines={1}>
              {difficultyBadge.icon} {difficultyBadge.label}
            </Text>
          </View>

          {displayedPlatforms.map((p, idx) => (
            <View key={`${p.label}-${idx}`} style={styles.platformBadge}>
              <Text style={styles.badgeLabel} numberOfLines={1}>
                {p.icon} {p.label}
              </Text>
            </View>
          ))}

          {extraPlatformsCount > 0 ? (
            <View style={styles.platformBadge}>
              <Text style={styles.badgeLabel}>+{extraPlatformsCount}</Text>
            </View>
          ) : null}
        </View>

        {/* Action Row */}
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
                <ActivityIndicator size="small" color={colors.white} />
              ) : (
                <Text
                  style={[styles.saveButtonText, isSaved && styles.savedActiveButtonText]}
                >
                  {isSaved ? '✓ Added' : '+ Library'}
                </Text>
              )}
            </TouchableOpacity>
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
  imageWrapper: {
    position: 'relative',
    width: '100%',
    overflow: 'hidden',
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

  // Floating Status Pill Overlay
  statusOverlayBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderRadius: 12,
    borderWidth: 1,
    zIndex: 2,
    elevation: 3,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: 5,
  },
  statusOverlayText: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.3,
  },

  statusBadgePlaying: { backgroundColor: 'rgba(6, 78, 59, 0.92)', borderColor: colors.success },
  statusDotPlaying: { backgroundColor: colors.success },
  statusTextPlaying: { color: colors.white },

  statusBadgeCompleted: { backgroundColor: 'rgba(120, 53, 15, 0.92)', borderColor: colors.warning },
  statusDotCompleted: { backgroundColor: colors.warning },
  statusTextCompleted: { color: '#FEF3C7' },

  statusBadgeDropped: { backgroundColor: 'rgba(127, 29, 29, 0.92)', borderColor: colors.danger },
  statusDotDropped: { backgroundColor: colors.danger },
  statusTextDropped: { color: colors.dangerText },

  statusBadgeBookmarked: { backgroundColor: 'rgba(12, 74, 110, 0.92)', borderColor: colors.accentSky },
  statusDotBookmarked: { backgroundColor: colors.accentSky },
  statusTextBookmarked: { color: '#E0F2FE' },

  statusBadgeBacklog: { backgroundColor: 'rgba(49, 46, 129, 0.92)', borderColor: colors.primaryLight },
  statusDotBacklog: { backgroundColor: colors.linkText },
  statusTextBacklog: { color: colors.badgeText },

  contentContainer: { padding: 10 },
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
    flexWrap: 'wrap',
    gap: 4,
    marginBottom: 10,
    alignItems: 'center',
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
    paddingHorizontal: 5,
    borderRadius: 4,
    flexDirection: 'row',
    alignItems: 'center',
  },

  // Difficulty Badges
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

    // Updated high-contrast legible foreground colors on dark cards
    diffTextEasy: { color: '#4ADE80' },
    diffTextMedium: { color: '#FDE047' },
    diffTextHard: { color: '#FCA5A5' },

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
    paddingVertical: 6,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailsButtonText: {
    color: colors.textPrimary,
    fontWeight: '600',
    fontSize: 12,
  },
  saveButton: {
    flex: 1,
    backgroundColor: colors.primary,
    paddingVertical: 6,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 28,
  },
  savedActiveButton: {
    backgroundColor: colors.successBackground,
    borderWidth: 1,
    borderColor: colors.success,
  },
  saveButtonText: {
    color: colors.white,
    fontWeight: 'bold',
    fontSize: 12,
  },
  savedActiveButtonText: {
    color: '#6EE7B7',
  },
});
