import { describe, expect, it } from 'vitest';
import { loadNews, MAX_ITEMS_PER_SOURCE, NEWS_SOURCES, parseFeedXml } from './news';
import type { NewsItem } from '../news-types';

const AA_SOURCE = NEWS_SOURCES.find((s) => s.id === 'AA')!;
const DHA_SOURCE = NEWS_SOURCES.find((s) => s.id === 'DHA')!;
const IHA_SOURCE = NEWS_SOURCES.find((s) => s.id === 'İHA')!;

function rss(itemXml: string): string {
	return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Test</title><link>https://example.com</link><item>${itemXml}</item></channel></rss>`;
}

function rssWithItems(itemXmls: string[]): string {
	return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Test</title>${itemXmls
		.map((x) => `<item>${x}</item>`)
		.join('')}</channel></rss>`;
}

function item(title: string, link: string, pubDate?: string): string {
	return `<title>${title}</title><link>${link}</link>${pubDate ? `<pubDate>${pubDate}</pubDate>` : ''}`;
}

function titles(items: NewsItem[]): string[] {
	return items.map((i) => i.title);
}

describe('parseFeedXml — RSS yapısı', () => {
	it('tek item object olarak gelirse tek öğe üretir', () => {
		const xml = rss(
			item('Birinci haber', 'https://example.com/1', 'Wed, 18 Aug 2026 10:00:00 +0300')
		);
		const parsed = parseFeedXml(xml, AA_SOURCE);
		expect(parsed).toHaveLength(1);
		expect(parsed[0]).toMatchObject({
			title: 'Birinci haber',
			link: 'https://example.com/1',
			source: 'AA'
		});
		expect(parsed[0].publishedAt).toBe(new Date('2026-08-18T07:00:00.000Z').toISOString());
	});

	it('çok item array olarak gelirse tüm öğeleri üretir ve sırasını korur', () => {
		const xml = rssWithItems([
			item('İkinci haber', 'https://example.com/2'),
			item('Birinci haber', 'https://example.com/1')
		]);
		const parsed = parseFeedXml(xml, AA_SOURCE);
		expect(parsed).toHaveLength(2);
		expect(titles(parsed)).toEqual(['İkinci haber', 'Birinci haber']);
	});

	it('Atom feed girişlerini de çözer (published + link rel=alternate)', () => {
		const xml = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>T</title><entry><title>Atom başlık</title><link rel="alternate" href="https://example.com/atom"/><published>2026-08-18T08:30:00Z</published></entry></feed>`;
		const parsed = parseFeedXml(xml, AA_SOURCE);
		expect(parsed).toHaveLength(1);
		expect(parsed[0]).toMatchObject({ title: 'Atom başlık', link: 'https://example.com/atom' });
		expect(parsed[0].publishedAt).toBe('2026-08-18T08:30:00.000Z');
	});

	it('RSS veya Atom kökü olmayan doküman (HTML/challenge) ayrıştırma hatası sayılır', () => {
		expect(() => parseFeedXml('<html><body>Just a moment...</body></html>', AA_SOURCE)).toThrow();
		expect(() => parseFeedXml('', AA_SOURCE)).toThrow();
	});

	it('boş ama yapısal olarak geçerli RSS boş dizi döner (ok=true kalır)', () => {
		const emptyRss =
			'<?xml version="1.0"?><rss version="2.0"><channel><title>Test</title></channel></rss>';
		expect(parseFeedXml(emptyRss, AA_SOURCE)).toEqual([]);
	});

	it('her kaynaktan en fazla 25 öğe alınır', () => {
		const xml = rssWithItems(
			Array.from({ length: 40 }, (_, i) => item(`Haber ${i}`, `https://example.com/${i}`))
		);
		const parsed = parseFeedXml(xml, AA_SOURCE);
		expect(parsed).toHaveLength(MAX_ITEMS_PER_SOURCE);
	});
});

