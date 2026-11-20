import type { IanaZone } from '../branded-types.js';

// Curated offline list of cities travellers pick as a trip destination (ADR 0013). The zone of
// the chosen city becomes the trip / destination / day timezone. A city that is not listed is
// replaced by the nearest listed one; Phase 6 place search can supply zones from coordinates.

export interface City {
  /** Stable key, e.g. "it-rome". */
  id: string;
  /** Display name, Turkish where a Turkish name is in common use. */
  name: string;
  /** English name (search alias). */
  nameEn: string;
  /** ISO 3166-1 alpha-2. */
  countryCode: string;
  timezone: IanaZone;
}

// [country, IANA zone, entries]. An entry is "Turkish|English" or one name used for both.
// Order inside the list is the tie-break for equally good search matches, so popular cities
// come first within a country.
const RAW: ReadonlyArray<readonly [string, string, string]> = [
  // ---- Türkiye: 81 provinces (province seat) plus popular towns ---------------------------
  [
    'TR',
    'Europe/Istanbul',
    [
      'İstanbul|Istanbul',
      'Ankara',
      'İzmir|Izmir',
      'Antalya',
      'Bodrum',
      'Kapadokya|Cappadocia',
      'Fethiye',
      'Marmaris',
      'Alanya',
      'Kaş|Kas',
      'Kuşadası|Kusadasi',
      'Çeşme|Cesme',
      'Side',
      'Pamukkale',
      'Bursa',
      'Trabzon',
      'Konya',
      'Gaziantep',
      'Mardin',
      'Şanlıurfa|Sanliurfa',
      'Eskişehir|Eskisehir',
      'Çanakkale|Canakkale',
      'Edirne',
      'Adana',
      'Adıyaman|Adiyaman',
      'Afyonkarahisar',
      'Ağrı|Agri',
      'Aksaray',
      'Amasya',
      'Ardahan',
      'Artvin',
      'Aydın|Aydin',
      'Balıkesir|Balikesir',
      'Bartın|Bartin',
      'Batman',
      'Bayburt',
      'Bilecik',
      'Bingöl|Bingol',
      'Bitlis',
      'Bolu',
      'Burdur',
      'Çankırı|Cankiri',
      'Çorum|Corum',
      'Denizli',
      'Diyarbakır|Diyarbakir',
      'Düzce|Duzce',
      'Elazığ|Elazig',
      'Erzincan',
      'Erzurum',
      'Giresun',
      'Gümüşhane|Gumushane',
      'Hakkari',
      'Hatay|Antakya',
      'Iğdır|Igdir',
      'Isparta',
      'Kahramanmaraş|Kahramanmaras',
      'Karabük|Karabuk',
      'Karaman',
      'Kars',
      'Kastamonu',
      'Kayseri',
      'Kırıkkale|Kirikkale',
      'Kırklareli|Kirklareli',
      'Kırşehir|Kirsehir',
      'Kilis',
      'Kocaeli|Izmit',
      'Kütahya|Kutahya',
      'Malatya',
      'Manisa',
      'Mersin',
      'Muğla|Mugla',
      'Muş|Mus',
      'Nevşehir|Nevsehir',
      'Niğde|Nigde',
      'Ordu',
      'Osmaniye',
      'Rize',
      'Sakarya|Adapazari',
      'Samsun',
      'Siirt',
      'Sinop',
      'Sivas',
      'Şırnak|Sirnak',
      'Tekirdağ|Tekirdag',
      'Tokat',
      'Tunceli',
      'Uşak|Usak',
      'Van',
      'Yalova',
      'Yozgat',
      'Zonguldak',
      'Safranbolu',
      'Ayvalık|Ayvalik',
      'Datça|Datca',
      'Dalyan',
      'Kemer',
      'Belek',
      'Sapanca',
    ].join(';'),
  ],
  // ---- Western Europe -------------------------------------------------------------------
  [
    'IT',
    'Europe/Rome',
    'Roma|Rome;Milano|Milan;Venedik|Venice;Floransa|Florence;Napoli|Naples;Torino|Turin;Bologna;Verona;Pisa;Cenova|Genoa;Palermo;Katanya|Catania;Bari;Siena;Como;Cagliari;Amalfi;Sorrento;Capri;Lecce;Matera;Trieste',
  ],
  [
    'FR',
    'Europe/Paris',
    'Paris;Nice;Lyon;Marsilya|Marseille;Bordeaux;Strazburg|Strasbourg;Toulouse;Nantes;Lille;Cannes;Montpellier;Rennes;Avignon;Annecy;Chamonix',
  ],
  ['MC', 'Europe/Monaco', 'Monako|Monaco'],
  [
    'ES',
    'Europe/Madrid',
    'Madrid;Barselona|Barcelona;Sevilla|Seville;Valensiya|Valencia;Malaga;Granada;Bilbao;San Sebastián|San Sebastian;Zaragoza;Toledo;Córdoba|Cordoba;Palma|Palma de Mallorca;Ibiza;Santiago de Compostela;Salamanca',
  ],
  ['ES', 'Atlantic/Canary', 'Las Palmas|Gran Canaria;Tenerife;Lanzarote;Fuerteventura'],
  ['PT', 'Europe/Lisbon', 'Lizbon|Lisbon;Porto;Faro;Sintra;Coimbra;Lagos;Braga'],
  ['PT', 'Atlantic/Madeira', 'Funchal|Madeira'],
  ['PT', 'Atlantic/Azores', 'Ponta Delgada|Azores'],
  [
    'GB',
    'Europe/London',
    'Londra|London;Edinburgh;Manchester;Liverpool;Birmingham;Glasgow;Bristol;Oxford;Cambridge;Cardiff;Belfast;Bath;York;Brighton;Leeds',
  ],
  ['IE', 'Europe/Dublin', 'Dublin;Cork;Galway'],
  [
    'DE',
    'Europe/Berlin',
    'Berlin;Münih|Munich;Frankfurt;Hamburg;Köln|Cologne;Düsseldorf|Dusseldorf;Stuttgart;Dresden;Leipzig;Nürnberg|Nuremberg;Heidelberg;Hannover;Bremen;Bonn;Freiburg',
  ],
  ['AT', 'Europe/Vienna', 'Viyana|Vienna;Salzburg;Innsbruck;Graz;Hallstatt'],
  [
    'CH',
    'Europe/Zurich',
    'Zürih|Zurich;Cenevre|Geneva;Bern;Basel;Lozan|Lausanne;Lüzern|Lucerne;Interlaken;Zermatt',
  ],
  ['NL', 'Europe/Amsterdam', 'Amsterdam;Rotterdam;Lahey|The Hague;Utrecht;Eindhoven'],
  ['BE', 'Europe/Brussels', 'Brüksel|Brussels;Anvers|Antwerp;Brugge|Bruges;Gent|Ghent'],
  ['LU', 'Europe/Luxembourg', 'Lüksemburg|Luxembourg'],
  // ---- Northern Europe ------------------------------------------------------------------
  ['DK', 'Europe/Copenhagen', 'Kopenhag|Copenhagen;Aarhus'],
  ['SE', 'Europe/Stockholm', 'Stokholm|Stockholm;Göteborg|Gothenburg;Malmö|Malmo'],
  ['NO', 'Europe/Oslo', 'Oslo;Bergen;Tromsø|Tromso'],
  ['FI', 'Europe/Helsinki', 'Helsinki;Rovaniemi'],
  ['IS', 'Atlantic/Reykjavik', 'Reykjavik'],
  ['EE', 'Europe/Tallinn', 'Tallinn'],
  ['LV', 'Europe/Riga', 'Riga'],
  ['LT', 'Europe/Vilnius', 'Vilnius'],
  // ---- Central / Eastern / Southern Europe -----------------------------------------------
  ['CZ', 'Europe/Prague', 'Prag|Prague;Brno;Karlovy Vary'],
  ['PL', 'Europe/Warsaw', 'Varşova|Warsaw;Krakov|Krakow;Gdansk;Wroclaw;Poznan'],
  ['HU', 'Europe/Budapest', 'Budapeşte|Budapest;Debrecen'],
  ['SK', 'Europe/Bratislava', 'Bratislava'],
  ['SI', 'Europe/Ljubljana', 'Ljubljana;Bled'],
  ['HR', 'Europe/Zagreb', 'Zagreb;Dubrovnik;Split;Zadar;Pula'],
  ['BA', 'Europe/Sarajevo', 'Saraybosna|Sarajevo;Mostar'],
  ['RS', 'Europe/Belgrade', 'Belgrad|Belgrade;Novi Sad'],
  ['XK', 'Europe/Belgrade', 'Priştine|Pristina'],
  ['ME', 'Europe/Podgorica', 'Podgorica;Kotor'],
  ['MK', 'Europe/Skopje', 'Üsküp|Skopje;Ohri|Ohrid'],
  ['AL', 'Europe/Tirane', 'Tiran|Tirana'],
  [
    'GR',
    'Europe/Athens',
    'Atina|Athens;Selanik|Thessaloniki;Santorini;Mikonos|Mykonos;Girit|Crete;Rodos|Rhodes;Korfu|Corfu;Kos',
  ],
  [
    'CY',
    'Asia/Nicosia',
    'Lefkoşa|Nicosia;Girne|Kyrenia;Larnaka|Larnaca;Limasol|Limassol;Gazimağusa|Famagusta;Baf|Paphos',
  ],
  ['BG', 'Europe/Sofia', 'Sofya|Sofia;Plovdiv;Varna'],
  ['RO', 'Europe/Bucharest', 'Bükreş|Bucharest;Brașov|Brasov;Cluj-Napoca'],
  ['MD', 'Europe/Chisinau', 'Kişinev|Chisinau'],
  ['UA', 'Europe/Kiev', 'Kiev|Kyiv;Lviv;Odessa'],
  ['BY', 'Europe/Minsk', 'Minsk'],
  ['RU', 'Europe/Moscow', 'Moskova|Moscow;Saint Petersburg|Saint Petersburg;Kazan;Soçi|Sochi'],
  ['RU', 'Asia/Yekaterinburg', 'Yekaterinburg'],
  ['RU', 'Asia/Novosibirsk', 'Novosibirsk'],
  ['RU', 'Asia/Vladivostok', 'Vladivostok'],
  // ---- Caucasus / Central Asia -----------------------------------------------------------
  ['GE', 'Asia/Tbilisi', 'Tiflis|Tbilisi;Batum|Batumi'],
  ['AM', 'Asia/Yerevan', 'Erivan|Yerevan'],
  ['AZ', 'Asia/Baku', 'Bakü|Baku;Gence|Ganja'],
  ['KZ', 'Asia/Almaty', 'Almatı|Almaty;Astana'],
  ['UZ', 'Asia/Tashkent', 'Taşkent|Tashkent;Semerkant|Samarkand;Buhara|Bukhara'],
  ['KG', 'Asia/Bishkek', 'Bişkek|Bishkek'],
  ['TM', 'Asia/Ashgabat', 'Aşkabat|Ashgabat'],
  // ---- Middle East -----------------------------------------------------------------------
  ['AE', 'Asia/Dubai', 'Dubai;Abu Dabi|Abu Dhabi;Şarika|Sharjah'],
  ['QA', 'Asia/Qatar', 'Doha'],
  ['SA', 'Asia/Riyadh', 'Riyad|Riyadh;Cidde|Jeddah;Mekke|Mecca;Medine|Medina'],
  ['KW', 'Asia/Kuwait', 'Kuveyt|Kuwait City'],
  ['BH', 'Asia/Bahrain', 'Manama'],
  ['OM', 'Asia/Muscat', 'Maskat|Muscat'],
  ['JO', 'Asia/Amman', 'Amman;Akabe|Aqaba;Petra'],
  ['LB', 'Asia/Beirut', 'Beyrut|Beirut'],
  ['IL', 'Asia/Jerusalem', 'Kudüs|Jerusalem;Tel Aviv'],
  ['IQ', 'Asia/Baghdad', 'Bağdat|Baghdad;Erbil'],
  ['IR', 'Asia/Tehran', 'Tahran|Tehran;İsfahan|Isfahan;Şiraz|Shiraz'],
  ['SY', 'Asia/Damascus', 'Şam|Damascus'],
  // ---- Africa ----------------------------------------------------------------------------
  [
    'EG',
    'Africa/Cairo',
    'Kahire|Cairo;İskenderiye|Alexandria;Luksor|Luxor;Şarm el-Şeyh|Sharm El Sheikh;Hurgada|Hurghada',
  ],
  [
    'MA',
    'Africa/Casablanca',
    'Marakeş|Marrakesh;Kazablanka|Casablanca;Fes|Fez;Rabat;Tanca|Tangier',
  ],
  ['TN', 'Africa/Tunis', 'Tunus|Tunis'],
  ['DZ', 'Africa/Algiers', 'Cezayir|Algiers'],
  ['LY', 'Africa/Tripoli', 'Trablus|Tripoli'],
  ['KE', 'Africa/Nairobi', 'Nairobi;Mombasa'],
  ['TZ', 'Africa/Dar_es_Salaam', 'Zanzibar;Dar es Salaam'],
  ['ET', 'Africa/Addis_Ababa', 'Addis Ababa'],
  ['ZA', 'Africa/Johannesburg', 'Cape Town|Cape Town;Johannesburg'],
  ['NG', 'Africa/Lagos', 'Lagos'],
  ['GH', 'Africa/Accra', 'Accra'],
  ['SN', 'Africa/Dakar', 'Dakar'],
  ['UG', 'Africa/Kampala', 'Kampala'],
  ['RW', 'Africa/Kigali', 'Kigali'],
  ['NA', 'Africa/Windhoek', 'Windhoek'],
  ['MU', 'Indian/Mauritius', 'Port Louis|Mauritius'],
  // ---- Asia ------------------------------------------------------------------------------
  [
    'IN',
    'Asia/Kolkata',
    'Yeni Delhi|New Delhi;Mumbai;Bangalore;Kalküta|Kolkata;Chennai;Agra;Jaipur;Goa;Hyderabad',
  ],
  ['NP', 'Asia/Kathmandu', 'Katmandu|Kathmandu;Pokhara'],
  ['LK', 'Asia/Colombo', 'Kolombo|Colombo;Kandy'],
  ['MV', 'Indian/Maldives', 'Maldivler|Male'],
  ['BD', 'Asia/Dhaka', 'Dakka|Dhaka'],
  ['PK', 'Asia/Karachi', 'Karaçi|Karachi;Lahor|Lahore;İslamabad|Islamabad'],
  ['AF', 'Asia/Kabul', 'Kabil|Kabul'],
  ['TH', 'Asia/Bangkok', 'Bangkok;Phuket;Chiang Mai;Pattaya;Krabi'],
  ['VN', 'Asia/Ho_Chi_Minh', 'Hanoi;Ho Chi Minh City;Da Nang'],
  ['KH', 'Asia/Phnom_Penh', 'Phnom Penh;Siem Reap'],
  ['LA', 'Asia/Vientiane', 'Vientiane;Luang Prabang'],
  ['MM', 'Asia/Yangon', 'Yangon'],
  ['MY', 'Asia/Kuala_Lumpur', 'Kuala Lumpur;Penang;Langkawi'],
  ['MY', 'Asia/Kuching', 'Kota Kinabalu'],
  ['SG', 'Asia/Singapore', 'Singapur|Singapore'],
  ['ID', 'Asia/Jakarta', 'Cakarta|Jakarta;Yogyakarta'],
  ['ID', 'Asia/Makassar', 'Bali|Bali;Lombok'],
  ['PH', 'Asia/Manila', 'Manila;Cebu'],
  ['BN', 'Asia/Brunei', 'Bandar Seri Begawan'],
  [
    'CN',
    'Asia/Shanghai',
    "Pekin|Beijing;Şanghay|Shanghai;Guangzhou;Shenzhen;Chengdu;Xi'an;Hangzhou;Guilin",
  ],
  ['HK', 'Asia/Hong_Kong', 'Hong Kong'],
  ['MO', 'Asia/Macau', 'Makao|Macau'],
  ['TW', 'Asia/Taipei', 'Taipei'],
  ['MN', 'Asia/Ulaanbaatar', 'Ulan Batur|Ulaanbaatar'],
  ['JP', 'Asia/Tokyo', 'Tokyo;Kyoto;Osaka;Hiroşima|Hiroshima;Nara;Sapporo;Fukuoka;Nagoya;Yokohama'],
  ['KR', 'Asia/Seoul', 'Seul|Seoul;Busan;Jeju'],
  // ---- Oceania ---------------------------------------------------------------------------
  ['AU', 'Australia/Sydney', 'Sydney;Canberra'],
  ['AU', 'Australia/Melbourne', 'Melbourne'],
  ['AU', 'Australia/Brisbane', 'Brisbane;Gold Coast;Cairns'],
  ['AU', 'Australia/Perth', 'Perth'],
  ['AU', 'Australia/Adelaide', 'Adelaide'],
  ['AU', 'Australia/Darwin', 'Darwin'],
  ['AU', 'Australia/Hobart', 'Hobart'],
  ['NZ', 'Pacific/Auckland', 'Auckland;Wellington;Queenstown;Christchurch'],
  ['FJ', 'Pacific/Fiji', 'Suva'],
  ['PF', 'Pacific/Tahiti', 'Papeete|Tahiti'],
  ['WS', 'Pacific/Apia', 'Apia'],
  ['GU', 'Pacific/Guam', 'Guam'],
  // ---- North America ---------------------------------------------------------------------
  [
    'US',
    'America/New_York',
    'New York;Boston;Washington D.C.;Philadelphia;Miami;Orlando;Atlanta;Charleston;Savannah',
  ],
  ['US', 'America/Chicago', 'Chicago;Houston;Dallas;New Orleans;Nashville;Austin;Minneapolis'],
  ['US', 'America/Detroit', 'Detroit'],
  ['US', 'America/Denver', 'Denver;Salt Lake City'],
  ['US', 'America/Phoenix', 'Phoenix'],
  ['US', 'America/Los_Angeles', 'Los Angeles;San Francisco;San Diego;Las Vegas;Seattle;Portland'],
  ['US', 'America/Anchorage', 'Anchorage'],
  ['US', 'Pacific/Honolulu', 'Honolulu'],
  ['CA', 'America/Toronto', 'Toronto;Montréal|Montreal;Ottawa;Québec|Quebec City'],
  ['CA', 'America/Vancouver', 'Vancouver'],
  ['CA', 'America/Edmonton', 'Calgary;Edmonton'],
  ['CA', 'America/Winnipeg', 'Winnipeg'],
  ['CA', 'America/Halifax', 'Halifax'],
  ['CA', 'America/St_Johns', "St. John's"],
  ['MX', 'America/Mexico_City', 'Mexico City;Guadalajara;Oaxaca'],
  ['MX', 'America/Cancun', 'Cancún|Cancun;Tulum;Playa del Carmen'],
  ['GT', 'America/Guatemala', 'Guatemala City'],
  ['CR', 'America/Costa_Rica', 'San José|San Jose'],
  ['PA', 'America/Panama', 'Panama City'],
  ['CU', 'America/Havana', 'Havana'],
  ['DO', 'America/Santo_Domingo', 'Punta Cana;Santo Domingo'],
  ['PR', 'America/Puerto_Rico', 'San Juan'],
  ['JM', 'America/Jamaica', 'Kingston'],
  ['BS', 'America/Nassau', 'Nassau'],
  ['BB', 'America/Barbados', 'Bridgetown'],
  // ---- South America ---------------------------------------------------------------------
  ['BR', 'America/Sao_Paulo', 'Rio de Janeiro;São Paulo|Sao Paulo;Brasília|Brasilia;Salvador'],
  ['BR', 'America/Manaus', 'Manaus'],
  ['AR', 'America/Argentina/Buenos_Aires', 'Buenos Aires'],
  ['CL', 'America/Santiago', 'Santiago'],
  ['PE', 'America/Lima', 'Lima;Cusco'],
  ['CO', 'America/Bogota', 'Bogotá|Bogota;Medellín|Medellin;Cartagena'],
  ['EC', 'America/Guayaquil', 'Quito'],
  ['EC', 'Pacific/Galapagos', 'Galápagos|Galapagos'],
  ['UY', 'America/Montevideo', 'Montevideo'],
  ['PY', 'America/Asuncion', 'Asunción|Asuncion'],
  ['BO', 'America/La_Paz', 'La Paz'],
  ['VE', 'America/Caracas', 'Caracas'],
];

