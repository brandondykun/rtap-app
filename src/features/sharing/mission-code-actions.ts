import * as Clipboard from 'expo-clipboard';
import { useEffect, useRef, useState } from 'react';
import { Share } from 'react-native';

import { displayJoinCode } from './codes';
import { missionCodeShareText } from './messages';

/** How long Copy says Copied. */
export const COPIED_MS = 2000;

/**
 * Copy for a mission's join code, as it's typed (K7MQ-4XRT): `copied` turns true for a moment after, for the button to
 * say so itself (a toast would only show once the sheet it's on had closed).
 */
export function useCopyMissionCode(code: string): { copied: boolean; copy: () => void } {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const copy = () => {
    void Clipboard.setStringAsync(displayJoinCode(code))
      .catch(() => false)
      .then(() => {
        setCopied(true);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), COPIED_MS);
      });
  };
  return { copied, copy };
}

/** Opens the share sheet with the code and where to type it, to send in a message. */
export const shareMissionCode = (mission: string, code: string): Promise<unknown> => Share.share({ message: missionCodeShareText(mission, displayJoinCode(code)) });
