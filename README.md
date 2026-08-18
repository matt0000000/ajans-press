# Ajans — Sade Kişisel Haber Okuyucu

AA, DHA ve İHA kaynaklarından güncel haberleri tek sayfada gösteren, kişisel
kullanıma yönelik sade bir SvelteKit uygulaması.

Yalnızca başlık, kaynak, yayın zamanı ve dış bağlantı gösterilir; açıklama,
görsel veya tam içerik asla gösterilmez. Bu kural üç kaynak için de geçerlidir
(İHA'nın içerik kullanım koşullarına dikkat edilir).

## Kurulum

Gereksinim: Node.js 20+ ve npm.

```sh
npm install
npm run dev
```

`npm run dev -- --open` ile tarayıcıda otomatik açılır. Üretim derlemesi ve
önizleme:

```sh
npm run build
npm run preview
```

## LAN üzerinden çalıştırma

Üretim derlemesini aynı Wi‑Fi/LAN'daki diğer cihazlardan erişilebilir şekilde
Node sunucusu olarak çalıştırmak için:

```sh
npm run build
npm run start:lan
```

`start:lan`, build çıktısını `HOST=0.0.0.0` (tüm arayüzler) ve `PORT=5173` ile
dinler. Bu makine için diğer cihazlardan erişim adresi:

```
http://192.168.1.141:5173
```

Notlar:

- Erişim için aynı Wi‑Fi/LAN ağında olmak gerekir.
- IP adresi ağa göre değişebilir; güncel adresi `ipconfig getifaddr en0` ile
  öğrenebilirsiniz.
- macOS güvenlik duvarı ilk çalıştırmada Node'un gelen bağlantılara izin
  vermesini isteyebilir; gerekirse izin verin.
- Bu, internet/public bir deployment değildir; yalnızca yerel ağdaki kişisel
  kullanım içindir. Kalıcı bir servis kurulumu sağlamaz.

Normal (yalnızca bu makinede) çalıştırma için `npm run start` kullanılabilir.

## Kontroller

```sh
npm run check    # svelte-check + tip denetimi
npm test         # vitest unit testleri (tek seferlik çalıştırır)
npm run lint     # prettier --check + eslint
npm run format   # prettier --write
```

## Kaynaklar ve fallback stratejisi

| Kaynak  | Besleme                                                                                                                                                                                                            |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **AA**  | Resmi, doğrulanmış RSS: `https://www.aa.com.tr/tr/rss/default?cat=guncel`                                                                                                                                          |
| **DHA** | Resmi, çalışan bir RSS endpoint'i doğrulanamadığı için güncel RSS fallback olarak Google News site araması: `https://news.google.com/rss/search?q=site%3Adha.com.tr%20when%3A1d&hl=tr&gl=TR&ceid=TR%3Atr`          |
| **İHA** | Resmi RSS sayfası mevcut ancak çalışan XML endpoint'i sunmuyor; güncel RSS fallback olarak Google News site araması: `https://news.google.com/rss/search?q=site%3Aiha.com.tr%20when%3A1d&hl=tr&gl=TR&ceid=TR%3Atr` |

Bu yaklaşım, sabit bir allowlist kullanır: kullanıcıdan URL alınmaz ve SSRF
riski yoktur. DHA ve İHA için Google News site araması, ilgili sitenin
yayınladığı ve Google'ın dizinlediği başlıkları güncel olarak döndüren bir
fallback'tir; resmi bir besleme değildir. Başlıkların güncelliği, içeriği ve
mevcudiyeti Google News tarafına bağlıdır. Google News sonuçları relevance
sırasıyla gelebileceği için uygulama feed'in tamamını yayın tarihine göre
sıralayıp en güncel 25 öğeyi seçer; İHA'nın resmi XML endpoint'inin olmaması
sınırlaması sürüyor.

Uygulama yalnızca resmi/doğrulanmış RSS ve bu tür kamuya açık, izin verilen
RSS arayüzlerinden beslenir. RSS akışlarına ve yayıncıların web sitelerine
ulaşım kesintisi olması durumunda ilgili kaynak "şu anda alınamadı" olarak
işaretlenir; diğer kaynaklar görünmeye devam eder.

## Güvenlik ve içerik yaklaşımı

- RSS XML'i `fast-xml-parser` ile ayrıştırılır; DTD/ENTITY bildirimi içeren
  dokümanlar reddedilir (XXE / entity expansion engellenir).
- Başlıklar düz metne normalize edilir ve `{@html}` hiç kullanılmaz; zararlı
  HTML asla UI'ye enjekte edilemez.
- Yalnızca `http`/`https` dış bağlantılar gösterilir; diğer şemalar reddedilir.
- Kaynaklar `Promise.allSettled` ile bağımsız çekilir; tek kaynak hatası
  uygulamayı kapatmaz ve kullanıcıya teknik ayrıntı sızdırılmaz.

## Lisans ve içerik hakları

Bu proje, içerik veya lisanslama konusunda hiçbir hukuki güvence vermez.
Haberlerin tüm fikri mülkiyet ve içerik hakları yayıncılarının (AA, DHA, İHA)
kullanım koşullarına tabidir. Uygulamayı kullanmadan önce her kaynağın
kullanım koşullarına uyulması gerektiğini göz önünde bulundurun; bu uygulama
yalnızca kişisel okuma için bağlantı/başlık listesi gösterir.
