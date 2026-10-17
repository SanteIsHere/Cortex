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
} from 'firebase/auth';
import { auth } from '../services/firebase';

interface AuthModalProps {
  visible: boolean;
  onClose: () => void;
  onLoginSuccess: (token: string, userName?: string) => void;
}

export default function AuthModal({ visible, onClose, onLoginSuccess }: AuthModalProps) {
  const [isRegister, setIsRegister] = useState<boolean>(false);
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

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
      const displayName = userCredential.user.displayName || (trimmedEmail.split('@')[0] === 'testuser' ? 'Test User' : trimmedEmail.split('@')[0]);

      const baseUrl = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:5000/api';
      const syncRes = await fetch(`${baseUrl}/auth/sync`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          first_name: displayName.split(' ')[0] || displayName,
          last_name: displayName.split(' ')[1] || 'User',
        }),
      });

      let finalName = displayName;
      if (syncRes.ok) {
        const syncData = await syncRes.json();
        if (syncData.user?.first_name) {
          finalName = `${syncData.user.first_name} ${syncData.user.last_name || ''}`.trim();
        }
      }

      onLoginSuccess(token, finalName);
      onClose();
    } catch (err: any) {
      let message = err.message || 'Authentication failed.';
      if (err.code === 'auth/invalid-credential' || err.code === 'auth/wrong-password' || err.code === 'auth/user-not-found') {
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

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
          <View style={styles.headerRow}>
            <Text style={styles.brandTitle}>{isRegister ? 'Create Account' : 'Welcome Back'}</Text>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Text style={styles.closeText}>✕</Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.brandSub}>
            {isRegister
              ? 'Sign up to build and track your game backlogs.'
              : 'Sign in to access your personal library and saved recommendations.'}
          </Text>

          {errorMessage && <Text style={styles.errorText}>{errorMessage}</Text>}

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

          <TouchableOpacity style={styles.primaryBtn} onPress={handleSubmit} disabled={loading}>
            {loading ? (
              <ActivityIndicator color="#FFF" />
            ) : (
              <Text style={styles.primaryBtnText}>{isRegister ? 'Sign Up' : 'Sign In'}</Text>
            )}
          </TouchableOpacity>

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
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(5, 8, 15, 0.75)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  modalCard: { width: '100%', maxWidth: 390, backgroundColor: '#0F172A', borderRadius: 16, borderWidth: 1, borderColor: '#334155', padding: 24 },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  brandTitle: { fontSize: 20, fontWeight: 'bold', color: '#F8FAFC' },
  closeBtn: { padding: 6 },
  closeText: { color: '#94A3B8', fontSize: 18, fontWeight: 'bold' },
  brandSub: { color: '#94A3B8', fontSize: 12, marginTop: 4, marginBottom: 16 },
  errorText: { color: '#EF4444', fontSize: 12, marginBottom: 10, textAlign: 'center' },
  label: { color: '#CBD5E1', fontSize: 12, fontWeight: '600', marginBottom: 6, marginTop: 6 },
  input: { backgroundColor: '#1E293B', borderWidth: 1, borderColor: '#334155', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, color: '#F8FAFC', fontSize: 14, marginBottom: 6 },
  primaryBtn: { backgroundColor: '#4F46E5', paddingVertical: 12, borderRadius: 8, alignItems: 'center', marginTop: 14 },
  primaryBtnText: { color: '#FFF', fontWeight: '700', fontSize: 14 },
  footerRow: { alignItems: 'center', marginTop: 16 },
  switchText: { color: '#94A3B8', fontSize: 12 },
  highlightText: { color: '#818CF8', fontWeight: 'bold' },
});
