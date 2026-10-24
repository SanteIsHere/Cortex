/*
Profile Screen is only available
to authenticated users.

Allows the user to manage their preferences
and provides the option to delete their
account
*/

// React Imports
import { useState } from 'react';
import {
  SafeAreaView, // Compatibility with mobile devices
  View,
  ScrollView, // Ensures that the screen is scrollable
  Text, // For text elements and headers
  Pressable, // For pressable badges
  StyleSheet // Styling
} from 'react-native';
import { colors } from '../themes/colors'; // Constant colors for the app

/** Interface for the ProfileScreen -
 * Provides the contract for the screen:
 * Properties and actions
 *
 */
interface ProfileScreenProps {
  onNavBack?: () => void;
}

export default function ProfileScreen({ onNavBack }: ProfileScreenProps) {
  /* State Variables */
  // Determine whether the delete account modal is visible
  const [userDelVisible, setUserDelVisible] = useState<boolean>(false);

  /* Component/Screen rendering (JSX) */
  return (
    <SafeAreaView style={{backgroundColor: colors.background}} >
      {/* Make the entire screen scrollable */ }
      <ScrollView style={{ flexDirection: 'column', gap: 35 }}>
        {/* Prefs heading */}
        <View style={styles.section}>
          <Text style={styles.headingOne} >Your Preferences</Text>
        </View>

        {/* Platforms */}
        <View style={styles.section}>
          <Text style={styles.headingTwo}>My Platforms</Text>
        </View>

        { /* Genres */}
        <View style={styles.section}>
          <Text style={styles.headingTwo}>My Genres</Text>
        </View>

        { /* Difficulty Selection */}
        <View style={styles.section}>
          <Text style={styles.headingTwo}>Preferred Difficulty</Text>
        </View>

        { /* Button to trigger account deletion prompt */ }
        <Pressable style={styles.deleteButton}>
          <Text style={styles.deleteButtonTxt}>Delete Account?</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create(
  {
    // Level 1 heading
    headingOne: {
      fontSize: 24,
      color: colors.textPrimary,
      // textDecorationLine: "underline",
      fontWeight: "bold"
    },

    headingTwo: {
      fontSize: 20,
      color: colors.textPrimary,
      // textDecorationLine: "underline",
      fontWeight: "bold"
    },

    section: {
      padding: 10,
      color: colors.surface
    },
    deleteButton: {
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      cursor: 'pointer',
      transitionProperty: 'transform, border-color, background-color',
      transitionDuration: '150ms',
      alignItems: 'center',
      width: 'fit-content',
      backgroundColor: colors.dangerBg
    },
    deleteButtonTxt: {
      color: colors.dangerText
  }

  });
