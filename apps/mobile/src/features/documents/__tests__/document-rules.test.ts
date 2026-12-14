import {
  checkFile,
  declaredType,
  defaultDisplayName,
  formatFileSize,
  MAX_FILE_BYTES,
  MAX_TRIP_BYTES,
  REJECTION_MESSAGES,
  sizeMessage,
  sniffType,
} from '../document-rules';

const bytes = (...values: number[]) => new Uint8Array(values);
const text = (value: string) => new Uint8Array([...value].map((c) => c.charCodeAt(0)));

const PDF = text('%PDF-1.7\n');
const JPEG = bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0x10);
const PNG = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0);
const HEIC = bytes(0, 0, 0, 0x18, ...text('ftypheic'), 0, 0, 0, 0);

describe('sniffType', () => {
  it('recognises the four allowed types by their bytes', () => {
    expect(sniffType(PDF)).toBe('pdf');
    expect(sniffType(JPEG)).toBe('jpeg');
    expect(sniffType(PNG)).toBe('png');
    expect(sniffType(HEIC)).toBe('heic');
  });

  it('accepts a PDF header that follows a few junk bytes (allowed by the PDF spec)', () => {
    expect(sniffType(text('\n\n  %PDF-1.4'))).toBe('pdf');
  });

  it('rejects everything else', () => {
    expect(sniffType(text('hello world, not a file'))).toBeNull();
    expect(sniffType(text('<html></html>'))).toBeNull();
    expect(sniffType(new Uint8Array())).toBeNull();
    // ftyp with a non-HEIC brand (an MP4)
    expect(sniffType(bytes(0, 0, 0, 0x18, ...text('ftypmp42'), 0, 0, 0, 0))).toBeNull();
  });
});

describe('declaredType', () => {
  it('prefers the MIME type and falls back to the extension', () => {
    expect(declaredType('application/pdf', 'x.bin')).toBe('pdf');
    expect(declaredType('image/jpg', 'x')).toBe('jpeg');
    expect(declaredType('application/octet-stream', 'Bilet.PNG')).toBe('png');
    expect(declaredType(undefined, 'foto.heif')).toBe('heic');
    expect(declaredType('text/plain', 'notes.txt')).toBeNull();
    expect(declaredType(null, 'no-extension')).toBeNull();
  });
});

describe('checkFile', () => {
  const base = {
    fileName: 'bilet.pdf',
    mimeType: 'application/pdf',
    sizeBytes: 1000,
    head: PDF,
    tripUsedBytes: 0,
  };

  it('accepts a real PDF and names the stored type from the bytes', () => {
    expect(checkFile(base)).toEqual({
      ok: true,
      type: 'pdf',
      mimeType: 'application/pdf',
      extension: 'pdf',
    });
  });

  it('uses the real type for the extension, not the claimed one', () => {
    const result = checkFile({ ...base, fileName: 'x.bin', mimeType: 'image/jpeg', head: JPEG });
    expect(result).toMatchObject({ ok: true, type: 'jpeg', extension: 'jpg' });
  });

  it('rejects a file that claims no allowed type, even if its bytes look allowed', () => {
    expect(
      checkFile({ ...base, fileName: 'page.html', mimeType: 'text/html', head: PDF }),
    ).toMatchObject({ ok: false, reason: 'type' });
    expect(checkFile({ ...base, fileName: 'noext', mimeType: null, head: JPEG })).toMatchObject({
      ok: false,
      reason: 'type',
    });
  });

  it('rejects an empty file', () => {
    expect(checkFile({ ...base, sizeBytes: 0 })).toMatchObject({ ok: false, reason: 'empty' });
  });

  it('rejects an unsupported type', () => {
    expect(
      checkFile({ ...base, fileName: 'a.txt', mimeType: 'text/plain', head: text('hello') }),
    ).toMatchObject({ ok: false, reason: 'type', message: REJECTION_MESSAGES.type });
  });

  it('rejects a disguised file: a .pdf whose bytes are not a PDF', () => {
    expect(checkFile({ ...base, head: text('MZ executable') })).toMatchObject({
      ok: false,
      reason: 'spoofed',
    });
  });

  it('rejects a file whose bytes are another allowed type than claimed', () => {
    expect(checkFile({ ...base, head: PNG })).toMatchObject({ ok: false, reason: 'spoofed' });
  });

  it('rejects over 10 MB and says the size, accepts exactly 10 MB', () => {
    const big = checkFile({ ...base, sizeBytes: MAX_FILE_BYTES + 1 });
    expect(big).toMatchObject({ ok: false, reason: 'size' });
    expect(sizeMessage(12.3 * 1024 * 1024)).toBe(
      'Dosya çok büyük (12,3 MB). En fazla 10 MB olabilir.',
    );
    expect(checkFile({ ...base, sizeBytes: MAX_FILE_BYTES }).ok).toBe(true);
  });

  it('rejects when the trip would pass 50 MB, accepts up to exactly 50 MB', () => {
    const used = MAX_TRIP_BYTES - 1000;
    expect(checkFile({ ...base, tripUsedBytes: used })).toMatchObject({ ok: true });
    expect(checkFile({ ...base, tripUsedBytes: used + 1 })).toMatchObject({
      ok: false,
      reason: 'quota',
    });
  });

  it('reports type before size, so a huge .txt says "unsupported"', () => {
    expect(
      checkFile({
        ...base,
        fileName: 'a.txt',
        mimeType: 'text/plain',
        head: text('hi'),
        sizeBytes: MAX_FILE_BYTES * 2,
      }),
    ).toMatchObject({ reason: 'type' });
  });
});

describe('names and sizes', () => {
  it('removes the extension for the default name', () => {
    expect(defaultDisplayName('Bilet.final.PDF')).toBe('Bilet.final');
    expect(defaultDisplayName('.hidden')).toBe('.hidden');
    expect(defaultDisplayName('   ')).toBe('Belge');
    expect(defaultDisplayName(`${'a'.repeat(300)}.pdf`)).toHaveLength(200);
  });

  it('formats sizes with a Turkish decimal comma', () => {
    expect(formatFileSize(340 * 1024)).toBe('340 KB');
    expect(formatFileSize(1.2 * 1024 * 1024)).toBe('1,2 MB');
    expect(formatFileSize(10 * 1024 * 1024)).toBe('10 MB');
    expect(formatFileSize(10)).toBe('1 KB');
  });
});
