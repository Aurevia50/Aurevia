'use client';

import {useDisplayCurrency} from '@/lib/display-currency-context';
import {DISPLAY_CURRENCIES,type DisplayCurrency} from '@/lib/display-currency';

type Props={values:Array<{label:string;amount:string|null}>};

export default function DisplayCurrencyPanel({values}:Props){
	const {currency,mode,rate,rateError,loading,formatUsd,setManualCurrency,restoreAutomaticCurrency}=useDisplayCurrency();

	return <section className="account-panel card p-4" aria-label="Display currency">
		<div className="grid gap-3 sm:grid-cols-[auto_1fr] sm:items-start">
			<div className="display-currency-control"><label>Preferred display currency<select aria-label="Preferred display currency" className="input" value={currency} disabled={loading} onChange={event=>void setManualCurrency(event.target.value as DisplayCurrency)}>{DISPLAY_CURRENCIES.map(code=><option key={code}>{code}</option>)}</select></label>{mode==='MANUAL'&&<button type="button" className="text-link mt-2" onClick={()=>void restoreAutomaticCurrency()}>Use detected currency</button>}</div>
			<div className="text-sm" aria-live="polite">
				{currency==='USD'
					?<p>USD ledger values.</p>
					:rate
						?<><p>Approximate · 1 USD = {rate.rate.toLocaleString(undefined,{maximumSignificantDigits:8})} {currency} · {rate.source} · {new Date(rate.observedAt).toLocaleString()}{rate.status==='STALE'?' · stale rate':''}</p><div className="grid gap-1 sm:grid-cols-2">{values.map(({label,amount})=><p key={label}><span className="muted">{label}: </span>{amount===null?'Unavailable':formatUsd(amount)}</p>)}</div></>
						:!rateError?<p className="text-xs text-amber-200">Loading {currency} rate…</p>:null}
				{rateError&&currency!=='USD'&&<p className="mt-1 text-xs text-loss" role="alert">{rateError}</p>}
			</div>
		</div>
	</section>;
}
