import { useEffect, useRef, useState } from 'react';

import { useProfile } from '@/stores/profile';

/**
 * A callsign field's editing rules, shared by Settings and Account: the text shows the stored callsign, follows a save
 * made elsewhere unless an edit is under way, and `commit` (end of editing) saves through `save`, which normalizes it
 * and returns false (changing nothing) when it breaks the rule; `commit` returns whether the text now stored is the one
 * shown. `cancel` drops the edit and shows the stored callsign again. Text typed but never committed is still saved when
 * the field goes away (a menu closed or a screen left with the keyboard up).
 */
export function useCallsignDraft(save: (raw: string) => boolean) {
  const stored = useProfile((s) => s.callsign);
  const [text, setText] = useState(stored ?? '');
  const [invalid, setInvalid] = useState(false);
  // Text typed since the last save.
  const pending = useRef<string | null>(null);
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });
  // A callsign saved elsewhere (the callsign sheet) shows here, unless an edit is under way.
  const [shown, setShown] = useState(stored);
  if (stored !== shown) {
    setShown(stored);
    if (pending.current === null) setText(stored ?? '');
  }

  useEffect(
    () => () => {
      if (pending.current !== null) saveRef.current(pending.current);
    },
    [],
  );

  const change = (next: string) => {
    setText(next);
    pending.current = next;
  };

  const commit = (): boolean => {
    if (pending.current === null) return !invalid;
    pending.current = null;
    const saved = saveRef.current(text);
    setInvalid(!saved);
    if (saved) setText(useProfile.getState().callsign ?? '');
    return saved;
  };

  const cancel = () => {
    pending.current = null;
    setInvalid(false);
    setText(useProfile.getState().callsign ?? '');
  };

  return { text, invalid, change, commit, cancel };
}
