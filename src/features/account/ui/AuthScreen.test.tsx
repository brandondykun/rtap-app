import { fireEvent, screen, within } from '@testing-library/react-native';
import { Text } from 'react-native';
import * as KeyboardControllerLib from 'react-native-keyboard-controller';
import * as SafeArea from 'react-native-safe-area-context';

import { renderWithProviders } from '@/test-utils/render';

import { AuthScreen } from './AuthScreen';

const mockDims = { width: 390, height: 844, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: () => mockDims }));

beforeEach(() => Object.assign(mockDims, { width: 390, height: 844 }));

function SignIn({ onBack = () => {} }: { onBack?: () => void }) {
  return (
    <AuthScreen
      eyebrow="Welcome back"
      title="Sign in"
      subtitle="Pick up where your team left off."
      aside={<Text>New to RTAP?</Text>}
      onBack={onBack}
      footer={<Text>Footer link</Text>}>
      <Text>The form</Text>
    </AuthScreen>
  );
}

describe('AuthScreen', () => {
  it('on iOS, turns keyboard tracking off while account screens are open and back on when the last one closes', async () => {
    const setEnabled = jest.fn();
    jest.spyOn(KeyboardControllerLib, 'useKeyboardController').mockReturnValue({ enabled: true, setEnabled });
    const first = await renderWithProviders(<SignIn onBack={jest.fn()} />);
    const second = await renderWithProviders(<SignIn onBack={jest.fn()} />);
    expect(setEnabled).toHaveBeenLastCalledWith(false);
    await second.unmount();
    expect(setEnabled).not.toHaveBeenCalledWith(true);
    await first.unmount();
    expect(setEnabled).toHaveBeenLastCalledWith(true);
  });

  it('on iOS, scrolls with React Native\'s own keyboard handling (no blink when iOS\'s Passwords bar appears)', async () => {
    await renderWithProviders(<SignIn onBack={jest.fn()} />);
    expect(screen.getByTestId('auth-scroll').props.automaticallyAdjustKeyboardInsets).toBe(true);
  });

  it('in portrait: back, the RTAP header, eyebrow, title, subtitle, form and footer', async () => {
    const onBack = jest.fn();
    await renderWithProviders(<SignIn onBack={onBack} />);
    expect(screen.getByTestId('auth-portrait')).toBeTruthy();
    expect(screen.queryByTestId('auth-landscape')).toBeNull();
    expect(screen.getByText('RTAP')).toBeTruthy();
    expect(screen.getByText('◆ WELCOME BACK').props.className).toContain('text-accent');
    expect(screen.getByRole('header', { name: 'Sign in' })).toBeTruthy();
    expect(screen.getByText('Pick up where your team left off.')).toBeTruthy();
    expect(screen.getByText('The form')).toBeTruthy();
    expect(screen.getByText('Footer link')).toBeTruthy();
    // The aside is landscape's stand-in for the footer.
    expect(screen.queryByText('New to RTAP?')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(onBack).toHaveBeenCalled();
  });

  it('in portrait: back and RTAP stay put over the scrolling form, with a divider once it has scrolled', async () => {
    await renderWithProviders(<SignIn onBack={jest.fn()} />);
    const scroll = screen.getByTestId('auth-scroll');
    expect(within(scroll).queryByRole('button', { name: 'Back' })).toBeNull();
    expect(within(screen.getByTestId('auth-top')).getByRole('button', { name: 'Back' })).toBeTruthy();
    expect(screen.getByTestId('auth-top-divider').props.className).toContain('bg-transparent');
    await fireEvent.scroll(scroll, { nativeEvent: { contentOffset: { x: 0, y: 40 } } });
    expect(screen.getByTestId('auth-top-divider').props.className).toContain('bg-border-subtle');
  });

  it('as a page modal on iOS: no room for the status bar (the modal starts below it), and Close in place of Back', async () => {
    // The global safe-area mock is itself a jest.fn: restoring a spy would drop its zero insets, so put them back instead.
    const insets = jest.spyOn(SafeArea, 'useSafeAreaInsets').mockReturnValue({ top: 59, right: 0, bottom: 34, left: 0 });
    try {
      const page = await renderWithProviders(<SignIn onBack={jest.fn()} />);
      expect(screen.getByTestId('auth-top').props.style.paddingTop).toBe(59 + 12);
      await page.unmount();
      await renderWithProviders(
        <AuthScreen modal eyebrow="Account" title="Plans" onBack={jest.fn()}>
          <Text>The form</Text>
        </AuthScreen>,
      );
      expect(screen.getByTestId('auth-top').props.style.paddingTop).toBe(12);
      expect(within(screen.getByTestId('auth-top')).getByRole('button', { name: 'Close' })).toBeTruthy();
    } finally {
      insets.mockReturnValue({ top: 0, right: 0, bottom: 0, left: 0 });
    }
  });

  it('in landscape: back stays put at the top of the left column', async () => {
    Object.assign(mockDims, { width: 844, height: 390 });
    await renderWithProviders(<SignIn onBack={jest.fn()} />);
    expect(within(screen.getByTestId('auth-aside-scroll')).queryByRole('button', { name: 'Back' })).toBeNull();
    expect(within(screen.getByTestId('auth-top')).getByRole('button', { name: 'Back' })).toBeTruthy();
  });

  it('in landscape: title, aside and the RTAP mark on the left, the form on the right', async () => {
    Object.assign(mockDims, { width: 844, height: 390 });
    await renderWithProviders(<SignIn />);
    expect(screen.getByTestId('auth-landscape')).toBeTruthy();
    expect(screen.queryByTestId('auth-portrait')).toBeNull();
    expect(screen.getByRole('header', { name: 'Sign in' })).toBeTruthy();
    expect(screen.getByText('New to RTAP?')).toBeTruthy();
    // The aside takes the subtitle's place, and the footer's.
    expect(screen.queryByText('Pick up where your team left off.')).toBeNull();
    expect(screen.queryByText('Footer link')).toBeNull();
    expect(screen.getByText('◆ TACTICAL MAPPING')).toBeTruthy();
    expect(screen.getByText('RTAP')).toBeTruthy();
    // The wordmark never breaks or overflows the column, at any text size.
    expect(screen.getByTestId('auth-mark-wordmark').props).toMatchObject({ numberOfLines: 1, adjustsFontSizeToFit: true, maxFontSizeMultiplier: 1.2 });
    expect(screen.getByTestId('auth-mark-platform')).toHaveTextContent('REALTIME TEAM AWARENESS PLATFORM');
    expect(screen.getByText('Dominate.').props.className).toContain('text-accent');
    expect(screen.getByTestId('auth-mark-promise')).toHaveTextContent('Locate. Coordinate. Dominate.');
    expect(screen.getByTestId('auth-form')).toHaveTextContent('The form');
    expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy();
  });

  it('in landscape without an aside, shows the subtitle and keeps the footer under the form', async () => {
    Object.assign(mockDims, { width: 844, height: 390 });
    await renderWithProviders(
      <AuthScreen eyebrow="Verify email" title="Confirm email" subtitle="Enter the code" onBack={() => {}} footer={<Text>Footer link</Text>}>
        <Text>The form</Text>
      </AuthScreen>,
    );
    expect(screen.getByText('Enter the code')).toBeTruthy();
    expect(screen.getByTestId('auth-form')).toHaveTextContent(/The form.*Footer link/);
  });

  it('a warning: no back without onBack, the eyebrow in red, in landscape too, where the mark gives way', async () => {
    const warning = (
      <AuthScreen eyebrow="Pending deletion" title="Restore account?" subtitle="Scheduled" tone="warning">
        <Text>The form</Text>
      </AuthScreen>
    );
    await renderWithProviders(warning);
    expect(screen.getByText('◆ PENDING DELETION').props.className).toContain('text-danger');
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
    await screen.unmount();
    Object.assign(mockDims, { width: 844, height: 390 });
    await renderWithProviders(warning);
    expect(screen.getByText('◆ PENDING DELETION').props.className).toContain('text-danger');
    expect(screen.queryByTestId('auth-mark')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
  });

  it('in landscape with mark={false}: the eyebrow over the title and the aside alone on the left, no mark', async () => {
    Object.assign(mockDims, { width: 844, height: 390 });
    await renderWithProviders(
      <AuthScreen eyebrow="Signed in" title="Account" aside={<Text>The card</Text>} mark={false} onBack={() => {}}>
        <Text>The form</Text>
      </AuthScreen>,
    );
    expect(screen.getByText('◆ SIGNED IN').props.className).toContain('text-accent');
    expect(screen.getByTestId('auth-aside')).toHaveTextContent('The card');
    expect(screen.queryByTestId('auth-mark')).toBeNull();
  });

  it('in landscape with mark="small": the eyebrow over the title, and the small RTAP mark (logo, name, promise) low on the left', async () => {
    Object.assign(mockDims, { width: 844, height: 390 });
    await renderWithProviders(
      <AuthScreen eyebrow="Updated" title="Terms and Privacy" subtitle="Read them." mark="small">
        <Text>The form</Text>
      </AuthScreen>,
    );
    expect(screen.getByText('◆ UPDATED')).toBeTruthy();
    expect(screen.getByTestId('auth-aside')).toHaveTextContent('Read them.');
    expect(screen.queryByTestId('auth-mark')).toBeNull();
    const small = screen.getByTestId('auth-mark-small');
    expect(small).toHaveTextContent('RTAPLocate. Coordinate. Dominate.');
  });

  it('spread: the form fills the page top to bottom (so a spacer can pin its buttons low), in both orientations', async () => {
    const page = (
      <AuthScreen title="Terms and Privacy" spread>
        <Text>The form</Text>
      </AuthScreen>
    );
    const { unmount } = await renderWithProviders(page);
    expect(screen.getByTestId('auth-form').props.className).toContain('flex-1');
    await unmount();
    Object.assign(mockDims, { width: 844, height: 390 });
    await renderWithProviders(page);
    expect(screen.getByTestId('auth-form').props.className).toContain('flex-1');
    expect(screen.getByTestId('auth-scroll').props.contentContainerStyle).toMatchObject({ justifyContent: 'flex-start' });
  });

  it('draws the contours and grid behind', async () => {
    await renderWithProviders(<SignIn />);
    expect(screen.getByTestId('auth-contours')).toBeTruthy();
    expect(screen.getByTestId('auth-grid')).toBeTruthy();
  });
});
