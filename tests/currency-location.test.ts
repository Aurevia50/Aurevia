import {afterEach,describe,expect,it,vi} from 'vitest';
import {clearCountryCacheForTests,detectRequestCountry} from '../lib/currency-location';

afterEach(()=>{
	clearCountryCacheForTests();
	vi.unstubAllGlobals();
});

describe('IP country detection',()=>{
	it('uses trusted edge country headers without an external lookup',async()=>{
		const fetch=vi.fn();
		vi.stubGlobal('fetch',fetch);
		const country=await detectRequestCountry(new Request('https://aurevia.example/api/currency-location',{headers:{'cf-ipcountry':'GB'}}));
		expect(country).toBe('GB');
		expect(fetch).not.toHaveBeenCalled();
	});

	it('looks up and caches a public IP country',async()=>{
		const fetch=vi.fn().mockResolvedValue(new Response('NG\n',{status:200}));
		vi.stubGlobal('fetch',fetch);
		const request=new Request('https://aurevia.example/api/currency-location',{headers:{'x-forwarded-for':'8.8.8.8'}});
		expect(await detectRequestCountry(request)).toBe('NG');
		expect(await detectRequestCountry(request)).toBe('NG');
		expect(fetch).toHaveBeenCalledOnce();
	});

	it('does not send private or missing IP addresses to the geolocation service',async()=>{
		const fetch=vi.fn();
		vi.stubGlobal('fetch',fetch);
		expect(await detectRequestCountry(new Request('https://aurevia.example/api/currency-location',{headers:{'x-forwarded-for':'192.168.1.5'}}))).toBeNull();
		expect(await detectRequestCountry(new Request('https://aurevia.example/api/currency-location',{headers:{'x-forwarded-for':'100.64.0.1'}}))).toBeNull();
		expect(await detectRequestCountry(new Request('https://aurevia.example/api/currency-location'))).toBeNull();
		expect(await detectRequestCountry(new Request('https://aurevia.example/api/currency-location',{headers:{'x-country-code':'NG'}}))).toBeNull();
		expect(fetch).not.toHaveBeenCalled();
	});
});