describe('parseFeedXml — stabil id ve duplicate link eleme', () => {
	it('aynı öğeler ters feed sırasıyla parse edilse bile link başına id aynı kalır', () => {
		const a = item('A haberi', 'https://example.com/a', '2026-08-18T10:00:00Z');
		const b = item('B haberi', 'https://example.com/b', '2026-08-18T11:00:00Z');
		const forward = parseFeedXml(rssWithItems([a, b]), AA_SOURCE);
		const backward = parseFeedXml(rssWithItems([b, a]), AA_SOURCE);
		expect(forward).toHaveLength(2);
		expect(backward).toHaveLength(2);
		const idByLink = new Map(forward.map((i) => [i.link, i.id]));
		for (const parsed of backward) {
			expect(parsed.id).toBe(idByLink.get(parsed.link));
		}
	});

	it('aynı kaynak içinde yinelenen linkler elenir', () => {
		const xml = rssWithItems([
			item('İlk başlık', 'https://example.com/dup'),
			item('Yinelenen başlık', 'https://example.com/dup')
		]);
		const parsed = parseFeedXml(xml, AA_SOURCE);
		expect(parsed).toHaveLength(1);
		expect(parsed[0].title).toBe('İlk başlık');
	});
});

describe('parseFeedXml — sırala, sonra kaynak limiti uygula', () => {
	// 40 öğelik karışık sıralı feed: ilk 25 öğe eski (00:00..00:24), son 15 öğe
	// (25..39) yeni (10:25..10:39). En yeni öğeler feed'in 25. indeksinden SONRA.
	function mixedOrderFeed(): string {
		const baseOld = Date.parse('2026-08-18T00:00:00.000Z');
		const baseNew = Date.parse('2026-08-18T10:00:00.000Z');
		const itemXmls = Array.from({ length: 40 }, (_, i) => {
			const when = new Date((i < 25 ? baseOld : baseNew) + i * 60_000).toISOString();
			return item(`Haber ${i}`, `https://example.com/${i}`, when);
		});
		return rssWithItems(itemXmls);
	}

	it('feed sırası karışık olsa bile en güncel 25 öğe seçilir', () => {
		const parsed = parseFeedXml(mixedOrderFeed(), AA_SOURCE);
		expect(parsed).toHaveLength(MAX_ITEMS_PER_SOURCE);
		// En yeni öğe (index 39, 10:39) ilk; 25. sıradaki öğe (index 15, 00:15) son.
		expect(parsed[0].title).toBe('Haber 39');
		expect(parsed[24].title).toBe('Haber 15');
		// Seçilen küme = yeni gruptaki 15 öğe (25..39) + eski grubun en yeni 10'u (15..24).
		expect(titles(parsed)).toEqual(
			Array.from({ length: 15 }, (_, k) => `Haber ${39 - k}`).concat(
				Array.from({ length: 10 }, (_, k) => `Haber ${24 - k}`)
			)
		);
		// En eski 15 öğe (0..14) 25 sınırının dışında kalır.
		for (const i of Array.from({ length: 15 }, (_, k) => k)) {
			expect(parsed.some((p) => p.title === `Haber ${i}`)).toBe(false);
		}
	});

	it('tarihsiz öğeler tarihli öğelerden sonra yer alır ve kendi feed sırasını korur', () => {
		const xml = rssWithItems([
			item('Tarihli A', 'https://example.com/a', '2026-08-18T10:00:00Z'),
			item('Tarihsiz X', 'https://example.com/x'),
			item('Tarihsiz Y', 'https://example.com/y'),
			item('Tarihli B', 'https://example.com/b', '2026-08-18T09:00:00Z')
		]);
		const parsed = parseFeedXml(xml, AA_SOURCE);
		expect(titles(parsed)).toEqual(['Tarihli A', 'Tarihli B', 'Tarihsiz X', 'Tarihsiz Y']);
	});

	it('eşit tarihli öğeler feed sırasını korur', () => {
		const xml = rssWithItems([
			item('C', 'https://example.com/c', '2026-08-18T10:00:00Z'),
			item('A', 'https://example.com/a', '2026-08-18T10:00:00Z'),
			item('B', 'https://example.com/b', '2026-08-18T10:00:00Z')
		]);
		const parsed = parseFeedXml(xml, AA_SOURCE);
		expect(titles(parsed)).toEqual(['C', 'A', 'B']);
	});
});

