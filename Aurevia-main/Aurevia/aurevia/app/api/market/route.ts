import {NextResponse} from 'next/server';
import {getMarket} from '@/lib/market';
import {getMarketAssetForTradingSymbol} from '@/lib/live-market';
import {getInternalMarketQuote} from '@/lib/internal-market-data';
import {jsonSafe} from '@/lib/serializers';

export const dynamic='force-dynamic';

export async function GET(){
	try{
		const instruments=await getMarket();
		const market=await Promise.all(instruments.map(async instrument=>{
			const asset=getMarketAssetForTradingSymbol(instrument.symbol);
			if(!asset)return instrument;
			const quote=await getInternalMarketQuote(asset);
			return {
				...instrument,
				price:quote.price,
				change:quote.previousClose?quote.change/quote.previousClose:0,
				changePercent:quote.changePercent,
				source:quote.source,
				dataMode:'SIMULATED' as const,
				marketStatus:'SIMULATED',
				lastUpdatedAt:quote.updatedAt,
				updatedAt:quote.updatedAt,
			};
		}));
		return NextResponse.json(jsonSafe(market),{headers:{'Cache-Control':'no-store'}});
	}
	catch(error){
		const code=error&&typeof error==='object'&&'code' in error&&/^[A-Z0-9_]{2,32}$/.test(String(error.code))?String(error.code):error instanceof Error?error.name:'UnknownError';
		console.error(`Market request unavailable (${code}).`);
		return NextResponse.json({error:'Market data is temporarily unavailable.'},{status:503,headers:{'Cache-Control':'no-store'}});
	}
}
