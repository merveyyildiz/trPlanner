import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import * as Haptics from 'expo-haptics';
import type { ReminderAnchor } from '@trplanner/shared';

import { useDb } from '@/features/data/DatabaseProvider';
import { Dialog, useToast } from '@/ui';

import { formatOffsetAmount } from '../offset-format';
import { createReminder, deleteReminder, REMINDER_MESSAGES, ValidationError } from '../operations';
import { useReminderPlatform } from '../RemindersProvider';
import {
  toastSuggestionFor,
  type ReminderSubject,
  type SubjectNoun,
  type ToastSuggestion,
} from '../subject';
import type { ReminderTarget } from '../types';

// The write-side flows around a reminder that more than one screen needs: add (with the one-time
// notification pre-prompt, spec F3), delete with confirmation (F4) and the save-toast suggestion
// (F8). Mounted once under RemindersProvider so the dialogs are not tied to a closing sheet.

export const REMINDER_TOASTS = {
  added: 'Hatırlatma eklendi',
  deleted: 'Hatırlatma silindi',
  saveFailed: 'Hatırlatma kaydedilemedi. Tekrar dene.',
} as const;

export interface AddReminderInput {
  target: ReminderTarget;
  anchor?: ReminderAnchor;
  offsetMinutes: number;
  /** Used only for the pre-prompt example ("Uçuşundan 3 saat önce gibi"). */
  noun: SubjectNoun;
  /** Skip the `Hatırlatma eklendi` toast (the caller shows its own). */
  silent?: boolean;
}

export interface ReminderUiApi {
  /** Saves first, then maybe asks about notifications. Resolves true when the reminder was saved. */
  addReminder: (input: AddReminderInput) => Promise<boolean>;
  /** Opens the `Hatırlatma silinsin mi?` dialog. */
  requestDelete: (
    reminderId: string,
    hooks?: { onWillDelete?: () => void; onDeleted?: () => void },
  ) => void;
  /** The toast after saving a NEW record: `Eklendi`, plus the one-tap suggestion when it applies. */
  announceCreated: (subject: ReminderSubject | null) => void;
}

const ReminderUiContext = createContext<ReminderUiApi | null>(null);

export function useReminderUi(): ReminderUiApi {
  const api = useContext(ReminderUiContext);
  if (api === null) {
    throw new Error('useReminderUi must be used inside <ReminderUiProvider>');
  }
  return api;
}

const NOUN_ABLATIVE: Record<SubjectNoun, string> = {
  flight: 'Uçuşundan',
  transport: 'Yolculuğundan',
  item: 'Etkinliğinden',
  stay: 'Girişinden',
};

function prePromptMessage(example: { noun: SubjectNoun; anchor?: ReminderAnchor; offset: number }) {
  const noun =
    example.noun === 'stay' && example.anchor === 'check_out'
      ? 'Çıkışından'
      : NOUN_ABLATIVE[example.noun];
  const lead =
    example.offset > 0
      ? `${noun} ${formatOffsetAmount(example.offset)} önce gibi, seçtiğin`
      : 'Seçtiğin';
  return `${lead} zamanlarda telefonun haber versin. Bildirimler internet olmadan da gelir.`;
}

export function ReminderUiProvider({ children }: { children: ReactNode }) {
  const db = useDb();
  const toast = useToast();
  const platform = useReminderPlatform();
  const [prePrompt, setPrePrompt] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<{
    id: string;
    hooks: { onWillDelete?: () => void; onDeleted?: () => void };
  } | null>(null);

  // The platform value changes on every reconcile; the callbacks read the latest through a ref so
  // consumers (and the toast action) never hold a stale permission.
  const platformRef = useRef(platform);
  platformRef.current = platform;

  const addReminder = useCallback(
    async (input: AddReminderInput): Promise<boolean> => {
      try {
        await createReminder(db, {
          target: input.target,
          anchor: input.anchor,
          offsetMinutes: input.offsetMinutes,
        });
      } catch (error) {
        toast.show({
          message: error instanceof ValidationError ? error.message : REMINDER_TOASTS.saveFailed,
        });
        return false;
      }
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      if (input.silent !== true) toast.show({ message: REMINDER_TOASTS.added });
      const current = platformRef.current;
      // The reminder is already saved: the question only decides whether it will also ring.
      if (current.isSupported && current.permission === 'undetermined' && !current.prePromptSeen) {
        setPrePrompt(
          prePromptMessage({ noun: input.noun, anchor: input.anchor, offset: input.offsetMinutes }),
        );
      }
      return true;
    },
    [db, toast],
  );

  const requestDelete = useCallback<ReminderUiApi['requestDelete']>(
    (id, hooks = {}) => setDeleting({ id, hooks }),
    [],
  );

  const announceCreated = useCallback(
    (subject: ReminderSubject | null) => {
      const suggestion: ToastSuggestion | null =
        subject === null ? null : toastSuggestionFor(subject, new Date());
      if (subject === null || suggestion === null) {
        toast.show({ message: 'Eklendi' });
        return;
      }
      const target: ReminderTarget =
        subject.type === 'item'
          ? { kind: 'item', itemId: subject.item.id }
          : { kind: 'stay', stayId: subject.stay.id };
      toast.show({
        message: 'Eklendi',
        action: {
          label: suggestion.label,
          onPress: () =>
            void addReminder({
              target,
              anchor: suggestion.anchor,
              offsetMinutes: suggestion.offsetMinutes,
              noun: suggestion.noun,
            }),
        },
      });
    },
    [toast, addReminder],
  );

  const confirmDelete = async (): Promise<void> => {
    const pending = deleting;
    setDeleting(null);
    if (pending === null) return;
    try {
      pending.hooks.onWillDelete?.();
      await deleteReminder(db, pending.id);
      toast.show({ message: REMINDER_TOASTS.deleted });
      pending.hooks.onDeleted?.();
    } catch {
      toast.show({ message: REMINDER_MESSAGES.notFound });
    }
  };

  const answerPrePrompt = async (accept: boolean): Promise<void> => {
    setPrePrompt(null);
    await platform.markPrePromptSeen();
    if (accept) await platform.requestPermission();
  };

  const api = useMemo<ReminderUiApi>(
    () => ({ addReminder, requestDelete, announceCreated }),
    [addReminder, requestDelete, announceCreated],
  );

  return (
    <ReminderUiContext.Provider value={api}>
      {children}
      <Dialog
        visible={prePrompt !== null}
        title="Hatırlatmalar bildirim olarak gelsin mi?"
        message={prePrompt ?? undefined}
        onRequestClose={() => void answerPrePrompt(false)}
        actions={[
          { label: 'Devam', tone: 'primary', onPress: () => void answerPrePrompt(true) },
          { label: 'Şimdi değil', onPress: () => void answerPrePrompt(false) },
        ]}
      />
      <Dialog
        visible={deleting !== null}
        title="Hatırlatma silinsin mi?"
        onRequestClose={() => setDeleting(null)}
        actions={[
          { label: 'Sil', tone: 'danger', onPress: () => void confirmDelete() },
          { label: 'Vazgeç', onPress: () => setDeleting(null) },
        ]}
      />
    </ReminderUiContext.Provider>
  );
}
