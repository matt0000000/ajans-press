import { describe, expect, it } from 'vitest';
import { formatAbsolute, formatClock, formatRelativeTime } from './format';

const REFERENCE = '2026-08-18T14:00:00.000Z';

describe('formatRelativeTime', () => {
	it('null tarih için "tarih bilinmiyor" döner', () => {
		expect(formatRelativeTime(null, REFERENCE)).toBe('tarih bilinmiyor');
	});

	it('60 saniyeden kısa süre için "az önce" döner', () => {
		expect(formatRelativeTime('2026-08-18T13:59:40.000Z', REFERENCE)).toBe('az önce');
	});

	it('gelecekteki (saat sapması) zaman için de "az önce" döner', () => {
		expect(formatRelativeTime('2026-08-18T14:01:00.000Z', REFERENCE)).toBe('az önce');
	});

	it('dakika birimlerini doğru hesaplar', () => {
		expect(formatRelativeTime('2026-08-18T13:55:00.000Z', REFERENCE)).toBe('5 dk önce');
		expect(formatRelativeTime('2026-08-18T13:01:00.000Z', REFERENCE)).toBe('59 dk önce');
	});

	it('saat birimlerini doğru hesaplar', () => {
		expect(formatRelativeTime('2026-08-18T11:00:00.000Z', REFERENCE)).toBe('3 sa önce');
	});

	it('dün ve gün birimlerini doğru hesaplar', () => {
		expect(formatRelativeTime('2026-08-17T10:00:00.000Z', REFERENCE)).toBe('dün'); // 28 sa
		expect(formatRelativeTime('2026-08-16T10:00:00.000Z', REFERENCE)).toBe('2 gün önce'); // 52 sa
		expect(formatRelativeTime('2026-08-12T14:00:00.000Z', REFERENCE)).toBe('6 gün önce'); // 6 gün
	});

	it('7 günden eski öğeler Europe/Istanbul sabit mutlak biçime düşer', () => {
		// 2026-08-10T14:00Z -> İstanbul 17:00
		expect(formatRelativeTime('2026-08-10T14:00:00.000Z', REFERENCE)).toBe('10 Ağu 2026, 17:00');
		// Aynı girdi her çalıştırmada birebir aynı çıktıyı verir.
		expect(formatRelativeTime('2026-08-10T14:00:00.000Z', REFERENCE)).toBe(
			formatRelativeTime('2026-08-10T14:00:00.000Z', REFERENCE)
		);
	});

	it('geçersiz tarih stringi için "tarih bilinmiyor" döner', () => {
		expect(formatRelativeTime('bu bir tarih değil', REFERENCE)).toBe('tarih bilinmiyor');
	});
});

describe('formatAbsolute / formatClock — Europe/Istanbul sabit, makine timezone bağımsız', () => {
	it('UTC girdi İstanbul saatine çevrilir (UTC+3)', () => {
		expect(formatAbsolute(new Date('2026-08-18T14:05:00.000Z'))).toBe('18 Ağu 2026, 17:05');
		expect(formatClock(new Date('2026-08-18T14:05:00.000Z'))).toBe('17:05');
	});

	it('saat dilimi farkı gün kaydırmasına neden olabilir ve doğru işlenir', () => {
		// 2026-08-18T21:00Z -> İstanbul gece yarısı: 19 Ağu 00:00
		expect(formatAbsolute(new Date('2026-08-18T21:00:00.000Z'))).toBe('19 Ağu 2026, 00:00');
		// 2026-12-31T22:30Z -> İstanbul 2027-01-01 01:30
		expect(formatAbsolute(new Date('2026-12-31T22:30:00.000Z'))).toBe('1 Oca 2027, 01:30');
		expect(formatClock(new Date('2026-12-31T22:30:00.000Z'))).toBe('01:30');
	});

	it('iki basamaklı saat/dakika her zaman sabitlenir', () => {
		expect(formatAbsolute(new Date('2026-08-01T18:07:00.000Z'))).toBe('1 Ağu 2026, 21:07');
		expect(formatClock(new Date('2026-08-01T18:07:00.000Z'))).toBe('21:07');
	});
});
