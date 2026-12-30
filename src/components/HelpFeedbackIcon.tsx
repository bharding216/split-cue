/**
 * Two overlapping speech bubbles, similar to SF Symbol
 * bubble.left.and.bubble.right. Used for help and feedback actions.
 */

import React from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Colors } from '../constants/theme';

interface HelpFeedbackIconProps {
  size?: number;
  color?: string;
}

export function HelpFeedbackIcon({
  size = 28,
  color = Colors.textPrimary,
}: HelpFeedbackIconProps) {
  return <Ionicons name="chatbubbles-outline" size={size} color={color} />;
}
