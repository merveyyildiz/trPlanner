import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { ThemeProvider, ToastProvider } from '@/ui';

import { DocumentsScreen } from '../components/DocumentsScreen';
import { DocumentsSection } from '../components/DocumentsSection';
import type { AddDocumentFlow } from '../use-add-document';
import type { DocumentRow } from '../types';

const mockPush = jest.fn();
const mockDeleteDocument = jest.fn().mockResolvedValue(undefined);
const mockStart = jest.fn().mockResolvedValue(undefined);
let mockDocs: DocumentRow[] = [];
let mockMissing = new Set<string>();
let mockFlow: AddDocumentFlow;
let mockUsage = { count: 0, bytes: 0 };

jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: jest.fn() }) }));
jest.mock('@/features/data/DatabaseProvider', () => ({ useDb: () => ({}) }));
jest.mock('@/features/trips/use-trips', () => ({
  useTripDetail: () => ({ trip: { id: 't', name: 'Roma' }, days: [] }),
}));
jest.mock('@/features/expenses/link-options', () => ({
  useLinkOptions: () => ({
    options: [{ key: 'item:i1', target: { kind: 'item', itemId: 'i1' }, title: 'Uçuş TK1035' }],
    loading: false,
    error: null,
    refresh: jest.fn(),
  }),
}));
jest.mock('../DocumentStoreProvider', () => ({
  useDocumentStore: () => ({
    exists: (fileName: string) => !mockMissing.has(fileName),
    uriOf: (fileName: string) => `file:///${fileName}`,
    discardTemporary: jest.fn(),
  }),
}));
jest.mock('../use-documents', () => ({
  useDocuments: () => ({ documents: mockDocs, loading: false, error: null, refresh: jest.fn() }),
  useDocumentsForTarget: () => ({
    documents: mockDocs,
    loading: false,
    error: null,
    refresh: jest.fn(),
  }),
  useTripDocumentUsage: () => ({ usage: mockUsage }),
}));
jest.mock('../use-add-document', () => ({ useAddDocument: () => mockFlow }));
jest.mock('../operations', () => ({
  deleteDocument: (...args: unknown[]) => mockDeleteDocument(...args),
}));
jest.mock('../open-document', () => ({
  OPEN_FAILED_MESSAGE: 'x',
  openDocumentExternally: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('@/ui/components/Sheet', () => {
  const { View, Text } = require('react-native');
  return {
    Sheet: ({
      visible,
      title,
      children,
    }: {
      visible: boolean;
      title?: string;
      children: unknown;
    }) =>
      visible ? (
        <View>
          <Text>{title}</Text>
          {children}
        </View>
      ) : null,
  };
});
// The form is not under test here.
jest.mock('../components/DocumentFormModal', () => ({
  DocumentFormModal: ({ mode }: { mode: { kind: string } }) => {
    const { Text } = require('react-native');
    return <Text>{`form:${mode.kind}`}</Text>;
  },
}));

const row = (n: number, over: Partial<DocumentRow> = {}): DocumentRow => ({
  id: `d${n}`,
  trip_id: 't',
  item_id: null,
  stay_id: null,
  display_name: `Belge ${n}`,
  file_name: `d${n}.pdf`,
  mime_type: 'application/pdf',
  size_bytes: 1024 * 1024,
  created_at: `2026-05-01T08:0${n}:00.000Z`,
  deleted_at: null,
  ...over,
});

const wrap = (node: React.ReactNode) =>
  render(
    <ThemeProvider scheme="light">
      <ToastProvider>{node}</ToastProvider>
    </ThemeProvider>,
  );

beforeEach(() => {
  mockDocs = [];
  mockMissing = new Set();
  mockUsage = { count: 0, bytes: 0 };
  mockPush.mockClear();
  mockDeleteDocument.mockClear();
  mockStart.mockClear();
  mockFlow = {
    start: mockStart,
    pending: null,
    rejection: null,
    busy: false,
    clearPending: jest.fn(),
    clearRejection: jest.fn(),
  };
});

describe('DocumentsScreen', () => {
  it('first use: says documents stay on the phone and offers to add one', () => {
    wrap(<DocumentsScreen tripId="t" />);
    expect(screen.getByText('Henüz belge yok')).toBeTruthy();
    expect(screen.getByText(/Telefonu kaybedersen belgeler de kaybolur/)).toBeTruthy();
    fireEvent.press(screen.getByText('Belge ekle'));
    expect(mockStart).toHaveBeenCalledWith(null);
  });

  it('lists documents with the storage caption and the link', () => {
    mockDocs = [row(1, { item_id: 'i1' }), row(2)];
    mockUsage = { count: 2, bytes: 2 * 1024 * 1024 };
    wrap(<DocumentsScreen tripId="t" />);
    expect(screen.getByText('2 belge · 2 MB / 50 MB')).toBeTruthy();
    expect(screen.getByText('Belgeler yalnızca bu telefonda saklanır.')).toBeTruthy();
    expect(
      screen.getByText('PDF · 1 MB · Uçuş TK1035', { includeHiddenElements: true }),
    ).toBeTruthy();
    expect(
      screen.getByText('PDF · 1 MB · Bu seyahat', { includeHiddenElements: true }),
    ).toBeTruthy();
  });

  it('warns from 45 MB', () => {
    mockDocs = [row(1)];
    mockUsage = { count: 1, bytes: 46 * 1024 * 1024 };
    wrap(<DocumentsScreen tripId="t" />);
    expect(screen.getByText(/Alan neredeyse dolu/)).toBeTruthy();
  });

  it('shows a rejection from the add flow', () => {
    mockFlow = { ...mockFlow, rejection: 'Dosya boş.' };
    wrap(<DocumentsScreen tripId="t" />);
    expect(screen.getByText('Dosya boş.')).toBeTruthy();
  });

  it('opens the form when a file passed the checks', () => {
    mockDocs = [row(1)];
    mockFlow = {
      ...mockFlow,
      pending: {
        file: { uri: 'file:///cache/a.pdf', name: 'a.pdf' },
        sizeBytes: 10,
        type: 'pdf',
        link: null,
      },
    };
    wrap(<DocumentsScreen tripId="t" />);
    expect(screen.getByText('form:create')).toBeTruthy();
  });

  it('marks a row whose file is gone and offers to remove it', async () => {
    mockDocs = [row(1)];
    mockMissing = new Set(['d1.pdf']);
    wrap(<DocumentsScreen tripId="t" />);
    expect(screen.getByText('Dosya bulunamadı', { includeHiddenElements: true })).toBeTruthy();
    fireEvent.press(screen.getByLabelText(/Belge: Belge 1.*Dosya bulunamadı/));
    fireEvent.press(await screen.findByText('Kaldır'));
    await waitFor(() =>
      expect(mockDeleteDocument).toHaveBeenCalledWith({}, expect.anything(), 'd1'),
    );
  });

  it('deletes after confirmation from the row menu', async () => {
    mockDocs = [row(1)];
    wrap(<DocumentsScreen tripId="t" />);
    fireEvent.press(screen.getByLabelText('Belge 1 için işlemler'));
    fireEvent.press(await screen.findByText('Sil'));
    expect(screen.getByText('Belge silinsin mi?')).toBeTruthy();
    expect(screen.getByText(/«Belge 1» bu telefondan kalıcı olarak silinir/)).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getAllByText('Sil').at(-1) as never);
    });
    await waitFor(() =>
      expect(mockDeleteDocument).toHaveBeenCalledWith({}, expect.anything(), 'd1'),
    );
  });

  it('filters by the record from a sheet link', () => {
    mockDocs = [row(1, { item_id: 'i1' }), row(2)];
    wrap(<DocumentsScreen tripId="t" initialLinkKey="item:i1" />);
    expect(screen.getByText('Belge 1', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByText('Belge 2', { includeHiddenElements: true })).toBeNull();
    fireEvent.press(screen.getByLabelText(/Filtre: Uçuş TK1035/));
    expect(screen.getByText('Belge 2', { includeHiddenElements: true })).toBeTruthy();
  });
});

describe('DocumentsSection', () => {
  const renderSection = (onNavigate = jest.fn()) =>
    wrap(
      <DocumentsSection
        tripId="t"
        target={{ kind: 'item', itemId: 'i1' }}
        contextLabel="Uçuş TK1035"
        onNavigate={onNavigate}
      />,
    );

  it('says there are none and adds with the record as the link', () => {
    renderSection();
    expect(screen.getByText('Bu kayda bağlı belge yok.')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('Belge ekle'));
    expect(mockStart).toHaveBeenCalledWith({ kind: 'item', itemId: 'i1' });
  });

  it('shows three documents and links to the tab for the rest', () => {
    mockDocs = [row(1), row(2), row(3), row(4)];
    const onNavigate = jest.fn();
    renderSection(onNavigate);
    expect(screen.getByText('Belgeler (4)')).toBeTruthy();
    expect(screen.queryByText('Belge 4')).toBeNull();
    fireEvent.press(screen.getByLabelText('Tümünü gör, 4 belge'));
    expect(onNavigate).toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/trips/[tripId]/documents',
      params: { tripId: 't', link: 'item:i1' },
    });
  });

  it('shows the rejection message after a rejected pick', () => {
    mockFlow = {
      ...mockFlow,
      rejection: 'Bu seyahatin belge alanı dolu (50 MB). Önce bir belge sil.',
    };
    renderSection();
    expect(screen.queryByText(/belge alanı dolu/)).toBeNull();
    fireEvent.press(screen.getByLabelText('Belge ekle'));
    expect(screen.getByText(/belge alanı dolu/)).toBeTruthy();
  });
});
