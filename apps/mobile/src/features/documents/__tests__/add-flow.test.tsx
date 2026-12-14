import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react-native';

import { ThemeProvider, ToastProvider } from '@/ui';

import { DocumentFormModal } from '../components/DocumentFormModal';
import { useAddDocument } from '../use-add-document';

const mockPick = jest.fn();
const mockInspect = jest.fn();
const mockAdd = jest.fn();
const mockUpdate = jest.fn();
const mockDiscard = jest.fn();

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), back: jest.fn() }) }));
jest.mock('@/features/data/DatabaseProvider', () => ({ useDb: () => ({}) }));
jest.mock('../DocumentStoreProvider', () => ({
  useDocumentStore: () => ({ discardTemporary: mockDiscard }),
}));
jest.mock('../pick-document', () => ({ pickDocument: () => mockPick() }));
jest.mock('../operations', () => ({
  DOCUMENT_MESSAGES: { nameRequired: 'Bir ad yaz.' },
  ValidationError: class ValidationError extends Error {},
  inspectPickedFile: (...args: unknown[]) => mockInspect(...args),
  addDocument: (...args: unknown[]) => mockAdd(...args),
  updateDocument: (...args: unknown[]) => mockUpdate(...args),
}));
jest.mock('@/features/trips/use-trips', () => ({ useTripDetail: () => ({ days: [] }) }));
jest.mock('@/features/expenses/link-options', () => ({
  foldText: (text: string) => text.toLowerCase(),
  useLinkOptions: () => ({ options: [], loading: false, error: null, refresh: jest.fn() }),
}));

const file = {
  uri: 'file:///cache/Bilet.final.pdf',
  name: 'Bilet.final.pdf',
  mimeType: 'application/pdf',
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe('useAddDocument', () => {
  it('a cancelled picker changes nothing', async () => {
    mockPick.mockResolvedValue(null);
    const { result } = renderHook(() => useAddDocument('t'));
    await act(() => result.current.start(null));
    expect(result.current.pending).toBeNull();
    expect(result.current.rejection).toBeNull();
    expect(mockInspect).not.toHaveBeenCalled();
  });

  it('a rejected file shows the message and discards the temporary copy', async () => {
    mockPick.mockResolvedValue(file);
    mockInspect.mockResolvedValue({
      ok: false,
      reason: 'size',
      message: 'Dosya çok büyük.',
      sizeBytes: 1,
    });
    const { result } = renderHook(() => useAddDocument('t'));
    await act(() => result.current.start(null));
    expect(result.current.rejection).toBe('Dosya çok büyük.');
    expect(result.current.pending).toBeNull();
    expect(mockDiscard).toHaveBeenCalledWith(file.uri);
  });

  it('an accepted file waits for the form with its link; closing discards it', async () => {
    mockPick.mockResolvedValue(file);
    mockInspect.mockResolvedValue({ ok: true, type: 'pdf', sizeBytes: 500 });
    const { result } = renderHook(() => useAddDocument('t'));
    const link = { kind: 'stay' as const, stayId: 's1' };
    await act(() => result.current.start(link));
    expect(result.current.pending).toMatchObject({ file, sizeBytes: 500, type: 'pdf', link });
    act(() => result.current.clearPending());
    expect(result.current.pending).toBeNull();
    expect(mockDiscard).toHaveBeenCalledWith(file.uri);
  });

  it('a picker failure becomes a message, not a crash', async () => {
    mockPick.mockRejectedValue(new Error('boom'));
    const { result } = renderHook(() => useAddDocument('t'));
    await act(() => result.current.start(null));
    expect(result.current.rejection).toBe('Dosya seçilemedi. Tekrar dene.');
  });
});

describe('DocumentFormModal', () => {
  const renderForm = (onClose = jest.fn()) =>
    render(
      <ThemeProvider scheme="light">
        <ToastProvider>
          <DocumentFormModal
            mode={{
              kind: 'create',
              tripId: 't',
              pending: { file, sizeBytes: 2048, type: 'pdf', link: null },
            }}
            onClose={onClose}
          />
        </ToastProvider>
      </ThemeProvider>,
    );

  it('prefills the name without the extension and saves with the trip link', async () => {
    mockAdd.mockResolvedValue('id');
    const onClose = jest.fn();
    renderForm(onClose);
    expect(screen.getByDisplayValue('Bilet.final')).toBeTruthy();
    expect(screen.getByText('PDF · 2 KB')).toBeTruthy();
    expect(screen.getByText(/telefonu kaybedersen belgeler de kaybolur/)).toBeTruthy();
    fireEvent.changeText(screen.getByDisplayValue('Bilet.final'), '  Uçuş bileti ');
    fireEvent.press(screen.getByText('Kaydet'));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mockAdd).toHaveBeenCalledWith(
      {},
      expect.anything(),
      expect.objectContaining({ tripId: 't', displayName: 'Uçuş bileti', link: null, file }),
    );
  });

  it('refuses an empty name without calling the operation', async () => {
    renderForm();
    fireEvent.changeText(screen.getByDisplayValue('Bilet.final'), '   ');
    fireEvent.press(screen.getByText('Kaydet'));
    expect(await screen.findByText('Bir ad yaz.')).toBeTruthy();
    expect(mockAdd).not.toHaveBeenCalled();
  });

  it('keeps the form open and shows the reason when the save fails', async () => {
    const { ValidationError } = jest.requireMock('../operations') as {
      ValidationError: new (message: string) => Error;
    };
    mockAdd.mockRejectedValue(
      new ValidationError(
        'Dosya kaydedilemedi. Telefonda boş yer olduğundan emin ol ve tekrar dene.',
      ),
    );
    const onClose = jest.fn();
    renderForm(onClose);
    fireEvent.press(screen.getByText('Kaydet'));
    expect(await screen.findByText(/Dosya kaydedilemedi/)).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });
});
