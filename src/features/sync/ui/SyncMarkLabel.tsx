import { Text, View } from 'react-native';

import { Icon, type IconName } from '@/components/ui/Icon';
import type { SemanticToken } from '@/theme/tokens';
import { useTheme } from '@/theme/ThemeProvider';

import type { SyncMark } from '../repository';

/** Amber (the app's accent) waits to upload, red needs fixing; synced stays quiet. */
const MARKS: Record<SyncMark, { icon: IconName; text: string; color: SemanticToken; className: string }> = {
  synced: { icon: 'cloud-check-outline', text: 'Synced', color: 'text-muted', className: 'text-text-muted' },
  waiting: { icon: 'cloud-upload-outline', text: 'Waiting to upload', color: 'accent', className: 'text-accent' },
  fixing: { icon: 'alert-circle-outline', text: 'Needs fixing', color: 'danger', className: 'text-danger' },
};

// sm is CountsRow's type (16 pt icons, semibold text at the default size), so it reads as part of the counts line; md the
// item view's subtitle size.
const SIZES = { sm: { icon: 16, text: '' }, md: { icon: 18, text: 'text-base' } } as const;

/** A row's sync mark: icon and text, read out as the text. `sm` for a list card's meta line, `md` for the item view. */
export function SyncMarkLabel({ mark, size = 'sm' }: { mark: SyncMark; size?: keyof typeof SIZES }) {
  const { colors } = useTheme();
  const m = MARKS[mark];
  const s = SIZES[size];
  return (
    <View testID="sync-mark" accessible accessibilityLabel={m.text} className="shrink flex-row items-center gap-1">
      <Icon name={m.icon} size={s.icon} color={colors[m.color]} />
      <Text numberOfLines={1} className={`shrink font-semibold ${m.className} ${s.text}`.trim()}>
        {m.text}
      </Text>
    </View>
  );
}
