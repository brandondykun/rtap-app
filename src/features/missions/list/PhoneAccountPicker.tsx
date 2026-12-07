import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/ui/Icon';
import { ACCOUNT_FILE_FAILED, openAccountOnPhone } from '@/features/account/phone-switch';
import { useAccount } from '@/stores/account';
import { openAccount, usePhoneAccounts, type PhoneAccount } from '@/stores/phone-accounts';
import { useToast } from '@/stores/toast';
import { useTheme } from '@/theme/ThemeProvider';

import { initials } from '../format';

/** Where the trigger sits on screen (window points), measured when the list opens. */
type Anchor = { x: number; y: number; width: number; height: number };

// Sizes from the designs (points): the roomier portrait panel and the narrower landscape column.
const SIZES = {
  regular: { trigger: 'min-h-[56px]', triggerAvatar: 36, row: 'min-h-[52px]', rowAvatar: 34, initials: 'text-[13px]' },
  compact: { trigger: 'min-h-[44px]', triggerAvatar: 30, row: 'min-h-[46px]', rowAvatar: 28, initials: 'text-[12px]' },
} as const;
/** The gap between the trigger and the list under it, and the room kept free below the list. */
const GAP = 6;
/** Padding inside the list card, around the rows. */
const LIST_PAD = 5;
const BOTTOM_ROOM = 16;
const APPEAR_MS = 150;
const POPOVER_SHADOW = '0px 10px 24px rgba(0, 0, 0, 0.55)';

/** The email leads (it is what tells accounts apart); the callsign, when there is one, follows. */
const spoken = (a: PhoneAccount) => (a.callsign ? `${a.email}, ${a.callsign}` : a.email);

/**
 * Signed out with two or more accounts remembered on this phone: whose missions are open, and a list of every account to
 * open instead. The list floats over what is below in a Modal (the panel and column around the picker clip), placed under
 * the trigger. Its failure toast shows on the missions screen's Toast.
 */
