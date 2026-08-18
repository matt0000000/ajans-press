/**
 * Tarih/zaman biçimlendirme yardımcıları.
 *
 * SSR ile client hydration arasında fark oluşmaması için iki kural uygulanır:
 * 1. Göreli zamanlar `Date.now()` yerine sabit bir referans zamana (fetchedAt)
 *    göre hesaplanır (epoch tabanlı fark, timezone'dan bağımsız).
 * 2. Mutlak biçimler, istemcinin/sunucunun yerel timezone'una asla bağlanmaz;
 *    açıkça `Europe/Istanbul` timezone'una sabitlenmiş module-scope
 *    `Intl.DateTimeFormat('tr-TR', ...)` formatter'ları kullanılır. Bu sayede
 *    sunucu UTC (veya herhangi bir timezone) olsa da çıktı birebir aynıdır.
 */

const ISTANBUL = 'Europe/Istanbul';

const istanbulFormatter = new Intl.DateTimeFormat('tr-TR', {
	timeZone: ISTANBUL,
	year: 'numeric',
	month: 'short',
	day: 'numeric',
	hour: '2-digit',
	minute: '2-digit',
	hourCycle: 'h23'
});

/** formatToParts çıktısını tür bazlı düz sözlüğe indirger (literal'ler atılır). */
function parts(date: Date, formatter: Intl.DateTimeFormat): Record<string, string> {
	const result: Record<string, string> = {};
	for (const part of formatter.formatToParts(date)) {
		if (part.type !== 'literal') result[part.type] = part.value;
	}
	return result;
}

/** Europe/Istanbul timezone'unda sabit Türkçe mutlak biçim: "18 Ağu 2026, 17:00". */
export function formatAbsolute(date: Date): string {
	const p = parts(date, istanbulFormatter);
	return `${p.day} ${p.month} ${p.year}, ${p.hour}:${p.minute}`;
}

/** Europe/Istanbul timezone'unda sabit Türkçe "saat:dakika" biçimi. */
export function formatClock(date: Date): string {
	const p = parts(date, istanbulFormatter);
	return `${p.hour}:${p.minute}`;
}

/**
 * Göreli Türkçe zaman. `reference` (fetchedAt) sabit referansına göre
 * hesaplanır; 7 günden eski öğeler mutlak biçime düşer.
 * Geçersiz/eksik tarih için "tarih bilinmiyor" döner.
 */
export function formatRelativeTime(publishedAt: string | null, reference: string | Date): string {
	if (publishedAt === null) return 'tarih bilinmiyor';
	const published = Date.parse(publishedAt);
	const now = typeof reference === 'string' ? Date.parse(reference) : reference.getTime();
	if (Number.isNaN(published) || Number.isNaN(now)) return 'tarih bilinmiyor';

	const diffSeconds = Math.round((now - published) / 1000);
	if (diffSeconds < 60) return 'az önce';
	if (diffSeconds < 3600) return `${Math.floor(diffSeconds / 60)} dk önce`;
	if (diffSeconds < 86400) return `${Math.floor(diffSeconds / 3600)} sa önce`;
	if (diffSeconds < 172800) return 'dün';
	if (diffSeconds < 604800) return `${Math.floor(diffSeconds / 86400)} gün önce`;
	return formatAbsolute(new Date(published));
}
