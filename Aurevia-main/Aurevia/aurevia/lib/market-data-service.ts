import {MARKET_ASSETS,MarketDataError,TIMEFRAMES,getMarketAssetForTradingSymbol,type LiveMarketAsset,type MarketQuote,type TimeframeId} from '@/lib/live-market';
import type {ServerConfiguration} from '@/lib/config/env';
import {getConfiguredMarketHistory,getConfiguredMarketIndicator,getConfiguredMarketQuote,getConfiguredMarketSearch,type MarketProviderKeys} from '@/lib/market-data/provider-manager';
import type {TwelveDataIndicator} from '@/lib/providers/twelve-data-market-data';
import {getFreeMarketCryptoHistory,getFreeMarketHistory,getFreeMarketQuote} from '@/lib/free-market-quotes';
import {aggregateChartCandles,normalizeChartCandles} from '@/lib/chart-candles';
import {getInternalMarketHistory,getInternalMarketQuote,getReferenceMarketHistory} from '@/lib/internal-market-data';

const maximumFreshQuoteAgeMs=5*60_000;
const configuredQuoteBudgetMs=1_500;
const configuredUtilityBudgetMs=1_500;
const freeDataBudgetMs=5_000;
const internalHistoryBudgetMs=1_000;

async function withinBudget<T>(operation:Promise<T>,budgetMs:number){
	let timer:ReturnType<typeof setTimeout>|undefined;
	const outcome=await Promise.race([
		operation.then(value=>({completed:true as const,value}),error=>({completed:true as const,error})),
		new Promise<{completed:false}>(resolve=>{
			timer=setTimeout(()=>resolve({completed:false}),budgetMs);
		}),
	]);
	if(timer)clearTimeout(timer);
	if(!outcome.completed)return outcome;
	if('error'in outcome)throw outcome.error;
	return outcome;
}

export function getAdditionalMarketProviderKeys(marketData:ServerConfiguration['marketData']):MarketProviderKeys{
	return {
		binanceApiKey:marketData.binanceApiKey,
		coingeckoApiKey:marketData.coingeckoApiKey,
		coinMarketCapApiKey:marketData.coinMarketCapApiKey,
		massiveApiKey:marketData.massiveApiKey,
		massiveApiBaseUrl:marketData.massiveApiBaseUrl,
		frankfurterApiUrl:marketData.frankfurterApiUrl,
		twelveDataApiKey:marketData.twelveDataApiKey,
		twelveDataBaseUrl:marketData.twelveDataBaseUrl,
		twelveDataWebSocketUrl:marketData.twelveDataWebSocketUrl,
		productionLicenseConfirmed:marketData.productionLicenseConfirmed,
		finnhubApiKey:marketData.finnhubApiKey,
		alphaVantageApiKey:marketData.alphaVantageApiKey,
		fmpApiKey:marketData.fmpApiKey,
	};
}

function freeSymbolCandidates(asset:LiveMarketAsset){
	return [...new Set([asset.id,asset.ticker].filter(Boolean))];
}

async function quoteFromFreeProviders(asset:LiveMarketAsset,providers:MarketProviderKeys):Promise<MarketQuote|null>{
	for(const symbol of freeSymbolCandidates(asset)){
		const free=await getFreeMarketQuote(symbol,{
			binanceApiKey:providers.binanceApiKey,
			coingeckoApiKey:providers.coingeckoApiKey,
			coinMarketCapApiKey:providers.coinMarketCapApiKey,
			massiveApiKey:providers.massiveApiKey,
			frankfurterApiUrl:providers.frankfurterApiUrl,
		});
		if(!free)continue;
		const previousClose=free.previousClose??null;
		const change=free.change??(previousClose!=null?free.price-previousClose:0);
		const changePercent=free.changePercent??(previousClose?((free.price-previousClose)/previousClose)*100:0);
		return {
			asset,
			price:free.price,
			bid:null,
			ask:null,
			change,
			changePercent,
			marketStatus:'UNKNOWN',
			previousClose,
			open:null,
			volume:null,
			dayLow:null,
			dayHigh:null,
			fiftyTwoWeekLow:null,
			fiftyTwoWeekHigh:null,
			updatedAt:free.updatedAt,
			isStale:free.isStale,
			...(free.isStale?{staleReason:'Free provider mark may be delayed.'}:{}),
			sparkline:free.sparkline||[],
			source:free.source,
		};
	}
	return null;
}

