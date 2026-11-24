import React, { useState, useRef, useEffect } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
  Pressable,
  Platform,
} from 'react-native';
import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  signInWithCredential,
  GoogleAuthProvider,
  updateProfile,
} from 'firebase/auth';
import { auth } from '../services/firebase';
import { colors } from '../themes/colors';
import { RequestInterrupted, RequestScope, type RequestAttempt } from '../services/boundedRequest';
import { synchronizeLogin } from '../services/chatLogin';
import { API_BASE_URL } from '../services/apiConfig';
import { useNativeGoogleSignIn } from '../services/nativeGoogleSignIn';

interface AuthModalProps {
  visible: boolean;
  onClose: () => void;
  onLoginSuccess: (token: string, userName: string | undefined, uid: string) => void;
  onAuthAttemptStart?: () => void;
  onAuthAttemptEnd?: () => void;
}

export default function AuthModal({
  visible,
  onClose,
  onLoginSuccess,
  onAuthAttemptStart,
  onAuthAttemptEnd,
}: AuthModalProps) {
  const [isRegister, setIsRegister] = useState<boolean>(false);
  const [firstName, setFirstName] = useState<string>('');
  const [lastName, setLastName] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [googleLoading, setGoogleLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const authAttemptActive = useRef(false);
  const requests = useRef(new RequestScope());
  const lastNameRef = useRef<TextInput>(null);
  const emailRef = useRef<TextInput>(null);
  const passwordRef = useRef<TextInput>(null);
  const promptNativeGoogle = useNativeGoogleSignIn();

  const beginAttempt = () => {
    const attempt = requests.current.begin();
    authAttemptActive.current = true; onAuthAttemptStart?.(); return attempt;
  };
  const releaseAttempt = () => {
    authAttemptActive.current = false;
    setLoading(false); setGoogleLoading(false); onAuthAttemptEnd?.();
  };
  const finishAttempt = (attempt: RequestAttempt) => { if (requests.current.finish(attempt)) releaseAttempt(); };
  const cancelAttempt = () => { if (requests.current.cancel()) releaseAttempt(); };
  const cancelAndClose = () => { cancelAttempt(); onClose(); };
  useEffect(() => { if (!visible) cancelAttempt(); }, [visible]);
  useEffect(() => () => { if (requests.current.cancel()) onAuthAttemptEnd?.(); }, []);

  const syncAndComplete = async (token: string, fName: string, lName: string, uid: string, attempt: RequestAttempt) => {
    const baseUrl = API_BASE_URL;
    await synchronizeLogin(async signal => {
      const response = await fetch(`${baseUrl}/auth/sync`, {
        method: 'POST', signal, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ first_name: fName.trim(), last_name: lName.trim() }),
      });
      if (!response.ok) throw new Error('Account synchronization failed. Please retry signing in.');
      const data = await response.json();
      if (!data.user) throw new Error('Account synchronization could not be confirmed. Please retry.');
      return data.user.first_name ? `${data.user.first_name} ${data.user.last_name || ''}`.trim()
        : `${fName} ${lName}`.trim() || 'Gamer';
    }, () => requests.current.current(attempt) && auth?.currentUser?.uid === uid, displayName => {
      onLoginSuccess(token, displayName, uid);
      onClose();
    }, { signal: attempt.signal });
  };

  const handleSubmit = async () => {
    if (authAttemptActive.current || loading || googleLoading) return;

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

    const attempt = beginAttempt();
    setLoading(true);
    setErrorMessage(null);

    try {
      let userCredential;
      if (isRegister) {
        userCredential = await createUserWithEmailAndPassword(auth, trimmedEmail, trimmedPassword);
        if (!requests.current.current(attempt)) return;
        await updateProfile(userCredential.user, {
          displayName: `${trimmedFirst} ${trimmedLast}`,
        });
      } else {
        userCredential = await signInWithEmailAndPassword(auth, trimmedEmail, trimmedPassword);
      }

      if (!requests.current.current(attempt)) return;
      const token = await userCredential.user.getIdToken();
      if (!requests.current.current(attempt)) return;

      const resolvedFirst = isRegister
        ? trimmedFirst
        : userCredential.user.displayName?.split(' ')[0] || '';
      const resolvedLast = isRegister
        ? trimmedLast
        : userCredential.user.displayName?.split(' ').slice(1).join(' ') || '';

      await syncAndComplete(token, resolvedFirst, resolvedLast, userCredential.user.uid, attempt);
    } catch (err: any) {
      if (!requests.current.current(attempt)) return;
      let message = err instanceof RequestInterrupted ? 'Account synchronization timed out. It may have completed; sign in again to verify.' : err.message || 'Authentication failed.';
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
      finishAttempt(attempt);
    }
  };

  const handleGoogleSignIn = async () => {
    if (authAttemptActive.current || loading || googleLoading) return;
    if (!auth) {
      setErrorMessage('Firebase is not configured. Verify EXPO_PUBLIC_FIREBASE_API_KEY in frontend/.env');
      return;
    }

    const attempt = beginAttempt();
    setGoogleLoading(true);
    setErrorMessage(null);

    try {
      let result;
      if (Platform.OS === 'web') {
        result = await signInWithPopup(auth, new GoogleAuthProvider());
      } else {
        // signInWithPopup is web-only; on native, get an ID token from Google first.
        if (!promptNativeGoogle) {
          setErrorMessage('Google Sign-In is not available on this device yet. Use email and password instead.');
          return;
        }
        const google = await promptNativeGoogle();
        if (!requests.current.current(attempt)) return;
        if (google.type === 'cancel') {
          setErrorMessage('Google Sign-In was cancelled.');
          return;
        }
        if (google.type === 'error') {
          setErrorMessage(google.message);
          return;
        }
        result = await signInWithCredential(auth, GoogleAuthProvider.credential(google.idToken));
      }
      if (!requests.current.current(attempt)) return;
      const token = await result.user.getIdToken();
      if (!requests.current.current(attempt)) return;

      const nameParts = (result.user.displayName || '').trim().split(' ');
      const gFirst = nameParts[0] || 'Gamer';
      const gLast = nameParts.slice(1).join(' ') || 'User';

      await syncAndComplete(token, gFirst, gLast, result.user.uid, attempt);
    } catch (err: any) {
      if (!requests.current.current(attempt)) return;
      if (err instanceof RequestInterrupted) { setErrorMessage('Account synchronization timed out. It may have completed; sign in again to verify.'); return; }
      console.error('Google Sign-In Error:', err);
      if (err.code === 'auth/popup-closed-by-user') {
        setErrorMessage('Google Sign-In was cancelled.');
      } else {
        setErrorMessage(err.message || 'Failed to authenticate with Google.');
      }
    } finally {
      finishAttempt(attempt);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={cancelAndClose}>
      <Pressable accessible={false} focusable={false} style={styles.backdrop} onPress={cancelAndClose}>
        <Pressable accessible={false} focusable={false} style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
          <View style={styles.headerRow}>
            <Text accessibilityRole="header" style={styles.brandTitle}>{isRegister ? 'Create Account' : 'Welcome Back'}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              style={({ hovered }: any) => [
                styles.modalCloseBtn,
                hovered && styles.modalCloseBtnHover,
              ]}
              onPress={cancelAndClose}
            >
              <Text style={styles.modalCloseText}>✕</Text>
            </Pressable>
          </View>

          <Text style={styles.brandSub}>
            {isRegister
              ? 'Sign up to build and track your game backlogs.'
              : 'Sign in to access your personal library and saved recommendations.'}
          </Text>

          {errorMessage && <Text accessibilityRole="alert" style={styles.errorText}>{errorMessage}</Text>}

          {isRegister && (
            <View style={styles.nameRow}>
              <View style={styles.nameField}>
                <Text style={styles.label}>First Name</Text>
                <TextInput
                  accessibilityLabel="First Name"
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
                  accessibilityLabel="Last Name"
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
            accessibilityLabel="Email"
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
            accessibilityLabel="Password"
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
            accessibilityRole="button"
            style={({ hovered }: any) => [
              styles.primaryBtn,
              hovered && styles.primaryBtnHover,
            ]}
            onPress={handleSubmit}
            disabled={loading || googleLoading}
          >
            {loading ? (
              <ActivityIndicator accessibilityLabel="Loading" color={colors.white} />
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
            accessibilityRole="button"
            style={({ hovered }: any) => [
              styles.googleBtn,
              hovered && styles.googleBtnHover,
            ]}
            accessibilityLabel="Continue with Google"
            onPress={handleGoogleSignIn}
            disabled={loading || googleLoading}
          >
            {googleLoading ? (
              <ActivityIndicator accessibilityLabel="Loading" color={colors.textPrimary} size="small" />
            ) : (
              <View style={styles.googleBtnInner}>
                <Text style={styles.googleIconText}>G</Text>
                <Text style={styles.googleBtnText}>Continue with Google</Text>
              </View>
            )}
          </Pressable>

          <View style={styles.footerRow}>
            <TouchableOpacity
              accessibilityRole="button"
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
  },
  modalCloseBtnHover: {
    backgroundColor: colors.danger,
    transform: [{ scale: 1.15 }],
  },
  modalCloseText: { color: colors.textPrimary, fontSize: 14, fontWeight: 'bold' },
  brandSub: { color: colors.textMuted, fontSize: 12, marginTop: 4, marginBottom: 14 },
  errorText: { color: colors.danger, fontSize: 12, marginBottom: 10, textAlign: 'center' },
  nameRow: { flexDirection: 'row', gap: 10 },
  nameField: { flex: 1 },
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
  },
  primaryBtnHover: {
    backgroundColor: colors.primaryHover,
    transform: [{ translateY: -1 }],
  },
  primaryBtnText: { color: colors.white, fontWeight: '700', fontSize: 14 },
  dividerRow: { flexDirection: 'row', alignItems: 'center', marginVertical: 14, gap: 10 },
  dividerLine: { flex: 1, height: 1, backgroundColor: colors.border },
  dividerText: { color: colors.textSubtle, fontSize: 11, fontWeight: '700', letterSpacing: 0.5 },
  googleBtn: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderLight,
    paddingVertical: 11,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  googleBtnHover: {
    borderColor: colors.linkText,
    backgroundColor: colors.surfaceHover,
    transform: [{ translateY: -1 }],
  },
  googleBtnInner: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  googleIconText: { color: colors.accentSky, fontWeight: 'bold', fontSize: 15 },
  googleBtnText: { color: colors.textPrimary, fontWeight: '600', fontSize: 13 },
  footerRow: { alignItems: 'center', marginTop: 16 },
  switchText: { color: colors.textMuted, fontSize: 12 },
  highlightText: { color: colors.linkText, fontWeight: 'bold' },
});
