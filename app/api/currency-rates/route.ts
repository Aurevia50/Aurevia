import {NextResponse} from 'next/server';
import {z,ZodError} from 'zod';
import {db} from '@/lib/db';
import {rateLimit} from '@/lib/rate-limit';
import {getServerConfiguration} from '@/lib/config/env';
import {getAdditionalMarketProviderKeys,getMarketQuoteWithFallback} from '@/lib/market-data-service';
import {trustedProxyClientIp} from '@/lib/request-ip';
import {DISPLAY_CURRENCIES} from '@/lib/display-currency';

const targets=DISPLAY_CURRENCIES.filter((currency):currency is Exclude<typeof currency,'USD'>=>currency!=='USD');
const schema=z.object({to:z.enum(targets)});
const freshRateAgeMs=36*60*60_000;
const freshMarketQuoteAgeMs=6*60*60_000;
const maxStaleAgeMs=7*24*60*60_000;
const privateHeaders={'Cache-Control':'private, no-store'};

type CurrencyRate={baseCurrency:'USD';quoteCurrency:string;rate:unknown;source:string;observedAt:Date;status:'CURRENT'|'STALE'};

async function fetchFrankfurterRate(to:string):Promise<{rate:number;observedAt:Date}|null>{
	const response=await fetch(`https://api.frankfurter.dev/v2/rates?base=USD&quotes=${encodeURIComponent(to)}`,{
		headers:{accept:'application/json'},
		signal:AbortSignal.timeout(2500),
		next:{revalidate:900},
	});
	if(!response.ok)throw new Error(`Frankfurter returned ${response.status}`);
	const payload:unknown=await response.json();
	if(!Array.isArray(payload))return null;
	const row=payload.find((item):item is {base:string;quote:string;rate:number;date:string}=>!!item&&typeof item==='object'&&'quote' in item&&(item as {quote?:unknown}).quote===to);
	if(!row||row.base!=='USD'||typeof row.rate!=='number'||!Number.isFinite(row.rate)||row.rate<=0)return null;
	const observedAt=new Date(`${row.date}T12:00:00.000Z`);
	if(!Number.isFinite(observedAt.getTime()))return null;
	const age=Date.now()-observedAt.getTime();
	if(age < -5_000||age>maxStaleAgeMs)return null;
	return {rate:row.rate,observedAt};
}

async function fetchSecondaryRate(to:string):Promise<{rate:number;observedAt:Date}|null>{
	const response=await fetch('https://open.er-api.com/v6/latest/USD',{
		headers:{accept:'application/json'},
		signal:AbortSignal.timeout(2500),
		next:{revalidate:900},
	});
	if(!response.ok)throw new Error(`Secondary FX provider returned ${response.status}`);
	const payload:unknown=await response.json();
	if(!payload||typeof payload!=='object'||!('result' in payload)||payload.result!=='success'||!('base_code' in payload)||payload.base_code!=='USD'||!('rates' in payload)||!payload.rates||typeof payload.rates!=='object'||!(to in payload.rates))return null;
	const rate:unknown=Reflect.get(payload.rates,to);
	if(typeof rate!=='number'||!Number.isFinite(rate)||rate<=0||!('time_last_update_unix' in payload)||typeof payload.time_last_update_unix!=='number')return null;
	const observedAt=new Date(payload.time_last_update_unix*1000);
	if(!Number.isFinite(observedAt.getTime())||observedAt.getTime()>Date.now()+5_000||Date.now()-observedAt.getTime()>maxStaleAgeMs)return null;
	return {rate,observedAt};
}

async function fetchFallbackRate(to:string){
	const configuration=getServerConfiguration();
	const asset={id:`USD${to}`,ticker:`USD/${to}`,name:`US Dollar / ${to}`,type:'FOREX' as const,currency:to};
	const quote=await getMarketQuoteWithFallback(asset,getAdditionalMarketProviderKeys(configuration.marketData));
	const observedAt=new Date(quote.updatedAt);
	if(!Number.isFinite(observedAt.getTime())||observedAt.getTime()>Date.now()+5_000||Date.now()-observedAt.getTime()>freshMarketQuoteAgeMs||!Number.isFinite(quote.price)||quote.price<=0)return null;
	return {rate:quote.price,observedAt,source:quote.source};
}

