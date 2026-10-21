/*
This module is used solely to test screen components
*/

import ProfileScreen from './src/screens/ProfileScreen';
import { StyleSheet, View } from 'react-native';

export default function Preview() {
  return (
    <View style={styles.root}>
      <ProfileScreen></ProfileScreen>
    </View>
  )
}

const styles = StyleSheet.create(
  {
    root: {
      flex: 1,
      width: '100%',
      height: '100%',
      backgroundColor: '#090D16',
    }
  }
)
