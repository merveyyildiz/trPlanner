import { AlarmClock } from 'lucide-react-native';

import { Banner } from '@/ui';

import { pickReminderBanner, type BannerInputs } from '../banner-priority';
import { useReminderPlatform } from '../RemindersProvider';

export const REMINDER_BANNER_COPY = {
  web: 'Bu tarayıcıda bildirim gönderilmez. Hatırlatmalar telefonundaki uygulamada çalışır.',
  undetermined: 'Bildirim izni verilmedi. Hatırlatmalar kayıtlı ama bildirim gelmeyecek.',
  denied: 'Bildirimler kapalı. Hatırlatmalar kayıtlı ama bildirim gelmeyecek.',
  exact:
    'Bu telefonda bildirimler gecikebilir, bazen bir saate kadar. Tam zamanında gelmesi için "Alarmlar ve hatırlatıcılar" iznini aç.',
} as const;

export type ReminderBannerProps = Pick<BannerInputs, 'engaged' | 'anyRings' | 'composing'> & {
  /** The editor shows only the exact-alarm hint; the permission banners live in the section. */
  onlyExact?: boolean;
};

/** The permission / platform banner of the reminder section and the editor (spec S2, S3). */
export function ReminderBanner({
  engaged,
  anyRings,
  composing,
  onlyExact = false,
}: ReminderBannerProps) {
  const platform = useReminderPlatform();
  const kind = pickReminderBanner({
    permission: platform.permission,
    exactAlarm: platform.exactAlarm,
    prePromptSeen: platform.prePromptSeen,
    exactHintDismissed: platform.exactHintDismissed,
    engaged,
    anyRings,
    composing,
  });
  if (onlyExact && kind !== 'exact') return null;
  switch (kind) {
    case null:
      return null;
    case 'web':
      return <Banner variant="info" message={REMINDER_BANNER_COPY.web} />;
    case 'undetermined':
      return (
        <Banner
          variant="info"
          message={REMINDER_BANNER_COPY.undetermined}
          action={{ label: 'İzin ver', onPress: () => void platform.requestPermission() }}
        />
      );
    case 'denied':
      return (
        <Banner
          variant="warning"
          message={REMINDER_BANNER_COPY.denied}
          action={{ label: 'Ayarları aç', onPress: platform.openSettings }}
        />
      );
    case 'exact':
      return (
        <Banner
          variant="info"
          icon={AlarmClock}
          message={REMINDER_BANNER_COPY.exact}
          action={{ label: 'İzin ver', onPress: () => void platform.requestExactAlarm() }}
          onDismiss={() => void platform.dismissExactHint()}
          dismissLabel="Uyarıyı kapat"
        />
      );
    default: {
      const unreachable: never = kind;
      return unreachable;
    }
  }
}
