import { StyleSheet } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';

import { ThemeProvider } from '../../theme';
import { Banner } from '../Banner';
import { Chip } from '../Chip';
import { ListRow } from '../ListRow';
import { TextField } from '../TextField';

function renderThemed(ui: ReactElement) {
  return render(<ThemeProvider scheme="dark">{ui}</ThemeProvider>);
}

describe('ListRow', () => {
  it('composes title and subtitle into one accessible label', () => {
    const onPress = jest.fn();
    renderThemed(<ListRow title="Hotel Central" subtitle="3 nights" onPress={onPress} />);
    fireEvent.press(screen.getByRole('button', { name: 'Hotel Central, 3 nights' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe('Chip', () => {
  it('reports selected state to assistive tech', () => {
    renderThemed(<Chip kind="meal" label="Meal" selected onPress={jest.fn()} />);
    expect(screen.getByRole('button', { name: 'Meal' }).props.accessibilityState).toMatchObject({
      selected: true,
    });
  });
});

describe('TextField', () => {
  it('labels the input and includes the error in the accessible label', () => {
    renderThemed(<TextField label="Trip name" error="Name is required" />);
    expect(screen.getByLabelText('Trip name, error: Name is required')).toBeTruthy();
    expect(screen.getByText('Name is required')).toBeTruthy();
  });

  it('is not editable when disabled', () => {
    renderThemed(<TextField label="Trip name" disabled />);
    expect(screen.getByLabelText('Trip name').props.editable).toBe(false);
  });
});

describe('Banner', () => {
  it('calls onDismiss from an accessible dismiss button', () => {
    const onDismiss = jest.fn();
    renderThemed(<Banner variant="offline" message="You are offline" onDismiss={onDismiss} />);
    fireEvent.press(screen.getByRole('button', { name: 'Dismiss message' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('has no dismiss button unless dismissible', () => {
    renderThemed(<Banner variant="error" message="Sync failed" />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('renders one action button with a 44pt target and runs it', () => {
    const onPress = jest.fn();
    renderThemed(
      <Banner
        variant="warning"
        message="Bildirimler kapalı."
        action={{ label: 'Ayarları aç', onPress }}
      />,
    );
    const button = screen.getByRole('button', { name: 'Ayarları aç' });
    expect(StyleSheet.flatten(button.props.style).minHeight).toBe(44);
    fireEvent.press(button);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('names the dismiss button with a custom label', () => {
    renderThemed(
      <Banner variant="info" message="İpucu" onDismiss={jest.fn()} dismissLabel="Uyarıyı kapat" />,
    );
    expect(screen.getByRole('button', { name: 'Uyarıyı kapat' })).toBeTruthy();
  });
});
