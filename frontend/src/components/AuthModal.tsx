// frontend/src/components/AuthModal.tsx
import React, { useState } from 'react';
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
} from 'firebase/auth';
import { auth } from '../services/firebase';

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
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [googleLoading, setGoogleLoading] = useState<boolean>(false);
  const [adminLoading, setAdminLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Sync user record with MySQL backend and complete standard login
  const syncAndComplete = async (token: string, preferredName: string) => {
    const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
    let finalName = preferredName;

    try {
      const syncRes = await fetch(`${baseUrl}/auth/sync`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          first_name: preferredName.split(' ')[0] || preferredName,
          last_name: preferredName.split(' ')[1] || 'User',
        }),
      });

      if (syncRes.ok) {
        const syncData = await syncRes.json();
        if (syncData.user?.first_name) {
          finalName = `${syncData.user.first_name} ${syncData.user.last_name || ''}`.trim();
        }
      }
    } catch (syncErr) {
      console.warn('MySQL profile sync warning:', syncErr);
    }

    onLoginSuccess(token, finalName);
    onClose();
  };

  // Standard Email/Password Submission
  const handleSubmit = async () => {
    const trimmedEmail = email.trim();
    const trimmedPassword = password.trim();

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
      } else {
        userCredential = await signInWithEmailAndPassword(auth, trimmedEmail, trimmedPassword);
      }

      const token = await userCredential.user.getIdToken();
      const displayName =
        userCredential.user.displayName ||
        (trimmedEmail.split('@')[0] === 'testuser' ? 'Test User' : trimmedEmail.split('@')[0]);

      await syncAndComplete(token, displayName);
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

  // Admin-gated submission handler
  const handleAdminSubmit = async () => {
    const trimmedEmail = email.trim();
    const trimmedPassword = password.trim();

    // If an authenticated session is already active and fields are blank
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
      const displayName =
        userCredential.user.displayName ||
        (trimmedEmail.split('@')[0] === 'testuser' ? 'Test User' : trimmedEmail.split('@')[0]);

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

  // Google OAuth 2.0 Sign-In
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
      const displayName = result.user.displayName || result.user.email?.split('@')[0] || 'Gamer';

      await syncAndComplete(token, displayName);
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

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
          {/* Header Row */}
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

          {/* Form Inputs */}
          <Text style={styles.label}>Email</Text>
          <TextInput
            style={styles.input}
            placeholder="user@example.com"
            placeholderTextColor="#64748B"
            autoCapitalize="none"
            keyboardType="email-address"
            value={email}
            onChangeText={setEmail}
          />

          <Text style={styles.label}>Password</Text>
          <TextInput
            style={styles.input}
            placeholder="••••••••••••"
            placeholderTextColor="#64748B"
            secureTextEntry
            autoCapitalize="none"
            value={password}
            onChangeText={setPassword}
          />

          {/* Primary Action Button (Sign In / Register) */}
          <Pressable
            style={({ hovered }: any) => [
              styles.primaryBtn,
              hovered && styles.primaryBtnHover,
            ]}
            onPress={handleSubmit}
            disabled={loading || googleLoading || adminLoading}
          >
            {loading ? (
              <ActivityIndicator color="#FFF" />
            ) : (
              <Text style={styles.primaryBtnText}>{isRegister ? 'Sign Up' : 'Sign In'}</Text>
            )}
          </Pressable>

          {/* Divider */}
          <View style={styles.dividerRow}>
            <View style={styles.dividerLine} />
            <Text style={styles.dividerText}>OR</Text>
            <View style={styles.dividerLine} />
          </View>

          {/* Google OAuth Button */}
          <Pressable
            style={({ hovered }: any) => [
              styles.googleBtn,
              hovered && styles.googleBtnHover,
            ]}
            onPress={handleGoogleSignIn}
            disabled={loading || googleLoading || adminLoading}
          >
            {googleLoading ? (
              <ActivityIndicator color="#F8FAFC" size="small" />
            ) : (
              <View style={styles.googleBtnInner}>
                <Text style={styles.googleIconText}>G</Text>
                <Text style={styles.googleBtnText}>Continue with Google</Text>
              </View>
            )}
          </Pressable>

          {/* Switch Mode Link */}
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

          {/* Admin Diagnostics Link (Gated) */}
          <Pressable
            style={({ hovered }: any) => [
              styles.adminBtn,
              hovered && styles.adminBtnHover,
            ]}
            onPress={handleAdminSubmit}
            disabled={loading || googleLoading || adminLoading}
          >
            {adminLoading ? (
              <ActivityIndicator color="#C7D2FE" size="small" />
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
    backgroundColor: 'rgba(5, 8, 15, 0.75)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: '#0F172A',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#334155',
    padding: 24,
    shadowColor: '#000',
    shadowOpacity: 0.5,
    shadowRadius: 15,
    elevation: 10,
  },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  brandTitle: { fontSize: 20, fontWeight: 'bold', color: '#F8FAFC' },
  modalCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#1E293B',
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  modalCloseBtnHover: {
    backgroundColor: '#EF4444',
    transform: [{ scale: 1.15 }],
  } as any,
  modalCloseText: { color: '#F8FAFC', fontSize: 14, fontWeight: 'bold' },
  brandSub: { color: '#94A3B8', fontSize: 12, marginTop: 4, marginBottom: 14 },
  errorText: { color: '#EF4444', fontSize: 12, marginBottom: 10, textAlign: 'center' },
  label: { color: '#CBD5E1', fontSize: 12, fontWeight: '600', marginBottom: 6, marginTop: 6 },
  input: {
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: '#F8FAFC',
    fontSize: 14,
    marginBottom: 6,
  },
  primaryBtn: {
    backgroundColor: '#4F46E5',
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
    marginTop: 12,
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  primaryBtnHover: {
    backgroundColor: '#4338CA',
    transform: [{ translateY: -1 }],
  } as any,
  primaryBtnText: { color: '#FFF', fontWeight: '700', fontSize: 14 },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginVertical: 14,
    gap: 10,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: '#334155',
  },
  dividerText: {
    color: '#64748B',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  googleBtn: {
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#475569',
    paddingVertical: 11,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  googleBtnHover: {
    borderColor: '#818CF8',
    backgroundColor: '#243247',
    transform: [{ translateY: -1 }],
  } as any,
  googleBtnInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  googleIconText: {
    color: '#38BDF8',
    fontWeight: 'bold',
    fontSize: 15,
  },
  googleBtnText: {
    color: '#F8FAFC',
    fontWeight: '600',
    fontSize: 13,
  },
  footerRow: { alignItems: 'center', marginTop: 16 },
  switchText: { color: '#94A3B8', fontSize: 12 },
  highlightText: { color: '#818CF8', fontWeight: 'bold' },
  adminBtn: {
    marginTop: 14,
    paddingVertical: 9,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#4338CA',
    cursor: 'pointer',
    transitionDuration: '150ms',
  } as any,
  adminBtnHover: {
    backgroundColor: '#312E81',
    borderColor: '#818CF8',
  } as any,
  adminBtnText: {
    color: '#C7D2FE',
    fontSize: 12,
    fontWeight: '700',
  },
});
