'use client';

import {createContext,useCallback,useContext,useEffect,useMemo,useState,type ReactNode} from 'react';
import {useSession} from 'next-auth/react';
import {usePathname} from 'next/navigation';
import {
	DISPLAY_CURRENCIES,
	currencyForCountry,
	displayLocaleForCountry,
	formatDisplayUsd,
	isDisplayCurrency,
	isDisplayCurrencyMode,
	type DisplayCurrency,
	type DisplayCurrencyMode,
} from '@/lib/display-currency';

type Rate={rate:number;source:string;observedAt:string;status:'CURRENT'|'STALE'};
type CurrencyContextValue={
	currency:DisplayCurrency;
	mode:DisplayCurrencyMode;
	country:string|null;
	rate:Rate|null;
	rateError:string;
	loading:boolean;
	formatUsd:(value:number|string)=>string;
	setManualCurrency:(currency:DisplayCurrency)=>Promise<void>;
	restoreAutomaticCurrency:()=>Promise<void>;
};

const DisplayCurrencyContext=createContext<CurrencyContextValue|null>(null);
const maxClientRateAgeMs=7*24*60*60_000;
const freshClientRateAgeMs=36*60*60_000;

function persistBrowserPreference(mode:DisplayCurrencyMode,currency:DisplayCurrency){
	try{
		localStorage.setItem('aurevia-display-currency-mode',mode);
		localStorage.setItem('aurevia-display-currency',currency);
		document.cookie=`aurevia-display-currency-mode=${mode}; Path=/; Max-Age=31536000; SameSite=Lax`;
		document.cookie=`aurevia-display-currency=${currency}; Path=/; Max-Age=31536000; SameSite=Lax`;
	}catch(error){
		console.warn('Unable to persist display currency preference in this browser.',{
			errorName:error instanceof Error?error.name:'UnknownError',
		});
	}
}

