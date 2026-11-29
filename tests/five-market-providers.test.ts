import {describe,expect,it,vi} from 'vitest';
import {CoinGeckoMarketProvider,CoinMarketCapMarketProvider,MassiveMarketProvider} from '../lib/providers/fallback-market-data';

const btc={id:'BTC',ticker:'BTC-USD',name:'Bitcoin',type:'CRYPTO' as const,currency:'USD'};
const aapl={id:'AAPL',ticker:'AAPL',name:'Apple Inc.',type:'STOCK' as const,currency:'USD'};

describe('additional market-data provider adapters',()=>{
	it('parses CoinMarketCap quote responses without fabricating prices',async()=>{
		const fetcher=vi.fn().mockResolvedValue(new Response(JSON.stringify({
			data:{BTC:{quote:{USD:{price:65000,percent_change_24h:2,volume_24h:1000000000,last_updated:'2026-11-29T12:00:00.000Z'}}}},
		}),{status:200,headers:{'content-type':'application/json'}}));
		const quote=await new CoinMarketCapMarketProvider({apiKey:'test-cmc-key',fetcher}).getQuote(btc);
		expect(quote).toMatchObject({source:'CoinMarketCap',price:65000,changePercent:2,isStale:false});
		expect(String(fetcher.mock.calls[0][0])).toContain('pro-api.coinmarketcap.com');
		expect((fetcher.mock.calls[0][1] as RequestInit).headers).toMatchObject({'X-CMC_PRO_API_KEY':'test-cmc-key'});
	});

	it('parses CoinGecko demo simple-price responses',async()=>{
		const fetcher=vi.fn()
			.mockResolvedValueOnce(new Response(JSON.stringify({coins:[{id:'bitcoin',symbol:'btc',name:'Bitcoin'}]}),{status:200,headers:{'content-type':'application/json'}}))
			.mockResolvedValueOnce(new Response(JSON.stringify({bitcoin:{usd:65000,usd_24h_change:2}}),{status:200,headers:{'content-type':'application/json'}}));
		const quote=await new CoinGeckoMarketProvider({apiKey:'test-cg-key',fetcher}).getQuote(btc);
		expect(quote).toMatchObject({source:'CoinGecko',price:65000,changePercent:2,isStale:false});
		expect(String(fetcher.mock.calls[1][0])).toContain('api.coingecko.com/api/v3/simple/price');
		expect((fetcher.mock.calls[1][1] as RequestInit).headers).toMatchObject({'x-cg-demo-api-key':'test-cg-key'});
	});

	it('parses Massive US stock aggregate bars and derives a timestamped quote',async()=>{
		const timestamp=Date.UTC(2026,10,28);
		const fetcher=vi.fn().mockResolvedValue(new Response(JSON.stringify({status:'OK',results:[
			{o:220,h:225,l:218,c:224,v:1000,t:timestamp-86_400_000},
			{o:224,h:230,l:223,c:228,v:1200,t:timestamp},
		]}),{status:200,headers:{'content-type':'application/json'}}));
		const quote=await new MassiveMarketProvider({apiKey:'test-massive-key',fetcher}).getQuote(aapl);
		expect(quote).toMatchObject({source:'Massive',price:228,previousClose:224,isStale:false});
		expect(String(fetcher.mock.calls[0][0])).toContain('api.massive.com/v2/aggs/ticker/AAPL/range');
		expect(String(fetcher.mock.calls[0][0])).toContain('test-massive-key');
	});
});
