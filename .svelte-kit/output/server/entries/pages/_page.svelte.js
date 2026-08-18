import { _ as attr, n as ensure_array_like, r as head, t as derived, v as escape_html } from "../../chunks/server.js";
import "../../chunks/client.js";
//#region src/lib/format.ts
var istanbulFormatter = new Intl.DateTimeFormat("tr-TR", {
	timeZone: "Europe/Istanbul",
	year: "numeric",
	month: "short",
	day: "numeric",
	hour: "2-digit",
	minute: "2-digit",
	hourCycle: "h23"
});
/** formatToParts çıktısını tür bazlı düz sözlüğe indirger (literal'ler atılır). */
function parts(date, formatter) {
	const result = {};
	for (const part of formatter.formatToParts(date)) if (part.type !== "literal") result[part.type] = part.value;
	return result;
}
/** Europe/Istanbul timezone'unda sabit Türkçe mutlak biçim: "18 Ağu 2026, 17:00". */
function formatAbsolute(date) {
	const p = parts(date, istanbulFormatter);
	return `${p.day} ${p.month} ${p.year}, ${p.hour}:${p.minute}`;
}
/** Europe/Istanbul timezone'unda sabit Türkçe "saat:dakika" biçimi. */
function formatClock(date) {
	const p = parts(date, istanbulFormatter);
	return `${p.hour}:${p.minute}`;
}
/**
* Göreli Türkçe zaman. `reference` (fetchedAt) sabit referansına göre
* hesaplanır; 7 günden eski öğeler mutlak biçime düşer.
* Geçersiz/eksik tarih için "tarih bilinmiyor" döner.
*/
function formatRelativeTime(publishedAt, reference) {
	if (publishedAt === null) return "tarih bilinmiyor";
	const published = Date.parse(publishedAt);
	const now = typeof reference === "string" ? Date.parse(reference) : reference.getTime();
	if (Number.isNaN(published) || Number.isNaN(now)) return "tarih bilinmiyor";
	const diffSeconds = Math.round((now - published) / 1e3);
	if (diffSeconds < 60) return "az önce";
	if (diffSeconds < 3600) return `${Math.floor(diffSeconds / 60)} dk önce`;
	if (diffSeconds < 86400) return `${Math.floor(diffSeconds / 3600)} sa önce`;
	if (diffSeconds < 172800) return "dün";
	if (diffSeconds < 604800) return `${Math.floor(diffSeconds / 86400)} gün önce`;
	return formatAbsolute(new Date(published));
}
//#endregion
//#region src/routes/+page.svelte
function _page($$renderer, $$props) {
	$$renderer.component(($$renderer) => {
		let { data } = $$props;
		const sourceFilters = [
			{
				id: "all",
				label: "Tümü"
			},
			{
				id: "AA",
				label: "AA"
			},
			{
				id: "DHA",
				label: "DHA"
			},
			{
				id: "İHA",
				label: "İHA"
			}
		];
		let selectedSource = "all";
		let searchQuery = "";
		let refreshing = false;
		let refreshNotice = "";
		const query = derived(() => searchQuery.trim().toLocaleLowerCase("tr"));
		const filteredItems = derived(() => data.items.filter((item) => query() === "" || item.title.toLocaleLowerCase("tr").includes(query())));
		const counts = derived(() => {
			const result = {
				AA: 0,
				DHA: 0,
				İHA: 0
			};
			for (const item of data.items) result[item.source] += 1;
			return result;
		});
		const failedSources = derived(() => data.sources.filter((source) => !source.ok));
		const failedSummary = derived(() => failedSources().map((source) => source.name).join(", "));
		const lastUpdated = derived(() => formatClock(new Date(data.fetchedAt)));
		head("1uha8ag", $$renderer, ($$renderer) => {
			$$renderer.title(($$renderer) => {
				$$renderer.push(`<title>Ajans — AA · DHA · İHA haberleri</title>`);
			});
			$$renderer.push(`<meta name="description" content="AA, DHA ve İHA kaynaklarından güncel haberleri tek sayfada, sade bir arayüzle okuyun."/>`);
		});
		$$renderer.push(`<header class="site-header"><div class="brand"><h1 class="wordmark">Ajans</h1> <p class="tagline">AA · DHA · İHA</p></div> <div class="header-actions"><p class="updated">Son güncelleme: <time${attr("datetime", data.fetchedAt)}>${escape_html(lastUpdated())}</time></p> <button type="button" class="refresh"${attr("disabled", refreshing, true)}>${escape_html("Yenile")}</button></div></header> `);
		if (failedSources().length > 0) {
			$$renderer.push("<!--[0-->");
			$$renderer.push(`<div class="notice" role="status">${escape_html(failedSummary())} şu anda alınamadı. Diğer kaynaklardan haberler gösteriliyor.</div>`);
		} else $$renderer.push("<!--[-1-->");
		$$renderer.push(`<!--]--> <section class="controls" aria-label="Haber filtreleri"><div class="filters" role="group" aria-label="Kaynak filtresi"><!--[-->`);
		const each_array = ensure_array_like(sourceFilters);
		for (let $$index = 0, $$length = each_array.length; $$index < $$length; $$index++) {
			let filter = each_array[$$index];
			$$renderer.push(`<button type="button" class="filter"${attr("aria-pressed", selectedSource === filter.id)}>${escape_html(filter.label)} <span class="count">(${escape_html(filter.id === "all" ? data.items.length : counts()[filter.id])})</span></button>`);
		}
		$$renderer.push(`<!--]--></div> <div class="search"><label for="search-input">Başlıkta ara</label> <input id="search-input" type="search" placeholder="Başlık ara…" autocomplete="off"${attr("value", searchQuery)}/></div></section> <main>`);
		if (data.items.length === 0) {
			$$renderer.push("<!--[0-->");
			$$renderer.push(`<section class="state" role="status"><h2>Şu anda haberler alınamadı</h2> <p>Kaynaklara ulaşılamadı. Birkaç dakika sonra tekrar deneyin.</p> <button type="button" class="refresh"${attr("disabled", refreshing, true)}>Tekrar dene</button></section>`);
		} else if (filteredItems().length === 0) {
			$$renderer.push("<!--[1-->");
			$$renderer.push(`<section class="state" role="status"><h2>Aramanızla eşleşen haber bulunamadı</h2> <p>Farklı bir kaynak seçin veya arama sözcüğünü değiştirin.</p></section>`);
		} else {
			$$renderer.push("<!--[-1-->");
			$$renderer.push(`<h2 class="list-title">Haberler <span class="count">(${escape_html(filteredItems().length)})</span></h2> <ol class="news-list"><!--[-->`);
			const each_array_1 = ensure_array_like(filteredItems());
			for (let $$index_1 = 0, $$length = each_array_1.length; $$index_1 < $$length; $$index_1++) {
				let item = each_array_1[$$index_1];
				$$renderer.push(`<li class="news-item"><span class="badge">${escape_html(item.source)}</span> `);
				if (item.publishedAt === null) {
					$$renderer.push("<!--[0-->");
					$$renderer.push(`<time class="time">tarih bilinmiyor</time>`);
				} else {
					$$renderer.push("<!--[-1-->");
					$$renderer.push(`<time class="time"${attr("datetime", item.publishedAt)}>${escape_html(formatRelativeTime(item.publishedAt, data.fetchedAt))}</time>`);
				}
				$$renderer.push(`<!--]--> <a class="title"${attr("href", item.link)} target="_blank" rel="noopener noreferrer">${escape_html(item.title)} <span class="external" aria-hidden="true">↗</span> <span class="sr-only">(yeni sekmede açılır)</span></a></li>`);
			}
			$$renderer.push(`<!--]--></ol>`);
		}
		$$renderer.push(`<!--]--></main> <p class="sr-only" role="status" aria-live="polite">${escape_html(refreshNotice)}</p>`);
	});
}
//#endregion
export { _page as default };
