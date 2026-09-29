/*
This module defines an interface for Game cards
and a function to render Game cards in the catalog.

Its parent is the game catalog screen
*/
import React, { useState } from 'react';
import {
  StyleSheet, Text, View, Image,
  TouchableOpacity
} from 'react-native';
import { CatalogDisplayGame } from '../mocks/mockGames'; // Interface for game catalog entries