export function PhoneAccountPicker({ className = '', compact = false }: { className?: string; compact?: boolean }) {
  const { colors } = useTheme();
  const signedIn = useAccount((s) => s.user !== null);
  const accounts = usePhoneAccounts((s) => s.accounts);
  const current = usePhoneAccounts(openAccount);
  const [expanded, setExpanded] = useState(false);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const [selectedY, setSelectedY] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const trigger = useRef<View>(null);
  const size = SIZES[compact ? 'compact' : 'regular'];

  // Rotation (or any new window size) moves the trigger: close rather than float in the wrong place.
  const { width, height } = useWindowDimensions();
  const dims = useRef({ width, height });
  useEffect(() => {
    if (dims.current.width === width && dims.current.height === height) return;
    dims.current = { width, height };
    setExpanded(false);
  }, [width, height]);

  if (signedIn || accounts.length < 2) return null;

  const show = () => {
    setAnchor(null);
    setSelectedY(null);
    setExpanded(true);
    trigger.current?.measureInWindow((x, y, w, h) => setAnchor({ x, y, width: w, height: h }));
  };
  const close = () => setExpanded(false);

  const choose = async (userId: string) => {
    if (busy) return;
    if (userId === current?.userId) {
      close();
      return;
    }
    setBusy(true);
    try {
      await openAccountOnPhone(userId);
      close();
    } catch {
      useToast.getState().show(ACCOUNT_FILE_FAILED);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View testID="phone-account-picker" className={`gap-2 ${className}`}>
      {/* Hidden from screen readers: the trigger's label says whose missions they are. */}
      <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden className="flex-row items-center justify-between gap-3">
        <Text numberOfLines={1} className="font-mono-bold text-[11px] tracking-[3px] text-text-muted">
          MISSIONS OF
        </Text>
        <Text numberOfLines={1} className="font-mono-bold text-[11px] tracking-[3px] text-text-muted">
          {`${accounts.length} ACCOUNTS`}
        </Text>
      </View>
      <View ref={trigger} collapsable={false}>
        {/* The accent glow ring around the open trigger, outside its border so nothing shifts. */}
        {expanded ? <View pointerEvents="none" className="absolute -inset-[3px] rounded-[15px] border-[3px] border-accent-tag" /> : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Missions of ${current ? spoken(current) : ''}. Choose account`}
          accessibilityState={{ expanded, disabled: busy }}
          disabled={busy}
          onPress={expanded ? close : show}
          className={`active:opacity-60 ${size.trigger} flex-row items-center gap-3 rounded-[12px] border bg-surface py-[9px] pl-[10px] pr-[14px] ${expanded ? 'border-accent' : 'border-border-subtle'}`}>
          {current ? <AccountLines account={current} avatar={size.triggerAvatar} initialsClass={size.initials} selected={false} /> : <View className="flex-1" />}
          <Icon name={expanded ? 'chevron-up' : 'chevron-down'} size={20} color={colors['text-muted']} />
        </Pressable>
      </View>
      <Modal
        visible={expanded}
        transparent
        animationType="none"
        onRequestClose={close}
        supportedOrientations={['portrait', 'landscape']}
        statusBarTranslucent
        navigationBarTranslucent>
        <Popover anchor={anchor} focusY={selectedY} onClose={close}>
          {accounts.map((a) => {
            const selected = a.userId === current?.userId;
            return (
              <Pressable
                key={a.userId}
                accessibilityRole="button"
                accessibilityLabel={`Open missions of ${spoken(a)}`}
                accessibilityState={{ selected, disabled: busy }}
                disabled={busy}
                onPress={() => void choose(a.userId)}
                // Where the open account sits in the list, so a long list opens scrolled to it.
                onLayout={selected ? (e) => setSelectedY(e.nativeEvent.layout.y) : undefined}
                className={`active:opacity-60 ${size.row} flex-row items-center gap-3 rounded-[10px] py-[8px] pl-[7px] pr-[12px] ${selected ? 'bg-accent-selected' : ''} ${busy ? 'opacity-50' : ''}`}>
                <AccountLines account={a} avatar={size.rowAvatar} initialsClass={size.initials} selected={selected} />
                {selected ? (
                  <View testID="account-picker-check">
                    <Icon name="check" size={22} color={colors.accent} />
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </Popover>
      </Modal>
    </View>
  );
}

/** The list card under the trigger, over a backdrop that closes it; it scrolls if it would run off the bottom. */
function Popover({ anchor, focusY, onClose, children }: { anchor: Anchor | null; focusY: number | null; onClose: () => void; children: ReactNode }) {
  const { height } = useWindowDimensions();
  const scroll = useRef<ScrollView>(null);
  // Scrolled so the open account is the first row showing (the list's own padding above it stays in view).
  const offset = focusY === null ? 0 : Math.max(0, focusY - LIST_PAD);
  useEffect(() => {
    if (offset > 0) scroll.current?.scrollTo({ y: offset, animated: false });
  }, [offset]);
  const insets = useSafeAreaInsets();
  const shown = useSharedValue(0);
  useEffect(() => {
    if (anchor) shown.set(withTiming(1, { duration: APPEAR_MS, reduceMotion: ReduceMotion.System }));
  }, [anchor, shown]);
  const appear = useAnimatedStyle(() => {
    const p = shown.get();
    return { opacity: p, transform: [{ translateY: -4 * (1 - p) }] };
  });
  const top = anchor ? anchor.y + anchor.height + GAP : 0;
  // However many accounts, the card ends above the bottom of the screen and the list inside it scrolls. The cap is on
  // the scroll view itself (less the card's border), so it never relies on the scroll view shrinking to fit.
  const room = anchor ? Math.max(0, height - top - insets.bottom - BOTTOM_ROOM) : 0;
  const place = anchor ? { left: anchor.x, top, width: anchor.width } : { left: 0, top: 0 };
  return (
    <View className="flex-1">
      {/* pressed-feedback-exempt: the clear backdrop around the list, not a visible control */}
      <Pressable testID="account-picker-backdrop" accessibilityLabel="Close account list" onPress={onClose} className="absolute inset-0" />
      <Animated.View
        testID="account-picker-list"
        accessibilityViewIsModal
        style={[{ position: 'absolute', boxShadow: POPOVER_SHADOW }, place, appear]}
        className="overflow-hidden rounded-[12px] border border-border bg-surface">
        <ScrollView
          ref={scroll}
          testID="account-picker-scroll"
          style={{ maxHeight: Math.max(0, room - 2) }}
          contentOffset={{ x: 0, y: offset }}
          bounces={false}
          contentContainerStyle={{ padding: LIST_PAD, gap: 2 }}>
          {children}
        </ScrollView>
      </Animated.View>
    </View>
  );
}

/** The avatar (initials, or a person icon without a callsign), the email and, when there is one, the callsign under it. */
function AccountLines({ account, avatar, initialsClass, selected }: { account: PhoneAccount; avatar: number; initialsClass: string; selected: boolean }) {
  const { colors } = useTheme();
  const text = initials(account.callsign);
  return (
    <>
      <View style={{ width: avatar, height: avatar }} className={`items-center justify-center rounded-[8px] ${selected ? 'bg-accent-selected-tag' : 'bg-surface-raised'}`}>
        {text ? (
          <Text className={`font-mono-bold ${initialsClass} ${selected ? 'text-accent' : 'text-text'}`}>{text}</Text>
        ) : (
          <View testID="account-avatar-icon">
            <Icon name="account-outline" size={Math.round(avatar * 0.55)} color={selected ? colors.accent : colors.text} />
          </View>
        )}
      </View>
      <View className="flex-1 gap-0.5">
        <Text numberOfLines={1} className="text-[15px] font-bold text-text">
          {account.email}
        </Text>
        {account.callsign ? (
          <Text numberOfLines={1} className="font-mono-bold text-[11px] uppercase tracking-[2.5px] text-text-muted">
            {account.callsign}
          </Text>
        ) : null}
      </View>
    </>
  );
}
