import { XMLParser } from 'fast-xml-parser';
import type { NewsItem, NewsResult, SourceId, SourceStatus } from '$lib/news-types';

/**
 * Sabit kaynak allowlist'i.
 *
 * - AA: Anadolu Ajansı'nın resmi, doğrulanmış RSS beslemesi.
 * - DHA: Resmi, çalışan bir RSS endpoint'i doğrulanamadığı için güncel RSS
 *   fallback olarak Google News site araması kullanılır (yalnızca ilgili
 *   sitenin yayınladığı ve Google'ın dizinlediği başlıklar).
 * - İHA: Resmi RSS sayfası mevcut ancak çalışan XML endpoint'i sunmuyor;
 *   aynı Google News site araması fallback'i kullanılır.
 *
 * Uygulama yalnızca başlık, kaynak, yayın zamanı ve dış bağlantıyı gösterir;
 * açıklama/görsel/tam içerik asla gösterilmez (içerik kullanım koşullarına
 * uyum için bu kural üç kaynak için de geçerlidir).
 */
export interface NewsSourceConfig {
	id: SourceId;
	name: string;
	url: string;
	/** Google News site araması fallback'i mi? (başlık son eki temizliği vb.) */
	googleFallback: boolean;
}

export const NEWS_SOURCES: readonly NewsSourceConfig[] = [
	{
		id: 'AA',
		name: 'AA',
		url: 'https://www.aa.com.tr/tr/rss/default?cat=guncel',
		googleFallback: false
	},
	{
		id: 'DHA',
		name: 'DHA',
		url: 'https://news.google.com/rss/search?q=site%3Adha.com.tr%20when%3A1d&hl=tr&gl=TR&ceid=TR%3Atr',
		googleFallback: true
	},
	{
		id: 'İHA',
		name: 'İHA',
		url: 'https://news.google.com/rss/search?q=site%3Aiha.com.tr%20when%3A1d&hl=tr&gl=TR&ceid=TR%3Atr',
		googleFallback: true
	}
];

const USER_AGENT = 'AjansOkuyucu/1.0 (personal RSS news reader)';
const FETCH_TIMEOUT_MS = 8000;
export const MAX_ITEMS_PER_SOURCE = 25;
const MAX_XML_BYTES = 5 * 1024 * 1024;
const GENERIC_ERROR_MESSAGE = 'Kaynak şu anda alınamadı. Lütfen daha sonra tekrar deneyin.';

/**
 * Güvenlik: fast-xml-parser, DOCTYPE içinde tanımlanan özel entity'leri
 * genişletebilir (billion laughs / XXE riski). DTD veya entity bildirimi
 * içeren XML tamamen reddedilir.
 */
function assertNoDtd(xml: string): void {
	if (/<!doctype|<!entity/i.test(xml)) {
		throw new Error('DTD bildirimi içeren XML reddedildi');
	}
}

const parser = new XMLParser({
	ignoreAttributes: false,
	attributeNamePrefix: '@_',
	// Değerleri string olarak tut; sayı/tarih dönüşümlerini biz yapıyoruz.
	parseTagValue: false,
	parseAttributeValue: false,
	trimValues: true,
	// XML ve yaygın sayısal entity'leri çöz; yapılandırılmamış named entity
	// kalırsa düz metin olarak korunur (enjeksiyon riski yok, asla {@html} yok).
	processEntities: true,
	htmlEntities: true,
	cdataPropName: false,
	ignoreDeclaration: true,
	ignorePiTags: true,
	preserveOrder: false
});

/** Tek öğe object, çok öğe array dönebilen alanları her zaman diziye çevirir. */
function asArray<T>(value: T | T[] | null | undefined): T[] {
	if (value == null) return [];
	return Array.isArray(value) ? value : [value];
}

