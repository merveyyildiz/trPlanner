import { StyleSheet, View } from 'react-native';

import { Chip, TextField, useTheme } from '@/ui';

export type CostFieldsProps = {
  label?: string;
  amount: string;
  currency: string;
  onAmountChange: (text: string) => void;
  onCurrencyChange: (text: string) => void;
  amountError?: string;
  currencyError?: string;
  onBlur?: () => void;
};

const CURRENCY_CHIPS = ['TRY', 'EUR', 'USD', 'GBP'] as const;

export function CostFields({
  label = 'Ücret',
  amount,
  currency,
  onAmountChange,
  onCurrencyChange,
  amountError,
  currencyError,
  onBlur,
}: CostFieldsProps) {
  const theme = useTheme();
  return (
    <View style={{ gap: theme.space.sm }}>
      <TextField
        label={label}
        value={amount}
        onChangeText={onAmountChange}
        onBlur={onBlur}
        placeholder="Örn. 45,00"
        keyboardType="decimal-pad"
        error={amountError}
      />
      <View style={[styles.rowWrap, { gap: theme.space.sm }]}>
        {CURRENCY_CHIPS.map((code) => (
          <Chip
            key={code}
            label={code}
            selected={currency === code}
            onPress={() => onCurrencyChange(code)}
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
