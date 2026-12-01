import { Text, View } from 'react-native';

import { Icon, type IconName } from '@/components/ui/Icon';
import { useTheme } from '@/theme/ThemeProvider';

import { WAYS, type Way } from './steps';

const WAY_ICON: Record<Way['key'], IconName> = { solo: 'cellphone', join: 'account-multiple-outline', host: 'access-point' };
/** Each way's tag: FREE in green, FREE ACCOUNT in blue, PLAN in amber. */
const WAY_TAG: Record<Way['key'], { box: string; text: string }> = {
  solo: { box: 'bg-success-subtle', text: 'text-success' },
  join: { box: 'bg-toast-info-tile', text: 'text-toast-info-icon' },
  host: { box: 'bg-accent-selected-tag', text: 'text-accent' },
};

/** The ways to use RTAP (on your own, join a team, host one), each with what it needs as a tag. */
export function Ways() {
  return (
    <View testID="ways" className="rounded-2xl border border-border-subtle bg-surface">
      {WAYS.map((way, i) => (
        <WayRow key={way.key} way={way} first={i === 0} />
      ))}
    </View>
  );
}

function WayRow({ way, first }: { way: Way; first: boolean }) {
  const { colors } = useTheme();
  const iconColor = way.key === 'host' ? colors.accent : way.key === 'join' ? colors['toast-info-icon'] : colors['text-muted'];
  return (
    <View
      testID={`way-${way.key}`}
      accessible
      accessibilityLabel={`${way.title}: ${way.text}. Needs: ${way.needs}`}
      className={`flex-row items-center gap-3 px-3 py-3 ${first ? '' : 'border-t border-border-subtle'}`}>
      <Icon name={WAY_ICON[way.key]} size={20} color={iconColor} />
      <View className="flex-1">
        <Text className="text-base font-semibold text-text">{way.title}</Text>
        <Text className="text-sm text-text-muted">{way.text}</Text>
      </View>
      <View className={`rounded-md px-2 py-0.5 ${WAY_TAG[way.key].box}`}>
        <Text className={`font-mono-bold text-[11px] uppercase tracking-[1.5px] ${WAY_TAG[way.key].text}`}>{way.needs}</Text>
      </View>
    </View>
  );
}