/** Düz metin temizliği: HTML etiketlerini kaldırır, yaygın named entity'leri çözer, boşlukları sadeleştirir. */
function cleanText(value: unknown): string {
	if (typeof value !== 'string') return '';
	let text = value;
	// fast-xml-parser'ın çözmediği yaygın named entity'ler.
	const named: Record<string, string> = {
		nbsp: ' ',
		hellip: '…',
		mdash: '—',
		ndash: '–',
		lsquo: '‘',
		rsquo: '’',
		ldquo: '“',
		rdquo: '”',
		laquo: '«',
		raquo: '»',
		quot: '"',
		apos: "'",
		amp: '&',
		lt: '<',
		gt: '>',
		eacute: 'é',
		egrave: 'è',
		ecirc: 'ê',
		agrave: 'à',
		ccedil: 'ç',
		ouml: 'ö',
		uuml: 'ü',
		icirc: 'î'
	};
	text = text.replace(/&([a-z]+);/gi, (match, name: string) => named[name.toLowerCase()] ?? match);
	// HTML etiketleri düz metne çevrilir (asla render edilmez, sadece çıkarılır).
	text = text.replace(/<[^>]*>/g, '');
	// C0 kontrol karakterlerini kaldır (sekme/satır sonu dahil edilmez; \s+ ile zaten sadeleşir).
	text = Array.from(text)
		.filter((ch) => {
			const code = ch.charCodeAt(0);
			return !(code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d);
		})
		.join('');
	text = text.replace(/\s+/g, ' ');
	return text.trim();
}

/**
 * Google News site araması başlıklarının sonundaki ajans/publisher damgasını
 * sade şekilde kaldırır (gerçek başlığı bozmadan). Gerçek beslemeden ölçülen
 * formatlar:
 *   DHA: "…başlık - DHA | Demirören Haber Ajansı"  (bazen yalnız " - DHA")
 *   İHA: "…başlık İhlas Haber Ajansı - İhlas Haber Ajansı"
 *        ya da "…başlık - İhlas Haber Ajansı"
 * Ajans adı metnin ortasındaysa (ör. "İHA saldırısı") dokunulmaz; desenler
 * sabit allowlist kaynaklarına bağlı olduğu için kontrollüdür.
 */
const GOOGLE_SUFFIX_PATTERNS: Record<Extract<SourceId, 'DHA' | 'İHA'>, RegExp[]> = {
	DHA: [/\s*[-–—]\s*DHA(?:\s*\|\s*Demirören Haber Ajansı)?\s*$/i],
	İHA: [
		/\s*İhlas Haber Ajansı\s*[-–—]\s*İhlas Haber Ajansı\s*$/,
		/\s*[-–—]\s*İhlas Haber Ajansı\s*$/,
		/\s*[-–—]\s*İHA\s*$/i
	]
};

function stripGoogleSourceSuffix(title: string, source: SourceId): string {
	const patterns = GOOGLE_SUFFIX_PATTERNS[source as Extract<SourceId, 'DHA' | 'İHA'>];
	if (!patterns) return title;
	for (const pattern of patterns) {
		const match = pattern.exec(title);
		if (match) return title.slice(0, match.index).trimEnd();
	}
	return title;
}

/** Stabil, deterministik, bağımlılıksız hash (fnv-1a). */
function stableId(input: string): string {
	let hash = 0x811c9dc5;
	for (let i = 0; i < input.length; i++) {
		hash ^= input.charCodeAt(i);
		hash = Math.imul(hash, 0x01000193);
	}
	return (hash >>> 0).toString(16).padStart(8, '0');
}

/** Yalnızca http/https URL'ler kabul edilir; diğer şemalar reddedilir. */
function toHttpLink(value: unknown): string | null {
	if (typeof value !== 'string') return null;
	const candidate = value.trim();
	if (candidate === '') return null;
	try {
		const url = new URL(candidate);
		if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
		if (url.hostname === '') return null;
		return url.href;
	} catch {
		return null;
	}
}

/** RSS (pubDate / dc:date) ve Atom (published / updated) tarih alanlarını dener. */
function parseDate(item: Record<string, unknown>): string | null {
	for (const key of ['pubDate', 'published', 'updated', 'dc:date']) {
		const raw = item[key];
		if (typeof raw !== 'string' || raw.trim() === '') continue;
		const time = Date.parse(raw);
		if (!Number.isNaN(time)) return new Date(time).toISOString();
	}
	return null;
}