async function storeRate(to:string,rate:number,source:string,observedAt:Date){
	return db.exchangeRate.upsert({
		where:{baseCurrency_quoteCurrency:{baseCurrency:'USD',quoteCurrency:to}},
		create:{baseCurrency:'USD',quoteCurrency:to,rate,source,observedAt},
		update:{rate,source,observedAt},
		select:{rate:true,source:true,observedAt:true},
	});
}

function response(rate:CurrencyRate){
	return NextResponse.json(rate,{headers:privateHeaders});
}

function statusForObservedAt(observedAt:Date):CurrencyRate['status']{
	return Date.now()-observedAt.getTime()<=freshRateAgeMs?'CURRENT':'STALE';
}

export async function GET(request:Request){
	try{
		const {to}=schema.parse({to:new URL(request.url).searchParams.get('to')});
		const ip=trustedProxyClientIp(request);
		rateLimit(`currency-rate:${ip??'unknown'}`,30,60_000);
		const cached=await db.exchangeRate.findUnique({where:{baseCurrency_quoteCurrency:{baseCurrency:'USD',quoteCurrency:to}}});
		if(cached&&Number.isFinite(Number(cached.rate))&&Number(cached.rate)>0){
			const age=Date.now()-cached.observedAt.getTime();
			if(age>=-5_000&&age<=freshRateAgeMs)return response({baseCurrency:'USD',quoteCurrency:to,rate:cached.rate,source:cached.source,observedAt:cached.observedAt,status:'CURRENT'});
		}

		try{
			const frankfurter=await fetchFrankfurterRate(to);
			if(frankfurter){
				const stored=await storeRate(to,frankfurter.rate,'Frankfurter',frankfurter.observedAt);
				return response({baseCurrency:'USD',quoteCurrency:to,rate:stored.rate,source:stored.source,observedAt:stored.observedAt,status:statusForObservedAt(stored.observedAt)});
			}
		}catch(error){
			console.warn('Frankfurter currency rate unavailable.',{errorName:error instanceof Error?error.name:'UnknownError'});
		}

		try{
			const secondary=await fetchSecondaryRate(to);
			if(secondary){
				const stored=await storeRate(to,secondary.rate,'ExchangeRate-API',secondary.observedAt);
				return response({baseCurrency:'USD',quoteCurrency:to,rate:stored.rate,source:stored.source,observedAt:stored.observedAt,status:statusForObservedAt(stored.observedAt)});
			}
		}catch(error){
			console.warn('Secondary FX provider unavailable.',{errorName:error instanceof Error?error.name:'UnknownError'});
		}

		try{
			const fallback=await fetchFallbackRate(to);
			if(fallback){
				const stored=await storeRate(to,fallback.rate,fallback.source,fallback.observedAt);
				return response({baseCurrency:'USD',quoteCurrency:to,rate:stored.rate,source:stored.source,observedAt:stored.observedAt,status:statusForObservedAt(stored.observedAt)});
			}
		}catch(error){
			console.warn('Secondary currency-rate provider unavailable.',{errorName:error instanceof Error?error.name:'UnknownError'});
		}

		if(cached&&Number.isFinite(Number(cached.rate))&&Number(cached.rate)>0){
			const age=Date.now()-cached.observedAt.getTime();
			if(age>=-5_000&&age<=maxStaleAgeMs)return response({baseCurrency:'USD',quoteCurrency:to,rate:cached.rate,source:cached.source,observedAt:cached.observedAt,status:'STALE'});
		}
		return NextResponse.json({error:'A verified exchange rate is currently unavailable.'},{status:503,headers:privateHeaders});
	}catch(error){
		if(error instanceof ZodError)return NextResponse.json({error:'Unsupported display currency.'},{status:400,headers:privateHeaders});
		if(error instanceof Error&&error.message==='RATE_LIMITED')return NextResponse.json({error:'Currency-rate requests are temporarily limited.'},{status:429,headers:privateHeaders});
		return NextResponse.json({error:'Currency rates are temporarily unavailable.'},{status:503,headers:privateHeaders});
	}
}
