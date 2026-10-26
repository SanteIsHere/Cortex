// frontend/src/components/AuthModal.tsx
import React, { useState, useRef } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
  Pressable,
} from 'react-native';
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  GoogleAuthProvider,
  updateProfile,
} from 'firebase/auth';
import { auth } from '../services/firebase';
import { colors } from '../themes/colors';

interface AuthModalProps {
  visible: boolean;
  onClose: () => void;
  onLoginSuccess: (token: string, userName?: string) => void;
  onAdminLogin?: () => void;
  onAdminDirectAuth?: (token: string, displayName: string) => Promise<boolean>;
}

export default function AuthModal({
  visible,
  onClose,
  onLoginSuccess,
  onAdminLogin,
  onAdminDirectAuth,
}: AuthModalProps) {
  const [isRegister, setIsRegister] = useState<boolean>(false);
  const [firstName, setFirstName] = useState<string>('');
  const [lastName, setLastName] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [googleLoading, setGoogleLoading] = useState<boolean>(false);
  const [adminLoading, setAdminLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const lastNameRef = useRef<TextInput>(null);
  const emailRef = useRef<TextInput>(null);
  const passwordRef = useRef<TextInput>(null);

  const syncAndComplete = async (token: string, fName: string, lName: string) => {
    const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
    let finalDisplayName = `${fName} ${lName}`.trim() || 'Gamer';

    try {
      const syncRes = await fetch(`${baseUrl}/auth/sync`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          first_name: fName.trim(),
          last_name: lName.trim(),
        }),
      });

      if (syncRes.ok) {
        const syncData = await syncRes.json();
        if (syncData.user?.first_name) {
          finalDisplayName = `${syncData.user.first_name} ${syncData.user.last_name || ''}`.trim();
        }
      }
    } catch (syncErr) {
      console.warn('[AuthModal] Failed to reach backend sync endpoint:', syncErr);
    }

    onLoginSuccess(token, finalDisplayName);
    onClose();
  };

  const handleSubmit = async () => {
    if (loading || googleLoading || adminLoading) return;

    const trimmedEmail = email.trim();
    const trimmedPassword = password.trim();
    const trimmedFirst = firstName.trim();
    const trimmedLast = lastName.trim();

    if (isRegister && (!trimmedFirst || !trimmedLast)) {
      setErrorMessage('Please enter both your first and last name.');
      return;
    }

    if (!trimmedEmail || !trimmedPassword) {
      setErrorMessage('Please enter both your email and password.');
      return;
    }

    if (!auth) {
      setErrorMessage('Firebase is not configured. Verify EXPO_PUBLIC_FIREBASE_API_KEY in frontend/.env');
      return;
    }

    setLoading(true);
    setErrorMessage(null);

    try {
      let userCredential;
      if (isRegister) {
        userCredential = await createUserWithEmailAndPassword(auth, trimmedEmail, trimmedPassword);
        await updateProfile(userCredential.user, {
          displayName: `${trimmedFirst} ${trimmedLast}`,
        });
      } else {
        userCredential = await signInWithEmailAndPassword(auth, trimmedEmail, trimmedPassword);
      }

      const token = await userCredential.user.getIdToken();

      const resolvedFirst = isRegister
        ? trimmedFirst
        : userCredential.user.displayName?.split(' ')[0] || '';
      const resolvedLast = isRegister
        ? trimmedLast
        : userCredential.user.displayName?.split(' ').slice(1).join(' ') || '';

      await syncAndComplete(token, resolvedFirst, resolvedLast);
    } catch (err: any) {
      let message = err.message || 'Authentication failed.';
      if (
        err.code === 'auth/invalid-credential' ||
        err.code === 'auth/wrong-password' ||
        err.code === 'auth/user-not-found'
      ) {
        message = 'Invalid email or password.';
      } else if (err.code === 'auth/email-already-in-use') {
        message = 'An account with this email already exists.';
      } else if (err.code === 'auth/weak-password') {
        message = 'Password should be at least 6 characters.';
      } else if (err.code === 'auth/invalid-email') {
        message = 'Please provide a valid email address.';
      }
      setErrorMessage(message);
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    if (!auth) {
      setErrorMessage('Firebase is not configured. Verify EXPO_PUBLIC_FIREBASE_API_KEY in frontend/.env');
      return;
    }

    setGoogleLoading(true);
    setErrorMessage(null);

    try {
      const provider = new GoogleAuthProvider();
      const result = await signInWithPopup(auth, provider);
      const token = await result.user.getIdToken();

      const nameParts = (result.user.displayName || '').trim().split(' ');
      const gFirst = nameParts[0] || 'Gamer';
      const gLast = nameParts.slice(1).join(' ') || 'User';

      await syncAndComplete(token, gFirst, gLast);
    } catch (err: any) {
      console.error('Google Sign-In Error:', err);
      if (err.code === 'auth/popup-closed-by-user') {
        setErrorMessage('Google Sign-In was cancelled.');
      } else if (err.code === 'auth/cancelled-popup-request') {
        setErrorMessage('Another sign-in window is already open.');
      } else {
        setErrorMessage(err.message || 'Failed to authenticate with Google.');
      }
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleAdminSubmit = async () => {
    const trimmedEmail = email.trim();
    const trimmedPassword = password.trim();

    if (!trimmedEmail && !trimmedPassword && onAdminLogin) {
      onAdminLogin();
      return;
    }

    if (!trimmedEmail || !trimmedPassword) {
      setErrorMessage('Enter your admin email and password to access diagnostics.');
      return;
    }

    if (!auth) {
      setErrorMessage('Firebase is not configured. Verify EXPO_PUBLIC_FIREBASE_API_KEY in frontend/.env');
      return;
    }

    setAdminLoading(true);
    setErrorMessage(null);

    try {
      const userCredential = await signInWithEmailAndPassword(auth, trimmedEmail, trimmedPassword);
      const token = await userCredential.user.getIdToken();
      const displayName = userCredential.user.displayName || 'Admin';

      if (onAdminDirectAuth) {
        const isAuthorized = await onAdminDirectAuth(token, displayName);
        if (!isAuthorized) {
          setErrorMessage('Access Denied: Account lacks administrative privileges.');
          return;
        }
      }
      onClose();
    } catch (err: any) {
      let message = err.message || 'Admin authentication failed.';
      if (
        err.code === 'auth/invalid-credential' ||
        err.code === 'auth/wrong-password' ||
        err.code === 'auth/user-not-found'
      ) {
        message = 'Invalid admin email or password.';
      }
      setErrorMessage(message);
    } finally {
      setAdminLoading(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
          <View style={styles.headerRow}>
            <Text style={styles.brandTitle}>{isRegister ? 'Create Account' : 'Welcome Back'}</Text>
            <Pressable
              style={({ hovered }: any) => [
                styles.modalCloseBtn,
                hovered && styles.modalCloseBtnHover,
              ]}
              onPress={onClose}
            >
              <Text style={styles.modalCloseText}>✕</Text>
            </Pressable>
          </View>

          <Text style={styles.brandSub}>
            {isRegister
              ? 'Sign up to build and track your game backlogs.'
              : 'Sign in to access your personal library and saved recommendations.'}
          </Text>

          {errorMessage && <Text style={styles.errorText}>{errorMessage}</Text>}

          {isRegister && (
            <View style={styles.nameRow}>
              <View style={styles.nameField}>
                <Text style={styles.label}>First Name</Text>
                <TextInput
                  style={styles.input}
                  placeholder="John"
                  placeholderTextColor={colors.textSubtle}
                  value={firstName}
                  onChangeText={setFirstName}
                  returnKeyType="next"
                  onSubmitEditing={() => lastNameRef.current?.focus()}
                />
              </View>
              <View style={styles.nameField}>
                <Text style={styles.label}>Last Name</Text>
                <TextInput
                  ref={lastNameRef}
                  style={styles.input}
                  placeholder="Doe"
                  placeholderTextColor={colors.textSubtle}
                  value={lastName}
                  onChangeText={setLastName}
                  returnKeyType="next"
                  onSubmitEditing={() => emailRef.current?.focus()}
                />
              </View>
            </View>
          )}

          <Text style={styles.label}>Email</Text>
          <TextInput
            ref={emailRef}
            style={styles.input}
            placeholder="user@example.com"
            placeholderTextColor={colors.textSubtle}
            autoCapitalize="none"
            keyboardType="email-address"
            value={email}
            onChangeText={setEmail}
            returnKeyType={password.trim().length > 0 ? 'go' : 'next'}
            onSubmitEditing={() => {
              if (password.trim().length > 0) {
                handleSubmit();
              } else {
                passwordRef.current?.focus();
              }
            }}
          />

          <Text style={styles.label}>Password</Text>
          <TextInput
            ref={passwordRef}
            style={styles.input}
            placeholder="••••••••••••"
            placeholderTextColor={colors.textSubtle}
            secureTextEntry
            autoCapitalize="none"
            value={password}
            onChangeText={setPassword}
            returnKeyType="go"
            onSubmitEditing={handleSubmit}
          />

          <Pressable
            style={({ hovered }: any) => [
              styles.primaryBtn,
              hovered && styles.primaryBtnHover,
            ]}
            onPress={handleSubmit}
            disabled={loading || googleLoading || adminLoading}
          >
            {loading ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <Text style={styles.primaryBtnText}>{isRegister ? 'Sign Up' : 'Sign In'}</Text>
            )}
          </Pressable>

          <View style={styles.dividerRow}>
            <View style={styles.dividerLine} />
            <Text style={styles.dividerText}>OR</Text>
            <View style={styles.dividerLine} />
          </View>

          <Pressable
            style={({ hovered }: any) => [
              styles.googleBtn,
              hovered && styles.googleBtnHover,
            ]}
            onPress={handleGoogleSignIn}
            disabled={loading || googleLoading || adminLoading}
          >
            {googleLoading ? (
              <ActivityIndicator color={colors.textPrimary} size="small" />
            ) : (
              <View style={styles.googleBtnInner}>
                <Text style={styles.googleIconText}>G</Text>
                <Text style={styles.googleBtnText}>Continue with Google</Text>
              </View>
            )}
          </Pressable>

          <View style={styles.footerRow}>
            <TouchableOpacity
              onPress={() => {
                setIsRegister(!isRegister);
                setErrorMessage(null);
              }}
            >
              <Text style={styles.switchText}>
                {isRegister ? 'Already have an account? ' : "Don't have an account? "}
                <Text style={styles.highlightText}>{isRegister ? 'Sign In' : 'Register'}</Text>
              </Text>
            </TouchableOpacity>
          </View>

          <Pressable
            style={({ hovered }: any) => [
              styles.adminBtn,
              hovered && styles.adminBtnHover,
            ]}
            onPress={handleAdminSubmit}
            disabled={loading || googleLoading || adminLoading}
          >
            {adminLoading ? (
              <ActivityIndicator color={colors.badgeText} size="small" />
            ) : (
              <Text style={styles.adminBtnText}>⚙️ Admin / Diagnostics Login</Text>
            )}
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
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
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 24,
    shadowColor: '#000',
    shadowOpacity: 0.5,
    shadowRadius: 15,
    elevation: 10,
  },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  brandTitle: { fontSize: 20, fontWeight: 'bold', color: colors.textPrimary },
  modalCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.surface,
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  modalCloseBtnHover: {
    backgroundColor: colors.danger,
    transform: [{ scale: 1.15 }],
  } as any,
  modalCloseText: { color: colors.textPrimary, fontSize: 14, fontWeight: 'bold' },
  brandSub: { color: colors.textMuted, fontSize: 12, marginTop: 4, marginBottom: 14 },
  errorText: { color: colors.danger, fontSize: 12, marginBottom: 10, textAlign: 'center' },
  nameRow: {
    flexDirection: 'row',
    gap: 10,
  },
  nameField: {
    flex: 1,
  },
  label: { color: colors.textBody, fontSize: 12, fontWeight: '600', marginBottom: 6, marginTop: 6 },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: colors.textPrimary,
    fontSize: 14,
    marginBottom: 6,
  },
  primaryBtn: {
    backgroundColor: colors.primary,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
    marginTop: 12,
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  primaryBtnHover: {
    backgroundColor: colors.primaryHover,
    transform: [{ translateY: -1 }],
  } as any,
  primaryBtnText: { color: colors.white, fontWeight: '700', fontSize: 14 },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 14,
    gap: 10,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: colors.border,
  },
  dividerText: {
    color: colors.textSubtle,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  googleBtn: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderLight,
    paddingVertical: 11,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  googleBtnHover: {
    borderColor: colors.linkText,
    backgroundColor: colors.surfaceHover,
    transform: [{ translateY: -1 }],
  } as any,
  googleBtnInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  googleIconText: {
    color: colors.accentSky,
    fontWeight: 'bold',
    fontSize: 15,
  },
  googleBtnText: {
    color: colors.textPrimary,
    fontWeight: '600',
    fontSize: 13,
  },
  footerRow: { alignItems: 'center', marginTop: 16 },
  switchText: { color: colors.textMuted, fontSize: 12 },
  highlightText: { color: colors.linkText, fontWeight: 'bold' },
  adminBtn: {
    marginTop: 14,
    paddingVertical: 9,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.primaryHover,
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  adminBtnHover: {
    backgroundColor: colors.primarySubtle,
    borderColor: colors.linkText,
  } as any,
  adminBtnText: {
    color: colors.badgeText,
    fontSize: 12,
    fontWeight: '700',
  },
});