/**
 * Atom `<link>` öğesi string ya da { '@_href': ..., '@_rel': ... } şeklinde
 * gelebilir; alternatif linki tercih eder.
 */
function extractLink(value: unknown): string | null {
	const candidates = asArray(value as never);
	let fallback: string | null = null;
	for (const candidate of candidates) {
		if (typeof candidate === 'string') {
			const link = toHttpLink(candidate);
			if (link && fallback === null) fallback = link;
		} else if (candidate && typeof candidate === 'object') {
			const record = candidate as Record<string, unknown>;
			const rel = record['@_rel'];
			const href = record['@_href'] ?? record['href'];
			const link = toHttpLink(href);
			if (!link) continue;
			if (rel === 'alternate') return link;
			if (fallback === null) fallback = link;
		}
	}
	return fallback;
}

/**
 * İHA Google fallback feed'inde içerik taşımayan placeholder kayıtlarının tam
 * başlıkları (suffix temizlendikten sonra birebir eşleşenler atlanır).
 */
const IHA_PLACEHOLDER_TITLES = new Set(['mobile-video haber detay', 'mobile-video news detail']);

function isIhaPlaceholder(title: string, source: NewsSourceConfig): boolean {
	return (
		source.id === 'İHA' &&
		source.googleFallback &&
		IHA_PLACEHOLDER_TITLES.has(title.toLocaleLowerCase('tr'))
	);
}

function normalizeItem(raw: unknown, source: NewsSourceConfig): NewsItem | null {
	if (!raw || typeof raw !== 'object') return null;
	const item = raw as Record<string, unknown>;

	const title = cleanText(item.title);
	if (title === '') return null;

	const finalTitle = source.googleFallback ? stripGoogleSourceSuffix(title, source.id) : title;
	if (finalTitle === '') return null;

	// İHA placeholder kayıtlarını yalnızca İHA Google fallback'inde atla.
	if (isIhaPlaceholder(finalTitle, source)) return null;

	const link = extractLink(item.link);
	if (!link) return null;

	// ID yalnızca source + link'e bağlıdır; feed sırası değişse bile stabil kalır.
	return {
		id: `${source.id}-${stableId(`${source.id}|${link}`)}`,
		title: finalTitle,
		link,
		publishedAt: parseDate(item),
		source: source.id
	};
}

/** Ham feed XML'ini güvenli şekilde ayrıştırır, öğeleri normalize eder ve kaynak başına en fazla 25 öğe döner. */
export function parseFeedXml(xml: string, source: NewsSourceConfig): NewsItem[] {
	assertNoDtd(xml);
	const doc = parser.parse(xml) as Record<string, unknown>;
	const rss = doc.rss as Record<string, unknown> | undefined;
	const feed = doc.feed as Record<string, unknown> | undefined;

	// RSS veya Atom kökü olmayan doküman (ör. HTML/challenge yanıtı) geçerli bir
	// feed değildir; ayrıştırma hatası sayılır ve fetchSource bunu hata olarak işaretler.
	if (rss === undefined && feed === undefined) {
		throw new Error('RSS veya Atom kök öğesi bulunamadı');
	}

	const rawItems = rss?.channel
		? asArray((rss.channel as Record<string, unknown>).item as never)
		: feed
			? asArray(feed.entry as never)
			: [];
	if (rawItems.length === 0) return [];

	// Feed'deki TÜM geçerli öğeleri (Google News 100 öğe dahil) normalize et ve
	// link duplicate'lerini ele. Google News sonuçları relevance sırasıyla
	// gelebileceği için limit uygulamadan ÖNCE yayın tarihine göre sıralarız;
	// böylece feed'in ilerisinde kalan yeni haberler 25 sınırının dışında kalmaz.
	const ordered: OrderedItem[] = [];
	const seenLinks = new Set<string>();
	for (const raw of rawItems) {
		const normalized = normalizeItem(raw, source);
		if (!normalized) continue;
		if (seenLinks.has(normalized.link)) continue; // aynı feed içindeki yinelenen linkleri atla
		seenLinks.add(normalized.link);
		ordered.push({ item: normalized, feedIndex: ordered.length });
	}

	return ordered
		.sort(compareItems)
		.slice(0, MAX_ITEMS_PER_SOURCE)
		.map((entry) => entry.item);
}

