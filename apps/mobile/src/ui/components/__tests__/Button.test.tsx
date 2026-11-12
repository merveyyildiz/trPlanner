import { fireEvent, render, screen } from '@testing-library/react-native';

import { Button } from '../Button';
import { ThemeProvider } from '../../theme';

function renderButton(props: Partial<React.ComponentProps<typeof Button>> = {}) {
  const onPress = jest.fn();
  render(
    <ThemeProvider scheme="light">
      <Button label="Save trip" onPress={onPress} {...props} />
    </ThemeProvider>,
  );
  return onPress;
}

describe('Button', () => {
  it('exposes a button role and label, and fires onPress', () => {
    const onPress = renderButton();
    fireEvent.press(screen.getByRole('button', { name: 'Save trip' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('does not fire onPress when disabled', () => {
    const onPress = renderButton({ disabled: true });
    fireEvent.press(screen.getByRole('button', { name: 'Save trip' }));
    expect(onPress).not.toHaveBeenCalled();
  });

  it('is busy and inert while loading', () => {
    const onPress = renderButton({ loading: true });
    const button = screen.getByRole('button', { name: 'Save trip' });
    expect(button.props.accessibilityState).toMatchObject({ busy: true, disabled: true });
    fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });
});
