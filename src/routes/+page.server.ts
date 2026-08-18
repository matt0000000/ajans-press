import { loadNews } from '$lib/server/news';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	return loadNews();
};
