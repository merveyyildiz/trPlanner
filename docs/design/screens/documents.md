# Screen spec — Documents (Phase 9b)

> Status: **draft for approval** (product-ux, 2026-12-14). Scope:
> [Phase 9b plan](../../phases/09b-documents-plan.md) (approved), [ADR 0024](../../decisions/0024-documents-device-only.md) (accepted).
> User decisions applied: documents are stored **only on the phone**; PDF + JPEG/PNG/HEIC, 10 MB per file;
> a **new Belgeler tab**; logout keeps documents; Android backup is off.
> Visual language, tokens, Turkish copy, `FormModalShell` / `PickerModal` / `Sheet` / `Dialog` / `Toast` /
> `Banner` / `EmptyState` patterns are the same as in [expenses.md](expenses.md), [bookings-notes.md](bookings-notes.md)
> and [day-timeline.md](day-timeline.md). Example data: the May 2026 sample trip (İstanbul → Budapeşte → Viyana).

## Summary

Each trip gets a **Belgeler** tab (after Harcamalar; the trip now has five tabs: Genel Bakış, Günler,
Harcamalar, Belgeler, Yerler). It lists the tickets, bookings, visas and insurance papers the user added. A
document is a file copied into the app and kept **on this phone only**: it opens in airplane mode, is never
uploaded and is never read or analysed by the app. The user names it and may link it to the trip (default),
a transport leg / activity, or a stay. Item, transport and stay sheets get a **Belgeler** section (like
Harcamalar) to add and open the documents linked to them. The app says in every first contact that losing
the phone loses the documents.

## Flows

**F1 Add from the Belgeler tab.**

1. `Belge ekle` (floating button, same place as the expense FAB) → the system file picker opens (PDF and images).
2. The user picks a file. Cancelling the picker changes nothing and shows nothing.
3. The app checks the file **before** copying (S5): type, size, trip quota. A rejection shows a `Banner`
   on the tab with the message; no form opens.
4. `DocumentFormModal` (S3) opens with the file summary, a name prefilled from the file name (extension
   removed), and the link set to `Bu seyahat`.
5. `Kaydet` → the file is copied, then the row is written. The button shows `Kaydediliyor…` and the form
   cannot be dismissed while the copy runs. Success → modal closes, toast `Belge eklendi`, the row appears
   at the top. Failure → the half-copied file is removed, the form stays open with `Dosya kaydedilemedi.
Telefonda boş yer olduğundan emin ol ve tekrar dene.`

**F2 Add from a sheet.** Item / transport / stay sheet → `Belgeler` section → `Belge ekle` → same picker
→ same form with the link fixed to that record (shown with a context line `Uçuş TK1035 için`, changeable).

**F3 Open.** Tap a row. Image → full-screen viewer (S4). PDF → the system share/open chooser lists the
installed PDF viewers (`expo-sharing`); the app does not render PDFs. No network is needed for either.

**F4 Rename / relink / delete.** Row `…` button (or long press) → `Sheet` with `Adı değiştir`,
`Bağlantıyı değiştir`, `Sil`. Rename and relink open the same form (file summary read-only). Delete opens a
`Dialog` (S6). A deleted document cannot be restored; the file is gone from the phone.

**F5 Delete a record that has documents** (item, transport, stay, trip). The existing delete dialog gets a
sentence and, for item/stay, a third action, exactly like expenses (S7).

**F6 Logout / another account.** Logging out keeps documents. Documents belong to trips, trips belong to
the signed-in user, so another account on the same phone never sees them.

## Screens

### S1 Belgeler tab

- Header `Belgeler`; under it a caption with storage: `3 belge · 12,4 MB / 50 MB` (tabular numbers). From
  45 MB the caption turns to the warning colour with `Alan neredeyse dolu`.
