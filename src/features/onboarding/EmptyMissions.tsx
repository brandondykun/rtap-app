import type { ReactNode } from 'react';
import { Pressable, ScrollView, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, type IconName } from '@/components/ui/Icon';
import { useTheme } from '@/theme/ThemeProvider';

import { StepList } from './StepList';
import {
  HOST_NOTE,
  HOST_STEPS,
  HOST_TEXT,
  HOST_TITLE,
  HOW_HOSTING_WORKS,
  JOIN_TEXT,
  JOIN_TITLE,
  NO_MISSIONS_TEXT,
  NO_MISSIONS_TITLE,
  WAYS,
  WAYS_TITLE,
  type Way,
} from './steps';

type Props = {
  onCreate: () => void;
  onScan?: () => void;
  onSignIn: () => void;
  landscape?: boolean;
  /** Above it, scrolling with it (invites, notices). */
  header?: ReactNode;
  /** The screen's side padding, inside the scroll, so its scroll bar runs at the screen's edge. */
  contentStyle?: StyleProp<ViewStyle>;
};

/**
 * Missions with none yet: what a mission is, and the ways to use RTAP with what each needs (on your own: nothing; join a
 * team: a free account; host one: a plan). Then two ways in: host a mission (amber, the main one) with Create mission,
 * which needs no account, or join someone's, free, with Scan to join (Sign in to join while signed out, since joining
 * needs an account). Under them, how hosting works, step by step. Landscape: what a mission is, the ways and the steps on
 * the left, the two ways in on the right.
 */
export function EmptyMissions({ onCreate, onScan, onSignIn, landscape = false, header, contentStyle }: Props) {
  const { colors } = useTheme();
  const intro = (
    <View className="flex-row gap-4">
      <View className="h-14 w-14 items-center justify-center rounded-2xl border border-dashed border-border bg-surface-raised">
        <Icon name="map-outline" size={26} color={colors['text-muted']} />
      </View>
      <View className="flex-1 gap-1">
        <Text accessibilityRole="header" className="text-2xl font-bold text-text">
          {NO_MISSIONS_TITLE}
        </Text>
        <Text className="text-base leading-6 text-text-muted">{NO_MISSIONS_TEXT}</Text>
      </View>
    </View>
  );
  const host = (
    <WayIn testID="missions-empty-host" icon="access-point" iconColor={colors.accent} title={HOST_TITLE} text={HOST_TEXT} featured>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Create mission"
        onPress={onCreate}
        className="h-12 flex-row items-center justify-center gap-2 rounded-xl bg-accent px-6 active:opacity-60">
        <Icon name="plus" size={22} color={colors['on-accent']} />
        <Text className="text-lg font-bold text-on-accent">Create mission</Text>
      </Pressable>
      <Text className="-mt-1 text-center text-sm text-text-muted">{HOST_NOTE}</Text>
    </WayIn>
  );
  const join = (
    <WayIn testID="missions-empty-join" icon="account-multiple-outline" iconColor={colors['toast-info-icon']} title={JOIN_TITLE} text={JOIN_TEXT}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={onScan ? 'Scan to join' : 'Sign in to join'}
        onPress={onScan ?? onSignIn}
        className="h-12 flex-row items-center justify-center gap-2 rounded-xl border border-border bg-surface-raised px-6 active:opacity-60">
        <Icon name={onScan ? 'qrcode-scan' : 'login'} size={20} color={colors.text} />
        <Text className="text-lg font-bold text-text">{onScan ? 'Scan to join' : 'Sign in to join'}</Text>
      </Pressable>
    </WayIn>
  );
  const ways = (
    <View testID="missions-ways" className="gap-3">
      <Text accessibilityRole="header" className="font-mono-bold text-xs tracking-[3px] text-text-muted">
        {WAYS_TITLE.toUpperCase()}
      </Text>
      <View className="rounded-2xl border border-border-subtle bg-surface">
        {WAYS.map((way, i) => (
          <WayRow key={way.key} way={way} first={i === 0} />
        ))}
      </View>
    </View>
  );
  const steps = (
    <View className="gap-4">
      <Text accessibilityRole="header" className="font-mono-bold text-xs tracking-[3px] text-text-muted">
        {HOW_HOSTING_WORKS.toUpperCase()}
      </Text>
      <StepList steps={HOST_STEPS} />
    </View>
  );
  return (
    <ScrollView testID="missions-empty" contentContainerStyle={[{ paddingTop: 8, paddingBottom: 32 }, contentStyle]}>
      {header}
      {landscape ? (
        <View className="flex-row gap-6">
          <View className="flex-1 gap-8">
            {intro}
            {ways}
            {steps}
          </View>
          <View className="flex-1 gap-4">
            {host}
            {join}
          </View>
        </View>
      ) : (
        <View className="gap-5">
          {intro}
          {ways}
          {host}
          {join}
          <View className="pt-3">{steps}</View>
        </View>
      )}
    </ScrollView>
  );
}

/** One way in: its icon in a tile, what it is, and its button. The featured one (hosting) is outlined and tinted amber. */
function WayIn({
  testID,
  icon,
  iconColor,
  title,
  text,
  featured = false,
  children,
}: {
  testID: string;
  icon: IconName;
  iconColor: string;
  title: string;
  text: string;
  featured?: boolean;
  children: React.ReactNode;
}) {
  return (
    <View testID={testID} className={`gap-4 rounded-2xl border p-4 ${featured ? 'border-accent bg-accent-selected' : 'border-border bg-surface'}`}>
      <View className="flex-row gap-4">
        <View className="h-11 w-11 items-center justify-center rounded-xl bg-surface-raised">
          <Icon name={icon} size={24} color={iconColor} />
        </View>
        <View className="flex-1 gap-1">
          <Text accessibilityRole="header" className="text-xl font-bold text-text">
            {title}
          </Text>
          <Text className="text-base leading-6 text-text-muted">{text}</Text>
        </View>
      </View>
      {children}
    </View>
  );
}

const WAY_ICON: Record<Way['key'], IconName> = { solo: 'cellphone', join: 'account-multiple-outline', host: 'access-point' };
/** Each way's tag: FREE in green, FREE ACCOUNT in blue, PLAN in amber. */
const WAY_TAG: Record<Way['key'], { box: string; text: string }> = {
  solo: { box: 'bg-success-subtle', text: 'text-success' },
  join: { box: 'bg-toast-info-tile', text: 'text-toast-info-icon' },
  host: { box: 'bg-accent-selected-tag', text: 'text-accent' },
};

/** One way to use RTAP: its icon, what it is in a line, and what it needs as a tag. */
function WayRow({ way, first }: { way: Way; first: boolean }) {
  const { colors } = useTheme();
  const iconColor = way.key === 'host' ? colors.accent : way.key === 'join' ? colors['toast-info-icon'] : colors['text-muted'];
  return (
    <View
      testID={`missions-way-${way.key}`}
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
