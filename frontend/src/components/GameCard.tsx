
import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ActivityIndicator,
} from 'react-native';
import { CatalogGameCardItem } from '../types/schema';
import { colors } from '../themes/colors';
import CoverArt from './CoverArt';
import Decorative from './Decorative';

export interface GameCardProps {
  game: CatalogGameCardItem;
  initialIsSaved?: boolean;
  onPressDetails?: (game: CatalogGameCardItem) => void;
  onToggleLibrary?: (
    gameId: number | string,
    nextSavedState: boolean,
    cardItem?: CatalogGameCardItem
  ) => Promise<boolean | void> | boolean | void;
  compact?: boolean;
  showStatus?: boolean;
}

export function getDifficultyBadge(difficulty?: string | null) {
  const norm = (difficulty || 'Medium').toLowerCase();
  if (norm.includes('easy') || norm.includes('simple')) {
    return {
      label: 'Easy',
      icon: '🌱',
      bg: colors.successBackground,
      color: colors.success,
      border: colors.success,
      style: { backgroundColor: colors.successBackground, borderColor: colors.success, borderWidth: 1 },
      textStyle: { color: colors.success, fontWeight: '700' as const },
    };
  }
  if (norm.includes('hard') || norm.includes('tough') || norm.includes('unforgiving')) {
    return {
      label: 'Hard',
      icon: '🔥',
      bg: colors.dangerBg,
      color: colors.dangerText,
      border: colors.danger,
      style: { backgroundColor: colors.dangerBg, borderColor: colors.danger, borderWidth: 1 },
      textStyle: { color: colors.dangerText, fontWeight: '700' as const },
    };
  }
  return {
    label: 'Medium',
    icon: '⚡',
    bg: colors.surfaceModal,
    color: colors.warning,
    border: colors.borderLight,
    style: { backgroundColor: colors.surfaceModal, borderColor: colors.border, borderWidth: 1 },
    textStyle: { color: colors.warning, fontWeight: '700' as const },
  };
}

export function getEstimatedSessionTime(playtime?: number | null, genre?: string | null): string {
  const pt = playtime || 0;
  const g = (genre || '').toLowerCase();

  if (g.includes('puzzle') || g.includes('casual') || g.includes('arcade')) {
    return '15-30m';
  }
  if (g.includes('roguelike') || g.includes('shooter') || g.includes('action')) {
    if (pt > 25) return '60-90m';
    return '30-45m';
  }
  if (g.includes('rpg') || g.includes('strategy') || g.includes('adventure')) {
    if (pt > 40) return '60-90m';
    return '30-45m';
  }
  if (pt <= 5) return '15-30m';
  if (pt <= 15) return '30-45m';
  if (pt <= 30) return '30-45m';
  return '60-90m';
}

export function getPlatformBadgeInfo(platform: string): { label: string; icon?: string } {
  const p = platform.trim();
  const lower = p.toLowerCase();
  if (lower.includes('steam deck') || lower.includes('steamdeck')) return { label: 'Steam Deck', icon: '🕹️' };
  if (lower.includes('playstation 5') || lower === 'ps5') return { label: 'PS5', icon: '🎮' };
  if (lower.includes('playstation 4') || lower === 'ps4') return { label: 'PS4', icon: '🎮' };
  if (lower.includes('playstation')) return { label: 'PlayStation', icon: '🎮' };
  if (lower.includes('xbox one')) return { label: 'Xbox One', icon: '🎮' };
  if (lower.includes('xbox 360')) return { label: 'Xbox 360', icon: '🎮' };
  if (lower.includes('xbox series') || lower.includes('series x') || lower.includes('series s')) {
    return { label: 'Xbox', icon: '🎮' };
  }
  if (lower.includes('xbox')) return { label: 'Xbox', icon: '🎮' };
  if (lower.includes('switch') || lower.includes('nintendo')) return { label: 'Nintendo', icon: '🕹️' };
  if (lower.includes('pc') || lower.includes('windows')) return { label: 'PC', icon: '💻' };
  if (lower.includes('mac') || lower.includes('apple')) return { label: 'macOS', icon: '🍎' };
  if (lower.includes('linux')) return { label: 'Linux', icon: '🐧' };
  if (lower.includes('ios') || lower.includes('iphone') || lower.includes('ipad')) return { label: 'iOS', icon: '📱' };
  if (lower.includes('android')) return { label: 'Android', icon: '🤖' };
  return { label: p, icon: '🎮' };
}

