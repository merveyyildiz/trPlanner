<p align="center">
  <img src="docs/images/banner.svg" alt="trPlanner: çevrimdışı çalışan kişisel seyahat planlayıcı" width="100%">
</p>

<p align="center">
  <img alt="Expo" src="https://img.shields.io/badge/Expo-SDK%2058-000020?logo=expo&logoColor=white">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white">
  <img alt="Fastify" src="https://img.shields.io/badge/Fastify-5-000000?logo=fastify&logoColor=white">
  <img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-18-4169E1?logo=postgresql&logoColor=white">
  <img alt="SQLite" src="https://img.shields.io/badge/SQLite-offline--first-003B57?logo=sqlite&logoColor=white">
</p>

trPlanner, seyahatleri, günlük programı, ulaşımı, konaklamayı, harcamaları ve notları tek yerde
toplayan bir mobil seyahat planlayıcıdır. Amacı, planladığın her şeye **yolculuk sırasında,
internet olmasa bile** ulaşabilmendir. Planı sen yaparsın; uygulama düzenler, gösterir ve
hatırlatır.

## Özellikler

|                            |                                                                             |
| -------------------------- | --------------------------------------------------------------------------- |
| 🧳 **Seyahatler**          | Tarihlere göre otomatik oluşan günler, kapak görseli, genel bakış ekranı    |
| 🗓️ **Günlük program**      | Zaman çizelgesi, sürükle-bırak sıralama, günler arası taşıma                |
| ✈️ **Ulaşım ve konaklama** | Uçuş, tren, otobüs ve otel kayıtları; kalkış ve varış için ayrı saat dilimi |
| 🍝 **Yeme-içme ve notlar** | Öğün kayıtları; seyahate, güne veya etkinliğe bağlı notlar                  |
| 🔔 **Hatırlatıcılar**      | Etkinliğin kendi saat dilimine göre yerel bildirimler                       |
| 💶 **Harcamalar**          | Para birimine göre toplamlar ve kategori bütçeleri                          |
| 📄 **Belgeler**            | Bilet ve rezervasyon dosyaları; yalnızca telefonda saklanır                 |

## Tasarım ilkeleri

- **Önce çevrimdışı.** Ekranlar cihazdaki SQLite veritabanından okur. Değişiklikler sıraya alınır
  ve bağlantı gelince eşitlenir.
- **Hiçbir şey sessizce ezilmez.** Eşitleme sürüm kontrollüdür. Aynı alan iki yerde değiştiyse
  karar kullanıcıya sorulur.
- **Doğru saat.** Her etkinlik kendi IANA saat dilimini taşır; telefonun saat dilimi varsayılmaz.
- **Çalışırken yapay zekâ yok.** Uygulama ve sunucu hiçbir yapay zekâ servisine istek atmaz.

## Mimari

```mermaid
flowchart LR
  subgraph Telefon
    UI[Expo / React Native] --> DB[(SQLite)]
    DB --> Outbox[Gönderim kuyruğu]
    Sync[Eşitleme motoru]
    Outbox --> Sync
    Sync --> DB
  end
  Sync <-->|"push / pull (sürümlü)"| API[Fastify REST API]
  API --> PG[(PostgreSQL)]
  Shared[packages/shared<br/>Zod sözleşmeleri, alan mantığı] -.-> UI
  Shared -.-> API
```

```
apps/
  mobile/     Expo uygulaması (Expo Router, SQLite, eşitleme)
  api/        Fastify + Drizzle + PostgreSQL
packages/
  shared/     Ortak sözleşmeler, tipler ve saf alan mantığı
docs/         Aşama tanımları, mimari kararlar (ADR), tasarım notları
```

## Kurulum

**Gerekenler:** Node.js 24, pnpm 10 (pnpm 11 ve üzeri `.npmrc` ayarını yok sayar), Docker Desktop.
Android derlemesi için Android Studio veya EAS hesabı gerekir.

```bash
git clone https://github.com/merveyyildiz/trPlanner.git
cd trPlanner
pnpm install

# Ortam dosyaları
cp apps/api/.env.example apps/api/.env
cp apps/mobile/.env.example apps/mobile/.env

# Veritabanı
docker compose up -d
pnpm --filter api db:migrate

# API (http://localhost:3000)
pnpm --filter api dev
```

Uygulama `expo-sqlite` ve bildirimler gibi yerel modüller kullandığı için Expo Go yerine bir
geliştirme derlemesi ister. İkinci bir terminalde:

```bash
cd apps/mobile
npx expo run:android        # ilk kurulum
npx expo start --dev-client # sonraki çalıştırmalar
```

`apps/mobile/.env` içindeki `EXPO_PUBLIC_API_URL` varsayılanı Android emülatörü içindir
(`http://10.0.2.2:3000`). Gerçek telefonda bilgisayarının ağ adresini yaz.

## Test ve kontroller

```bash
pnpm check   # tip kontrolü, lint, biçim kontrolü ve testler
```

API testleri gerçek bir PostgreSQL üzerinde, ayrı bir `trplanner_test` veritabanında çalışır.

## Durum ve yol haritası

Proje geliştirme aşamasındadır ve henüz mağazalarda yayınlanmamıştır.

- ✅ Kimlik doğrulama, seyahatler, eşitleme, zaman çizelgesi
- ✅ Ulaşım, konaklama, öğünler, notlar, hatırlatıcılar, harcamalar, belgeler
- ⏳ Kayıtlı yerler ve günlük harita
- ⏳ Yayın hazırlığı: erişilebilirlik, performans ve güvenlik denetimi

Ayrıntılar: [docs/STATUS.md](docs/STATUS.md)

## Nasıl geliştiriliyor?

Geliştirme aşama aşama ilerler: plan, onay, uygulama, kontrol ve inceleme. Kodlamada yapay zekâ
asistanı (Claude Code) kullanılır; proje kuralları [AGENTS.md](AGENTS.md), mimari kararlar
[docs/decisions/](docs/decisions/) altındadır.
