import {NextResponse} from 'next/server';
import {db} from '@/lib/db';
import {jsonSafe} from '@/lib/serializers';
import {getMarketAssetForTradingSymbol,type TimeframeId} from '@/lib/live-market';
import {getInternalMarketHistory} from '@/lib/internal-market-data';

const rangeTimeframes:Record<string,TimeframeId>={'1d':'1m','5d':'5m','1m':'15m','3m':'30m','1y':'4h','max':'1d'};

export async function GET(req:Request){
  const url=new URL(req.url); const instrumentId=url.searchParams.get('instrumentId');
  const range=url.searchParams.get('range');
  const rangeDays:Record<string,number>={'1d':1,'5d':5,'1m':30,'3m':90,'1y':365,'max':3650};
  if(range&&!Object.hasOwn(rangeDays,range))return NextResponse.json({error:'Unsupported candle range.'},{status:400});
  const limit=Math.min(Math.max(Number(url.searchParams.get('limit')||120),1),500);
  if(!instrumentId)return NextResponse.json({error:'instrumentId is required'},{status:400});
  const days=range?rangeDays[range]:null;
  const [rows,instrument]=await Promise.all([db.candle.findMany({
    where:{instrumentId,...(days?{ts:{gte:new Date(Date.now()-days*86_400_000)}}:{})},
    orderBy:{ts:'desc'},
    take:limit,
  }),db.instrument.findUnique({where:{id:instrumentId},select:{symbol:true}})]);
  if(rows.length)return NextResponse.json(jsonSafe(rows.reverse()));
  const asset=instrument?getMarketAssetForTradingSymbol(instrument.symbol):undefined;
  const timeframe=range?rangeTimeframes[range]:'1d';
  if(!asset)return NextResponse.json([]);
  const history=await getInternalMarketHistory(asset,timeframe);
  const candles=history.candles.slice(-limit).map(candle=>({
    ts:new Date(candle.time*1_000).toISOString(),
    open:candle.open,high:candle.high,low:candle.low,close:candle.close,volume:candle.volume,
  }));
  return NextResponse.json(jsonSafe(candles));
}
