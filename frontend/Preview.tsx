
/*
This module is used solely to test screen components
*/

import React from 'react';
import ProfileScreen from './src/screens/ProfileScreen';
import { StyleSheet, View } from 'react-native';
import { colors } from './src/themes/colors';

export default function Preview() {
  return (
    <View style={styles.root}>
      <ProfileScreen />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    width: '100%',
    height: '100%',
    backgroundColor: colors.background,
  },
});
