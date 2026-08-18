/** Sabit kaynak allowlist'i — kullanıcıdan URL alınmaz, SSRF yok. */
export const SOURCE_IDS = ['AA', 'DHA', 'İHA'] as const;

export type SourceId = (typeof SOURCE_IDS)[number];

/** Normalize edilmiş tek haber öğesi. */
export interface NewsItem {
	/** Kaynak + link tabanlı, deterministik ve stabil id. */
	id: string;
	/** Düz metin başlık (HTML etiketleri temizlenmiş). */
	title: string;
	/** Yalnızca http/https dış bağlantı. */
	link: string;
	/** ISO 8601 zamanı; çözümlenemeyen tarihlerde null (listenin sonunda). */
	publishedAt: string | null;
	source: SourceId;
}

/** Kaynak başına durum — kullanıcıya gösterilebilir, teknik detay içermez. */
export interface SourceStatus {
	id: SourceId;
	name: string;
	ok: boolean;
	count: number;
	/** Türkçe, kullanıcıya güvenli durum iletisi. */
	message: string;
}

/** Server load sonucu. */
export interface NewsResult {
	items: NewsItem[];
	sources: SourceStatus[];
	/** Fetch başlangıç anı (ISO). UI göreli zamanları bu sabit referansa göre hesaplar. */
	fetchedAt: string;
}
