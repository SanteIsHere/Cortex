import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ActivityIndicator,
  StyleProp,
  ViewStyle,
} from 'react-native';
import { CatalogGameCardItem, LibraryStatus } from '../types/schema';
import { colors } from '../themes/colors';
import { TOUCH_TARGET } from '../themes/layout';
import CoverArt from './CoverArt';
import Decorative from './Decorative';

/**
 * One game card for every screen.
 *
 * - `catalog`: the base card (Home carousels, Catalog grid) with Details + Add/Remove.
 * - `library`: adds the user's star rating; with `onMoveStatus` the Add/Remove button is
 *   replaced by quick "move to" buttons (Library board).
 * - `recommendation`: adds Vector's rank and reason (Vector chat, Home "Recent Recommendations").
 *
 * Screens convert their data with the adapters in utils/gameAdapter.ts.
 */
export type GameCardVariant = 'catalog' | 'library' | 'recommendation';
export type GameCardData = CatalogGameCardItem;

export interface StatusOption {
  value: LibraryStatus;
  label: string;
  icon: string;
}

export interface GameCardProps {
  game: GameCardData;
  variant?: GameCardVariant;
  onPressDetails: () => void;
  /** Add/remove button. Omit to hide it. May return a promise; the button shows a spinner until it settles. */
  onToggleLibrary?: () => unknown;
  isSaved?: boolean;
  /** Spinner controlled by the screen (in addition to the card's own while onToggleLibrary is pending). */
  isSaving?: boolean;
  saveDisabled?: boolean;
  /** The game can't be saved (no catalog id); the button says so and is disabled. */
  saveUnavailable?: boolean;
  /** Overrides the default "Add <title> to library" / "Remove <title> from library". */
  saveAccessibilityLabel?: string;
  /** Library board: quick "move to" buttons instead of Add/Remove. */
  moveOptions?: StatusOption[];
  onMoveStatus?: (status: LibraryStatus) => void;
  /** Lines of Vector's reason to show (recommendation variant). Unlimited by default. */
  reasonLines?: number;
  /** Cover frame width / height. 16:9 by default. */
  coverAspectRatio?: number;
  style?: StyleProp<ViewStyle>;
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
    // "Variable" (depends on settings/modes) is styled like Medium but labelled honestly
    label: norm === 'variable' ? 'Variable' : 'Medium',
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


/** "~30-45m", or Vector's own session length when it gave one. */
export function sessionLabel(game: GameCardData): string {
  if (game.session_length) return game.session_length;
  const genres = Array.isArray(game.genres) ? game.genres.join(' ') : '';
  return `~${getEstimatedSessionTime(game.playtime, genres)}`;
}

/** Community (RAWG/IGDB) score, if known. */
export function communityScore(game: GameCardData): number | null {
  const raw = game.rawg_rating ?? (game.in_library ? null : game.rating);
  return raw != null && Number(raw) > 0 ? Number(raw) : null;
}

/** The user's own 1-5 rating, if they gave one. */
export function userScore(game: GameCardData): number | null {
  const raw = game.user_rating ?? (game.in_library ? game.rating : null);
  return raw != null && Number(raw) > 0 ? Number(raw) : null;
}

/** Short platform badges (PC, PS5, Xbox...) without duplicates. */
export function platformBadges(platforms: string[] | undefined, max = 3) {
  const seen = new Set<string>();
  const list: { label: string; icon?: string }[] = [];
  for (const plat of platforms || []) {
    const info = getPlatformBadgeInfo(plat);
    if (!seen.has(info.label)) {
      seen.add(info.label);
      list.push(info);
    }
  }
  return list.slice(0, max);
}

/** "Today", "3 days ago", "Nov 16". */
export function formatRecommendedAt(value?: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const days = Math.floor((Date.now() - date.getTime()) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/** Read-only 1-5 stars. */
export function StarDisplay({ value }: { value: number | null }) {
  return (
    <View
      style={styles.starRow}
      accessible
      accessibilityLabel={value ? `Your rating: ${value} of 5` : 'Not rated yet'}
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <Text
          key={n}
          aria-hidden
          style={[styles.star, value && n <= value ? styles.starFilled : styles.starEmpty]}
        >
          ★
        </Text>
      ))}
    </View>
  );
}

