import {NextResponse} from 'next/server';
import {requireUser} from '@/lib/auth';
import {db} from '@/lib/db';
import {jsonSafe} from '@/lib/serializers';
import {getServerConfiguration} from '@/lib/config/env';
import {getAdditionalMarketProviderKeys,getMarketQuoteWithFallback} from '@/lib/market-data-service';
import {getMarketAssetForTradingSymbol,isExternalMarketDataSource,isMarketExecutionQuoteSource,MarketDataError,type MarketQuote} from '@/lib/live-market';
import {getFreeMarketTopOfBook} from '@/lib/free-market-quotes';

export async function GET(req:Request){
  try{
    const user=await requireUser();
    const activeUser=await db.user.findUnique({where:{id:user.id},select:{accountMode:true,status:true}});
    if(!activeUser||activeUser.status!=='ACTIVE')return NextResponse.json({error:'This account is unavailable.'},{status:403});
    const id=new URL(req.url).searchParams.get('instrumentId');
    if(!id)return NextResponse.json({error:'instrumentId is required'},{status:400});
    const instrument=await db.instrument.findUnique({where:{id}});
    if(!instrument)return NextResponse.json({error:'Instrument not found'},{status:404});

    if(activeUser.accountMode==='REAL'){
      const asset=getMarketAssetForTradingSymbol(instrument.symbol);
      if(!asset)return NextResponse.json({error:'No provider market data is configured for this instrument.'},{status:404});
      const configuration=getServerConfiguration();
      const providers=getAdditionalMarketProviderKeys(configuration.marketData);
      const topOfBook=await getFreeMarketTopOfBook(asset,providers);
      let quote:MarketQuote|null=null;
      try{
        quote=await getMarketQuoteWithFallback(asset,providers);
      }catch(error){
        if(!topOfBook)throw error;
        console.warn('Last-trade quote unavailable; returning the validated provider top-of-book.',error instanceof Error?error.name:'UnknownError');
      }
      const age=quote?Date.now()-Date.parse(quote.updatedAt):Infinity;
      const quoteIsFresh=!!quote&&isMarketExecutionQuoteSource(quote.source)&&!quote.isStale&&age<=30_000&&age>= -5_000;
      const bookAge=topOfBook?Date.now()-Date.parse(topOfBook.updatedAt):Infinity;
      const bookIsFresh=!!topOfBook&&!topOfBook.isStale&&bookAge<=30_000&&bookAge>= -5_000;
      if(bookIsFresh&&topOfBook){
        return NextResponse.json(jsonSafe({
          kind:'TOP_OF_BOOK',symbol:instrument.symbol,last:quoteIsFresh&&quote&&isExternalMarketDataSource(quote.source)?quote.price:null,
          bid:topOfBook.bid,ask:topOfBook.ask,spread:topOfBook.ask-topOfBook.bid,source:topOfBook.source,
          quoteSource:quoteIsFresh&&quote?quote.source:null,updatedAt:topOfBook.updatedAt,timestampKind:topOfBook.timestampKind,
          change:quoteIsFresh&&quote&&isExternalMarketDataSource(quote.source)?quote.change:null,
          changePercent:quoteIsFresh&&quote&&isExternalMarketDataSource(quote.source)?quote.changePercent:null,
          marketStatus:quote?.marketStatus??(asset.type==='CRYPTO'?'OPEN':'UNKNOWN'),depthAvailable:false,
        }),{headers:{'Cache-Control':'private, no-store'}});
      }
      if(!quoteIsFresh){
        return NextResponse.json({error:'A fresh market quote is unavailable.'},{status:503,headers:{'Cache-Control':'private, no-store'}});
      }
      const rawBid=quote&&isExternalMarketDataSource(quote.source)&&typeof quote.bid==='number'&&Number.isFinite(quote.bid)&&quote.bid>0?quote.bid:null;
      const rawAsk=quote&&isExternalMarketDataSource(quote.source)&&typeof quote.ask==='number'&&Number.isFinite(quote.ask)&&quote.ask>0?quote.ask:null;
      const crossed=rawBid!==null&&rawAsk!==null&&rawBid>rawAsk;
      const bid=crossed?null:rawBid;
      const ask=crossed?null:rawAsk;
      return NextResponse.json(jsonSafe({
        kind:'TOP_OF_BOOK',symbol:instrument.symbol,last:quote&&isExternalMarketDataSource(quote.source)?quote.price:null,bid,ask,
        spread:bid!==null&&ask!==null?ask-bid:null,source:bid!==null||ask!==null?quote?.source??null:null,quoteSource:quote?.source??null,updatedAt:quote?.updatedAt,
        change:quote&&isExternalMarketDataSource(quote.source)?quote.change:null,changePercent:quote&&isExternalMarketDataSource(quote.source)?quote.changePercent:null,
        marketStatus:quote?.marketStatus??(asset.type==='CRYPTO'?'OPEN':'UNKNOWN'),
        depthAvailable:false,
        ...(!bid||!ask?{error:'Live bid and ask are unavailable from the active provider. No synthetic order-book prices are shown.'}:{}),
      }),{headers:{'Cache-Control':'private, no-store'}});
    }

    const mid=Number(instrument.price);
    const tick=Math.max(Number(instrument.tickSize),mid*0.0001);
    const bids=Array.from({length:8},(_,i)=>({price:Math.max(0.000001,mid-tick*(i+1)),quantity:Number((0.25+Math.random()*4).toFixed(4))}));
    const asks=Array.from({length:8},(_,i)=>({price:mid+tick*(i+1),quantity:Number((0.25+Math.random()*4).toFixed(4))}));
    return NextResponse.json(jsonSafe({kind:'SIMULATED_BOOK',symbol:instrument.symbol,mid,bids,asks,updatedAt:new Date()}),{headers:{'Cache-Control':'private, no-store'}});
  }catch(error){
    if(error instanceof Error&&error.message==='UNAUTHORIZED')return NextResponse.json({error:'Unauthorized'},{status:401});
    console.warn('Unable to load mode-scoped market quotes.',error instanceof Error?error.name:'UnknownError');
    const status=error instanceof MarketDataError?error.status:502;
    return NextResponse.json({error:'Market quotes are temporarily unavailable.'},{status,headers:{'Cache-Control':'private, no-store'}});
  }
}
