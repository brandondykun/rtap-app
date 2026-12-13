import { useContext, useId, useLayoutEffect, useState, type ReactNode } from 'react';
import { Keyboard, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/ui/Icon';
import { TextField } from '@/components/ui/TextField';
import { useTheme } from '@/theme/ThemeProvider';

import { PanelPageContext, PanelPageKeyboardRoom } from './panel-header-slot';

/**
 * `keywords`: more it is found by when searching (a type's short code, like PL or TRP). `fieldIcon`: a smaller icon for
 * the field showing the chosen option (the list's `icon` otherwise).
 */
type Option<T extends string> = { value: T; label: string; icon?: ReactNode; fieldIcon?: ReactNode; keywords?: string };

/** From this many options the choices can be searched; shorter lists are taken in at a glance. */
export const SEARCH_MIN_OPTIONS = 8;

/** The options whose label or keywords contain `query`, ignoring case and spaces around it. */
export function filterOptions<T extends string>(options: Option<T>[], query: string): Option<T>[] {
  const q = query.trim().toLowerCase();
  if (q === '') return options;
  return options.filter((o) => o.label.toLowerCase().includes(q) || (o.keywords?.toLowerCase().includes(q) ?? false));
}

/**
 * Dropdown field (no native picker, so it works inside the panel). In a Panel its choices open as a page over the menu,
 * in the menu's place: the whole panel for the list, with Back (or picking one) returning to the form where it was left,
 * and the sheet keeps its height. A long list gets a search button in the page's header, which shows a search box pinned
 * above the list (pressed again, it closes and clears it). Outside a Panel the list opens under the field, its search
 * box always shown.
 */
export function MenuSelect<T extends string>({ label, options, value, onChange, disabled = false }: { label: string; options: Option<T>[]; value: T; onChange: (value: T) => void; disabled?: boolean }) {
  const { colors } = useTheme();
  const showPage = useContext(PanelPageContext);
  const owner = useId();
  const [open, setOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const shown = open && !disabled;
  const searchable = options.length >= SEARCH_MIN_OPTIONS;
  const currentOption = options.find((o) => o.value === value);
  const current = currentOption?.label ?? '';
  // Each opening starts with the whole list, its search closed.
  const setOpenFresh = (next: boolean) => {
    if (searchOpen) Keyboard.dismiss();
    setSearchOpen(false);
    setQuery('');
    setOpen(next);
  };
  const toggleSearch = () => {
    if (searchOpen) {
      setQuery('');
      Keyboard.dismiss();
    }
    setSearchOpen(!searchOpen);
  };
  const pick = (next: T) => {
    onChange(next);
    setOpenFresh(false);
  };
  const page = showPage !== null;
  const choices = (
    <SelectChoices label={label} options={options} value={value} onPick={pick} page={page} search={searchable && (searchOpen || !page)} query={query} onQuery={setQuery} />
  );
  // Every render hands the Panel the current page (its handlers close over the latest state), or takes it down.
  useLayoutEffect(() => {
    showPage?.(
      owner,
      shown
        ? {
            header: {
              title: label,
              leading: { label: 'Back', icon: 'chevron-left', iconOnly: true, onPress: () => setOpenFresh(false) },
              trailing: searchable ? { label: searchOpen ? 'Close search' : 'Open search', icon: 'magnify', iconOnly: true, active: searchOpen, onPress: toggleSearch } : undefined,
            },
            content: choices,
          }
        : null,
    );
  });
  useLayoutEffect(() => () => showPage?.(owner, null), [showPage, owner]);
  // No flex here: in a row the caller wraps it in flex-1; stacked, flex-1 would let it shrink to nothing.
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${current}`}
        accessibilityState={{ expanded: shown, disabled }}
        disabled={disabled}
        onPress={() => setOpenFresh(!open)}
        className={`active:opacity-60 h-12 flex-row items-center justify-between rounded-xl border bg-surface-input px-3 ${shown && !page ? 'border-accent' : 'border-border'}`}>
        <View className="shrink flex-row items-center gap-2">
          {currentOption?.fieldIcon ?? currentOption?.icon ?? null}
          <Text numberOfLines={1} className="shrink text-lg text-text">
            {current}
          </Text>
        </View>
        <Icon name={page ? 'chevron-right' : open ? 'chevron-up' : 'chevron-down'} size={20} color={colors['text-muted']} />
      </Pressable>
      {shown && !page ? <View className="mt-1 overflow-hidden rounded-xl border border-border bg-surface-raised">{choices}</View> : null}
    </View>
  );
}

/**
 * The choices, under a search box when `search`. As a page, the search box (opened from the header, so it takes the
 * keyboard at once) stays pinned and the list scrolls under it, ending with room for the keyboard.
 */
function SelectChoices<T extends string>({
  label,
  options,
  value,
  onPick,
  page,
  search,
  query,
  onQuery,
}: {
  label: string;
  options: Option<T>[];
  value: T;
  onPick: (value: T) => void;
  page: boolean;
  search: boolean;
  query: string;
  onQuery: (query: string) => void;
}) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const keyboardRoom = useContext(PanelPageKeyboardRoom);
  const [scrolled, setScrolled] = useState(false);
  const shown = filterOptions(options, query);
  const searchBox = search ? (
    <View className={page ? `border-b px-4 pb-3 pt-2 ${scrolled ? 'border-border-subtle' : 'border-transparent'}` : 'p-2'}>
      <TextField
        nested={!page}
        icon="magnify"
        clearable
        autoFocus={page}
        accessibilityLabel={`Search ${label.toLowerCase()}`}
        placeholder="Search"
        value={query}
        onChangeText={onQuery}
        autoCorrect={false}
        returnKeyType="done"
      />
    </View>
  ) : null;
  // As a page the rows are inset like the search box, so the lines between them stop short of the panel's sides.
  const rows = (
    <View testID="menu-select-options" className={page ? 'px-4' : undefined}>
      {shown.map((option, i) => (
        <Pressable
          key={option.value}
          accessibilityRole="button"
          accessibilityState={{ selected: option.value === value }}
          onPress={() => onPick(option.value)}
          // The chosen option: the selected fill, its label amber, and the check.
          className={`active:opacity-60 flex-row items-center justify-between ${option.value === value ? 'bg-accent-selected' : ''} ${page ? `min-h-12 px-3 py-3 ${i > 0 ? 'border-t border-border' : ''}` : 'px-3 py-3'}`}>
          <View className="shrink flex-row items-center gap-2">
            {option.icon ?? null}
            <Text className={option.value === value ? 'text-base font-semibold text-accent' : 'text-base text-text'}>{option.label}</Text>
          </View>
          {option.value === value ? <Icon name="check" size={18} color={colors.accent} /> : null}
        </Pressable>
      ))}
      {shown.length === 0 ? <Text className="px-3 py-3 text-base text-text-muted">No matches</Text> : null}
    </View>
  );
  if (!page)
    return (
      <>
        {searchBox}
        {rows}
      </>
    );
  return (
    <View style={{ flex: 1 }}>
      {searchBox}
      <ScrollView
        testID="menu-select-scroll"
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={100}
        onScroll={(e) => setScrolled(e.nativeEvent.contentOffset.y > 0)}
        contentContainerStyle={{ paddingTop: search ? 0 : 8 }}>
        <View style={{ paddingBottom: insets.bottom + 16 }}>{rows}</View>
        {keyboardRoom}
      </ScrollView>
    </View>
  );
}