export default function GameCard({
  game,
  variant = 'catalog',
  onPressDetails,
  onToggleLibrary,
  isSaved = false,
  isSaving = false,
  saveDisabled = false,
  saveUnavailable = false,
  saveAccessibilityLabel,
  moveOptions,
  onMoveStatus,
  reasonLines,
  coverAspectRatio = 16 / 9,
  style,
}: GameCardProps) {
  const [pending, setPending] = useState(false);
  const busy = pending || isSaving;

  const diffBadge = getDifficultyBadge(game.difficulty);
  const score = communityScore(game);
  const mine = userScore(game);
  const genresDisplay =
    Array.isArray(game.genres) && game.genres.length > 0 ? game.genres.slice(0, 2).join(' • ') : null;
  const platforms = platformBadges(game.platforms);
  const isRecommendation = variant === 'recommendation';
  const showMoveButtons = Boolean(onMoveStatus && moveOptions?.length);
  const when = formatRecommendedAt(game.recommended_at);

  const handleToggle = async (e: any) => {
    e?.stopPropagation?.();
    if (busy || !onToggleLibrary) return;
    setPending(true);
    try {
      await onToggleLibrary();
    } finally {
      setPending(false);
    }
  };

  return (
    <Pressable
      // The whole card opens details for pointer users; screen readers use the Details button
      accessible={false}
      focusable={false}
      style={({ hovered }: any) => [
        styles.card,
        isRecommendation && styles.cardRecommendation,
        hovered && styles.cardHover,
        hovered && isRecommendation && styles.cardRecommendationHover,
        style,
      ]}
      onPress={onPressDetails}
    >
      {game.cover_image_url ? (
        <CoverArt uri={game.cover_image_url} style={[styles.cover, { aspectRatio: coverAspectRatio }]} />
      ) : (
        <View style={[styles.cover, styles.coverPlaceholder, { aspectRatio: coverAspectRatio }]}>
          <Text aria-hidden style={{ fontSize: 24 }}>🎮</Text>
        </View>
      )}

      <View style={styles.body}>
        {/* Title gets its own line (up to two) so badges can't squeeze it */}
        <Text style={styles.title} numberOfLines={2}>
          {game.title}
        </Text>

        <View style={styles.metaRow}>
          {isRecommendation && game.rank_position ? (
            <View style={styles.rankBadge}>
              <Text style={styles.rankText}>#{game.rank_position}</Text>
            </View>
          ) : null}
          {score != null ? (
            <View style={styles.scorePill}>
              <Text style={styles.scoreText}>★ {score.toFixed(1)}</Text>
            </View>
          ) : null}
          {genresDisplay ? (
            <Text style={styles.genreText} numberOfLines={1}>
              {genresDisplay}
            </Text>
          ) : null}
        </View>

        {variant === 'library' ? (
          <View style={styles.userRatingRow}>
            <Text style={styles.userRatingLabel}>YOUR RATING</Text>
            <StarDisplay value={mine} />
          </View>
        ) : null}

        <View style={styles.badgeRow}>
          {/* Vector picks without a difficulty skip the badge rather than guess "Medium" */}
          {game.difficulty || !isRecommendation ? (
            <View style={[styles.badge, { backgroundColor: diffBadge.bg, borderColor: diffBadge.border }]}>
              <Text style={[styles.badgeText, { color: diffBadge.color }]}>
                <Decorative>{diffBadge.icon} </Decorative>{diffBadge.label}
              </Text>
            </View>
          ) : null}
          <View style={styles.badge}>
            <Text style={[styles.badgeText, { color: colors.accentSky }]}>
              <Decorative>⏱ </Decorative>{sessionLabel(game)}
              {game.session_length ? '' : ' session'}
            </Text>
          </View>
          <View style={styles.badge}>
            <Text style={[styles.badgeText, { color: colors.warning }]}>
              <Decorative>⏳ </Decorative>{formatPlaytime(game.playtime)}
            </Text>
          </View>
          {platforms.map((p) => (
            <View key={p.label} style={styles.badge}>
              <Text style={styles.badgeText}>
                {p.icon ? <Decorative>{`${p.icon} `}</Decorative> : null}
                {p.label}
              </Text>
            </View>
          ))}
        </View>

        {isRecommendation && (game.match_reason || when) ? (
          <View style={styles.reasonBox}>
            <Text style={styles.reasonLabel}>{when ? `Vector · ${when}` : 'Why this is a good fit'}</Text>
            {game.match_reason ? (
              <Text style={styles.reasonText} numberOfLines={reasonLines}>
                {game.match_reason}
              </Text>
            ) : null}
          </View>
        ) : null}

        {/* Library cards stack Details above the move buttons: four buttons don't fit one row in a kanban column. */}
        <View style={[styles.actionsRow, showMoveButtons && styles.actionsRowStacked]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`View details for ${game.title}`}
            style={({ hovered }: any) => [styles.button, styles.detailsBtn, showMoveButtons && styles.detailsBtnStacked, hovered && styles.detailsBtnHover]}
            onPress={(e: any) => {
              e?.stopPropagation?.();
              onPressDetails();
            }}
          >
            <Text style={styles.detailsBtnText}>Details</Text>
          </Pressable>

          {showMoveButtons ? (
            <View style={[styles.moveGroup, styles.moveGroupStacked]}>
              {moveOptions!.map((opt) => (
                <Pressable
                  key={opt.value}
                  accessibilityRole="button"
                  accessibilityLabel={`Move ${game.title} to ${opt.label}`}
                  style={({ hovered }: any) => [styles.moveBtn, styles.moveBtnStacked, hovered && styles.moveBtnHover]}
                  onPress={(e: any) => {
                    e?.stopPropagation?.();
                    onMoveStatus!(opt.value);
                  }}
                >
                  <Text aria-hidden style={styles.moveIcon}>{opt.icon}</Text>
                </Pressable>
              ))}
            </View>
          ) : onToggleLibrary ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                saveAccessibilityLabel ??
                (saveUnavailable
                  ? `${game.title} can't be saved`
                  : isSaved
                  ? `Remove ${game.title} from library`
                  : `Add ${game.title} to library`)
              }
              accessibilityState={{ disabled: busy || saveDisabled || saveUnavailable, busy }}
              disabled={busy || saveDisabled || saveUnavailable}
              style={({ hovered }: any) => [
                styles.button,
                isSaved ? styles.removeBtn : styles.addBtn,
                hovered && (isSaved ? styles.removeBtnHover : styles.addBtnHover),
                (saveDisabled || saveUnavailable) && styles.buttonDisabled,
              ]}
              onPress={handleToggle}
            >
              {busy ? (
                <ActivityIndicator accessibilityLabel="Loading" size="small" color={colors.white} />
              ) : (
                <Text style={[styles.addBtnText, isSaved && styles.removeBtnText]}>
                  {saveUnavailable ? 'Unavailable' : isSaved ? 'Remove' : '+ Library'}
                </Text>
              )}
            </Pressable>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

export function formatPlaytime(hours?: number | null): string {
  return hours ? `~${hours}h total` : 'Length unknown';
}

const styles = StyleSheet.create({
  card: {
    // flexGrow (not flex: 1) so the card fills a grid cell or carousel slot but keeps its
    // natural height in vertical lists; flex: 1 sets a 0% basis that collapses it on web.
    flexGrow: 1,
    backgroundColor: colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    cursor: 'pointer',
    transitionProperty: 'transform, border-color, box-shadow, background-color',
    transitionDuration: '180ms',
  } as any,
  cardHover: {
    borderColor: colors.linkText,
    backgroundColor: colors.surfaceHover,
    transform: [{ translateY: -3 }],
    boxShadow: '0 0 20px rgba(99, 102, 241, 0.45), 0 8px 24px rgba(0, 0, 0, 0.5)',
  } as any,
  // Vector's picks keep their indigo glow so they read as recommendations
  cardRecommendation: {
    backgroundColor: colors.surfaceModal,
    borderColor: colors.borderLight,
    boxShadow:
      '0 0 0 1px rgba(129, 140, 248, 0.45), 0 0 14px 2px rgba(99, 102, 241, 0.6), 0 0 32px 6px rgba(99, 102, 241, 0.25)',
  } as any,
  cardRecommendationHover: {
    boxShadow:
      '0 0 0 1px rgba(165, 180, 252, 0.8), 0 0 20px 4px rgba(99, 102, 241, 0.85), 0 0 44px 10px rgba(99, 102, 241, 0.4)',
  } as any,
  cover: { width: '100%', backgroundColor: colors.surfaceModal },
  coverPlaceholder: { justifyContent: 'center', alignItems: 'center' },
  // flexGrow + the actions row's marginTop: 'auto' keeps buttons aligned across a grid row
  body: { flexGrow: 1, padding: 10, gap: 6 },
  title: { color: colors.textPrimary, fontSize: 14, fontWeight: 'bold' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  rankBadge: {
    backgroundColor: colors.primarySubtle,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.primaryLight,
  },
  rankText: { color: colors.badgeText, fontSize: 11, fontWeight: 'bold' },
  scorePill: {
    backgroundColor: colors.surfaceModal,
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.border,
  },
  scoreText: { color: colors.ratingYellow, fontSize: 11, fontWeight: '700' },
  genreText: { color: colors.textMuted, fontSize: 11.5, flexShrink: 1 },
  userRatingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  userRatingLabel: { color: colors.textSubtle, fontSize: 10, fontWeight: '700', letterSpacing: 0.6 },
  starRow: { flexDirection: 'row', gap: 1 },
  star: { fontSize: 14 },
  starFilled: { color: colors.ratingYellow },
  starEmpty: { color: colors.border },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  badge: {
    backgroundColor: colors.surfaceModal,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 4,
  },
  badgeText: { fontSize: 10, fontWeight: '600', color: colors.textBody },
  reasonBox: {
    backgroundColor: colors.primarySubtle,
    borderLeftWidth: 3,
    borderLeftColor: colors.primaryLight,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 6,
    gap: 2,
  },
  reasonLabel: { color: colors.badgeText, fontSize: 11, fontWeight: '700' },
  reasonText: { color: colors.textBody, fontSize: 12, lineHeight: 16 },
  actionsRow: { flexDirection: 'row', gap: 8, marginTop: 'auto', paddingTop: 4 },
  actionsRowStacked: { flexDirection: 'column', alignItems: 'stretch' },
  button: {
    flex: 1,
    minHeight: TOUCH_TARGET,
    paddingHorizontal: 8,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  buttonDisabled: { opacity: 0.5 },
  detailsBtn: { backgroundColor: colors.surfaceModal, borderWidth: 1, borderColor: colors.border },
  detailsBtnHover: { backgroundColor: colors.border, borderColor: colors.linkText } as any,
  detailsBtnStacked: { flexGrow: 0, flexShrink: 0, flexBasis: 'auto' } as any,
  detailsBtnText: { color: colors.textPrimary, fontSize: 12.5, fontWeight: '600' },
  addBtn: { backgroundColor: colors.primary },
  addBtnHover: { backgroundColor: colors.primaryHover } as any,
  removeBtn: { backgroundColor: colors.dangerBg, borderWidth: 1, borderColor: colors.danger },
  removeBtnHover: { backgroundColor: colors.dangerBgHover } as any,
  addBtnText: { color: colors.white, fontSize: 12.5, fontWeight: '700' },
  removeBtnText: { color: colors.dangerText },
  moveGroup: { flexDirection: 'row', gap: 6 },
  moveGroupStacked: { alignSelf: 'stretch' },
  moveBtn: {
    width: TOUCH_TARGET,
    height: TOUCH_TARGET,
    borderRadius: 8,
    backgroundColor: colors.surfaceModal,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
  } as any,
  moveBtnHover: { borderColor: colors.linkText, backgroundColor: colors.surfaceHover } as any,
  moveBtnStacked: { flex: 1, width: 'auto', minWidth: 0 } as any,
  moveIcon: { fontSize: 16 },
});