export async function getMarketQuoteWithFallback(asset:LiveMarketAsset,providers:MarketProviderKeys){
	const externalMarketDataDisabled=process.env.AUREVIA_E2E_DISABLE_EXTERNAL_MARKET_DATA==='1';
	const hasConfiguredProvider=Boolean(
		providers.twelveDataApiKey||providers.finnhubApiKey||providers.alphaVantageApiKey||providers.fmpApiKey,
	);
	if(externalMarketDataDisabled){
		return getInternalMarketQuote(asset);
	}

	// 1) Configured paid/env providers
	let staleQuote:MarketQuote|null=null;
	if(hasConfiguredProvider){
		try{
			const outcome=await withinBudget(getConfiguredMarketQuote(asset,providers),configuredQuoteBudgetMs);
			if(outcome.completed){
				const quote=outcome.value;
				if(quote){
					const timestamp=Date.parse(quote.updatedAt);
					if(Number.isFinite(timestamp)){
						const age=Date.now()-timestamp;
						if(age>=-5_000){
							const normalized={
								...quote,
								isStale:age>maximumFreshQuoteAgeMs,
								...(age>maximumFreshQuoteAgeMs?{staleReason:'Provider quote timestamp is older than five minutes.'}:{}),
							};
							if(!normalized.isStale)return normalized;
							staleQuote=normalized;
						}
					}
				}
			}
		}catch{/* fall through to free */ }
	}

	// 2) Free built-in providers (always on, no API keys)
	const freeOutcome=await withinBudget(quoteFromFreeProviders(asset,providers),freeDataBudgetMs);
	const free=freeOutcome.completed?freeOutcome.value:null;
	if(free){
		const timestamp=Date.parse(free.updatedAt);
		const age=Date.now()-timestamp;
		const isStale=free.isStale||!Number.isFinite(timestamp)||age < -5_000||age>maximumFreshQuoteAgeMs;
		const normalized={
			...free,
			isStale,
			...(isStale?{staleReason:free.staleReason||'Free provider quote is older than five minutes or has an invalid timestamp.'}:{}),
		};
		if(!isStale)return normalized;
		if(!staleQuote||timestamp>Date.parse(staleQuote.updatedAt))staleQuote=normalized;
	}
	try{return await getInternalMarketQuote(asset)}catch(error){
		if(staleQuote)return staleQuote;
		throw error;
	}
}

export async function getMarketHistoryWithFallback(
	asset:LiveMarketAsset,timeframe:TimeframeId,providers:MarketProviderKeys,
){
	const externalMarketDataDisabled=process.env.AUREVIA_E2E_DISABLE_EXTERNAL_MARKET_DATA==='1';
	const hasConfiguredProvider=Boolean(
		providers.twelveDataApiKey||providers.finnhubApiKey||providers.alphaVantageApiKey||providers.fmpApiKey,
	);
	const internalFallback=async()=>{
		try{
			const outcome=await withinBudget(getInternalMarketHistory(asset,timeframe),internalHistoryBudgetMs);
			if(outcome.completed&&outcome.value.candles.length)return outcome.value;
			console.warn('[market-data] Database-backed internal history unavailable; using reference candles.',{
				asset:asset.id,errorCode:outcome.completed?'EMPTY_INTERNAL_HISTORY':'INTERNAL_HISTORY_TIMEOUT',
			});
		}catch(error){
			console.warn('[market-data] Database-backed internal history failed; using reference candles.',{
				asset:asset.id,errorType:error instanceof Error?error.name:'UnknownError',
			});
		}
		return getReferenceMarketHistory(asset,timeframe);
	};
	if(externalMarketDataDisabled)return internalFallback();

	if(hasConfiguredProvider){
		try{
			const outcome=await withinBudget(getConfiguredMarketHistory(asset,timeframe,providers),configuredQuoteBudgetMs);
			if(outcome.completed){
				const history=outcome.value;
				if(history&&history.candles.length){
					const selection=TIMEFRAMES.find(item=>item.id===timeframe)??TIMEFRAMES[0];
					return {
						quote:null,
						candles:history.candles,
						timeframe,
						interval:selection.interval,
						source:history.source,
					};
				}
			}
		}catch{
			console.warn('[market-data] Configured history unavailable; trying fallback history.',{
				asset:asset.id,timeframe,errorCode:'CONFIGURED_HISTORY_UNAVAILABLE',
			});
		}
	}

	const rangeByTimeframe:Partial<Record<TimeframeId,string>>={
		'1d':'5y','1w':'5y','1mo':'5y',ytd:'ytd','1y':'1y','5y':'5y',
	};
	const range=rangeByTimeframe[timeframe];
	const freeHistory=async()=>{
		if(!range)return null;
		if(asset.type==='CRYPTO'){
			const candles=await getFreeMarketCryptoHistory(asset.id,range,{
				coingeckoApiKey:providers.coingeckoApiKey,
			});
			if(candles.length)return {candles,source:'CoinGecko'};
		}
		for(const symbol of freeSymbolCandidates(asset)){
			const candles=await getFreeMarketHistory(symbol,range);
			if(candles.length)return {candles,source:'Yahoo Finance'};
		}
		return null;
	};
	try{
		const freeOutcome=await withinBudget(freeHistory(),freeDataBudgetMs);
		if(freeOutcome.completed&&freeOutcome.value){
			const selection=TIMEFRAMES.find(item=>item.id===timeframe)??TIMEFRAMES[0];
			const normalized=normalizeChartCandles(freeOutcome.value.candles);
			const candles=timeframe==='1w'||timeframe==='5y'
				?aggregateChartCandles(normalized,'1wk')
				:timeframe==='1mo'?aggregateChartCandles(normalized,'1mo'):normalized;
			if(candles.length)return {
				quote:null,
				candles,
				timeframe,
				interval:selection.interval,
				source:freeOutcome.value.source,
			};
		}
	}catch(error){
		console.warn('[market-data] Free history unavailable; using internal fallback.',{
			asset:asset.id,timeframe,errorType:error instanceof Error?error.name:'UnknownError',
		});
	}
	return internalFallback();
}