// ---- search normalisation --------------------------------------------------------------

const EXTRA_FOLDS: Readonly<Record<string, string>> = {
  ı: 'i',
  ß: 'ss',
  ø: 'o',
  đ: 'd',
  ł: 'l',
};

/**
 * Case- and diacritic-insensitive key for matching, independent of Intl/locale support:
 * "İSTANBUL", "Istanbul", "ıstanbul" and "istanbul" all fold to "istanbul". Turkish dotted and
 * dotless I are mapped explicitly first, because plain toLowerCase() turns "İ" into "i" plus a
 * combining dot and "I" into a dotted "i" that would not equal the Turkish "ı".
 */
export function foldSearchText(value: string): string {
  return value
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[ıßøđł]/g, (ch) => EXTRA_FOLDS[ch] ?? ch)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

interface IndexedCity {
  city: City;
  names: readonly string[];
}

function buildCities(): IndexedCity[] {
  const result: IndexedCity[] = [];
  for (const [countryCode, timezone, entries] of RAW) {
    for (const entry of entries.split(';')) {
      const [name, english] = entry.split('|') as [string, string | undefined];
      const nameEn = english ?? name;
      const id = `${countryCode.toLowerCase()}-${foldSearchText(nameEn).replace(/ /g, '-')}`;
      result.push({
        city: { id, name, nameEn, countryCode, timezone: timezone as IanaZone },
        names: [...new Set([foldSearchText(name), foldSearchText(nameEn)])],
      });
    }
  }
  return result;
}

