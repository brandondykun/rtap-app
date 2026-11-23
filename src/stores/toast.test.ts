import { toastDuration, useToast } from './toast';

beforeEach(() => useToast.setState({ toast: null }));

describe('toast store', () => {
  it('shows a toast with a fresh id', () => {
    useToast.getState().show('Boom');
    const first = useToast.getState().toast;
    expect(first).toMatchObject({ message: 'Boom', kind: 'error' });
    useToast.getState().show('Hello', 'info');
    expect(useToast.getState().toast?.id).not.toBe(first?.id);
  });

  it('hides only the toast it was asked to hide', () => {
    useToast.getState().show('Old');
    const old = useToast.getState().toast!.id;
    useToast.getState().show('New');
    useToast.getState().hide(old);
    expect(useToast.getState().toast?.message).toBe('New');
    useToast.getState().hide();
    expect(useToast.getState().toast).toBeNull();
  });

  it('marks a toast sticky only when asked', () => {
    useToast.getState().show('Plain');
    expect(useToast.getState().toast).toMatchObject({ sticky: false });
    useToast.getState().show('Stay', 'info', { sticky: true });
    expect(useToast.getState().toast).toMatchObject({ message: 'Stay', kind: 'info', sticky: true });
  });

  it('gives a toast time to read: 4 s plus 60 ms a character, at most 8 s', () => {
    expect(toastDuration('Saved', 'info')).toBe(4300);
    // The sign-in callsign note: 41 characters.
    expect(toastDuration('Callsign set to VIPER 1 from your account', 'info')).toBe(6460);
    expect(toastDuration('x'.repeat(200), 'info')).toBe(8000);
  });

  it('keeps an error 1.5 s longer, at most 10 s, and counts its title and second line too', () => {
    expect(toastDuration('Saved', 'error')).toBe(5800);
    expect(toastDuration('Saved', 'error', { detail: 'Try again.' })).toBe(6400);
    expect(toastDuration('Hold', 'average', { title: 'STILL' })).toBe(4540);
    expect(toastDuration('x'.repeat(200), 'error')).toBe(10000);
  });

  it('stores the duration it will show for, or the one asked for', () => {
    useToast.getState().show('Saved', 'info');
    expect(useToast.getState().toast).toMatchObject({ durationMs: 4300 });
    useToast.getState().show('Example', 'info', { durationMs: 10_000 });
    expect(useToast.getState().toast).toMatchObject({ durationMs: 10_000 });
  });
});
