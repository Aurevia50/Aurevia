'use client';

import {useEffect,useRef} from 'react';

export type BinanceTickerUpdate={
	symbol:string;
	price:number;
	change:number;
	changePercent:number;
	updatedAt:string;
	source:'Binance';
};

const PAIRS:Record<string,string>={
	BTC:'btcusdt',ETH:'ethusdt',BNB:'bnbusdt',SOL:'solusdt',
	XRP:'xrpusdt',DOGE:'dogeusdt',ADA:'adausdt',AVAX:'avaxusdt',
	LINK:'linkusdt',LTC:'ltcusdt',DOT:'dotusdt',SHIB:'shibusdt',
};

export function useBinanceTickerStream(symbols:string[],onUpdate:(update:BinanceTickerUpdate)=>void):void{
	const callbackRef=useRef(onUpdate);
	const symbolKey=[...new Set(symbols)].filter(symbol=>PAIRS[symbol]).sort().join(',');
	useEffect(()=>{
		callbackRef.current=onUpdate;
	},[onUpdate]);
	useEffect(()=>{
		const selected=symbolKey.split(',').filter(Boolean);
		if(!selected.length)return;
		let socket:WebSocket|null=null;
		let reconnectTimer:number|null=null;
		let reconnectAttempt=0;
		let stopped=false;
		const seen=new Map<string,string>();
		const streams=selected.map(symbol=>`${PAIRS[symbol]}@ticker`).join('/');
		const connect=()=>{
			if(stopped||socket?.readyState===WebSocket.OPEN||socket?.readyState===WebSocket.CONNECTING)return;
			socket=new WebSocket(`wss://stream.binance.com:9443/stream?streams=${streams}`);
			socket.onmessage=event=>{
				try{
					const payload=JSON.parse(String(event.data)) as {data?:{s?:string;c?:string;P?:string;E?:number}};
					const ticker=payload.data;
					if(!ticker?.s||!ticker.c||!Number.isFinite(Number(ticker.c)))return;
					const price=Number(ticker.c);
					const changePercent=Number.isFinite(Number(ticker.P))?Number(ticker.P):0;
					const eventId=ticker.E?String(ticker.E):`${ticker.s}:${ticker.c}:${ticker.P}`;
					const tickerSymbol=ticker.s;
					if(seen.get(tickerSymbol)===eventId)return;
					seen.set(tickerSymbol,eventId);
					const symbol=Object.entries(PAIRS).find(([,pair])=>pair===tickerSymbol.toLowerCase())?.[0];
					if(!symbol)return;
					callbackRef.current({
						symbol,
						price,
						change:price*(changePercent/100)/(1+(changePercent/100)),
						changePercent,
						updatedAt:new Date(ticker.E||Date.now()).toISOString(),
						source:'Binance',
					});
				}catch{
					// Ignore malformed stream frames; the connection remains usable.
				}
			};
			socket.onopen=()=>{reconnectAttempt=0};
			socket.onerror=()=>{
				try{socket?.close()}catch{}
			};
			socket.onclose=()=>{
				if(stopped)return;
				const delay=Math.min(30_000,700*(2**Math.min(reconnectAttempt,6)));
				reconnectAttempt++;
				reconnectTimer=window.setTimeout(()=>{
					reconnectTimer=null;
					connect();
				},delay+Math.floor(Math.random()*300));
			};
		};
		connect();
		return()=>{
			stopped=true;
			if(reconnectTimer!==null)window.clearTimeout(reconnectTimer);
			socket?.close();
			socket=null;
		};
	},[symbolKey]);
}