export default function GameCard({
  game,
  initialIsSaved = false,
  onPressDetails,
  onToggleLibrary,
  compact = false,
}: GameCardProps) {
  const [isSaved, setIsSaved] = useState<boolean>(initialIsSaved || Boolean(game.in_library));
  const [isUpdating, setIsUpdating] = useState<boolean>(false);

  useEffect(() => {
    setIsSaved(initialIsSaved || Boolean(game.in_library));
  }, [initialIsSaved, game.in_library]);

  const diffBadge = getDifficultyBadge(game.difficulty);
  const sessionTime = getEstimatedSessionTime(
    game.playtime,
    Array.isArray(game.genres) ? game.genres.join(' ') : ''
  );
  const totalPlaytimeStr = formatPlaytime(game.playtime);
  const genresDisplay =
    Array.isArray(game.genres) && game.genres.length > 0
      ? game.genres.slice(0, 2).join(' • ')
      : 'Action';

  const deduplicatedPlatforms = React.useMemo(() => {
    const rawList = Array.isArray(game.platforms) && game.platforms.length > 0 ? game.platforms : ['PC'];
    const seen = new Set<string>();
    const list: { label: string; icon?: string }[] = [];
    for (const plat of rawList) {
      const info = getPlatformBadgeInfo(plat);
      if (!seen.has(info.label)) {
        seen.add(info.label);
        list.push(info);
      }
    }
    return list.slice(0, 3);
  }, [game.platforms]);

  const rawgScore =
    game.rawg_rating != null && Number(game.rawg_rating) > 0
      ? Number(game.rawg_rating)
      : !game.in_library && game.rating != null && Number(game.rating) > 0
      ? Number(game.rating)
      : null;

  const userScore =
    game.user_rating != null && Number(game.user_rating) > 0
      ? Number(game.user_rating)
      : game.in_library && game.rating != null && Number(game.rating) > 0
      ? Number(game.rating)
      : null;

  const showUserRatingRow = Boolean(game.in_library || isSaved || userScore != null);

  const handleToggle = async (e: any) => {
    e?.stopPropagation?.();
    if (isUpdating) return;
    const next = !isSaved;
    setIsUpdating(true);
    try {
      if (onToggleLibrary) {
        const result = await onToggleLibrary(game.id, next, game);
        if (result !== false) {
          setIsSaved(next);
        }
      } else {
        setIsSaved(next);
      }
    } finally {
      setIsUpdating(false);
    }
  };

  return (
    <Pressable
      accessible={false}
      focusable={false}
      style={({ hovered }: any) => [
        styles.cardContainer,
        compact && styles.cardCompact,
        hovered && styles.cardContainerHover,
      ]}
      onPress={() => onPressDetails?.(game)}
    >
      {game.cover_image_url ? (
        <CoverArt uri={game.cover_image_url} style={styles.coverImage} />
      ) : (
        <View style={styles.coverPlaceholder}>
          <Text aria-hidden style={{ fontSize: 24 }}>🎮</Text>
        </View>
      )}

      <View style={styles.contentBody}>
        {/* Title & RAWG Rating Row */}
        <View style={styles.titleRatingRow}>
          <Text style={styles.titleText} numberOfLines={1}>
            {game.title}
          </Text>
          {rawgScore != null ? (
            <View style={styles.rawgRatingPill}>
              <Text style={styles.ratingText}>★ {rawgScore.toFixed(1)}</Text>
            </View>
          ) : null}
        </View>

        {/* Genre & Optional User Rating Row */}
        <View style={styles.subtitleRatingRow}>
          <Text style={styles.genreText} numberOfLines={1}>
            {genresDisplay}
          </Text>
          {showUserRatingRow && (
            userScore != null ? (
              <View style={styles.userRatingBadge}>
                <Text style={styles.userRatingText}>You: ★ {userScore}</Text>
              </View>
            ) : (
              <Text style={styles.unratedText}>Not rated yet</Text>
            )
          )}
        </View>

        {/* Row 1: Difficulty & Avg Session Time Badges */}
        <View style={styles.badgeRow}>
          <View style={[styles.badgePill, { backgroundColor: diffBadge.bg, borderColor: diffBadge.border }]}>
            <Text style={[styles.badgeText, { color: diffBadge.color }]}>
              <Decorative>{diffBadge.icon} </Decorative>{diffBadge.label}
            </Text>
          </View>

          <View style={styles.badgePill}>
            <Text style={[styles.badgeText, { color: colors.accentSky }]}>
              <Decorative>⏱ </Decorative>~{sessionTime}
            </Text>
          </View>
        </View>

        {/* Row 2: Total Playtime & Platforms */}
        <View style={styles.badgeRow}>
          <View style={styles.badgePill}>
            <Text style={[styles.badgeText, { color: colors.warning }]}>
              <Decorative>⏳ </Decorative>{totalPlaytimeStr}
            </Text>
          </View>

          {deduplicatedPlatforms.map((pInfo, idx) => (
            <View key={`${pInfo.label}-${idx}`} style={styles.badgePill}>
              <Text style={styles.badgeText}>
                {pInfo.icon ? <Decorative>{`${pInfo.icon} `}</Decorative> : null}
                {pInfo.label}
              </Text>
            </View>
          ))}
        </View>

        {/* Details and + Library / Remove Action Buttons */}
        <View style={styles.cardActionsRow}>
          <Pressable
            accessibilityLabel={`View details for ${game.title}`}
            accessibilityRole="button"
            style={({ hovered }: any) => [
              styles.detailsBtn,
              hovered && styles.detailsBtnHover,
            ]}
            onPress={(e) => {
              e.stopPropagation();
              onPressDetails?.(game);
            }}
          >
            <Text style={styles.detailsBtnText}>Details</Text>
          </Pressable>

          {onToggleLibrary && (
            <Pressable
              accessibilityLabel={isSaved ? `Remove ${game.title} from library` : `Add ${game.title} to library`}
              accessibilityRole="button"
              style={({ hovered }: any) => [
                styles.libraryBtn,
                isSaved ? styles.libraryBtnSaved : styles.libraryBtnUnsaved,
                hovered && !isSaved && styles.libraryBtnUnsavedHover,
                hovered && isSaved && styles.libraryBtnSavedHover,
              ]}
              onPress={handleToggle}
              disabled={isUpdating}
            >
              {isUpdating ? (
                <ActivityIndicator accessibilityLabel="Loading" size="small" color={colors.white} />
              ) : (
                <Text
                  style={[
                    styles.libraryBtnText,
                    isSaved && styles.libraryBtnSavedText,
                  ]}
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

export function formatPlaytime(hours?: number | null): string {
  return hours ? `~${hours}h total` : 'Length unknown';
}

const styles = StyleSheet.create({
  cardContainer: {
    backgroundColor: colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    cursor: 'pointer',
    transitionProperty: 'transform, border-color, box-shadow, background-color',
    transitionDuration: '180ms',
  } as any,
  cardCompact: {
    maxWidth: 240,
  },
  cardContainerHover: {
    borderColor: colors.linkText,
    backgroundColor: colors.surfaceHover,
    transform: [{ translateY: -3 }],
    boxShadow: '0 0 20px rgba(99, 102, 241, 0.45), 0 8px 24px rgba(0, 0, 0, 0.5)',
  } as any,
  coverImage: {
    width: '100%',
    height: 120,
    backgroundColor: colors.surfaceModal,
  },
  coverPlaceholder: {
    width: '100%',
    height: 120,
    backgroundColor: colors.surfaceModal,
    justifyContent: 'center',
    alignItems: 'center',
  },
  contentBody: {
    padding: 10,
    gap: 5,
  },
  titleRatingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 6,
  },
  titleText: {
    color: colors.textPrimary,
    fontSize: 13.5,
    fontWeight: 'bold',
    flex: 1,
  },
  rawgRatingPill: {
    backgroundColor: colors.surfaceModal,
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.border,
  },
  ratingText: {
    color: colors.ratingYellow,
    fontSize: 11,
    fontWeight: '700',
  },
  subtitleRatingRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 6,
    marginBottom: 2,
  },
  genreText: {
    color: colors.textMuted,
    fontSize: 11,
    flex: 1,
  },
  userRatingBadge: {
    backgroundColor: colors.primarySubtle,
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.primaryLight,
  },
  userRatingText: {
    color: colors.badgeText,
    fontSize: 10,
    fontWeight: '700',
  },
  unratedText: {
    color: colors.textSubtle,
    fontSize: 10,
    fontStyle: 'italic',
    fontWeight: '600',
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
  },
  badgePill: {
    backgroundColor: colors.surfaceModal,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 4,
  },
  badgeText: {
    fontSize: 9.5,
    fontWeight: '600',
    color: colors.textBody,
  },
  cardActionsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 6,
  },
  detailsBtn: {
    flex: 1,
    backgroundColor: colors.surfaceModal,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 6.5,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  detailsBtnHover: {
    backgroundColor: colors.border,
    borderColor: colors.linkText,
    transform: [{ translateY: -1 }],
  } as any,
  detailsBtnText: {
    color: colors.textPrimary,
    fontSize: 11.5,
    fontWeight: '600',
  },
  libraryBtn: {
    flex: 1,
    paddingVertical: 6.5,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  libraryBtnUnsaved: {
    backgroundColor: colors.primary,
  },
  libraryBtnUnsavedHover: {
    backgroundColor: colors.primaryHover,
    transform: [{ translateY: -1 }],
  } as any,
  libraryBtnSaved: {
    backgroundColor: colors.dangerBg,
    borderWidth: 1,
    borderColor: colors.danger,
  },
  libraryBtnSavedHover: {
    backgroundColor: colors.dangerBgHover,
    transform: [{ translateY: -1 }],
  } as any,
  libraryBtnText: {
    color: colors.white,
    fontSize: 11.5,
    fontWeight: '700',
  },
  libraryBtnSavedText: {
    color: colors.dangerText,
  },
});