export async function searchMarketSymbols(query:string,limit:number,providers:MarketProviderKeys){
	let results:unknown[]|null=null;
	try{
		const outcome=await withinBudget(getConfiguredMarketSearch(query,limit,providers),configuredUtilityBudgetMs);
		if(outcome.completed)results=outcome.value;
	}
	catch(error){
		console.warn('[market-data] Configured search unavailable; using the internal asset catalogue.',{
			errorType:error instanceof Error?error.name:'UnknownError',
		});
	}
	if(results?.length)return {results,source:'Twelve Data'};
	const normalizedQuery=query.trim().toLowerCase();
	return {
		results:MARKET_ASSETS
			.filter(asset=>`${asset.id} ${asset.ticker} ${asset.name}`.toLowerCase().includes(normalizedQuery))
			.slice(0,limit)
			.map(asset=>({symbol:asset.ticker,name:asset.name,type:asset.type,currency:asset.currency})),
		source:'Aurevia Internal',
	};
}

export async function getMarketIndicator(
	symbol:string,indicator:TwelveDataIndicator,timeframe:TimeframeId,outputsize:number,providers:MarketProviderKeys,
){
	const selection=TIMEFRAMES.find(item=>item.id===timeframe);
	if(!selection)throw new MarketDataError('Unsupported indicator timeframe.',400);
	try{
		const outcome=await withinBudget(getConfiguredMarketIndicator(symbol,indicator,selection.interval,outputsize,providers),configuredUtilityBudgetMs);
		if(outcome.completed&&outcome.value)return outcome.value;
	}catch(error){
		console.warn('[market-data] Configured indicator unavailable; using simulated internal history.',{
			symbol,indicator,errorType:error instanceof Error?error.name:'UnknownError',
		});
	}
	const asset=getMarketAssetForTradingSymbol(symbol);
	if(!asset)throw new MarketDataError('Internal indicators are unavailable for this symbol.',404);
	const history=await getInternalMarketHistory(asset,timeframe);
	const closes=history.candles.map(candle=>candle.close);
	const values=calculateInternalIndicatorValues(closes,history.candles,indicator).slice(-outputsize);
	return {values,source:'Aurevia Internal'};
}

function calculateInternalIndicatorValues(
	closes:number[],candles:Awaited<ReturnType<typeof getInternalMarketHistory>>['candles'],indicator:TwelveDataIndicator,
){
	const datetime=(index:number)=>new Date(candles[index].time*1000).toISOString();
	const asRecord=(index:number,fields:Record<string,number>)=>({
		datetime:datetime(index),
		...Object.fromEntries(Object.entries(fields).map(([key,value])=>[key,value.toFixed(6)])),
	});
	if(indicator==='rsi'){
		const values=[];
		const period=14;
		for(let index=period;index<closes.length;index++){
			let gains=0,losses=0;
			for(let cursor=index-period+1;cursor<=index;cursor++){
				const change=closes[cursor]-closes[cursor-1];
				if(change>0)gains+=change;
				else losses-=change;
			}
			const relativeStrength=losses===0?Infinity:gains/losses;
			const rsi=losses===0?(gains===0?50:100):100-100/(1+relativeStrength);
			values.push(asRecord(index,{rsi}));
		}
		return values;
	}
	const exponentialAverage=(period:number)=>{
		const averages:Array<number|undefined>=Array(closes.length).fill(undefined);
		if(closes.length<period)return averages;
		let average=closes.slice(0,period).reduce((sum,value)=>sum+value,0)/period;
		averages[period-1]=average;
		const multiplier=2/(period+1);
		for(let index=period;index<closes.length;index++){
			average=(closes[index]-average)*multiplier+average;
			averages[index]=average;
		}
		return averages;
	};
	if(indicator==='ema'){
		const averages=exponentialAverage(9);
		return averages.flatMap((average,index)=>average===undefined?[]:[asRecord(index,{ema:average})]);
	}
	const shortAverage=exponentialAverage(12);
	const longAverage=exponentialAverage(26);
	const macd=closes.map((_,index)=>shortAverage[index]===undefined||longAverage[index]===undefined
		?undefined:shortAverage[index]!-longAverage[index]!);
	const validMacd=macd.filter((value):value is number=>value!==undefined);
	if(validMacd.length<9)return [];
	let signal=validMacd.slice(0,9).reduce((sum,value)=>sum+value,0)/9;
	const multiplier=2/(9+1);
	let signalIndex=0;
	return macd.flatMap((value,index)=>{
		if(value===undefined)return [];
		const currentIndex=signalIndex++;
		if(currentIndex<8)return [];
		const currentSignal=signal;
		signal+=(value-signal)*multiplier;
		return [asRecord(index,{
			macd:value,macd_signal:currentSignal,macd_hist:value-currentSignal,
		})];
	});
}
