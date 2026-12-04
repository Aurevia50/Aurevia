import {afterEach,describe,expect,it,vi} from 'vitest';
import {getFreeMarketCryptoHistory,getFreeMarketQuote,getFreeMarketTopOfBook} from '@/lib/free-market-quotes';

afterEach(()=>{
	vi.useRealTimers();
	vi.unstubAllEnvs();
	vi.unstubAllGlobals();
});

function jsonResponse(data:unknown){
	return new Response(JSON.stringify(data),{status:200,headers:{'content-type':'application/json'}});
}

function coinGeckoSearch(id='bitcoin',symbol='btc'){
	return jsonResponse({coins:[{id,symbol,name:id,market_cap_rank:1}]});
}

describe('free crypto market history',()=>{
	it('resolves CoinGecko IDs through search and authenticates OHLC requests with the Demo key',async()=>{
		const timestamp=Date.UTC(2026,0,1);
		const fetcher=vi.fn().mockImplementation((input:URL|string)=>{
			const url=new URL(String(input));
			if(url.pathname.endsWith('/search'))return coinGeckoSearch('bitcoin','btc');
			return new Response(JSON.stringify([
				[timestamp+60_000,100,110,95,105],
				[timestamp,90,102,88,100],
			]),{status:200,headers:{'content-type':'application/json'}});
		});
		vi.stubGlobal('fetch',fetcher);

		await expect(getFreeMarketCryptoHistory('BTC','5d',{coingeckoApiKey:'coingecko-test-key'})).resolves.toEqual([
			{time:timestamp/1000,open:90,high:102,low:88,close:100,volume:null},
			{time:(timestamp+60_000)/1000,open:100,high:110,low:95,close:105,volume:null},
		]);
		expect(String(fetcher.mock.calls[0][0])).toBe('https://api.coingecko.com/api/v3/search?query=BTC');
		expect(String(fetcher.mock.calls[1][0])).toBe('https://api.coingecko.com/api/v3/coins/bitcoin/ohlc?vs_currency=usd&days=7');
		expect(fetcher.mock.calls.every(([,options])=>options.headers['x-cg-demo-api-key']==='coingecko-test-key')).toBe(true);
	});

	it('does not request history for an unsupported asset or timeframe',async()=>{
		const fetcher=vi.fn();
		vi.stubGlobal('fetch',fetcher);

		await expect(getFreeMarketCryptoHistory('DOGE','1d')).resolves.toEqual([]);
		expect(fetcher).not.toHaveBeenCalled();
	});

	it('does not guess a CoinGecko ID when search has no exact symbol match',async()=>{
		const fetcher=vi.fn().mockResolvedValue(jsonResponse({coins:[{id:'some-other-token',symbol:'OTH'}]}));
		vi.stubGlobal('fetch',fetcher);

		await expect(getFreeMarketCryptoHistory('AUREVIA_TEST','5d')).resolves.toEqual([]);
		expect(fetcher).toHaveBeenCalledOnce();
		expect(String(fetcher.mock.calls[0][0])).toContain('/search?query=AUREVIA_TEST');
	});

	it('rejects ambiguous CoinGecko symbol matches without a known canonical ID',async()=>{
		const fetcher=vi.fn().mockResolvedValue(jsonResponse({coins:[
			{id:'first-ambiguous-coin',symbol:'AUREVIA_DUP'},
			{id:'second-ambiguous-coin',symbol:'AUREVIA_DUP'},
		]}));
		vi.stubGlobal('fetch',fetcher);

		await expect(getFreeMarketCryptoHistory('AUREVIA_DUP','5d')).resolves.toEqual([]);
		expect(fetcher).toHaveBeenCalledOnce();
	});
});

