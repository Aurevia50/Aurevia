import {NextResponse} from 'next/server';
import {probeFreeMarketProviders} from '@/lib/free-market-quotes';

export const dynamic='force-dynamic';

const PUBLIC_MARKET_HEALTH_TIMEOUT_MS=10_000;

/**
 * Public market free-provider health — for ops and e2e smoke tests.
 * GET /api/health/market
 */
export async function GET(){
	const started=Date.now();
	let timeout:ReturnType<typeof setTimeout>|undefined;
	const providers=await Promise.race([
		probeFreeMarketProviders(),
		new Promise<never>((_,reject)=>{
			timeout=setTimeout(()=>reject(new Error('MARKET_HEALTH_TIMEOUT')),PUBLIC_MARKET_HEALTH_TIMEOUT_MS);
		}),
	]).catch(()=>null).finally(()=>{
		if(timeout!==undefined)clearTimeout(timeout);
	});
	if(!providers){
		return NextResponse.json({
			status:'degraded',
			checkedAt:new Date().toISOString(),
			durationMs:Date.now()-started,
			providers:[],
			message:'Market provider health could not be determined',
		},{
			status:503,
			headers:{'Cache-Control':'no-store'},
		});
	}
	const okCount=providers.filter(p=>p.ok).length;
	const status=okCount>0?'ok':'degraded';
	const publicProviders=providers.map(({source,ok,sampleSymbol})=>({source,ok,sampleSymbol}));
	return NextResponse.json({
		status,
		checkedAt:new Date().toISOString(),
		durationMs:Date.now()-started,
		providers:publicProviders,
		message:okCount>0
			?`${okCount}/${providers.length} free market providers responding`
			:'All free market probes failed — check outbound network',
	},{
		status:okCount>0?200:503,
		headers:{'Cache-Control':'no-store'},
	});
}
