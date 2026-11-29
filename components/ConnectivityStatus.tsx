'use client';

import {useEffect,useState} from 'react';
import {RefreshCw,Wifi,WifiOff} from 'lucide-react';

export default function ConnectivityStatus(){
	const [online,setOnline]=useState<boolean|null>(null);
	const [reconnected,setReconnected]=useState(false);

	useEffect(()=>{
		setOnline(navigator.onLine);
		let timer:number|null=null;
		const handleOnline=()=>{
			setOnline(true);
			setReconnected(true);
			if(timer!==null)window.clearTimeout(timer);
			timer=window.setTimeout(()=>setReconnected(false),4000);
		};
		const handleOffline=()=>{
			if(timer!==null)window.clearTimeout(timer);
			setReconnected(false);
			setOnline(false);
		};
		window.addEventListener('online',handleOnline);
		window.addEventListener('offline',handleOffline);
		return()=>{
			if(timer!==null)window.clearTimeout(timer);
			window.removeEventListener('online',handleOnline);
			window.removeEventListener('offline',handleOffline);
		};
	},[]);

	if(online!==false&&!reconnected)return null;

	return <aside className={`pwa-connectivity-status ${online?'is-online':'is-offline'}`} role="status" aria-live="polite">
		<span>{online?<Wifi size={16} aria-hidden="true"/>:<WifiOff size={16} aria-hidden="true"/>}</span>
		<p>{online?'Connection restored. Refresh to load current information.':'You are offline. Live prices and account actions are unavailable.'}</p>
		{online?<button type="button" onClick={()=>setReconnected(false)} aria-label="Dismiss connection restored notice">Dismiss</button>:<button type="button" onClick={()=>window.location.reload()}><RefreshCw size={13}/> Retry</button>}
	</aside>;
}