describe('free market quote freshness',()=>{
	it('sends the optional API key only to Binance',async()=>{
		const now=new Date('2026-12-01T12:00:00.000Z');
		vi.useFakeTimers();
		vi.setSystemTime(now);
		const fetcher=vi.fn().mockImplementation(()=>jsonResponse({
			lastPrice:'100',
			closeTime:now.getTime()-60_000,
		}));
		vi.stubGlobal('fetch',fetcher);

		await expect(getFreeMarketQuote('BTC',{binanceApiKey:'binance-test-key'})).resolves.toMatchObject({source:'Binance'});

		expect(fetcher).toHaveBeenCalledOnce();
		expect(fetcher.mock.calls[0][1]).toMatchObject({headers:expect.objectContaining({'X-MBX-APIKEY':'binance-test-key'})});
	});

	describe('free market top of book',()=>{
		it('uses the first actual Binance bid and ask levels and records observation time',async()=>{
			const now=new Date('2026-12-01T12:00:00.000Z');
			vi.useFakeTimers();
			vi.setSystemTime(now);
			const fetcher=vi.fn().mockResolvedValue(jsonResponse({
				bids:[['99.5','2.1'],['99.4','4.2']],
				asks:[['100.5','1.3'],['100.6','3.7']],
			}));
			vi.stubGlobal('fetch',fetcher);

			await expect(getFreeMarketTopOfBook(
				{id:'BTC',ticker:'BTC-USD',type:'CRYPTO'},
				{binanceApiKey:'binance-test-key'},
			)).resolves.toEqual({
				bid:99.5,ask:100.5,updatedAt:now.toISOString(),source:'Binance',
				timestampKind:'OBSERVED',isStale:false,
			});
			expect(String(fetcher.mock.calls[0][0])).toBe('https://api.binance.com/api/v3/depth?symbol=BTCUSDT&limit=1');
			expect(fetcher.mock.calls[0][1]).toMatchObject({headers:expect.objectContaining({'X-MBX-APIKEY':'binance-test-key'})});
		});

		it('rejects crossed or malformed Binance snapshots',async()=>{
			const fetcher=vi.fn().mockResolvedValue(jsonResponse({
				bids:[['101','1']],asks:[['100','1']],
			}));
			vi.stubGlobal('fetch',fetcher);

			await expect(getFreeMarketTopOfBook({id:'BTC',ticker:'BTC-USD',type:'CRYPTO'})).resolves.toBeNull();
		});

		it('uses a fresh Massive NBBO response for stocks and retains provider time',async()=>{
			const now=new Date('2026-12-01T12:00:00.000Z');
			vi.useFakeTimers();
			vi.setSystemTime(now);
			const timestamp=Math.floor((now.getTime()-10_000)*1e6);
			const fetcher=vi.fn().mockResolvedValue(jsonResponse({
				results:{p:99.75,P:100.25,t:timestamp},
			}));
			vi.stubGlobal('fetch',fetcher);

			await expect(getFreeMarketTopOfBook(
				{id:'AAPL',ticker:'AAPL',type:'STOCK'},
				{massiveApiKey:'massive-test-key'},
			)).resolves.toMatchObject({
				bid:99.75,ask:100.25,source:'Massive',timestampKind:'PROVIDER',isStale:false,
				updatedAt:'2026-12-01T11:59:50.000Z',
			});
			expect(String(fetcher.mock.calls[0][0])).toBe('https://api.massive.com/v2/last/nbbo/AAPL?apiKey=massive-test-key');
		});
	});

	it('uses the Binance close timestamp for quote freshness',async()=>{
		const now=new Date('2026-12-01T12:00:00.000Z');
		vi.useFakeTimers();
		vi.setSystemTime(now);
		const fetcher=vi.fn().mockImplementation(()=>jsonResponse({
			lastPrice:'100',
			prevClosePrice:'98',
			priceChange:'2',
			priceChangePercent:'2.04',
			closeTime:now.getTime()-60_000,
		}));
		vi.stubGlobal('fetch',fetcher);

		const quote=await getFreeMarketQuote('BTC');

		expect(quote).toMatchObject({
			source:'Binance',
			updatedAt:'2026-12-01T11:59:00.000Z',
			isStale:false,
		});
	});

	it('marks Binance quotes older than five minutes stale',async()=>{
		const now=new Date('2026-12-01T12:00:00.000Z');
		vi.useFakeTimers();
		vi.setSystemTime(now);
		const fetcher=vi.fn().mockImplementation(()=>jsonResponse({
			lastPrice:'100',
			closeTime:now.getTime()-6*60_000,
		}));
		vi.stubGlobal('fetch',fetcher);

		await expect(getFreeMarketQuote('BTC')).resolves.toMatchObject({
			source:'Binance',
			updatedAt:'2026-12-01T11:54:00.000Z',
			isStale:true,
		});
	});

	it('rejects missing provider timestamps instead of substituting the server clock',async()=>{
		const now=new Date('2026-12-01T12:00:00.000Z');
		vi.useFakeTimers();
		vi.setSystemTime(now);
		const fetcher=vi.fn().mockImplementation((input:URL|string)=>{
			const url=String(input);
			if(url.includes('binance.com'))return jsonResponse({lastPrice:'100'});
			if(url.includes('/search?'))return coinGeckoSearch();
			if(url.includes('coingecko.com'))return jsonResponse({bitcoin:{usd:100,usd_24h_change:1}});
			if(url.includes('yahoo.com'))return jsonResponse({chart:{result:[{meta:{regularMarketPrice:100}}]}});
			return jsonResponse({});
		});
		vi.stubGlobal('fetch',fetcher);

		await expect(getFreeMarketQuote('BTC')).resolves.toBeNull();
	});

	it('rejects provider timestamps in the future',async()=>{
		const now=new Date('2026-12-01T12:00:00.000Z');
		vi.useFakeTimers();
		vi.setSystemTime(now);
		const future=Math.floor((now.getTime()+60_000)/1_000);
		const fetcher=vi.fn().mockImplementation((input:URL|string)=>{
			const url=String(input);
			if(url.includes('binance.com'))return jsonResponse({lastPrice:'100',closeTime:now.getTime()+60_000});
			if(url.includes('/search?'))return coinGeckoSearch();
			if(url.includes('coingecko.com'))return jsonResponse({bitcoin:{usd:100,last_updated_at:future}});
			if(url.includes('yahoo.com'))return jsonResponse({chart:{result:[{meta:{regularMarketPrice:100,regularMarketTime:future}}]}});
			return jsonResponse({});
		});
		vi.stubGlobal('fetch',fetcher);

		await expect(getFreeMarketQuote('BTC')).resolves.toBeNull();
	});

	it('requests and respects CoinGecko last-updated timestamps',async()=>{
		const now=new Date('2026-12-01T12:00:00.000Z');
		vi.useFakeTimers();
		vi.setSystemTime(now);
		const fetcher=vi.fn().mockImplementation((input:URL|string)=>{
			const url=String(input);
			if(url.includes('binance.com'))return jsonResponse({});
			if(url.includes('/search?'))return coinGeckoSearch();
			return jsonResponse({bitcoin:{
				usd:100,
				usd_24h_change:1,
				last_updated_at:Math.floor((now.getTime()-10*60_000)/1_000),
			}});
		});
		vi.stubGlobal('fetch',fetcher);

		const quote=await getFreeMarketQuote('BTC');

		const priceCall=fetcher.mock.calls.find(([input])=>String(input).includes('/simple/price'));
		expect(String(priceCall?.[0])).toContain('include_last_updated_at=true');
		expect(quote).toMatchObject({
			source:'CoinGecko',
			updatedAt:'2026-12-01T11:50:00.000Z',
			isStale:true,
		});
	});

	it('sends the configured CoinGecko key only to the CoinGecko endpoint',async()=>{
		const now=new Date('2026-12-01T12:00:00.000Z');
		vi.useFakeTimers();
		vi.setSystemTime(now);
		const fetcher=vi.fn().mockImplementation((input:URL|string)=>{
			if(String(input).includes('binance.com'))return jsonResponse({});
			if(String(input).includes('/search?'))return coinGeckoSearch();
			return jsonResponse({bitcoin:{
				usd:100,usd_24h_change:1,last_updated_at:Math.floor((now.getTime()-60_000)/1_000),
			}});
		});
		vi.stubGlobal('fetch',fetcher);

		await expect(getFreeMarketQuote('BTC',{coingeckoApiKey:'coingecko-test-key'}))
			.resolves.toMatchObject({source:'CoinGecko',isStale:false});

		const binanceCall=fetcher.mock.calls.find(([input])=>String(input).includes('binance.com'));
		const coinGeckoCalls=fetcher.mock.calls.filter(([input])=>String(input).includes('coingecko.com'));
		expect(binanceCall?.[1].headers).not.toHaveProperty('x-cg-demo-api-key');
		expect(coinGeckoCalls.length).toBeGreaterThan(0);
		expect(coinGeckoCalls.every(([,options])=>options.headers['x-cg-demo-api-key']==='coingecko-test-key')).toBe(true);
	});

	it('caches successful CoinGecko requests by credential scope and endpoint',async()=>{
		const now=new Date('2026-12-01T12:00:00.000Z');
		vi.useFakeTimers();
		vi.setSystemTime(now);
		vi.stubEnv('NODE_ENV','production');
		const fetcher=vi.fn().mockImplementation((input:URL|string)=>{
			const url=String(input);
			if(url.includes('binance.com'))return jsonResponse({});
			if(url.includes('/search?'))return coinGeckoSearch();
			if(url.includes('/simple/price'))return jsonResponse({bitcoin:{
				usd:100,last_updated_at:Math.floor((now.getTime()-60_000)/1_000),
			}});
			return jsonResponse({});
		});
		vi.stubGlobal('fetch',fetcher);

		const firstQuote=getFreeMarketQuote('BTC',{coingeckoApiKey:'cache-scope-test-key'});
		await vi.advanceTimersByTimeAsync(2_500);
		await expect(firstQuote).resolves.toMatchObject({source:'CoinGecko',price:100});
		const coinGeckoRequestCount=fetcher.mock.calls.filter(([input])=>String(input).includes('coingecko.com')).length;

		await expect(getFreeMarketQuote('BTC',{coingeckoApiKey:'cache-scope-test-key'}))
			.resolves.toMatchObject({source:'CoinGecko',price:100});
		expect(fetcher.mock.calls.filter(([input])=>String(input).includes('coingecko.com'))).toHaveLength(coinGeckoRequestCount);
	});

	it('backs off after CoinGecko rate limits and resumes after Retry-After',async()=>{
		vi.stubEnv('NODE_ENV','production');
		let rateLimited=true;
		const fetcher=vi.fn().mockImplementation((input:URL|string)=>{
			const url=String(input);
			if(url.includes('binance.com'))return jsonResponse({});
			if(url.includes('/search?')){
				if(rateLimited){
					rateLimited=false;
					return new Response('',{status:429,headers:{'retry-after':'1'}});
				}
				return coinGeckoSearch();
			}
			if(url.includes('/simple/price'))return jsonResponse({bitcoin:{
				usd:100,last_updated_at:Math.floor((Date.now()-60_000)/1_000),
			}});
			return jsonResponse({});
		});
		vi.stubGlobal('fetch',fetcher);

		await expect(getFreeMarketQuote('BTC',{coingeckoApiKey:'coingecko-429-retry-key'})).resolves.toBeNull();
		const coingeckoRequestCount=fetcher.mock.calls.filter(([input])=>String(input).includes('coingecko.com')).length;
		await expect(getFreeMarketQuote('BTC',{coingeckoApiKey:'coingecko-429-retry-key'})).resolves.toBeNull();
		expect(fetcher.mock.calls.filter(([input])=>String(input).includes('coingecko.com'))).toHaveLength(coingeckoRequestCount);

		await new Promise(resolve=>setTimeout(resolve,2_600));
		await expect(getFreeMarketQuote('BTC',{coingeckoApiKey:'coingecko-429-retry-key'}))
			.resolves.toMatchObject({source:'CoinGecko',price:100});
	},10_000);

	it('uses CoinMarketCap when earlier crypto providers are unavailable',async()=>{
		const now=new Date('2026-12-01T12:00:00.000Z');
		vi.useFakeTimers();
		vi.setSystemTime(now);
		const fetcher=vi.fn().mockImplementation((input:URL|string)=>{
			const url=String(input);
			if(url.includes('coinmarketcap.com'))return jsonResponse({data:{BTC:{quote:{USD:{
				price:100,percent_change_24h:2,last_updated:new Date(now.getTime()-60_000).toISOString(),
			}}}}});
			return jsonResponse({});
		});
		vi.stubGlobal('fetch',fetcher);

		await expect(getFreeMarketQuote('BTC',{coinMarketCapApiKey:'coinmarketcap-test-key'}))
			.resolves.toMatchObject({source:'CoinMarketCap',price:100,isStale:false});

		const cmcCall=fetcher.mock.calls.find(([input])=>String(input).includes('coinmarketcap.com'));
		expect(cmcCall?.[1].headers).toMatchObject({'X-CMC_PRO_API_KEY':'coinmarketcap-test-key'});
		expect(fetcher.mock.calls.filter(([input])=>!String(input).includes('coinmarketcap.com'))
			.every(([,options])=>!JSON.stringify(options.headers).includes('coinmarketcap-test-key'))).toBe(true);
	});

	it('uses the Massive last-trade endpoint and keeps its key scoped to that request',async()=>{
		const now=new Date('2026-12-01T12:00:00.000Z');
		vi.useFakeTimers();
		vi.setSystemTime(now);
		const fetcher=vi.fn().mockImplementation((input:URL|string)=>{
			if(String(input).includes('api.massive.com'))return jsonResponse({
				results:{p:100,t:(now.getTime()-1_000)*1_000_000},
			});
			return jsonResponse({});
		});
		vi.stubGlobal('fetch',fetcher);

		await expect(getFreeMarketQuote('BTC',{massiveApiKey:'massive-test-key'}))
			.resolves.toMatchObject({source:'Massive',price:100,isStale:false});

		const massiveCall=fetcher.mock.calls.find(([input])=>String(input).includes('api.massive.com'));
		expect(String(massiveCall?.[0])).toContain('apiKey=massive-test-key');
		expect(fetcher.mock.calls.filter(([input])=>!String(input).includes('api.massive.com'))
			.every(([input])=>!String(input).includes('massive-test-key'))).toBe(true);
	});

	it('uses a configured Frankfurter v2 endpoint for date-stamped FX rates',async()=>{
		const now=new Date('2026-12-01T12:00:00.000Z');
		vi.useFakeTimers();
		vi.setSystemTime(now);
		const fetcher=vi.fn().mockResolvedValue(jsonResponse([{date:'2026-12-01',base:'EUR',quote:'USD',rate:1.1}]));
		vi.stubGlobal('fetch',fetcher);

		await expect(getFreeMarketQuote('EURUSD',{frankfurterApiUrl:'https://api.frankfurter.dev/v2'}))
			.resolves.toMatchObject({source:'Frankfurter',price:1.1,isStale:true});

		expect(String(fetcher.mock.calls[0][0])).toBe('https://api.frankfurter.dev/v2/rates?base=EUR&quotes=USD');
	});

	it('keeps date-only FX quotes explicitly stale',async()=>{
		const now=new Date('2026-12-01T12:00:00.000Z');
		vi.useFakeTimers();
		vi.setSystemTime(now);
		const fetcher=vi.fn().mockResolvedValue(jsonResponse({date:'2026-12-01',rates:{USD:1.1}}));
		vi.stubGlobal('fetch',fetcher);

		await expect(getFreeMarketQuote('EURUSD')).resolves.toMatchObject({
			source:'Frankfurter',
			updatedAt:'2026-12-01T00:00:00.000Z',
			isStale:true,
		});
	});
});
