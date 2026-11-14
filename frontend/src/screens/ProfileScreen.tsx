import React, { useState, useEffect, useRef } from 'react';
import {
  SafeAreaView,
  View,
  ScrollView,
  Text,
  TextInput,
  Pressable,
  ActivityIndicator,
  Modal,
  StyleSheet,
  Alert,
  Animated,
} from 'react-native';
import {
  updatePassword,
  updateProfile,
  deleteUser,
  verifyBeforeUpdateEmail,
} from 'firebase/auth';
import { auth } from '../services/firebase';
import { colors } from '../themes/colors';
import Badge from '../components/Badge';

interface ProfileScreenProps {
  authToken?: string | null;
  onNavBack?: () => void;
  onNavigateHome?: () => void;
  onLogout?: () => void;
}

const DEFAULT_PLATFORMS = [
  'PC',
  'Steam Deck',
  'Linux',
  'PlayStation 5',
  'PlayStation 4',
  'Xbox Series X',
  'Xbox One',
  'Nintendo Switch',
  'iOS',
  'Android',
];

const DEFAULT_GENRES = [
  'Action',
  'Adventure',
  'RPG',
  'Strategy',
  'Shooter',
  'Puzzle',
  'Simulation',
  'Sports',
  'Platformer',
  'Fighting',
  'Indie',
];

const DIFFICULTY_OPTIONS = ['Easy', 'Normal', 'Hard', 'Any'] as const;
type DifficultyPreference = typeof DIFFICULTY_OPTIONS[number];

// An array of time availability options.
// Each entry is an object with key label and corresponding value being the numeric time
const TIME_OPTIONS: { label: string; value: number | null }[] = [
  { label: 'Any', value: null }, { label: '15 min', value: 15 },
  { label: '30 min', value: 30 }, { label: '45 min', value: 45 },
  { label: '60 min', value: 60 }, { label: '90+ min', value: 90 },
];