async function fetchSourceText(config: NewsSourceConfig, fetcher: typeof fetch): Promise<string> {
	const response = await fetcher(config.url, {
		headers: {
			'user-agent': USER_AGENT,
			accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*'
		},
		cache: 'no-store',
		signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
	});
	if (!response.ok) {
		throw new Error(`HTTP ${response.status}`);
	}
	const text = await response.text();
	if (text.length > MAX_XML_BYTES) {
		throw new Error('XML çok büyük');
	}
	return text;
}

interface SourceFetchResult {
	status: SourceStatus;
	items: NewsItem[];
}

async function fetchSource(
	config: NewsSourceConfig,
	fetcher: typeof fetch
): Promise<SourceFetchResult> {
	try {
		const xml = await fetchSourceText(config, fetcher);
		const items = parseFeedXml(xml, config);
		return {
			status: { id: config.id, name: config.name, ok: true, count: items.length, message: 'Ok' },
			items
		};
	} catch {
		return {
			status: {
				id: config.id,
				name: config.name,
				ok: false,
				count: 0,
				message: GENERIC_ERROR_MESSAGE
			},
			items: []
		};
	}
}

interface OrderedItem {
	item: NewsItem;
	/** Orijinal (dedupe sonrası) sıra; eşit/eksik tarih tie-break'i olarak kullanılır. */
	feedIndex: number;
}

/**
 * Tarihe göre yeniden eskiye sıralama karşılaştırıcısı: geçerli tarihli öğeler
 * önce, geçersiz/eksik tarihli öğeler sona. Eşit veya eksik tarihlerde orijinal
 * sıra (feedIndex) korunur; deterministiktir ve öğe ID'sine bağımlı değildir.
 * Hem kaynak içi (parseFeedXml) hem global (loadNews) sıralamada tek yerde
 * kullanılır, duplicate mantık yoktur.
 */
function compareItems(a: OrderedItem, b: OrderedItem): number {
	const timeA = a.item.publishedAt === null ? NaN : Date.parse(a.item.publishedAt);
	const timeB = b.item.publishedAt === null ? NaN : Date.parse(b.item.publishedAt);
	if (Number.isNaN(timeA) && Number.isNaN(timeB)) return a.feedIndex - b.feedIndex;
	if (Number.isNaN(timeA)) return 1;
	if (Number.isNaN(timeB)) return -1;
	if (timeB !== timeA) return timeB - timeA;
	return a.feedIndex - b.feedIndex;
}

/**
 * Tüm kaynakları bağımsız çeker (Promise.allSettled): bir kaynak bozulursa
 * diğerleri yine görünür. Hata ayrıntıları kullanıcıya sızdırılmaz; yalnızca
 * Türkçe durum iletisi döner.
 */
export async function loadNews(fetcher: typeof fetch = fetch): Promise<NewsResult> {
	const fetchedAt = new Date().toISOString();

	const settled = await Promise.allSettled(
		NEWS_SOURCES.map((config) => fetchSource(config, fetcher))
	);

	const sources: SourceStatus[] = [];
	const ordered: OrderedItem[] = [];

	for (const [index, result] of settled.entries()) {
		if (result.status === 'fulfilled') {
			sources.push(result.value.status);
			for (const item of result.value.items) {
				ordered.push({ item, feedIndex: ordered.length });
			}
		} else {
			// fetchSource kendi hatalarını yakalar; bu dal yalnızca beklenmedik
			// durumlar için güvenlik ağıdır.
			const config = NEWS_SOURCES[index];
			sources.push({
				id: config.id,
				name: config.name,
				ok: false,
				count: 0,
				message: GENERIC_ERROR_MESSAGE
			});
		}
	}

	return { items: ordered.sort(compareItems).map((entry) => entry.item), sources, fetchedAt };
}
