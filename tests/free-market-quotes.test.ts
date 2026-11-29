import {afterEach,describe,expect,it,vi} from 'vitest';
import {getFreeMarketCryptoHistory,getFreeMarketQuote,probeFreeMarketProviders} from '@/lib/free-market-quotes';

afterEach(()=>{
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

describe('free crypto market history',()=>{
	it('runs provider health probes concurrently',async()=>{
		vi.stubEnv('BINANCE_API_KEY','');
		vi.stubEnv('COINGECKO_API_KEY','test-coingecko-demo-key');
		const pendingResponses:Array<(response:Response)=>void>=[];
		const fetcher=vi.fn(()=>new Promise<Response>(resolve=>pendingResponses.push(resolve)));
		vi.stubGlobal('fetch',fetcher);

		const probes=probeFreeMarketProviders();
		await vi.waitFor(()=>expect(fetcher).toHaveBeenCalledTimes(5));
		pendingResponses.forEach(resolve=>resolve(new Response('unavailable',{status:503})));

		await expect(probes).resolves.toHaveLength(5);
	});

	it('uses the server-only Binance credential header for public quote requests',async()=>{
		vi.stubEnv('BINANCE_API_KEY','test-binance-server-key');
		const fetcher=vi.fn().mockResolvedValue(new Response(JSON.stringify({
			lastPrice:'100',
			prevClosePrice:'99',
			priceChange:'1',
			priceChangePercent:'1',
		}),{status:200,headers:{'content-type':'application/json'}}));
		vi.stubGlobal('fetch',fetcher);

		await expect(getFreeMarketQuote('BTC')).resolves.toMatchObject({
			symbol:'BTC',
			price:100,
			source:'Binance',
		});
		expect(fetcher).toHaveBeenCalledWith(
			'https://api.binance.com/api/v3/ticker/24hr?symbol=BTCUSDT',
			expect.objectContaining({
				headers:expect.objectContaining({'X-MBX-APIKEY':'test-binance-server-key'}),
			}),
		);
	});

	it('falls through stale Yahoo data and never timestamps daily Stooq data as current',async()=>{
		const today=new Date().toISOString().slice(0,10);
		const fetcher=vi.fn()
			.mockResolvedValueOnce(new Response(JSON.stringify({
				chart:{result:[{meta:{regularMarketPrice:100,regularMarketTime:Math.floor((Date.now()-48*60*60_000)/1000)}}]},
			}),{status:200,headers:{'content-type':'application/json'}}))
			.mockResolvedValueOnce(new Response(`Symbol,Date,Time,Open,High,Low,Close,Volume\nAAPL.US,${today},15:59:00,98,101,97,99,123`,{
				status:200,headers:{'content-type':'text/csv'},
			}));
		vi.stubGlobal('fetch',fetcher);

		await expect(getFreeMarketQuote('AAPL')).resolves.toMatchObject({
			price:99,
			source:'Stooq',
			isStale:true,
			updatedAt:`${today}T00:00:00.000Z`,
		});
		expect(fetcher).toHaveBeenCalledTimes(2);
	});

	it('rejects Yahoo quotes without a provider timestamp instead of marking them current',async()=>{
		const fetcher=vi.fn()
			.mockResolvedValueOnce(new Response(JSON.stringify({
				chart:{result:[{meta:{regularMarketPrice:100}}]},
			}),{status:200,headers:{'content-type':'application/json'}}))
			.mockRejectedValueOnce(new Error('provider unavailable'));
		vi.stubGlobal('fetch',fetcher);

		await expect(getFreeMarketQuote('AAPL')).resolves.toBeNull();
	});

	it('parses CoinGecko OHLC candles for supported crypto instruments',async()=>{
		vi.stubEnv('COINGECKO_API_KEY','test-coingecko-demo-key');
		const timestamp=Date.UTC(2026,0,1);
		const fetcher=vi.fn()
			.mockResolvedValueOnce(new Response(JSON.stringify({coins:[{id:'bitcoin',symbol:'btc',name:'Bitcoin'}]}),{
				status:200,headers:{'content-type':'application/json'},
			}))
			.mockResolvedValueOnce(new Response(JSON.stringify([
				[timestamp+60_000,100,110,95,105],
				[timestamp,90,102,88,100],
			]),{status:200,headers:{'content-type':'application/json'}}));
		vi.stubGlobal('fetch',fetcher);

		await expect(getFreeMarketCryptoHistory('BTC','5d')).resolves.toEqual([
			{time:timestamp/1000,open:90,high:102,low:88,close:100,volume:null},
			{time:(timestamp+60_000)/1000,open:100,high:110,low:95,close:105,volume:null},
		]);
		expect(String(fetcher.mock.calls[0][0])).toBe('https://api.coingecko.com/api/v3/search?query=BTC');
		expect(String(fetcher.mock.calls[1][0])).toBe('https://api.coingecko.com/api/v3/coins/bitcoin/ohlc?vs_currency=usd&days=7');
		expect(fetcher.mock.calls.every(([,options])=>{
			const headers=(options as RequestInit).headers as Record<string,string>;
			return headers['x-cg-demo-api-key']==='test-coingecko-demo-key'&&!('x-cg-pro-api-key' in headers);
		})).toBe(true);
	});

	it('resolves coin IDs with CoinGecko search before requesting Demo prices',async()=>{
		vi.stubEnv('COINGECKO_API_KEY','test-coingecko-demo-key');
		const fetcher=vi.fn()
			.mockResolvedValueOnce(new Response('unavailable',{status:503}))
			.mockResolvedValueOnce(new Response(JSON.stringify({coins:[{id:'ethereum',symbol:'eth',name:'Ethereum'}]}),{
				status:200,headers:{'content-type':'application/json'},
			}))
			.mockResolvedValueOnce(new Response(JSON.stringify({ethereum:{usd:2500,usd_24h_change:2}}),{
				status:200,headers:{'content-type':'application/json'},
			}));
		vi.stubGlobal('fetch',fetcher);

		await expect(getFreeMarketQuote('ETH')).resolves.toMatchObject({
			price:2500,
			source:'CoinGecko',
		});
		expect(String(fetcher.mock.calls[1][0])).toBe('https://api.coingecko.com/api/v3/search?query=ETH');
		expect(String(fetcher.mock.calls[2][0])).toBe('https://api.coingecko.com/api/v3/simple/price?ids=ethereum&vs_currencies=usd&include_24hr_change=true');
		for(const [,options] of fetcher.mock.calls.slice(1)){
			const headers=(options as RequestInit).headers as Record<string,string>;
			expect(headers['x-cg-demo-api-key']).toBe('test-coingecko-demo-key');
			expect(headers).not.toHaveProperty('x-cg-pro-api-key');
		}
	});

	it('does not request history for an unsupported asset or timeframe',async()=>{
		const fetcher=vi.fn();
		vi.stubGlobal('fetch',fetcher);

		await expect(getFreeMarketCryptoHistory('DOGE','1d')).resolves.toEqual([]);
		expect(fetcher).not.toHaveBeenCalled();
	});
});
