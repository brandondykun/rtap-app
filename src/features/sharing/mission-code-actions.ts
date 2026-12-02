import * as Clipboard from 'expo-clipboard';
import { Share } from 'react-native';

import { useToast } from '@/stores/toast';

import { displayJoinCode } from './codes';
import { MISSION_CODE_COPIED, missionCodeShareText } from './messages';

/** Copies a mission's join code as it's typed (K7MQ-4XRT), and says so. */
export const copyMissionCode = (code: string): Promise<void> =>
  Clipboard.setStringAsync(displayJoinCode(code)).then(() => useToast.getState().show(MISSION_CODE_COPIED, 'info'));

/** Opens the share sheet with the code and where to type it, to send in a message. */
export const shareMissionCode = (mission: string, code: string): Promise<unknown> => Share.share({ message: missionCodeShareText(mission, displayJoinCode(code)) });
