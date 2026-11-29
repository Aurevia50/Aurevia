import {describe,expect,it} from 'vitest';
import {currencyForCountry,displayLocaleForCountry,formatDisplayUsd,normalizeCountryCode} from '../lib/display-currency';

describe('display currency mapping and formatting',()=>{
	it.each([
		['US','USD'],['GB','GBP'],['DE','EUR'],['IE','EUR'],['LT','EUR'],['AD','EUR'],['ME','EUR'],['BG','EUR'],
		['NG','NGN'],['CA','CAD'],['GH','GHS'],['ZA','ZAR'],['KE','KES'],['IN','INR'],
	] as const)('maps country %s to %s', (country,currency)=>{
		expect(currencyForCountry(country)).toBe(currency);
	});

	it('defaults unknown and missing locations to USD and validates country codes',()=>{
		expect(currencyForCountry('XX')).toBe('USD');
		expect(currencyForCountry(null)).toBe('USD');
		expect(normalizeCountryCode(' gb ')).toBe('GB');
		expect(normalizeCountryCode('USA')).toBeNull();
	});

	it('formats converted amounts with country-specific currency symbols and keeps USD when no rate is available',()=>{
		expect(formatDisplayUsd('100','GBP',0.79,displayLocaleForCountry('GB'))).toContain('£');
		expect(formatDisplayUsd('100','EUR',0.92,displayLocaleForCountry('DE'))).toContain('€');
		expect(formatDisplayUsd('100','NGN',null,displayLocaleForCountry('NG'))).toContain('$');
		expect(formatDisplayUsd('100','CAD',1.37,displayLocaleForCountry('US'))).toContain('CA$');
	});
});
