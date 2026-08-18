<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { formatClock, formatRelativeTime } from '$lib/format';
	import type { SourceId } from '$lib/news-types';

	let { data } = $props();

	type FilterId = 'all' | SourceId;

	const sourceFilters: { id: FilterId; label: string }[] = [
		{ id: 'all', label: 'Tümü' },
		{ id: 'AA', label: 'AA' },
		{ id: 'DHA', label: 'DHA' },
		{ id: 'İHA', label: 'İHA' }
	];

	let selectedSource = $state<FilterId>('all');
	let searchQuery = $state('');
	let refreshing = $state(false);
	let refreshNotice = $state('');

	const query = $derived(searchQuery.trim().toLocaleLowerCase('tr'));

	const filteredItems = $derived(
		data.items.filter(
			(item) =>
				(selectedSource === 'all' || item.source === selectedSource) &&
				(query === '' || item.title.toLocaleLowerCase('tr').includes(query))
		)
	);

	const counts = $derived.by(() => {
		const result: Record<SourceId, number> = { AA: 0, DHA: 0, İHA: 0 };
		for (const item of data.items) result[item.source] += 1;
		return result;
	});

	const failedSources = $derived(data.sources.filter((source) => !source.ok));
	const failedSummary = $derived(failedSources.map((source) => source.name).join(', '));

	const lastUpdated = $derived(formatClock(new Date(data.fetchedAt)));

	function selectSource(id: FilterId) {
		selectedSource = id;
	}

	async function refresh() {
		if (refreshing) return;
		refreshing = true;
		refreshNotice = 'Haberler yenileniyor…';
		try {
			await invalidateAll();
			refreshNotice = 'Haberler güncellendi.';
		} catch {
			refreshNotice = 'Yenileme sırasında bir sorun oluştu. Daha sonra tekrar deneyin.';
		} finally {
			refreshing = false;
		}
	}
</script>

<svelte:head>
	<title>Ajans — AA · DHA · İHA haberleri</title>
	<meta
		name="description"
		content="AA, DHA ve İHA kaynaklarından güncel haberleri tek sayfada, sade bir arayüzle okuyun."
	/>
</svelte:head>

<header class="site-header">
	<div class="brand">
		<h1 class="wordmark">Ajans</h1>
		<p class="tagline">AA · DHA · İHA</p>
	</div>
	<div class="header-actions">
		<p class="updated">Son güncelleme: <time datetime={data.fetchedAt}>{lastUpdated}</time></p>
		<button type="button" class="refresh" onclick={refresh} disabled={refreshing}>
			{refreshing ? 'Yenileniyor…' : 'Yenile'}
		</button>
	</div>
</header>

{#if failedSources.length > 0}
	<div class="notice" role="status">
		{failedSummary} şu anda alınamadı. Diğer kaynaklardan haberler gösteriliyor.
	</div>
{/if}

<section class="controls" aria-label="Haber filtreleri">
	<div class="filters" role="group" aria-label="Kaynak filtresi">
		{#each sourceFilters as filter (filter.id)}
			<button
				type="button"
				class="filter"
				aria-pressed={selectedSource === filter.id}
				onclick={() => selectSource(filter.id)}
			>
				{filter.label}
				<span class="count">
					({filter.id === 'all' ? data.items.length : counts[filter.id]})
				</span>
			</button>
		{/each}
	</div>
	<div class="search">
		<label for="search-input">Başlıkta ara</label>
		<input
			id="search-input"
			type="search"
			placeholder="Başlık ara…"
			autocomplete="off"
			bind:value={searchQuery}
		/>
	</div>
</section>

<main>
	{#if data.items.length === 0}
		<section class="state" role="status">
			<h2>Şu anda haberler alınamadı</h2>
			<p>Kaynaklara ulaşılamadı. Birkaç dakika sonra tekrar deneyin.</p>
			<button type="button" class="refresh" onclick={refresh} disabled={refreshing}
				>Tekrar dene</button
			>
		</section>
	{:else if filteredItems.length === 0}
		<section class="state" role="status">
			<h2>Aramanızla eşleşen haber bulunamadı</h2>
			<p>Farklı bir kaynak seçin veya arama sözcüğünü değiştirin.</p>
		</section>
	{:else}
		<h2 class="list-title">
			Haberler
			<span class="count">({filteredItems.length})</span>
		</h2>
		<ol class="news-list">
			{#each filteredItems as item (item.id)}
				<li class="news-item">
					<span class="badge">{item.source}</span>
					{#if item.publishedAt === null}
						<time class="time">tarih bilinmiyor</time>
					{:else}
						<time class="time" datetime={item.publishedAt}>
							{formatRelativeTime(item.publishedAt, data.fetchedAt)}
						</time>
					{/if}
					<a class="title" href={item.link} target="_blank" rel="noopener noreferrer">
						{item.title}
						<span class="external" aria-hidden="true">↗</span>
						<span class="sr-only">(yeni sekmede açılır)</span>
					</a>
				</li>
			{/each}
		</ol>
	{/if}
</main>

<p class="sr-only" role="status" aria-live="polite">{refreshNotice}</p>
