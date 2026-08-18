// @ts-nocheck
import { loadNews } from '$lib/server/news';
import type { PageServerLoad } from './$types';

export const load = async () => {
	return loadNews();
};
;null as any as PageServerLoad;