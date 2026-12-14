import { StyleSheet, View } from 'react-native';

import { checkAmount, sanitizeAmountInput } from '@/features/expenses/expense-form';
import { moneyHint, moneyPlaceholder, spokenMoney } from '@/features/expenses/expense-model';
import { Chip, Text, TextField, useTheme } from '@/ui';

export type CostFieldsProps = {
  label?: string;
  amount: string;
  currency: string;
  onAmountChange: (text: string) => void;
  onCurrencyChange: (text: string) => void;
  amountError?: string;
  currencyError?: string;
  onBlur?: () => void;
  /** Currency chips; the usual four by default (the expense form passes the trip's own). */
  currencyOptions?: readonly string[];
  /** Muted line under the field (`Planlanan ücretten dolduruldu…`). */
  note?: string;
  autoFocus?: boolean;
};

const DEFAULT_CURRENCY_CHIPS = ['TRY', 'EUR', 'USD', 'GBP'] as const;

/**
 * Amount + currency for every money field. The hint and the readout follow the selected currency
 * (UX spec S8): `1.250` means different things on EUR and KWD, so the field says how it read it.
 */
export function CostFields({
  label = 'Ücret',
  amount,
  currency,
  onAmountChange,
  onCurrencyChange,
  amountError,
  currencyError,
  onBlur,
  currencyOptions = DEFAULT_CURRENCY_CHIPS,
  note,
  autoFocus = false,
}: CostFieldsProps) {
  const theme = useTheme();
  const code = currency.trim().toUpperCase();
  const hasCode = /^[A-Z]{3}$/.test(code);
  const checked = amount.trim() !== '' && hasCode ? checkAmount(amount, code) : null;
  const hint = hasCode ? moneyHint(code) : undefined;
  const readout = checked?.readout ?? null;
  return (
    <View style={{ gap: theme.space.sm }}>
      <TextField
        label={label}
        value={amount}
        onChangeText={(text) => onAmountChange(sanitizeAmountInput(text))}
        onBlur={onBlur}
        placeholder={hasCode ? moneyPlaceholder(code) : 'Örn. 1.250,50'}
        keyboardType="decimal-pad"
        autoFocus={autoFocus}
        accessibilityHint={hint}
        error={amountError}
      />
      {amountError === undefined && readout !== null && checked?.minor != null ? (
        <Text
          variant="bodySmall"
          accessibilityLiveRegion="polite"
          accessibilityLabel={`Okunan tutar ${spokenMoney(checked.minor, code)}`}
        >
          {readout}
        </Text>
      ) : null}
      {hint !== undefined ? (
        <Text variant="bodySmall" tone="textMuted">
          {hint}
        </Text>
      ) : null}
      {note !== undefined ? (
        <Text variant="bodySmall" tone="textMuted">
          {note}
        </Text>
      ) : null}
      <View style={[styles.rowWrap, { gap: theme.space.sm }]}>
        {currencyOptions.map((option) => (
          <Chip
            key={option}
            label={option}
            selected={currency === option}
            onPress={() => onCurrencyChange(option)}
          />
        ))}
      </View>
      <TextField
        label="Para birimi (ISO, örn. TRY)"
        value={currency}
        onChangeText={(text) => onCurrencyChange(text.toUpperCase().slice(0, 3))}
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={3}
        error={currencyError}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  rowWrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
});
