import { create } from 'zustand';

/** `average`: Average mode's own notice (hold still), in its orange, with a `title`. */
export type ToastKind = 'error' | 'info' | 'average';
/**
 * `detail`: a quieter second line (what to do about it). `title`: a short heading before the message (Average mode's
 * notice). `sticky`: stays until its close button is pressed (no timeout, no tap-to-dismiss). `durationMs`: how long it
 * shows unless sticky (toastDuration, unless the caller asked for another). `emphasis`: a part of the message (a callsign)
 * to set in bold mono.
 */
type ToastValue = { id: number; message: string; title?: string; detail?: string; emphasis?: string; kind: ToastKind; sticky: boolean; durationMs: number };
type ToastOptions = { sticky?: boolean; detail?: string; title?: string; emphasis?: string; durationMs?: number };

/** Time to read: a floor, plus a little for every character, up to a cap. An error stays longer: it often says what to do. */
const BASE_MS = 4000;
const PER_CHARACTER_MS = 60;
const MAX_MS = 8000;
const ERROR_EXTRA_MS = 1500;
const ERROR_MAX_MS = 10_000;

/** How long a toast shows: 4 s plus 60 ms a character (title, message and second line), at most 8 s; an error 1.5 s more, at most 10 s. */
export function toastDuration(message: string, kind: ToastKind, opts?: { detail?: string; title?: string }): number {
  const characters = message.length + (opts?.detail?.length ?? 0) + (opts?.title?.length ?? 0);
  const error = kind === 'error';
  return Math.min(BASE_MS + (error ? ERROR_EXTRA_MS : 0) + PER_CHARACTER_MS * characters, error ? ERROR_MAX_MS : MAX_MS);
}

type ToastState = {
  toast: ToastValue | null;
  show: (message: string, kind?: ToastKind, opts?: ToastOptions) => void;
  /** Hides the current toast; with an id, only if it is still that toast. */
  hide: (id?: number) => void;
};

let nextId = 1;

export const useToast = create<ToastState>()((set, get) => ({
  toast: null,
  show: (message, kind = 'error', opts) =>
    set({
      toast: {
        id: nextId++,
        message,
        title: opts?.title,
        detail: opts?.detail,
        emphasis: opts?.emphasis,
        kind,
        sticky: opts?.sticky ?? false,
        durationMs: opts?.durationMs ?? toastDuration(message, kind, opts),
      },
    }),
  hide: (id) => {
    const current = get().toast;
    if (current && (id === undefined || current.id === id)) set({ toast: null });
  },
}));
