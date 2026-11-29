import {afterEach,describe,expect,it,vi} from 'vitest';
import {GET} from '@/app/api/health/market/route';
import {probeFreeMarketProviders} from '@/lib/free-market-quotes';

vi.mock('@/lib/free-market-quotes',()=>({
	probeFreeMarketProviders:vi.fn(),
}));

afterEach(()=>{
	vi.clearAllMocks();
	vi.useRealTimers();
});

describe('market health route',()=>{
	it('returns a bounded degraded response when provider probing exceeds the route timeout',async()=>{
		vi.useFakeTimers();
		vi.mocked(probeFreeMarketProviders).mockReturnValue(new Promise(()=>{}));

		const responsePromise=GET();
		await vi.advanceTimersByTimeAsync(10_000);
		const response=await responsePromise;

		expect(response.status).toBe(503);
		expect(response.headers.get('Cache-Control')).toBe('no-store');
		const body=await response.json();
		expect(body).toMatchObject({
			status:'degraded',
			providers:[],
			message:'Market provider health could not be determined',
		});
		expect(JSON.stringify(body)).not.toMatch(/credential|secret|password|diagnostic|private/i);
		vi.useRealTimers();
	});

	it('returns provider status without prices or internal error details',async()=>{
		vi.mocked(probeFreeMarketProviders).mockResolvedValue([
			{source:'Binance',ok:true,sampleSymbol:'BTC',price:100},
			{source:'CoinGecko',ok:false,sampleSymbol:'ETH',error:'private upstream diagnostic'},
		]);

		const response=await GET();

		expect(response.status).toBe(200);
		expect(response.headers.get('Cache-Control')).toBe('no-store');
		const body=await response.json();
		expect(body.providers).toEqual([
			{source:'Binance',ok:true,sampleSymbol:'BTC'},
			{source:'CoinGecko',ok:false,sampleSymbol:'ETH'},
		]);
		expect(JSON.stringify(body)).not.toContain('private upstream diagnostic');
		expect(JSON.stringify(body)).not.toContain('"price"');
	});
});
