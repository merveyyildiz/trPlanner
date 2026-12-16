import { fireEvent, render, screen } from '@testing-library/react-native';
import { Plus, UserRound } from 'lucide-react-native';

import { ThemeProvider } from '../../theme';
import { PageHeader } from '../PageHeader';

jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

function renderHeader(props: Partial<React.ComponentProps<typeof PageHeader>> = {}) {
  render(
    <ThemeProvider scheme="light">
      <PageHeader title="Seyahatlerim" showBack={false} {...props} />
    </ThemeProvider>,
  );
}

describe('PageHeader', () => {
  it('shows a labelled left action in place of the back button and fires it', () => {
    const onLeftPress = jest.fn();
    renderHeader({ leftIcon: UserRound, onLeftPress, leftLabel: 'Profil' });
    fireEvent.press(screen.getByRole('button', { name: 'Profil' }));
    expect(onLeftPress).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Geri' })).toBeNull();
  });

  it('labels the right action', () => {
    const onRightPress = jest.fn();
    renderHeader({ rightIcon: Plus, onRightPress, rightLabel: 'Yeni seyahat' });
    fireEvent.press(screen.getByRole('button', { name: 'Yeni seyahat' }));
    expect(onRightPress).toHaveBeenCalledTimes(1);
  });

  it('keeps the back button when showBack is on', () => {
    renderHeader({ showBack: true, leftIcon: UserRound, onLeftPress: jest.fn() });
    expect(screen.getByRole('button', { name: 'Geri' })).toBeTruthy();
  });
});
