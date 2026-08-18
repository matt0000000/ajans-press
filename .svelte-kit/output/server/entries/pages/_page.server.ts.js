import { XMLParser } from "fast-xml-parser";
//#region src/lib/server/news.ts
var NEWS_SOURCES = [
	{
		id: "AA",
		name: "AA",
		url: "https://www.aa.com.tr/tr/rss/default?cat=guncel",
		googleFallback: false
	},
	{
		id: "DHA",
		name: "DHA",
		url: "https://news.google.com/rss/search?q=site%3Adha.com.tr%20when%3A1d&hl=tr&gl=TR&ceid=TR%3Atr",
		googleFallback: true
	},
	{
		id: "İHA",
		name: "İHA",
		url: "https://news.google.com/rss/search?q=site%3Aiha.com.tr%20when%3A1d&hl=tr&gl=TR&ceid=TR%3Atr",
		googleFallback: true
	}
];
var USER_AGENT = "AjansOkuyucu/1.0 (personal RSS news reader)";
var FETCH_TIMEOUT_MS = 8e3;
var MAX_XML_BYTES = 5242880;
var GENERIC_ERROR_MESSAGE = "Kaynak şu anda alınamadı. Lütfen daha sonra tekrar deneyin.";
/**
* Güvenlik: fast-xml-parser, DOCTYPE içinde tanımlanan özel entity'leri
* genişletebilir (billion laughs / XXE riski). DTD veya entity bildirimi
* içeren XML tamamen reddedilir.
*/
function assertNoDtd(xml) {
	if (/<!doctype|<!entity/i.test(xml)) throw new Error("DTD bildirimi içeren XML reddedildi");
}
var parser = new XMLParser({
	ignoreAttributes: false,
	attributeNamePrefix: "@_",
	parseTagValue: false,
	parseAttributeValue: false,
	trimValues: true,
	processEntities: true,
	htmlEntities: true,
	cdataPropName: false,
	ignoreDeclaration: true,
	ignorePiTags: true,
	preserveOrder: false
});
/** Tek öğe object, çok öğe array dönebilen alanları her zaman diziye çevirir. */
function asArray(value) {
	if (value == null) return [];
	return Array.isArray(value) ? value : [value];
}
/** Düz metin temizliği: HTML etiketlerini kaldırır, yaygın named entity'leri çözer, boşlukları sadeleştirir. */
function cleanText(value) {
	if (typeof value !== "string") return "";
	let text = value;
	const named = {
		nbsp: " ",
		hellip: "…",
		mdash: "—",
		ndash: "–",
		lsquo: "‘",
		rsquo: "’",
		ldquo: "“",
		rdquo: "”",
		laquo: "«",
		raquo: "»",
		quot: "\"",
		apos: "'",
		amp: "&",
		lt: "<",
		gt: ">",
		eacute: "é",
		egrave: "è",
		ecirc: "ê",
		agrave: "à",
		ccedil: "ç",
		ouml: "ö",
		uuml: "ü",
		icirc: "î"
	};
	text = text.replace(/&([a-z]+);/gi, (match, name) => named[name.toLowerCase()] ?? match);
	text = text.replace(/<[^>]*>/g, "");
	text = Array.from(text).filter((ch) => {
		const code = ch.charCodeAt(0);
		return !(code < 32 && code !== 9 && code !== 10 && code !== 13);
	}).join("");
	text = text.replace(/\s+/g, " ");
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
var GOOGLE_SUFFIX_PATTERNS = {
	DHA: [/\s*[-–—]\s*DHA(?:\s*\|\s*Demirören Haber Ajansı)?\s*$/i],
	İHA: [
		/\s*İhlas Haber Ajansı\s*[-–—]\s*İhlas Haber Ajansı\s*$/,
		/\s*[-–—]\s*İhlas Haber Ajansı\s*$/,
		/\s*[-–—]\s*İHA\s*$/i
	]
};
function stripGoogleSourceSuffix(title, source) {
	const patterns = GOOGLE_SUFFIX_PATTERNS[source];
	if (!patterns) return title;
	for (const pattern of patterns) {
		const match = pattern.exec(title);
		if (match) return title.slice(0, match.index).trimEnd();
	}
	return title;
}
/** Stabil, deterministik, bağımlılıksız hash (fnv-1a). */
function stableId(input) {
	let hash = 2166136261;
	for (let i = 0; i < input.length; i++) {
		hash ^= input.charCodeAt(i);
		hash = Math.imul(hash, 16777619);
	}
	return (hash >>> 0).toString(16).padStart(8, "0");
}
/** Yalnızca http/https URL'ler kabul edilir; diğer şemalar reddedilir. */
function toHttpLink(value) {
	if (typeof value !== "string") return null;
	const candidate = value.trim();
	if (candidate === "") return null;
	try {
		const url = new URL(candidate);
		if (url.protocol !== "http:" && url.protocol !== "https:") return null;
		if (url.hostname === "") return null;
		return url.href;
	} catch {
		return null;
	}
}
/** RSS (pubDate / dc:date) ve Atom (published / updated) tarih alanlarını dener. */
function parseDate(item) {
	for (const key of [
		"pubDate",
		"published",
		"updated",
		"dc:date"
	]) {
		const raw = item[key];
		if (typeof raw !== "string" || raw.trim() === "") continue;
		const time = Date.parse(raw);
		if (!Number.isNaN(time)) return new Date(time).toISOString();
	}
	return null;
}
/**
* Atom `<link>` öğesi string ya da { '@_href': ..., '@_rel': ... } şeklinde
* gelebilir; alternatif linki tercih eder.
*/
function extractLink(value) {
	const candidates = asArray(value);
	let fallback = null;
	for (const candidate of candidates) if (typeof candidate === "string") {
		const link = toHttpLink(candidate);
		if (link && fallback === null) fallback = link;
	} else if (candidate && typeof candidate === "object") {
		const record = candidate;
		const rel = record["@_rel"];
		const link = toHttpLink(record["@_href"] ?? record["href"]);
		if (!link) continue;
		if (rel === "alternate") return link;
		if (fallback === null) fallback = link;
	}
	return fallback;
}
/**
* İHA Google fallback feed'inde içerik taşımayan placeholder kayıtlarının tam
* başlıkları (suffix temizlendikten sonra birebir eşleşenler atlanır).
*/
var IHA_PLACEHOLDER_TITLES = /* @__PURE__ */ new Set(["mobile-video haber detay", "mobile-video news detail"]);
function isIhaPlaceholder(title, source) {
	return source.id === "İHA" && source.googleFallback && IHA_PLACEHOLDER_TITLES.has(title.toLocaleLowerCase("tr"));
}
function normalizeItem(raw, source) {
	if (!raw || typeof raw !== "object") return null;
	const item = raw;
	const title = cleanText(item.title);
	if (title === "") return null;
	const finalTitle = source.googleFallback ? stripGoogleSourceSuffix(title, source.id) : title;
	if (finalTitle === "") return null;
	if (isIhaPlaceholder(finalTitle, source)) return null;
	const link = extractLink(item.link);
	if (!link) return null;
	return {
		id: `${source.id}-${stableId(`${source.id}|${link}`)}`,
		title: finalTitle,
		link,
		publishedAt: parseDate(item),
		source: source.id
	};
}
/** Ham feed XML'ini güvenli şekilde ayrıştırır, öğeleri normalize eder ve kaynak başına en fazla 25 öğe döner. */
function parseFeedXml(xml, source) {
	assertNoDtd(xml);
	const doc = parser.parse(xml);
	const rss = doc.rss;
	const feed = doc.feed;
	if (rss === void 0 && feed === void 0) throw new Error("RSS veya Atom kök öğesi bulunamadı");
	const rawItems = rss?.channel ? asArray(rss.channel.item) : feed ? asArray(feed.entry) : [];
	if (rawItems.length === 0) return [];
	const ordered = [];
	const seenLinks = /* @__PURE__ */ new Set();
	for (const raw of rawItems) {
		const normalized = normalizeItem(raw, source);
		if (!normalized) continue;
		if (seenLinks.has(normalized.link)) continue;
		seenLinks.add(normalized.link);
		ordered.push({
			item: normalized,
			feedIndex: ordered.length
		});
	}
	return ordered.sort(compareItems).slice(0, 25).map((entry) => entry.item);
}
async function fetchSourceText(config, fetcher) {
	const response = await fetcher(config.url, {
		headers: {
			"user-agent": USER_AGENT,
			accept: "application/rss+xml, application/atom+xml, application/xml, text/xml, */*"
		},
		cache: "no-store",
		signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
	});
	if (!response.ok) throw new Error(`HTTP ${response.status}`);
	const text = await response.text();
	if (text.length > MAX_XML_BYTES) throw new Error("XML çok büyük");
	return text;
}
async function fetchSource(config, fetcher) {
	try {
		const items = parseFeedXml(await fetchSourceText(config, fetcher), config);
		return {
			status: {
				id: config.id,
				name: config.name,
				ok: true,
				count: items.length,
				message: "Ok"
			},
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
/**
* Tarihe göre yeniden eskiye sıralama karşılaştırıcısı: geçerli tarihli öğeler
* önce, geçersiz/eksik tarihli öğeler sona. Eşit veya eksik tarihlerde orijinal
* sıra (feedIndex) korunur; deterministiktir ve öğe ID'sine bağımlı değildir.
* Hem kaynak içi (parseFeedXml) hem global (loadNews) sıralamada tek yerde
* kullanılır, duplicate mantık yoktur.
*/
function compareItems(a, b) {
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
async function loadNews(fetcher = fetch) {
	const fetchedAt = (/* @__PURE__ */ new Date()).toISOString();
	const settled = await Promise.allSettled(NEWS_SOURCES.map((config) => fetchSource(config, fetcher)));
	const sources = [];
	const ordered = [];
	for (const [index, result] of settled.entries()) if (result.status === "fulfilled") {
		sources.push(result.value.status);
		for (const item of result.value.items) ordered.push({
			item,
			feedIndex: ordered.length
		});
	} else {
		const config = NEWS_SOURCES[index];
		sources.push({
			id: config.id,
			name: config.name,
			ok: false,
			count: 0,
			message: GENERIC_ERROR_MESSAGE
		});
	}
	return {
		items: ordered.sort(compareItems).map((entry) => entry.item),
		sources,
		fetchedAt
	};
}
//#endregion
//#region src/routes/+page.server.ts
var load = async () => {
	return loadNews();
};
//#endregion
export { load };
