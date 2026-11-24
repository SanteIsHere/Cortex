import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  ScrollView,
  Pressable,
  ActivityIndicator,
  useWindowDimensions,
} from 'react-native';
import { LibraryStatus } from '../types/schema';
import { colors } from '../themes/colors';
import { TOUCH_TARGET } from '../themes/layout';
import CoverArt from './CoverArt';
import Decorative from './Decorative';
import {
  GameCardData,
  StatusOption,
  communityScore,
  formatPlaytime,
  formatRecommendedAt,
  getDifficultyBadge,
  sessionLabel,
  userScore,
} from './GameCard';

/**
 * One game details popup for every screen. The shared sections (rating, difficulty,
 * time commitment, Vector's reason, genres, platforms, overview) come first; each
 * screen passes its own actions (status picker, review editor, save button) as children.
 */
interface GameDetailsModalProps {
  game: GameCardData | null;
  /** Full details are still loading. */
  loading?: boolean;
  onClose: () => void;
  /** Show "Your rating" next to the community score (Library). */
  showUserRating?: boolean;
  /** Hide the difficulty box when the game has none (Vector picks), instead of assuming Medium. */
  hideUnknownDifficulty?: boolean;
  children?: React.ReactNode;
}

export default function GameDetailsModal({
  game,
  loading = false,
  onClose,
  showUserRating = false,
  hideUnknownDifficulty = false,
  children,
}: GameDetailsModalProps) {
  const { height: windowHeight } = useWindowDimensions();
  if (!game) return null;

  const score = communityScore(game);
  const mine = userScore(game);
  const diff = getDifficultyBadge(game.difficulty);
  const when = formatRecommendedAt(game.recommended_at);
  const genres = Array.isArray(game.genres) ? [...new Set(game.genres)].join(', ') : '';
  const platforms = Array.isArray(game.platforms) ? [...new Set(game.platforms)].join(', ') : '';

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        {/* Height follows the window so the popup also fits landscape phones */}
        <View style={[styles.card, { maxHeight: windowHeight - 32 }]} accessibilityViewIsModal>
          <View style={styles.headerRow}>
            <Text accessibilityRole="header" style={styles.title} numberOfLines={2}>
              {game.title}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              style={({ hovered }: any) => [styles.closeBtn, hovered && styles.closeBtnHover]}
              onPress={onClose}
            >
              <Text aria-hidden style={styles.closeText}>✕</Text>
            </Pressable>
          </View>

          <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
            {game.cover_image_url ? <CoverArt uri={game.cover_image_url} style={styles.cover} /> : null}

            <View style={styles.statsRow}>
              <View style={styles.statBox}>
                <Text style={styles.statLabel}>COMMUNITY</Text>
                <Text style={styles.statValue}>{score != null ? `★ ${score.toFixed(1)} / 5` : 'N/A'}</Text>
              </View>
              {showUserRating ? (
                <View style={styles.statBox}>
                  <Text style={styles.statLabel}>YOUR RATING</Text>
                  <Text style={styles.statValue}>{mine != null ? `★ ${mine} / 5` : 'Not rated yet'}</Text>
                </View>
              ) : null}
              {game.difficulty || !hideUnknownDifficulty ? (
                <View style={[styles.statBox, { backgroundColor: diff.bg, borderColor: diff.border }]}>
                  <Text style={styles.statLabel}>DIFFICULTY</Text>
                  <Text style={[styles.statValue, { color: diff.color }]}>
                    <Decorative>{diff.icon} </Decorative>{diff.label}
                  </Text>
                </View>
              ) : null}
            </View>

            <Text accessibilityRole="header" style={styles.sectionLabel}>Time Commitment</Text>
            <View style={styles.timeRow}>
              <View style={styles.timeBox}>
                <Text style={styles.statLabel}>ESTIMATED SESSION</Text>
                <Text style={[styles.timeValue, { color: colors.accentSky }]}>
                  <Decorative>⏱ </Decorative>{sessionLabel(game)}
                </Text>
                <Text style={styles.timeSub}>Typical play sitting</Text>
              </View>
              <View style={styles.timeBox}>
                <Text style={styles.statLabel}>TOTAL COMPLETION</Text>
                <Text style={[styles.timeValue, { color: colors.warning }]}>
                  <Decorative>⏳ </Decorative>{formatPlaytime(game.playtime)}
                </Text>
                <Text style={styles.timeSub}>Main storyline</Text>
              </View>
            </View>

            {game.match_reason ? (
              <View style={styles.reasonBox}>
                <Text style={styles.reasonLabel}>
                  Why Vector recommended this{when ? ` · ${when}` : ''}
                </Text>
                <Text style={styles.bodyText}>{game.match_reason}</Text>
              </View>
            ) : null}

            {genres ? (
              <>
                <Text accessibilityRole="header" style={styles.sectionLabel}>Genres</Text>
                <Text style={styles.bodyText}>{genres}</Text>
              </>
            ) : null}

            {platforms ? (
              <>
                <Text accessibilityRole="header" style={styles.sectionLabel}>Platforms</Text>
                <Text style={styles.bodyText}>{platforms}</Text>
              </>
            ) : null}

            {game.description || loading ? (
              <>
                <Text accessibilityRole="header" style={styles.sectionLabel}>Overview</Text>
                {game.description ? (
                  <Text style={styles.bodyText}>{game.description}</Text>
                ) : (
                  <ActivityIndicator
                    accessibilityLabel="Loading game details"
                    size="small"
                    color={colors.primary}
                    style={styles.loading}
                  />
                )}
              </>
            ) : null}

            {children ? <View style={styles.actions}>{children}</View> : null}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

/** Section heading for screen-specific parts of the popup. */
export function DetailsSectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <Text accessibilityRole="header" style={styles.sectionLabel}>
      {children}
    </Text>
  );
}

