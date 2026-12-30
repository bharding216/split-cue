/**
 * Two overlapping speech bubbles with a question mark.
 * Used for help and feedback actions.
 */

import React, { useId } from 'react';
import Svg, { Circle, Defs, Mask, Path, Rect } from 'react-native-svg';
import { Colors } from '../constants/theme';

interface HelpFeedbackIconProps {
  size?: number;
  color?: string;
}

const BACK_BUBBLE =
  'M7.15 2.9h6.9c1.55 0 2.8 1.25 2.8 2.8v4.55c0 1.55-1.25 2.8-2.8 2.8H10.4L6.55 16.7v-3.65H7.15c-1.55 0-2.8-1.25-2.8-2.8V5.7c0-1.55 1.25-2.8 2.8-2.8z';
const FRONT_BUBBLE =
  'M10.05 8.15h6.9c1.55 0 2.8 1.25 2.8 2.8v4.55c0 1.55-1.25 2.8-2.8 2.8h-3.65L9.45 21.95v-3.65h-.4c-1.55 0-2.8-1.25-2.8-2.8v-4.55c0-1.55 1.25-2.8 2.8-2.8z';

export function HelpFeedbackIcon({
  size = 28,
  color = Colors.textPrimary,
}: HelpFeedbackIconProps) {
  const maskId = `help-feedback-cutout-${useId().replace(/:/g, '')}`;

  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Defs>
        <Mask id={maskId} x={0} y={0} width={24} height={24} maskUnits="userSpaceOnUse">
          <Rect x={0} y={0} width={24} height={24} fill="#fff" />
          <Path d={FRONT_BUBBLE} fill="#000" />
        </Mask>
      </Defs>
      <Path
        d={BACK_BUBBLE}
        fill="none"
        stroke={color}
        strokeWidth={1.6}
        strokeLinejoin="round"
        mask={`url(#${maskId})`}
      />
      <Path
        d={FRONT_BUBBLE}
        fill="none"
        stroke={color}
        strokeWidth={1.6}
        strokeLinejoin="round"
      />
      <Path
        d="M12.05 12.05c0-1.05.78-1.72 1.86-1.72 1.08 0 1.82.64 1.82 1.58 0 .72-.36 1.14-1.08 1.52-.58.32-.8.62-.8 1.18"
        stroke={color}
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Circle cx={13.9} cy={16.55} r={0.85} fill={color} />
    </Svg>
  );
}