- Always-visible one-line note under the caption, muted: `Belgeler yalnızca bu telefonda saklanır.`
- List, newest first, no grouping. Pull-to-refresh is not used (nothing syncs).
- Optional filter chip (arriving from a sheet's `Tümünü gör`): `Uçuş TK1035 ✕` shows only that record's
  documents; `✕` clears it.
- Row (`DocumentRow`, min height 64, whole row is the tap target): leading icon (`FileText` for PDF,
  `Image` for images), `display_name` (1 line, ellipsis), subtitle `PDF · 1,2 MB · Uçuş TK1035` (link
  title, or `Bu seyahat`), trailing `…` button (44×44).
- FAB `Belge ekle` (`Plus`, label always visible on tab).
- **States.**
  - Loading: three skeleton rows.
  - First use: `EmptyState`, icon `FileText`, title `Henüz belge yok`, text `Biletlerini, rezervasyon
onaylarını ve vizeni ekle. Belgeler yalnızca bu telefonda saklanır, internet olmadan da açılır. Telefonu
kaybedersen belgeler de kaybolur.`, button `Belge ekle`.
  - Filter with no match: `Bu kayda bağlı belge yok` + `Filtreyi temizle`.
  - Error reading the list: `Banner` `Belgeler okunamadı.` + `Tekrar dene`.
  - Missing file (row exists, file gone, e.g. the OS cleared app data partly): the row shows
    `Dosya bulunamadı` in the danger colour instead of the subtitle; tap opens a `Dialog` `Bu belgenin dosyası
telefonda yok.` with `Kaldır` (deletes the row) and `Vazgeç`.
  - Web: the tab shows `EmptyState` `Belgeler yalnızca telefon uygulamasında kullanılabilir` (no picker,
    no file system on web). No FAB.

### S2 System file picker

`expo-document-picker`, types `application/pdf` and `image/*`, `copyToCacheDirectory: true` so the app
reads a stable file. The cache copy is deleted after the document is saved or the form is dismissed. On
iOS the picker browses Files only (not the Photos library): the user saves a photo to Files first.
On Android the picker includes the gallery. A photo-library picker is not in 9b (would need
`expo-image-picker`).

### S3 `DocumentFormModal` (add, rename, relink)

Fields, in order:

1. File summary (read-only card): icon, original name, `PDF · 1,2 MB`.
2. `Ad` (text, required, 1-200, prefilled). Error `Bir ad yaz.` Trimmed; no other restriction (the stored
   file name is generated, so the display name can hold any characters).
3. `Bağlantı` (row opens a `PickerModal` like the expense link picker): `Bu seyahat` (default), then
   transport legs, activities and stays of the trip with their date. One choice.
4. Note under the fields, muted: `Dosyanın bir kopyası bu telefonda saklanır. Orijinal dosyana dokunulmaz.`

Buttons: `Kaydet` / `İptal` (same shell as the expense form). Dirty-state discard dialog, as in other forms.
Rename/relink uses the title `Belgeyi düzenle` and has no file copy.

### S4 Image viewer

Full-screen `Modal`, black background, image `contain`, header with the name and `Kapat` (44×44), footer
button `Başka uygulamada aç` (share sheet; also the way to print or send the file deliberately). Pinch zoom
is not in 9b. If the image cannot be decoded (HEIC on an old Android): the viewer shows `Bu görsel burada
önizlenemiyor.` and the same `Başka uygulamada aç` button.

### S5 Rejection messages (checked before the copy, in this order)

| Case                                       | Message                                                                     |
| ------------------------------------------ | --------------------------------------------------------------------------- |
| Empty file                                 | `Dosya boş.`                                                                |
| Type not allowed (by MIME / extension)     | `Bu dosya türü desteklenmiyor. PDF, JPEG, PNG veya HEIC seç.`               |
| Type does not match the contents (spoofed) | `Bu dosya, uzantısının gösterdiği türde değil. Başka bir dosya seç.`        |
| Over 10 MB                                 | `Dosya çok büyük (12,3 MB). En fazla 10 MB olabilir.`                       |
| Trip quota would exceed 50 MB              | `Bu seyahatin belge alanı dolu (50 MB). Önce bir belge sil.`                |
| Copy / disk failure                        | `Dosya kaydedilemedi. Telefonda boş yer olduğundan emin ol ve tekrar dene.` |

### S6 Delete dialog (one document)

Title `Belge silinsin mi?`, text `«Bilet.pdf» bu telefondan kalıcı olarak silinir. Geri alınamaz.`,
actions `Sil` (destructive) and `Vazgeç`. Success toast `Belge silindi`.

### S7 Sheet sections and record delete dialogs

- `DocumentsSection` in item (not note items), transport and stay sheets, placed after Harcamalar and
  before Notlar. Shows up to three documents (same row, no `…`), `Belge ekle`, and `Tümünü gör (N)` →
  the tab with `?docs=item:<id>` / `stay:<id>`. With none: `Bu kayda bağlı belge yok.` + `Belge ekle`.
- Delete dialogs (item, transport, stay): add `Bağlı N belge de bu telefondan silinir.` After the expense
  sentence when both exist. Third action `Belgeleri koru ve sil` unlinks the documents (they become
  `Bu seyahat` documents) and then deletes the record; toast `Silindi. N belge korundu.` Trip delete: the
  existing text gains `N belge` in the counts, and all of them are deleted (no keep option: the whole trip
  goes). While the count loads the sentence is simply absent, as with expenses.
- The conflict sheet is not affected: documents are not synced.

## Copy rules

Turkish, sentence case, no exclamation marks. Sizes: `340 KB`, `1,2 MB` (one decimal, Turkish comma).
Type labels `PDF`, `JPEG`, `PNG`, `HEIC`. Never say `yükle` / `bulut` / `senkron` for documents: nothing
leaves the phone.

## Accessibility

- Row label: `Belge: Bilet. PDF, 1,2 MB. Uçuş TK1035 kaydına bağlı.` Hint `Açmak için çift dokun`. The
  `…` button: `Bilet için işlemler`. Missing file adds `Dosya bulunamadı.`
- All targets ≥ 44pt; the FAB and rows work at 1.3x dynamic type (subtitle wraps to two lines, the name
  stays one line with a full label for screen readers).
- Meaning is never carried by colour alone (`Dosya bulunamadı`, `Alan neredeyse dolu` are text).
- The viewer image has `accessibilityLabel` = the document name; closing returns focus to the row.
- Pickers and dialogs follow the existing focus trapping of `PickerModal` / `Dialog`.

## Edge cases

- The same file added twice: allowed (two rows); no duplicate detection.
- A very long name: ellipsis in rows, full text in the form and the viewer header.
- Trip dates or a linked record change: the link follows the record id; nothing recomputes.
- A record deleted on another device: its documents on this phone become trip documents (nothing is
  erased silently). Only a trip deleted elsewhere removes its documents.
- App killed between the copy and the row write: next start removes the orphan file (ADR 0024 #6).
- HEIC: stored as is, shown in-app when the OS can decode it, otherwise opened externally.
- Offline: identical to online; nothing in this feature uses the network.

## Open points to confirm at the UX approval

1. The `Belgeleri koru ve sil` third action (not in the plan: added because documents cannot be restored
   and a missing ticket abroad is costly).
2. iOS cannot pick from the Photos library without `expo-image-picker` (a further dependency, not in 9b).
3. PDFs open through the system share/open chooser, which on Android lists viewers rather than
   opening one directly; direct opening would need a native intent module.
