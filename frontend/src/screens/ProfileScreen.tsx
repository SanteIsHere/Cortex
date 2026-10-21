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
      <ScrollView style={{ flexDirection: 'column' }}>
        {/* Prefs heading */}
        <View>
          <Text style={{color: colors.textPrimary}} >Your Preferences</Text>
        </View>

        {/* Platforms */}
        <View>
          <Text style={{color: colors.textPrimary}}>My Platforms</Text>
        </View>

        { /* Genres */}
        <View>
          <Text style={{color: colors.textPrimary}}>My Genres</Text>
        </View>

        { /* Difficulty Selection */}
        <View>
          <Text style={{color: colors.textPrimary}}>Preferred Difficulty</Text>
        </View>

        { /* Button to trigger account deletion prompt */ }
        <Pressable>
          <Text style={{color: colors.textPrimary}}>Delete Account?</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  )
}
