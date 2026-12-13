import { useMemo } from 'react';
import { Linking } from 'react-native';
import { linkify, phoneToTel } from '@trplanner/shared';

import { Text, useTheme, useToast } from '@/ui';

export type NoteLinkTarget = { label: string; target: string };

/** Screen-reader actions for the links and numbers in a note (the text itself is one element there). */
export function noteLinkTargets(body: string): NoteLinkTarget[] {
  const out: NoteLinkTarget[] = [];
  for (const segment of linkify(body)) {
    if (segment.type === 'url') {
      const host = segment.value.replace(/^[a-z]+:\/\//i, '').split(/[/?#]/)[0] ?? segment.value;
      out.push({ label: `Bağlantıyı aç: ${host}`, target: segment.value });
    } else if (segment.type === 'phone') {
      out.push({
        label: `Ara: ${segment.value}`,
        target: `tel:${phoneToTel(segment.value)}`,
      });
    }
  }
  return out;
}

export type NoteBodyProps = {
  body: string;
  numberOfLines?: number;
};

/** Plain text with tappable links and phone numbers (ADR 0017); the stored text is never changed. */
export function NoteBody({ body, numberOfLines }: NoteBodyProps) {
  const theme = useTheme();
  const toast = useToast();
  const segments = useMemo(() => linkify(body), [body]);

  const open = (target: string): void => {
    Linking.openURL(target).catch(() => toast.show({ message: 'Bağlantı açılamadı.' }));
  };

  return (
    <Text variant="bodyMedium" numberOfLines={numberOfLines}>
      {segments.map((segment, index) => {
        if (segment.type === 'text') {
          return segment.value;
        }
        const target = segment.type === 'url' ? segment.value : `tel:${phoneToTel(segment.value)}`;
        return (
          <Text
            key={`${index}:${segment.value}`}
            variant="bodyMedium"
            accessibilityRole="link"
            accessibilityHint={segment.type === 'url' ? 'Bağlantıyı açar' : 'Numarayı arar'}
            onPress={() => open(target)}
            style={{ color: theme.color.accent, textDecorationLine: 'underline' }}
          >
            {segment.value}
          </Text>
        );
      })}
    </Text>
  );
}
