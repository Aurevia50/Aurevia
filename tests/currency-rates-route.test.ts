import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';

const mocks=vi.hoisted(()=>({
	findUnique:vi.fn(),
	upsert:vi.fn(),
	rateLimit:vi.fn(),
	getConfiguration:vi.fn(),
	getProviders:vi.fn(),
	getQuote:vi.fn(),
}));

vi.mock('@/lib/db',()=>({db:{exchangeRate:{findUnique:mocks.findUnique,upsert:mocks.upsert}}}));
vi.mock('@/lib/rate-limit',()=>({rateLimit:mocks.rateLimit}));
vi.mock('@/lib/config/env',()=>({getServerConfiguration:mocks.getConfiguration}));
vi.mock('@/lib/market-data-service',()=>({
	getAdditionalMarketProviderKeys:mocks.getProviders,
	getMarketQuoteWithFallback:mocks.getQuote,
}));

import {GET} from '@/app/api/currency-rates/route';

const request=new Request('http://localhost/api/currency-rates?to=EUR');
const secondaryRate=(rate:Record<string,number>)=>new Response(JSON.stringify({
	result:'success',base_code:'USD',time_last_update_unix:Math.floor(Date.now()/1000),rates:rate,
}),{status:200,headers:{'content-type':'application/json'}});

beforeEach(()=>{
	mocks.findUnique.mockReset().mockResolvedValue(null);
	mocks.upsert.mockReset().mockImplementation(({create})=>Promise.resolve({...create}));
	mocks.rateLimit.mockReset();
	mocks.getConfiguration.mockReset().mockReturnValue({marketData:{}});
	mocks.getProviders.mockReset().mockReturnValue({});
	mocks.getQuote.mockReset().mockRejectedValue(new Error('PROVIDER_UNAVAILABLE'));
	vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response(JSON.stringify([
		{base:'USD',quote:'EUR',rate:0.93,date:new Date().toISOString().slice(0,10)},
	]),{status:200,headers:{'content-type':'application/json'}})));
	vi.spyOn(console,'warn').mockImplementation(()=>undefined);
});
afterEach(()=>{
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe('currency rate provider handling',()=>{
	it('rejects currencies outside the display currency list',async()=>{
		const response=await GET(new Request('http://localhost/api/currency-rates?to=XYZ'));
		expect(response.status).toBe(400);
		expect(mocks.findUnique).not.toHaveBeenCalled();
	});

	it('uses and stores USD-based Frankfurter rates when available',async()=>{
		const response=await GET(request);
		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({
			baseCurrency:'USD',quoteCurrency:'EUR',rate:0.93,source:'Frankfurter',
		});
		expect(fetch).toHaveBeenCalledWith(
			'https://api.frankfurter.dev/v2/rates?base=USD&quotes=EUR',
			expect.objectContaining({signal:expect.any(AbortSignal)}),
		);
		expect(mocks.getQuote).not.toHaveBeenCalled();
		expect(mocks.upsert).toHaveBeenCalledOnce();
	});

	it('uses the secondary FX provider for currencies unsupported by Frankfurter',async()=>{
		vi.mocked(fetch).mockResolvedValueOnce(new Response('[]',{status:200}));
		vi.mocked(fetch).mockResolvedValueOnce(secondaryRate({NGN:1500}));
		const response=await GET(new Request('http://localhost/api/currency-rates?to=NGN'));
		expect(await response.json()).toMatchObject({rate:1500,source:'ExchangeRate-API',status:'CURRENT'});
		expect(fetch).toHaveBeenNthCalledWith(2,'https://open.er-api.com/v6/latest/USD',expect.any(Object));
		expect(mocks.getQuote).not.toHaveBeenCalled();
	});

	it('uses the existing market-data provider if both no-key FX providers have no rate',async()=>{
		vi.mocked(fetch).mockResolvedValueOnce(new Response('[]',{status:200}));
		vi.mocked(fetch).mockResolvedValueOnce(secondaryRate({EUR:0.92}));
		mocks.getQuote.mockResolvedValue({
			price:1500,source:'Market Data',isStale:false,updatedAt:new Date().toISOString(),
		});
		const response=await GET(new Request('http://localhost/api/currency-rates?to=NGN'));
		expect(await response.json()).toMatchObject({rate:1500,source:'Market Data',status:'CURRENT'});
		expect(mocks.getQuote).toHaveBeenCalledWith(
			expect.objectContaining({ticker:'USD/NGN',type:'FOREX'}),{},
		);
	});

	it('returns a timestamped stale rate when both providers are unavailable',async()=>{
		vi.mocked(fetch).mockRejectedValueOnce(new Error('NETWORK_ERROR'));
		vi.mocked(fetch).mockRejectedValueOnce(new Error('NETWORK_ERROR'));
		mocks.findUnique.mockResolvedValue({
			rate:'0.91',source:'Frankfurter',observedAt:new Date(Date.now()-48*60*60_000),
		});
		const response=await GET(request);
		expect(await response.json()).toMatchObject({rate:'0.91',source:'Frankfurter',status:'STALE'});
	});

	it('reports unavailable instead of inventing an exchange rate',async()=>{
		vi.mocked(fetch).mockResolvedValueOnce(new Response('[]',{status:200}));
		vi.mocked(fetch).mockResolvedValueOnce(secondaryRate({NGN:1500}));
		const response=await GET(request);
		expect(response.status).toBe(503);
		expect(await response.json()).toMatchObject({error:'A verified exchange rate is currently unavailable.'});
		expect(mocks.upsert).not.toHaveBeenCalled();
	});
});
