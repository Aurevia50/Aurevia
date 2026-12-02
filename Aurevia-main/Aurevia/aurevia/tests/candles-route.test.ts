import {beforeEach,describe,expect,it,vi} from 'vitest';

const mocks=vi.hoisted(()=>({
	findMany:vi.fn(),
	instrumentFindUnique:vi.fn(),
	internalHistory:vi.fn(),
}));

vi.mock('@/lib/db',()=>({db:{
	candle:{findMany:mocks.findMany},
	instrument:{findUnique:mocks.instrumentFindUnique},
}}));
vi.mock('@/lib/internal-market-data',()=>({getInternalMarketHistory:mocks.internalHistory}));

import {GET} from '@/app/api/candles/route';

const request=(range='1d')=>new Request(`https://aurevia.test/api/candles?instrumentId=instrument-1&range=${range}`);

beforeEach(()=>{
	vi.clearAllMocks();
	mocks.findMany.mockResolvedValue([]);
	mocks.instrumentFindUnique.mockResolvedValue({symbol:'AAPL'});
	mocks.internalHistory.mockResolvedValue({
		candles:[{time:1_800_000_000,open:199,high:201,low:198,close:200,volume:null}],
		source:'Aurevia Internal',
	});
});

describe('DEMO candle route',()=>{
	it('returns internal simulated history if no stored candles exist',async()=>{
		const response=await GET(request('5d'));
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual([{
			ts:new Date(1_800_000_000_000).toISOString(),
			open:199,high:201,low:198,close:200,volume:null,
		}]);
		expect(mocks.internalHistory).toHaveBeenCalledWith(
			expect.objectContaining({id:'AAPL'}),'5m',
		);
	});

	it('keeps stored candles and does not replace them with generated history',async()=>{
		const stored=[{ts:new Date('2026-12-01T00:00:00.000Z'),open:1,high:2,low:0.5,close:1.5,volume:10}];
		mocks.findMany.mockResolvedValue(stored);

		const response=await GET(request());

		expect(await response.json()).toEqual([{
			...stored[0],
			ts:'2026-12-01T00:00:00.000Z',
		}]);
		expect(mocks.internalHistory).not.toHaveBeenCalled();
	});
});