export default function ProfileScreen({
  authToken,
  onNavBack,
  onNavigateHome,
  onLogout,
}: ProfileScreenProps) {
  const [loading, setLoading] = useState<boolean>(true);
  const [savingPrefs, setSavingPrefs] = useState<boolean>(false);
  const [saveSuccess, setSaveSuccess] = useState<boolean>(false);
  const [updatingAuth, setUpdatingAuth] = useState<boolean>(false);
  const [updateSuccess, setUpdateSuccess] = useState<boolean>(false); // Manage account update state

  // Dynamic Metadata Options fetched from MySQL tables
  const [availablePlatforms, setAvailablePlatforms] = useState<string[]>(DEFAULT_PLATFORMS);
  const [availableGenres, setAvailableGenres] = useState<string[]>(DEFAULT_GENRES);

  // Identity Form State
  const [firstName, setFirstName] = useState<string>('Gamer');
  const [lastName, setLastName] = useState<string>('User');
  const [email, setEmail] = useState<string>('gamer@example.com');
  const [newPassword, setNewPassword] = useState<string>('');

  // Selected Preferences State
  const [selectedPlatforms, setSelectedPlatforms] = useState<string[]>([]);
  const [selectedGenres, setSelectedGenres] = useState<string[]>([]);
  const [preferredDifficulty, setPreferredDifficulty] = useState<DifficultyPreference>('Any');
  const [availableTime, setAvailableTime] = useState<number | null>(null);

  // Deletion Confirmation Modal State
  const [userDelVisible, setUserDelVisible] = useState<boolean>(false);
  const [deletingAccount, setDeletingAccount] = useState<boolean>(false);

  // Toast Notification Animation
  const toastAnim = useRef(new Animated.Value(-80)).current;
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (message: string) => {
    setToastMessage(message);
    Animated.sequence([
      Animated.timing(toastAnim, {
        toValue: 20,
        duration: 250,
        useNativeDriver: true,
      }),
      Animated.delay(2600),
      Animated.timing(toastAnim, {
        toValue: -80,
        duration: 250,
        useNativeDriver: true,
      }),
    ]).start(() => {
      setToastMessage(null);
    });
  };


  const loadData = async () => {
    setLoading(true);
    const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';

    try {
      // 1. Fetch dynamic platforms and genres master tables from MySQL
      const [platRes, genreRes] = await Promise.all([
        fetch(`${baseUrl}/metadata/platforms`).catch(() => null),
        fetch(`${baseUrl}/metadata/genres`).catch(() => null),
      ]);

      if (platRes && platRes.ok) {
        const platData = await platRes.json();
        if (Array.isArray(platData.platforms) && platData.platforms.length > 0) {
          // Merge SQL platforms with default options (deduplicated)
          const merged = Array.from(new Set([...DEFAULT_PLATFORMS, ...platData.platforms]));
          setAvailablePlatforms(merged);
        }
      }

      if (genreRes && genreRes.ok) {
        const genreData = await genreRes.json();
        if (Array.isArray(genreData.genres) && genreData.genres.length > 0) {
          // Merge SQL genres with default options (deduplicated)
          const merged = Array.from(new Set([...DEFAULT_GENRES, ...genreData.genres]));
          setAvailableGenres(merged);
        }
      }

      // 2. Fetch User Identity from Firebase
      if (auth?.currentUser) {
        setEmail(auth.currentUser.email || '');
        const names = (auth.currentUser.displayName || '').trim().split(' ');
        setFirstName(names[0] || 'Gamer');
        setLastName(names.slice(1).join(' ') || 'User');
      }

      // 3. Fetch Full User Preferences from Backend
      if (authToken) {
        const prefRes = await fetch(`${baseUrl}/preferences`, {
          headers: { Authorization: `Bearer ${authToken}` },
        });
        if (prefRes.ok) {
          const prefData = await prefRes.json();
          if (prefData.preferredDifficulty) {
            setPreferredDifficulty(prefData.preferredDifficulty);
          }
          if (Array.isArray(prefData.platforms)) {
            setSelectedPlatforms(prefData.platforms);
          }
          if (Array.isArray(prefData.genres)) {
            setSelectedGenres(prefData.genres);
          }

          // Set preferred time
          setAvailableTime(prefData.availableTimeMinutes ?? null);
        }
      }
    } catch (err) {
      console.warn('Profile screen data load notice:', err);
    } finally {
      setLoading(false);
    }
  };


  useEffect(() => {
    loadData();
  }, [authToken]);

  const togglePlatform = (platform: string) => {
    setSelectedPlatforms((prev) =>
      prev.includes(platform) ? prev.filter((p) => p !== platform) : [...prev, platform]
    );
  };

  const toggleGenre = (genre: string) => {
    setSelectedGenres((prev) =>
      prev.includes(genre) ? prev.filter((g) => g !== genre) : [...prev, genre]
    );
  };

  const handleSavePreferences = async () => {
    setSavingPrefs(true);
    const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';

    try {
      if (authToken) {
        const prefRes = await fetch(`${baseUrl}/preferences`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({
            preferredDifficulty,
            platforms: selectedPlatforms,
            genres: selectedGenres,
            availableTimeMinutes: availableTime
          }),
        });

        if (!prefRes.ok) {
          throw new Error('Failed to save gaming preferences');
        }
      }

      setSaveSuccess(true);
      showToast('✓ Preferences saved successfully!');
      setTimeout(() => setSaveSuccess(false), 2400);
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Could not save preferences.');
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleUpdateIdentityAndSecurity = async () => {
      if (!auth?.currentUser) {
        showToast('⚠️ Please log in to update account details.');
        return;
      }
      setUpdatingAuth(true);

      try {
        let emailVerificationSent = false;
        const fullDisplayName = `${firstName.trim()} ${lastName.trim()}`.trim();

        // 1. Update Display Name in Firebase
        if (fullDisplayName && fullDisplayName !== auth.currentUser.displayName) {
          await updateProfile(auth.currentUser, { displayName: fullDisplayName });
        }

        // 2. Dispatch Email Verification Link via Firebase
        const trimmedEmail = email.trim();
        const currentAuthEmail = (auth.currentUser.email || '').trim().toLowerCase();

        if (trimmedEmail && trimmedEmail.toLowerCase() !== currentAuthEmail) {
          // Pass continue URL so Firebase knows where to redirect after verification
          const actionCodeSettings = {
            url: typeof window !== 'undefined' ? window.location.origin : 'http://localhost:8081',
            handleCodeInApp: true,
          };
          await verifyBeforeUpdateEmail(auth.currentUser, trimmedEmail, actionCodeSettings);
          emailVerificationSent = true;
        }

        // 3. Update Password if provided
        if (newPassword.trim()) {
          if (newPassword.trim().length < 6) {
            showToast('⚠️ Password must be at least 6 characters.');
            setUpdatingAuth(false);
            return;
          }
          await updatePassword(auth.currentUser, newPassword.trim());
          setNewPassword('');
        }

        // 4. Synchronize profile with MySQL backend
        const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
        const token = await auth.currentUser.getIdToken();
        await fetch(`${baseUrl}/auth/sync`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            first_name: firstName.trim(),
            last_name: lastName.trim(),
          }),
        }).catch((err) => console.warn('MySQL sync warning:', err));

        if (emailVerificationSent) {
          showToast(`✓ Verification link sent to ${trimmedEmail}!`);
          if (typeof window !== 'undefined' && window.alert) {
            window.alert(
              `Verification Sent!\n\nA confirmation link has been sent to ${trimmedEmail}.\nPlease check your inbox (and spam folder) and click the link to confirm your new email.`
            );
          }
        } else {
          showToast('✓ Account details updated.');
        }
      } catch (err: any) {
        console.error('[Update Account Error]:', err);
        if (err.code === 'auth/requires-recent-login') {
          showToast('⚠️ Re-login required before changing email/password.');
          if (typeof window !== 'undefined' && window.alert) {
            window.alert(
              'Re-authentication Required:\nFor security, please log out and sign back in before modifying your email address or password.'
            );
          }
        } else {
          showToast(`⚠️ ${err.message || 'Update failed'}`);
        }
      } finally {
        setUpdatingAuth(false);
      }
    };

  const handleConfirmDeleteAccount = async () => {
    setDeletingAccount(true);
    const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';

    try {
      if (authToken) {
        await fetch(`${baseUrl}/auth/me`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${authToken}` },
        });
      }

      if (auth?.currentUser) {
        await deleteUser(auth.currentUser);
      }

      setUserDelVisible(false);
      Alert.alert('Account Deleted', 'Your account and data have been removed.');
      if (onLogout) onLogout();
    } catch (err: any) {
      if (err.code === 'auth/requires-recent-login') {
        Alert.alert(
          'Re-authentication Required',
          'For security, please log out and log back in before deleting your account.'
        );
      } else {
        Alert.alert('Deletion Error', err.message || 'Failed to delete account.');
      }
    } finally {
      setDeletingAccount(false);
    }
  };

  const handleHomeClick = () => {
    if (onNavigateHome) {
      onNavigateHome();
    } else if (onNavBack) {
      onNavBack();
    } else {
      showToast('Navigating Home');
    }
  };

  const handleBackClick = () => {
    if (onNavBack) {
      onNavBack();
    } else {
      showToast('Navigating Back');
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={colors.primary} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.root}>
      {toastMessage && (
        <Animated.View
          style={[styles.toastContainer, { transform: [{ translateY: toastAnim }] }]}
          pointerEvents="none"
        >
          <Text style={styles.toastText}>{toastMessage}</Text>
        </Animated.View>
      )}

      {/* Top Header Navigation with Back & Home Buttons */}
      <View style={styles.header}>
        <View style={styles.navButtonGroup}>
          <Pressable
            style={({ hovered }: any) => [styles.navBtn, hovered && styles.navBtnHover]}
            onPress={handleBackClick}
          >
            <Text style={styles.navBtnText}>‹ Back</Text>
          </Pressable>

          <Pressable
            style={({ hovered }: any) => [
              styles.navBtn,
              styles.homeBtn,
              hovered && styles.homeBtnHover,
            ]}
            onPress={handleHomeClick}
          >
            <Text style={styles.homeBtnText}>🏠 Home</Text>
          </Pressable>
        </View>

        <Text style={styles.headerTitle}>User Profile & Settings</Text>
        <View style={{ width: 40 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* SECTION 1: GAMING PREFERENCES (Database-Linked Badges) */}
        <View style={styles.card}>
          <Text style={styles.headingOne}>Your Preferences</Text>
          <Text style={styles.subText}>
            Vector personalizes discovery and playtime filters using these selections.
          </Text>

          {/* Platforms (Dynamic from SQL + Base Presets) */}
          <View style={styles.section}>
            <Text style={styles.headingTwo}>My Platforms</Text>
            <View style={styles.badgeWrapGroup}>
              {availablePlatforms.map((platform) => (
                <Badge
                  key={platform}
                  badgeLabel={platform}
                  selected={selectedPlatforms.includes(platform)}
                  onPress={() => togglePlatform(platform)}
                />
              ))}
            </View>
          </View>

          {/* Genres (Dynamic from SQL + Base Presets) */}
          <View style={styles.section}>
            <Text style={styles.headingTwo}>My Genres</Text>
            <View style={styles.badgeWrapGroup}>
              {availableGenres.map((genre) => (
                <Badge
                  key={genre}
                  badgeLabel={genre}
                  selected={selectedGenres.includes(genre)}
                  onPress={() => toggleGenre(genre)}
                />
              ))}
            </View>
          </View>

          {/* Preferred Difficulty */}
          <View style={styles.section}>
            <Text style={styles.headingTwo}>Preferred Difficulty</Text>
            <View style={styles.badgeWrapGroup}>
              {DIFFICULTY_OPTIONS.map((difficulty) => (
                <Badge
                  key={difficulty}
                  badgeLabel={difficulty}
                  selected={preferredDifficulty === difficulty}
                  onPress={() => setPreferredDifficulty(difficulty)}
                />
              ))}
            </View>
          </View>

          {/* Session Time Preferences */}
          <View style={styles.section}>
            <Text style={styles.headingTwo}>Time Per Session</Text>
            <View style={styles.badgeWrapGroup}>
              {TIME_OPTIONS.map((time) => (
                <Badge
                  key={time.label}
                  badgeLabel={time.label}
                  selected={availableTime === time.value}
                  onPress={() => setAvailableTime(time.value)}
                />
              ))}
            </View>
          </View>

          <Pressable
            style={({ hovered }: any) => [
              styles.primaryBtn,
              saveSuccess && styles.primaryBtnSuccess,
              hovered && !saveSuccess && styles.primaryBtnHover,
              savingPrefs && styles.btnDisabled,
            ]}
            onPress={handleSavePreferences}
            disabled={savingPrefs}
          >
            {savingPrefs ? (
              <ActivityIndicator color={colors.white} size="small" />
            ) : (
              <Text style={styles.primaryBtnText}>
                {saveSuccess ? '✓ Preferences Saved!' : 'Save Gaming Preferences'}
              </Text>
            )}
          </Pressable>
        </View>

        {/* SECTION 2: ACCOUNT SECURITY & DETAILS */}
        <View style={styles.card}>
          <Text style={styles.headingOne}>Account Details</Text>
          <Text style={styles.subText}>Manage your display name, email, and password.</Text>

          <View style={styles.nameRow}>
            <View style={styles.flexField}>
              <Text style={styles.fieldLabel}>First Name</Text>
              <TextInput
                style={styles.input}
                value={firstName}
                onChangeText={setFirstName}
                placeholder="First Name"
                placeholderTextColor={colors.textSubtle}
              />
            </View>
            <View style={styles.flexField}>
              <Text style={styles.fieldLabel}>Last Name</Text>
              <TextInput
                style={styles.input}
                value={lastName}
                onChangeText={setLastName}
                placeholder="Last Name"
                placeholderTextColor={colors.textSubtle}
              />
            </View>
          </View>

          <Text style={styles.fieldLabel}>Email Address</Text>
          <TextInput
            style={styles.input}
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            placeholder="user@example.com"
            placeholderTextColor={colors.textSubtle}
          />

          <Text style={styles.fieldLabel}>New Password (Optional)</Text>
          <TextInput
            style={styles.input}
            value={newPassword}
            onChangeText={setNewPassword}
            secureTextEntry
            autoCapitalize="none"
            placeholder="Leave blank to keep current password"
            placeholderTextColor={colors.textSubtle}
          />

          <Pressable
            style={({ hovered }: any) => [
              styles.secondaryBtn,
              updateSuccess && styles.primaryBtnSuccess,
              hovered && !updateSuccess && !updatingAuth && styles.secondaryBtnHover,
              updatingAuth && styles.btnDisabled,
            ]}
            onPress={handleUpdateIdentityAndSecurity}
            disabled={updatingAuth || updateSuccess}
          >
            {updatingAuth ? (
              <ActivityIndicator color={colors.white} size="small" />
            ) : (
              <Text style={[styles.secondaryBtnText, updateSuccess && { color: colors.white }]}>
                {updateSuccess ? '✓ Account Details Updated!' : 'Update Account Details'}
              </Text>
            )}
          </Pressable>
        </View>

        {/* SECTION 3: DANGER ZONE */}
        <View style={[styles.card, styles.dangerCard]}>
          <Text style={styles.dangerHeading}>Danger Zone</Text>
          <Text style={styles.dangerSubText}>
            Permanently delete your profile, preferences, and all saved backlog entries. This
            action cannot be undone.
          </Text>

          <Badge
            badgeType="danger"
            badgeLabel="Delete Account?"
            onPress={() => setUserDelVisible(true)}
          />
        </View>
      </ScrollView>

      {/* Account Deletion Confirmation Modal */}
      <Modal visible={userDelVisible} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Confirm Account Deletion</Text>
            <Text style={styles.modalBody}>
              Are you sure you want to permanently delete your account? All saved games, ratings,
              and recommendations will be removed immediately from the database.
            </Text>

            <View style={styles.modalActionsRow}>
              <Pressable
                style={styles.cancelBtn}
                onPress={() => setUserDelVisible(false)}
                disabled={deletingAccount}
              >
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </Pressable>

              <Pressable
                style={[styles.confirmDeleteBtn, deletingAccount && styles.btnDisabled]}
                onPress={handleConfirmDeleteAccount}
                disabled={deletingAccount}
              >
                {deletingAccount ? (
                  <ActivityIndicator color={colors.white} size="small" />
                ) : (
                  <Text style={styles.confirmDeleteText}>Delete Forever</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
  },
  loadingContainer: {
    flex: 1,
    backgroundColor: colors.background,
    justifyContent: 'center',
    alignItems: 'center',
  },
  toastContainer: {
    position: 'absolute',
    top: 0,
    left: '50%',
    marginLeft: -160,
    width: 320,
    backgroundColor: colors.successBackground,
    borderColor: colors.success,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 16,
    zIndex: 999,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 8px 16px rgba(0, 0, 0, 0.4)',
  } as any,
  toastText: {
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: '700',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.surface,
    backgroundColor: colors.sidebarBackground,
  },
  navButtonGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  navBtn: {
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 8,
    cursor: 'pointer',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  } as any,
  navBtnHover: {
    backgroundColor: colors.surfaceHover,
    borderColor: colors.linkText,
  } as any,
  navBtnText: {
    color: colors.linkText,
    fontSize: 13,
    fontWeight: '600',
  },
  homeBtn: {
    backgroundColor: colors.primarySubtle,
    borderColor: colors.primaryLight,
  },
  homeBtnHover: {
    backgroundColor: colors.primarySubtleHover,
  } as any,
  homeBtnText: {
    color: colors.badgeText,
    fontSize: 13,
    fontWeight: '600',
  },
  headerTitle: {
    color: colors.textPrimary,
    fontSize: 17,
    fontWeight: '700',
  },
  scrollContent: {
    padding: 20,
    gap: 20,
    maxWidth: 720,
    width: '100%',
    alignSelf: 'center',
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 20,
  },
  headingOne: {
    fontSize: 20,
    color: colors.textPrimary,
    fontWeight: 'bold',
  },
  headingTwo: {
    fontSize: 15,
    color: colors.textBody,
    fontWeight: '700',
    marginBottom: 8,
  },
  subText: {
    color: colors.textMuted,
    fontSize: 12,
    marginTop: 4,
    marginBottom: 16,
    lineHeight: 18,
  },
  section: {
    marginBottom: 18,
  },
  badgeWrapGroup: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  nameRow: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 10,
  },
  flexField: {
    flex: 1,
  },
  fieldLabel: {
    color: colors.textBody,
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
    marginTop: 4,
  },
  input: {
    backgroundColor: colors.surfaceModal,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: colors.textPrimary,
    fontSize: 13,
    marginBottom: 12,
  },
  primaryBtn: {
    backgroundColor: colors.primary,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  primaryBtnHover: {
    backgroundColor: colors.primaryHover,
    transform: [{ translateY: -1 }],
  } as any,
  primaryBtnSuccess: {
    backgroundColor: colors.success,
  },
  primaryBtnText: {
    color: colors.white,
    fontWeight: '700',
    fontSize: 13,
  },
  secondaryBtn: {
    backgroundColor: colors.surfaceModal,
    borderWidth: 1,
    borderColor: colors.borderLight,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  secondaryBtnHover: {
    backgroundColor: colors.surfaceHover,
    borderColor: colors.linkText,
    transform: [{ translateY: -1 }],
  } as any,
  secondaryBtnText: {
    color: colors.textPrimary,
    fontWeight: '600',
    fontSize: 13,
  },
  btnDisabled: {
    opacity: 0.6,
  },
  dangerCard: {
    backgroundColor: 'rgba(127, 29, 29, 0.1)',
    borderColor: colors.dangerBg,
  },
  dangerHeading: {
    fontSize: 18,
    color: colors.danger,
    fontWeight: 'bold',
  },
  dangerSubText: {
    color: colors.dangerText,
    fontSize: 12,
    marginTop: 4,
    marginBottom: 16,
    lineHeight: 18,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: colors.overlayModal,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: colors.surfaceModal,
    borderRadius: 14,
    padding: 22,
    borderWidth: 1,
    borderColor: colors.border,
  },
  modalTitle: {
    color: colors.danger,
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 8,
  },
  modalBody: {
    color: colors.textBody,
    fontSize: 13,
    lineHeight: 20,
    marginBottom: 20,
  },
  modalActionsRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
  },
  cancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 8,
    backgroundColor: colors.surface,
  },
  cancelBtnText: {
    color: colors.textPrimary,
    fontSize: 13,
    fontWeight: '600',
  },
  confirmDeleteBtn: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 8,
    backgroundColor: colors.danger,
  },
  confirmDeleteText: {
    color: colors.white,
    fontSize: 13,
    fontWeight: '700',
  },
});