/** Backlog / Playing / Completed / Dropped picker used in every details popup. */
export function StatusPicker({
  options,
  value,
  onChange,
}: {
  options: StatusOption[];
  value: LibraryStatus | null;
  onChange: (status: LibraryStatus) => void;
}) {
  return (
    <View style={styles.pillGroup} accessibilityRole="radiogroup" accessibilityLabel="Library status">
      {options.map((opt) => {
        const selected = value === opt.value;
        return (
          <Pressable
            key={opt.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            accessibilityLabel={opt.label}
            style={({ hovered }: any) => [
              styles.pill,
              selected && styles.pillSelected,
              hovered && !selected && styles.pillHover,
            ]}
            onPress={() => onChange(opt.value)}
          >
            <Text style={[styles.pillText, selected && styles.pillTextSelected]}>
              <Decorative>{selected ? '✓ ' : `${opt.icon} `}</Decorative>
              {opt.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Full-width button for popup actions (Remove from Library, Save Review, Sign in...). */
export function DetailsActionButton({
  label,
  onPress,
  tone = 'primary',
  accessibilityLabel,
  disabled,
  children,
}: {
  label?: string;
  onPress: () => void;
  tone?: 'primary' | 'danger' | 'neutral' | 'success';
  accessibilityLabel?: string;
  disabled?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      style={({ hovered }: any) => [
        styles.actionBtn,
        tone === 'primary' && styles.actionPrimary,
        tone === 'danger' && styles.actionDanger,
        tone === 'neutral' && styles.actionNeutral,
        tone === 'success' && styles.actionSuccess,
        hovered && styles.actionHover,
        disabled && styles.actionDisabled,
      ]}
      onPress={onPress}
    >
      {children ?? (
        <Text style={[styles.actionText, tone === 'danger' && styles.actionDangerText]}>{label}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: colors.overlayModal,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  card: {
    width: '100%',
    maxWidth: 460,
    backgroundColor: colors.surfaceModal,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 18,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  title: { flex: 1, color: colors.white, fontSize: 18, fontWeight: 'bold' },
  closeBtn: {
    width: TOUCH_TARGET,
    height: TOUCH_TARGET,
    borderRadius: TOUCH_TARGET / 2,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
  } as any,
  closeBtnHover: { backgroundColor: colors.surfaceHover } as any,
  closeText: { color: colors.textPrimary, fontSize: 16, fontWeight: 'bold' },
  scroll: { flexGrow: 0, flexShrink: 1 },
  scrollContent: { paddingBottom: 4 },
  cover: { width: '100%', aspectRatio: 16 / 9, borderRadius: 10, marginBottom: 12, backgroundColor: colors.surface },
  statsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  statBox: {
    flexGrow: 1,
    flexBasis: 110,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    padding: 8,
    gap: 2,
  },
  statLabel: { color: colors.textMuted, fontSize: 10, fontWeight: '700', letterSpacing: 0.6 },
  statValue: { color: colors.ratingYellow, fontSize: 14, fontWeight: 'bold' },
  sectionLabel: {
    color: colors.linkText,
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginTop: 16,
    marginBottom: 6,
  },
  timeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  timeBox: {
    flexGrow: 1,
    flexBasis: 150,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    padding: 10,
    gap: 2,
  },
  timeValue: { fontSize: 15, fontWeight: 'bold' },
  timeSub: { color: colors.textSubtle, fontSize: 11 },
  reasonBox: {
    marginTop: 16,
    backgroundColor: colors.primarySubtle,
    borderLeftWidth: 3,
    borderLeftColor: colors.primaryLight,
    borderRadius: 8,
    padding: 10,
    gap: 4,
  },
  reasonLabel: { color: colors.badgeText, fontSize: 12, fontWeight: '700' },
  bodyText: { color: colors.textBody, fontSize: 14, lineHeight: 20 },
  loading: { alignSelf: 'flex-start', marginVertical: 6 },
  actions: { marginTop: 4 },
  pillGroup: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: {
    minHeight: TOUCH_TARGET,
    paddingHorizontal: 14,
    borderRadius: TOUCH_TARGET / 2,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    justifyContent: 'center',
    cursor: 'pointer',
  } as any,
  pillHover: { borderColor: colors.linkText, backgroundColor: colors.surfaceHover } as any,
  pillSelected: { backgroundColor: colors.primarySubtle, borderColor: colors.primaryLight },
  pillText: { color: colors.textBody, fontSize: 13, fontWeight: '600' },
  pillTextSelected: { color: colors.badgeText },
  actionBtn: {
    minHeight: TOUCH_TARGET,
    borderRadius: 8,
    paddingHorizontal: 14,
    marginTop: 12,
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
  } as any,
  actionPrimary: { backgroundColor: colors.primary },
  actionDanger: { backgroundColor: colors.dangerBg, borderWidth: 1, borderColor: colors.danger },
  actionNeutral: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  actionSuccess: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.success },
  actionHover: { opacity: 0.9 } as any,
  actionDisabled: { opacity: 0.5 },
  actionText: { color: colors.white, fontSize: 14, fontWeight: '700' },
  actionDangerText: { color: colors.dangerText },
});

export const LIBRARY_STATUS_OPTIONS: StatusOption[] = [
  { value: 'backlog', label: 'Backlog', icon: '📥' },
  { value: 'playing', label: 'Playing', icon: '🎮' },
  { value: 'completed', label: 'Completed', icon: '🏆' },
  { value: 'dropped', label: 'Dropped', icon: '🛑' },
];
