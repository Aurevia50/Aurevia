import {NextResponse} from 'next/server';
import {getFreeMarketQuote,getFreeMarketQuotes} from '@/lib/free-market-quotes';
import {getMarketAssetForTradingSymbol} from '@/lib/live-market';
import {getInternalMarketQuote} from '@/lib/internal-market-data';
import {requireUser} from '@/lib/auth';
import {getServerConfiguration} from '@/lib/config/env';

export const dynamic='force-dynamic';

async function quoteWithInternalFallback(symbol:string,providers:ReturnType<typeof getServerConfiguration>['marketData']){
	const quote=await getFreeMarketQuote(symbol,providers);
	if(quote)return quote;
	return internalQuote(symbol);
}

async function internalQuote(symbol:string){
	const asset=getMarketAssetForTradingSymbol(symbol);
	if(!asset)return null;
	const internal=await getInternalMarketQuote(asset);
	return {
		symbol,price:internal.price,previousClose:internal.previousClose,change:internal.change,
		changePercent:internal.changePercent,updatedAt:internal.updatedAt,
		source:'Aurevia Internal' as const,isStale:false,sparkline:internal.sparkline,
	};
}

/** Authenticated free-quote lookup — no paid API keys required. */
export async function GET(request:Request){
	try{
		await requireUser();
		const marketData=getServerConfiguration().marketData;
		const {searchParams}=new URL(request.url);
		const symbol=searchParams.get('symbol')?.trim();
		const symbols=searchParams.get('symbols')?.split(',').map(s=>s.trim()).filter(Boolean)??[];
		if(symbols.length){
			const requested=symbols.slice(0,20);
			const map=await getFreeMarketQuotes(requested,marketData);
			const missing=requested.filter(value=>!map.has(value));
			const fallbackQuotes=await Promise.all(missing.map(async value=>[value,await internalQuote(value)] as const));
			for(const [value,quote] of fallbackQuotes)if(quote)map.set(value,quote);
			return NextResponse.json({
				quotes:Object.fromEntries([...map.entries()]),
			},{headers:{'Cache-Control':'private, max-age=30'}});
		}
		if(!symbol)return NextResponse.json({error:'Provide symbol or symbols.'},{status:400});
		const quote=await quoteWithInternalFallback(symbol,marketData);
		if(!quote)return NextResponse.json({error:'No free quote available for this symbol.'},{status:404});
		return NextResponse.json(quote,{headers:{'Cache-Control':'private, max-age=30'}});
	}catch(error){
		if(error instanceof Error&&error.message==='UNAUTHORIZED')return NextResponse.json({error:'Unauthorized'},{status:401});
		return NextResponse.json({error:'Free market quote is temporarily unavailable.'},{status:503});
	}
}