const INDEX: readonly IndexedCity[] = buildCities();

/** All curated cities, in list order. */
export const CITIES: readonly City[] = INDEX.map((entry) => entry.city);

function score(names: readonly string[], query: string): number {
  let best = 0;
  for (const name of names) {
    if (name === query) return 4;
    if (name.startsWith(query)) best = Math.max(best, 3);
    else if (name.split(' ').some((word) => word.startsWith(query))) best = Math.max(best, 2);
    else if (name.includes(query)) best = Math.max(best, 1);
  }
  return best;
}

/**
 * Cities whose Turkish or English name matches `query` (diacritic- and case-insensitive,
 * Turkish I/İ/ı aware). Best matches first: exact, prefix, word prefix, substring; ties keep list
 * order. An empty query returns no results.
 */
export function searchCities(query: string, limit = 8): City[] {
  const q = foldSearchText(query);
  if (q === '' || limit <= 0) return [];
  return INDEX.map((entry, order) => ({ entry, order, rank: score(entry.names, q) }))
    .filter((hit) => hit.rank > 0)
    .sort((a, b) => b.rank - a.rank || a.order - b.order)
    .slice(0, limit)
    .map((hit) => hit.entry.city);
}

/** The listed city with this id, if any. */
export function findCityById(id: string): City | undefined {
  return CITIES.find((city) => city.id === id);
}