export function DisplayCurrencyProvider({
	children,initialCurrency,initialMode,initialCountry,initialUserId,
}:{children:ReactNode;initialCurrency:DisplayCurrency;initialMode:DisplayCurrencyMode;initialCountry:string|null;initialUserId:string|null}){
	const {data:session}=useSession();
	const pathname=usePathname();
	const userId=session?.user?.id??initialUserId;
	const [currency,setCurrency]=useState(initialCurrency);
	const [mode,setMode]=useState(initialMode);
	const [country,setCountry]=useState(initialCountry);
	const [rate,setRate]=useState<Rate|null>(null);
	const [rateError,setRateError]=useState('');
	const [loading,setLoading]=useState(true);
	const [rateLoading,setRateLoading]=useState(false);

	useEffect(()=>{
		let active=true;
		if(pathname.startsWith('/admin')){
			setLoading(false);
			return()=>{active=false};
		}
		if(userId){
			void fetch('/api/currency-preference',{cache:'no-store'}).then(async response=>{
				const result=await response.json();
				if(!response.ok)throw new Error(result.error||'Unable to load currency preference.');
				if(!active)return;
				if(isDisplayCurrencyMode(result.mode))setMode(result.mode);
				if(isDisplayCurrency(result.currency))setCurrency(result.currency);
				if(typeof result.country==='string'||result.country===null)setCountry(result.country);
				if(isDisplayCurrencyMode(result.mode)&&isDisplayCurrency(result.currency))persistBrowserPreference(result.mode,result.currency);
			}).catch(error=>{if(active)console.warn('Account currency preference could not be loaded.',{errorName:error instanceof Error?error.name:'UnknownError'})}).finally(()=>{if(active)setLoading(false)});
			return()=>{active=false};
		}
		let storedMode:string|null=null;
		let storedCurrency:string|null=null;
		try{
			storedMode=localStorage.getItem('aurevia-display-currency-mode');
			storedCurrency=localStorage.getItem('aurevia-display-currency');
		}catch(error){
			console.warn('Unable to read display currency preference from this browser.',{
				errorName:error instanceof Error?error.name:'UnknownError',
			});
		}
		if(storedMode==='MANUAL'&&isDisplayCurrency(storedCurrency)){
			setMode('MANUAL');setCurrency(storedCurrency);
			setLoading(false);
			return()=>{active=false};
		}
		void fetch('/api/currency-location',{cache:'no-store'}).then(async response=>{
			if(!response.ok)throw new Error('Unable to detect visitor country.');
			const result=await response.json();
			if(!active)return;
			const detectedCountry=typeof result.country==='string'?result.country:null;
			setCountry(detectedCountry);
			if(isDisplayCurrency(result.currency))setCurrency(result.currency);
		}).catch(error=>{if(active)console.warn('Visitor country detection unavailable.',{errorName:error instanceof Error?error.name:'UnknownError'})}).finally(()=>{if(active)setLoading(false)});
		return()=>{active=false};
	},[pathname,userId]);

	useEffect(()=>{
		let active=true;
		if(currency==='USD'){setRate(null);setRateError('');setRateLoading(false);return()=>{active=false};}
		let cachedRate:Rate|null=null;
		try{
			const cached=localStorage.getItem(`aurevia-fx-${currency}`);
			if(cached){
				const parsed:unknown=JSON.parse(cached);
				if(parsed&&typeof parsed==='object'&&'rate' in parsed&&'observedAt' in parsed&&Number.isFinite(Number((parsed as {rate:unknown}).rate))&&Number((parsed as {rate:unknown}).rate)>0){
					const observedAt=String((parsed as {observedAt:unknown}).observedAt);
					const age=Date.now()-Date.parse(observedAt);
					if(Number.isFinite(age)&&age>=-5_000&&age<=maxClientRateAgeMs){
						cachedRate={rate:Number((parsed as {rate:unknown}).rate),source:String((parsed as {source?:unknown}).source||'FX provider'),observedAt,status:age<=freshClientRateAgeMs?'CURRENT':'STALE'};
					}else localStorage.removeItem(`aurevia-fx-${currency}`);
				}
			}
		}catch(error){
			console.warn('Cached display exchange rate could not be read.',{
				errorName:error instanceof Error?error.name:'UnknownError',
			});
		}
		setRate(cachedRate);setRateError('');setRateLoading(!cachedRate);
		void fetch(`/api/currency-rates?to=${encodeURIComponent(currency)}`,{cache:'no-store'}).then(async response=>{
			const result=await response.json();
			if(!response.ok)throw new Error(result.error||'Exchange rate unavailable.');
			const parsedRate=Number(result.rate);
			if(!Number.isFinite(parsedRate)||parsedRate<=0||result.baseCurrency!=='USD'||result.quoteCurrency!==currency)throw new Error('Exchange-rate response was invalid.');
			const nextRate={rate:parsedRate,source:String(result.source||'FX provider'),observedAt:String(result.observedAt),status:result.status==='STALE'?'STALE' as const:'CURRENT' as const};
			if(active){
				setRate(nextRate);
				setRateLoading(false);
				try{localStorage.setItem(`aurevia-fx-${currency}`,JSON.stringify(nextRate));}catch(error){console.warn('Unable to cache display exchange rate.',{errorName:error instanceof Error?error.name:'UnknownError'})}
			}
		}).catch(error=>{if(active){setRateError(error instanceof Error?error.message:'Exchange rate unavailable.');setRateLoading(false)}});
		return()=>{active=false};
	},[currency]);

	const savePreference=useCallback(async(nextMode:DisplayCurrencyMode,nextCurrency:DisplayCurrency)=>{
		const previous={mode,currency};
		setMode(nextMode);setCurrency(nextCurrency);persistBrowserPreference(nextMode,nextCurrency);setRateError('');
		if(!userId){
			window.dispatchEvent(new CustomEvent('aurevia:display-currency-change',{detail:{currency:nextCurrency,mode:nextMode}}));
			return;
		}
		try{
			const response=await fetch('/api/currency-preference',{
				method:'PATCH',headers:{'content-type':'application/json'},
				body:JSON.stringify(nextMode==='AUTO'?{mode:'AUTO'}:{mode:'MANUAL',currency:nextCurrency}),
			});
			const result=await response.json();
			if(!response.ok)throw new Error(result.error||'Unable to save display currency preference.');
			if(isDisplayCurrency(result.currency))setCurrency(result.currency);
			if(isDisplayCurrencyMode(result.mode))setMode(result.mode);
			window.dispatchEvent(new CustomEvent('aurevia:display-currency-change',{detail:{currency:result.currency,mode:result.mode}}));
		}catch(error){
			setMode(previous.mode);setCurrency(previous.currency);persistBrowserPreference(previous.mode,previous.currency);
			throw error;
		}
	},[currency,mode,userId]);

	const setManualCurrency=useCallback((next:DisplayCurrency)=>savePreference('MANUAL',next),[savePreference]);
	const restoreAutomaticCurrency=useCallback(()=>savePreference('AUTO',currencyForCountry(country)),[country,savePreference]);
	const formatUsd=useCallback((value:number|string)=>formatDisplayUsd(value,currency,rate?.rate??null,displayLocaleForCountry(country)),[country,currency,rate]);
	const value=useMemo<CurrencyContextValue>(()=>({currency,mode,country,rate,rateError,loading,formatUsd,setManualCurrency,restoreAutomaticCurrency}),[country,currency,formatUsd,loading,mode,rate,rateError,restoreAutomaticCurrency,setManualCurrency]);

	return <DisplayCurrencyContext.Provider value={value}>
		{loading&&<div className="account-callout px-4 py-2 text-xs" role="status">Detecting local currency; amounts remain shown in USD until a verified display rate is available.</div>}
		{currency!=='USD'&&rateLoading&&!loading&&<div className="account-callout px-4 py-2 text-xs" role="status">Loading a verified {currency} display rate; amounts remain shown in USD until it is available.</div>}
		{rate?.status==='STALE'&&<div className="account-callout px-4 py-2 text-xs" role="status">Display conversion uses a stale {rate.source} rate last observed {new Date(rate.observedAt).toLocaleString()}. Amounts remain stored in USD.</div>}
		{currency!=='USD'&&!rate&&!loading&&rateError&&<div className="account-callout px-4 py-2 text-xs" role="status">Local-currency conversion is unavailable; values are shown in USD. {rateError}</div>}
		{children}
	</DisplayCurrencyContext.Provider>;
}

export function useDisplayCurrency(){
	const context=useContext(DisplayCurrencyContext);
	if(!context)throw new Error('useDisplayCurrency must be used within DisplayCurrencyProvider.');
	return context;
}

export function getDisplayCurrencyOptions(){return DISPLAY_CURRENCIES;}
