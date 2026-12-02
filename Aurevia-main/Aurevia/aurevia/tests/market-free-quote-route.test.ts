import {beforeEach,describe,expect,it,vi} from 'vitest';

const mocks=vi.hoisted(()=>({
	requireUser:vi.fn(),
	freeQuote:vi.fn(),
	freeQuotes:vi.fn(),
	internalQuote:vi.fn(),
}));

vi.mock('@/lib/auth',()=>({requireUser:mocks.requireUser}));
vi.mock('@/lib/free-market-quotes',()=>({
	getFreeMarketQuote:mocks.freeQuote,
	getFreeMarketQuotes:mocks.freeQuotes,
}));
vi.mock('@/lib/internal-market-data',()=>({getInternalMarketQuote:mocks.internalQuote}));

import {GET} from '@/app/api/market/free-quote/route';

beforeEach(()=>{
	vi.clearAllMocks();
	mocks.requireUser.mockResolvedValue({id:'user-1'});
	mocks.freeQuote.mockResolvedValue(null);
	mocks.freeQuotes.mockResolvedValue(new Map());
	mocks.internalQuote.mockResolvedValue({
		price:200,previousClose:198,change:2,changePercent:1.01,updatedAt:new Date().toISOString(),
		sparkline:[199,200],
	});
});

describe('free market quote route',()=>{
	it('returns supported internal quotes when public quote providers have no data',async()=>{
		const response=await GET(new Request('https://aurevia.test/api/market/free-quote?symbol=AAPL'));
		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({
			symbol:'AAPL',price:200,source:'Aurevia Internal',isStale:false,
		});
	});

	it('fills missing supported symbols in bulk without replacing provider quotes',async()=>{
		mocks.freeQuotes.mockResolvedValue(new Map([['BTC',{symbol:'BTC',price:90,updatedAt:new Date().toISOString(),source:'Binance',isStale:false}]]));

		const response=await GET(new Request('https://aurevia.test/api/market/free-quote?symbols=BTC,AAPL'));
		const result=await response.json();

		expect(result.quotes.BTC).toMatchObject({price:90,source:'Binance'});
		expect(result.quotes.AAPL).toMatchObject({price:200,source:'Aurevia Internal'});
	});
});
