import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  StyleSheet,
  SafeAreaView,
  Alert
} from 'react-native';

interface LoginScreenProps {
  onLoginSuccess?: (token: string) => void;
  onNavigateToRegister?: () => void;
  onBypassToGuest?: () => void;
}

export default function LoginScreen({
  onLoginSuccess,
  onNavigateToRegister,
  onBypassToGuest,
}: LoginScreenProps) {
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSignIn = async () => {
    if (!email || !password) {
      setErrorMessage('Please fill in both email and password.');
      return;
    }

    setLoading(true);
    setErrorMessage(null);

    try {
      // Future integration with Firebase Client SDK:
      // const cred = await signInWithEmailAndPassword(auth, email, password);
      // const token = await cred.user.getIdToken();

      console.log('Logging in user:', email);

      setTimeout(() => {
        setLoading(false);
        if (onLoginSuccess) {
          onLoginSuccess('mock-firebase-token');
        }
      }, 1000);
    } catch (err: any) {
      setLoading(false);
      setErrorMessage(err.message || 'Authentication failed. Please check credentials.');
    }
  };

  const handleGoogleSignIn = () => {
    Alert.alert('Google Sign-In', 'Google OAuth flow triggered.');
  };

  return (
    <SafeAreaView style={styles.screenWrapper}>
      <View style={styles.container}>
        {/* Header / Branding */}
        <View style={styles.header}>
          <Text style={styles.logoIcon}>🎮</Text>
          <Text style={styles.title}>Video Game Recommender</Text>
          <Text style={styles.subtitle}>Find games that match your schedule & tastes</Text>
        </View>

        {/* Input Form */}
        <View style={styles.form}>
          {errorMessage && <Text style={styles.errorBanner}>{errorMessage}</Text>}

          <Text style={styles.label}>Email</Text>
          <TextInput
            style={styles.input}
            placeholder="user@example.com"
            placeholderTextColor="#64748B"
            keyboardType="email-address"
            autoCapitalize="none"
            value={email}
            onChangeText={setEmail}
          />

          <Text style={styles.label}>Password</Text>
          <TextInput
            style={styles.input}
            placeholder="••••••••••••"
            placeholderTextColor="#64748B"
            secureTextEntry
            value={password}
            onChangeText={setPassword}
          />

          {/* Primary Action Button */}
          <TouchableOpacity
            style={[styles.button, styles.primaryButton]}
            onPress={handleSignIn}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Text style={styles.primaryButtonText}>Sign In</Text>
            )}
          </TouchableOpacity>

          {/* Secondary Action Button (Google OAuth) */}
          <TouchableOpacity
            style={[styles.button, styles.googleButton]}
            onPress={handleGoogleSignIn}
            disabled={loading}
          >
            <Text style={styles.googleButtonText}>Continue with Google</Text>
          </TouchableOpacity>
        </View>

        {/* Footer Navigation Links */}
        <View style={styles.footer}>
          <TouchableOpacity onPress={() => Alert.alert('Password Reset', 'Redirect to reset screen.')}>
            <Text style={styles.linkText}>Forgot password?</Text>
          </TouchableOpacity>

          <TouchableOpacity style={{ marginTop: 8 }} onPress={onNavigateToRegister}>
            <Text style={styles.subtleText}>
              Don't have an account? <Text style={styles.highlightText}>Register</Text>
            </Text>
          </TouchableOpacity>

          {/* Guest Mode Direct Bypass */}
          <TouchableOpacity style={{ marginTop: 12 }} onPress={onBypassToGuest}>
            <Text style={styles.guestLinkText}>Continue as Guest</Text>
          </TouchableOpacity>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screenWrapper: {
    flex: 1,
    backgroundColor: '#090D16',
    alignItems: 'center',
    justifyContent: 'center',
  },
  container: {
    width: '100%',
    maxWidth: 393,
    padding: 24,
    justifyContent: 'center',
  },
  header: {
    alignItems: 'center',
    marginBottom: 28,
  },
  logoIcon: {
    fontSize: 42,
    marginBottom: 8,
  },
  title: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#F8FAFC',
    letterSpacing: -0.5,
  },
  subtitle: {
    fontSize: 13,
    color: '#94A3B8',
    marginTop: 4,
  },
  form: {
    marginBottom: 16,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    color: '#CBD5E1',
    marginBottom: 6,
    marginTop: 10,
  },
  input: {
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: '#F8FAFC',
    fontSize: 14,
  },
  button: {
    borderRadius: 8,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: 14,
  },
  primaryButton: {
    backgroundColor: '#4F46E5',
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontWeight: '600',
    fontSize: 15,
  },
  googleButton: {
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: '#475569',
  },
  googleButtonText: {
    color: '#F8FAFC',
    fontWeight: '600',
    fontSize: 15,
  },
  errorBanner: {
    color: '#EF4444',
    fontSize: 13,
    marginBottom: 8,
    textAlign: 'center',
  },
  footer: {
    alignItems: 'center',
    marginTop: 16,
  },
  linkText: {
    color: '#94A3B8',
    fontSize: 13,
  },
  subtleText: {
    color: '#64748B',
    fontSize: 13,
  },
  highlightText: {
    color: '#818CF8',
    fontWeight: '600',
  },
  guestLinkText: {
    color: '#64748B',
    fontSize: 12,
    textDecorationLine: 'underline',
  },
});
