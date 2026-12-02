import {beforeEach,describe,expect,it,vi} from 'vitest';

const mocks=vi.hoisted(()=>({
	getMarket:vi.fn(),
	internalQuote:vi.fn(),
}));

vi.mock('@/lib/market',()=>({getMarket:mocks.getMarket}));
vi.mock('@/lib/internal-market-data',()=>({getInternalMarketQuote:mocks.internalQuote}));

import {GET} from '@/app/api/market/route';

beforeEach(()=>{
	vi.clearAllMocks();
	mocks.getMarket.mockResolvedValue([{
		id:'instrument-1',symbol:'AAPL',price:100,name:'Apple Inc.',updatedAt:new Date('2026-01-01T00:00:00Z'),
	}]);
	mocks.internalQuote.mockResolvedValue({
		price:200,previousClose:198,change:2,changePercent:1.01,updatedAt:'2026-12-01T12:00:00.000Z',
		source:'Aurevia Internal',
	});
});

describe('market catalogue route',()=>{
	it('uses current internal simulated quotes for supported instruments',async()=>{
		const response=await GET();
		const [instrument]=await response.json();

		expect(instrument).toMatchObject({
			id:'instrument-1',symbol:'AAPL',price:200,changePercent:1.01,
			source:'Aurevia Internal',dataMode:'SIMULATED',marketStatus:'SIMULATED',
			lastUpdatedAt:'2026-12-01T12:00:00.000Z',
		});
		expect(mocks.internalQuote).toHaveBeenCalledWith(expect.objectContaining({id:'AAPL'}));
	});

	it('preserves enabled instruments outside the internal supported catalogue',async()=>{
		mocks.getMarket.mockResolvedValueOnce([{
			id:'custom-instrument',symbol:'CUSTOM',price:100,name:'Custom',updatedAt:new Date('2026-01-01T00:00:00Z'),
		}]);

		const response=await GET();

		expect(await response.json()).toMatchObject([{symbol:'CUSTOM',price:100}]);
		expect(mocks.internalQuote).not.toHaveBeenCalled();
	});
});
