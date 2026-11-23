// frontend/src/services/nativeGoogleSignIn.ts
//
// Firebase's signInWithPopup only exists in the web build of firebase/auth.
// On Android/iOS we get a Google ID token through expo-auth-session instead and
// hand it to Firebase with signInWithCredential (see AuthModal).
import { Platform } from 'react-native';
import * as Google from 'expo-auth-session/providers/google';
import * as WebBrowser from 'expo-web-browser';

WebBrowser.maybeCompleteAuthSession();

const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
const androidClientId = process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID;
const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;

const platformClientId = Platform.OS === 'ios' ? iosClientId : androidClientId;

/** True when this native platform has the client IDs Google sign-in needs. */
export const nativeGoogleConfigured =
  Platform.OS !== 'web' && Boolean(webClientId) && Boolean(platformClientId);

export type GoogleIdTokenResult =
  | { type: 'success'; idToken: string }
  | { type: 'cancel' }
  | { type: 'error'; message: string };

type PromptGoogle = () => Promise<GoogleIdTokenResult>;

function useConfiguredGoogleSignIn(): PromptGoogle | null {
  const [request, , promptAsync] = Google.useIdTokenAuthRequest({
    webClientId,
    androidClientId,
    iosClientId,
  });

  if (!request) return null;

  return async () => {
    const result = await promptAsync();
    if (result.type === 'success') {
      const idToken = result.params?.id_token ?? result.authentication?.idToken;
      return idToken
        ? { type: 'success', idToken }
        : { type: 'error', message: 'Google did not return an ID token.' };
    }
    if (result.type === 'error') {
      return { type: 'error', message: result.error?.message || 'Google sign-in failed.' };
    }
    return { type: 'cancel' };
  };
}

function useUnavailableGoogleSignIn(): PromptGoogle | null {
  return null;
}

/**
 * Returns a function that opens Google sign-in and resolves with an ID token,
 * or null on web, while the request is loading, or when client IDs are missing.
 * The choice of hook is fixed for the life of the app, so hook order stays stable.
 */
export const useNativeGoogleSignIn = nativeGoogleConfigured
  ? useConfiguredGoogleSignIn
  : useUnavailableGoogleSignIn;