describe('parseFeedXml — İHA placeholder temizliği', () => {
	it('İHA Google fallback: exact "Mobile-Video Haber Detay" kaydı atlanır', () => {
		const xml = rssWithItems([
			item('Mobile-Video Haber Detay - İhlas Haber Ajansı', 'https://example.com/mobile-video'),
			item('Gerçek İHA haberi - İhlas Haber Ajansı', 'https://example.com/gercek')
		]);
		const parsed = parseFeedXml(xml, IHA_SOURCE);
		expect(titles(parsed)).toEqual(['Gerçek İHA haberi']);
	});

	it('İHA Google fallback: exact "Mobile-Video News Detail" varyantı da atlanır', () => {
		const xml = rssWithItems([
			item('Mobile-Video News Detail - İhlas Haber Ajansı', 'https://example.com/mv-news'),
			item('Gündem yazısı - İhlas Haber Ajansı', 'https://example.com/gundem')
		]);
		const parsed = parseFeedXml(xml, IHA_SOURCE);
		expect(titles(parsed)).toEqual(['Gündem yazısı']);
	});

	it('benzer ama gerçek bir başlık atlanmaz', () => {
		const xml = rssWithItems([
			item('Mobile-Video Haber Detay açıklandı - İhlas Haber Ajansı', 'https://example.com/1'),
			item('Mobile-Video Haber Detayı yarın yayında - İhlas Haber Ajansı', 'https://example.com/2')
		]);
		const parsed = parseFeedXml(xml, IHA_SOURCE);
		expect(titles(parsed).sort()).toEqual([
			'Mobile-Video Haber Detay açıklandı',
			'Mobile-Video Haber Detayı yarın yayında'
		]);
	});

	it('AA kaynağı için aynı metin korunur (filtre kaynağa özgüdür)', () => {
		const xml = rssWithItems([item('Mobile-Video Haber Detay', 'https://example.com/aa-mobile')]);
		const parsed = parseFeedXml(xml, AA_SOURCE);
		expect(parsed).toHaveLength(1);
		expect(parsed[0].title).toBe('Mobile-Video Haber Detay');
	});

	it('AA kaynağındaki "… - İhlas Haber Ajansı" son eki zaten temizlenmez', () => {
		// AA resmi RSS olduğundan suffix temizliği de placeholder filtresi de uygulanmaz.
		const xml = rss(item('Mobile-Video Haber Detay - İhlas Haber Ajansı', 'https://example.com/1'));
		const parsed = parseFeedXml(xml, AA_SOURCE);
		expect(parsed[0].title).toBe('Mobile-Video Haber Detay - İhlas Haber Ajansı');
	});
});

describe('parseFeedXml — eksik/geçersiz alanlar atlanır', () => {
	it.each([
		['eksik title', '<title></title><link>https://example.com/1</link>'],
		['title yalnızca boşluk', '<title>   </title><link>https://example.com/1</link>'],
		['eksik link', '<title>Başlık</title><link></link>'],
		['link geçersiz string', '<title>Başlık</title><link>not a url</link>']
	])('%s atlanır', (_name, itemXml) => {
		expect(parseFeedXml(rss(itemXml), AA_SOURCE)).toHaveLength(0);
	});

	it('link etiketi hiç olmayan öğe atlanır', () => {
		expect(parseFeedXml(rss('<title>Başlık</title>'), AA_SOURCE)).toHaveLength(0);
	});
});

describe('parseFeedXml — http dışı linkler reddedilir', () => {
	it.each([
		'javascript:alert(1)',
		'data:text/html,<b>x</b>',
		'ftp://example.com/x',
		'mailto:a@b.com',
		'file:///etc/passwd'
	])('%s reddedilir', (badLink) => {
		const xml = rss(item('Başlık', badLink));
		expect(parseFeedXml(xml, AA_SOURCE)).toHaveLength(0);
	});

	it.each(['http://example.com/a', 'https://example.com/b?x=1'])('%s kabul edilir', (goodLink) => {
		const xml = rss(item('Başlık', goodLink));
		const parsed = parseFeedXml(xml, AA_SOURCE);
		expect(parsed).toHaveLength(1);
		expect(parsed[0].link).toBe(goodLink);
	});
});

describe('parseFeedXml — tarih davranışı', () => {
	it('geçersiz tarih publishedAt olarak null üretir ve uygulamayı çökertmez', () => {
		const xml = rss(item('Başlık', 'https://example.com/1', 'bu bir tarih değil'));
		const parsed = parseFeedXml(xml, AA_SOURCE);
		expect(parsed).toHaveLength(1);
		expect(parsed[0].publishedAt).toBeNull();
	});

	it('eksik tarih de publishedAt null üretir', () => {
		const xml = rss(item('Başlık', 'https://example.com/1'));
		expect(parseFeedXml(xml, AA_SOURCE)[0].publishedAt).toBeNull();
	});
});

