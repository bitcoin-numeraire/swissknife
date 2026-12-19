import type { Opacity } from '@mui/material/styles';

// ----------------------------------------------------------------------

export type OpacityExtend = {
  filledCommonHoverBg: number;
  outlinedBorder: number;
  softBg: number;
  softHoverBg: number;
  softCommonBg: number;
  softCommonHoverBg: number;
  softBorder: number;
};

export const opacity: Partial<Opacity> & OpacityExtend = {
  // system
  switchTrack: 1,
  switchTrackDisabled: 0.48,
  inputPlaceholder: 1,
  inputUnderline: 0.32,
  // shape
  filledCommonHoverBg: 0.72,
  outlinedBorder: 0.48,
  softBg: 0.16,
  softHoverBg: 0.32,
  softCommonBg: 0.08,
  softCommonHoverBg: 0.16,
  softBorder: 0.24,
};
