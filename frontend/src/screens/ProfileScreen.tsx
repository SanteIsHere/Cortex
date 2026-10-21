/*
Profile Screen is only available
to authenticated users.

Allows the user to manage their preferences
and provides the option to delete their
account
*/

// React Imports
import {
  SafeAreaView, // Compatibility with mobile devices
  View,
  ScrollView, // Ensures that the screen is scrollable
  Text, // For text elements and headers
  Pressable, // For pressable badges

} from 'react-native';

/** Interface for the ProfileScreen -
 * Provides the contract for the screen:
 * Properties and actions
 *
 */
interface ProfileScreenProps {
  onNavBack: () => void;
}