describe('parseFeedXml — zararlı HTML düz metin olarak ele alınır', () => {
	it('entity ile gömülü <script> etiketleri düz metne dönüşür, HTML asla başlığa girmez', () => {
		const xml = rssWithItems([
			item('&lt;script&gt;alert(1)&lt;/script&gt; Güvenli başlık', 'https://example.com/1'),
			item('<![CDATA[<b>kalın</b> ve <i>italik</i> metin]]>', 'https://example.com/2')
		]);
		const parsed = parseFeedXml(xml, AA_SOURCE);
		expect(parsed).toHaveLength(2);
		for (const parsedItem of parsed) {
			expect(parsedItem.title).not.toMatch(/[<>]/);
			expect(parsedItem.title).not.toMatch(/<script|<\/?[a-z]/i);
		}
		expect(titles(parsed)).toEqual(['alert(1) Güvenli başlık', 'kalın ve italik metin']);
	});

	it('CDATA içindeki ham etiketler de düz metne indirgenir', () => {
		const xml = rss(
			item('<![CDATA[<img src=x onerror=alert(1)>Selam dünya]]>', 'https://example.com/1')
		);
		const parsed = parseFeedXml(xml, AA_SOURCE);
		expect(parsed).toHaveLength(1);
		expect(parsed[0].title).toBe('Selam dünya');
		expect(parsed[0].title).not.toMatch(/[<>]/);
	});
});

describe('parseFeedXml — Google başlık son eki temizliği', () => {
	it.each([
		['Ankara gündeminde yoğun mesai - DHA', 'Ankara gündeminde yoğun mesai', DHA_SOURCE],
		[
			"Beşiktaş, Vlahovic'i UEFA listesine ekledi - DHA | Demirören Haber Ajansı",
			"Beşiktaş, Vlahovic'i UEFA listesine ekledi",
			DHA_SOURCE
		],
		['İstanbul trafiği normal seyrinde - İHA', 'İstanbul trafiği normal seyrinde', IHA_SOURCE],
		['Sabah gündem özeti - İhlas Haber Ajansı', 'Sabah gündem özeti', IHA_SOURCE],
		[
			"Bağcılar'da komşusunu bıçaklayıp sokağa ateş açtı İhlas Haber Ajansı - İhlas Haber Ajansı",
			"Bağcılar'da komşusunu bıçaklayıp sokağa ateş açtı",
			IHA_SOURCE
		]
	])('Google fallback başlığı %j -> %j', (raw, expected, source) => {
		const xml = rss(item(raw, 'https://example.com/1'));
		const parsed = parseFeedXml(xml, source);
		expect(parsed[0].title).toBe(expected);
	});

	it('AA (resmi RSS) için son ek temizliği uygulanmaz', () => {
		const xml = rss(item('Gerçek başlık - DHA', 'https://example.com/1'));
		const parsed = parseFeedXml(xml, AA_SOURCE);
		expect(parsed[0].title).toBe('Gerçek başlık - DHA');
	});

	it('son ek içermeyen başlık değiştirilmez', () => {
		const xml = rss(item('Sıradan bir haber başlığı', 'https://example.com/1'));
		expect(parseFeedXml(xml, DHA_SOURCE)[0].title).toBe('Sıradan bir haber başlığı');
	});

	it('ajans adı metin içinde ise bozulmaz (İHA/İHA saldırısı örneği)', () => {
		const xml = rss(
			item(
				"Karadeniz'de petrol tankerine İHA saldırısı düzenlendi İhlas Haber Ajansı - İhlas Haber Ajansı",
				'https://example.com/1'
			)
		);
		expect(parseFeedXml(xml, IHA_SOURCE)[0].title).toBe(
			"Karadeniz'de petrol tankerine İHA saldırısı düzenlendi"
		);
	});
});

describe('parseFeedXml — XML güvenliği', () => {
	it('DOCTYPE / ENTITY bildirimi içeren XML reddedilir (entity expansion engellenir)', () => {
		const malicious = `<?xml version="1.0"?><!DOCTYPE rss [<!ENTITY lol "lololol">]><rss version="2.0"><channel><item><title>&lol;&lol;</title><link>https://example.com/1</link></item></channel></rss>`;
		expect(() => parseFeedXml(malicious, AA_SOURCE)).toThrow();
	});
});

describe('loadNews — çok kaynaklı davranış', () => {
	function fakeFetcher(responses: Record<string, string | Error>) {
		return (async (input: string | URL | Request) => {
			const url = String(input);
			if (url in responses) {
				const value = responses[url];
				if (value instanceof Error) throw value;
				return new Response(value, { status: 200, headers: { 'content-type': 'text/xml' } });
			}
			return new Response('not found', { status: 404 });
		}) as typeof fetch;
	}

	it('tüm kaynaklar başarılıysa öğeleri tarihe göre yeniden eskiye sıralar', async () => {
		const fetcher = fakeFetcher({
			[NEWS_SOURCES[0].url]: rssWithItems([
				item('Eski AA', 'https://a.example/1', '2026-08-17T09:00:00Z'),
				item('Yeni AA', 'https://a.example/2', '2026-08-18T12:00:00Z')
			]),
			[NEWS_SOURCES[1].url]: rssWithItems([
				item('En yeni DHA', 'https://d.example/1', '2026-08-18T13:00:00Z')
			]),
			[NEWS_SOURCES[2].url]: rssWithItems([
				item('Dünkü İHA', 'https://i.example/1', '2026-08-17T08:00:00Z')
			])
		});
		const result = await loadNews(fetcher);
		expect(titles(result.items)).toEqual(['En yeni DHA', 'Yeni AA', 'Eski AA', 'Dünkü İHA']);
		expect(result.sources).toHaveLength(3);
		expect(result.sources.every((s) => s.ok)).toBe(true);
		expect(result.fetchedAt).toBeTruthy();
	});

	it('tarihi geçersiz öğe deterministik olarak listenin sonunda yer alır', async () => {
		const fetcher = fakeFetcher({
			[NEWS_SOURCES[0].url]: rssWithItems([
				item('Tarihsiz AA', 'https://a.example/x', 'geçersiz tarih'),
				item('Tarihli AA', 'https://a.example/y', '2026-08-18T10:00:00Z')
			]),
			[NEWS_SOURCES[1].url]: rss(''),
			[NEWS_SOURCES[2].url]: rss('')
		});
		const result = await loadNews(fetcher);
		expect(titles(result.items)).toEqual(['Tarihli AA', 'Tarihsiz AA']);
		expect(result.items[1].publishedAt).toBeNull();
	});

	it('bir kaynak bozulursa diğerleri görünür ve kaynak durumu error iletir', async () => {
		const fetcher = fakeFetcher({
			[NEWS_SOURCES[0].url]: rssWithItems([item('AA haberi', 'https://a.example/1')]),
			[NEWS_SOURCES[1].url]: new Error('network down'),
			[NEWS_SOURCES[2].url]: rssWithItems([item('İHA haberi', 'https://i.example/1')])
		});
		const result = await loadNews(fetcher);
		expect(titles(result.items)).toEqual(['AA haberi', 'İHA haberi']);
		const dha = result.sources.find((s) => s.id === 'DHA')!;
		expect(dha.ok).toBe(false);
		expect(dha.count).toBe(0);
		expect(dha.message).toMatch(/alınamadı/);
		// Teknik ayrıntı kullanıcıya sızdırılmaz.
		expect(dha.message).not.toMatch(/network|Error|ECONN/i);
	});

	it('HTTP 200 ile HTML/challenge dönen kaynak ok=false olur, diğerleri görünür', async () => {
		const fetcher = fakeFetcher({
			[NEWS_SOURCES[0].url]: rssWithItems([item('AA haberi', 'https://a.example/1')]),
			[NEWS_SOURCES[1].url]: '<html><body>Just a moment...</body></html>',
			[NEWS_SOURCES[2].url]: rssWithItems([item('İHA haberi', 'https://i.example/1')])
		});
		const result = await loadNews(fetcher);
		expect(titles(result.items)).toEqual(['AA haberi', 'İHA haberi']);
		const dha = result.sources.find((s) => s.id === 'DHA')!;
		expect(dha.ok).toBe(false);
		expect(dha.count).toBe(0);
		expect(dha.message).toMatch(/alınamadı/);
		// Kaynak içeriği (HTML/challenge) kullanıcıya sızdırılmaz.
		expect(dha.message).not.toMatch(/html|challenge|Just a moment|RSS|Atom|kök|Error/i);
	});

	it('kaynakların tamamı başarısızsa items boş, hepsi error durumunda döner', async () => {
		const fetcher = fakeFetcher({});
		const result = await loadNews(fetcher);
		expect(result.items).toEqual([]);
		expect(result.sources.every((s) => !s.ok)).toBe(true);
	});
});
