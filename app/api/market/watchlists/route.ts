import {NextResponse} from 'next/server';
import {ZodError,z} from 'zod';
import {requireUser} from '@/lib/auth';
import {db} from '@/lib/db';
import {getMarketAsset} from '@/lib/live-market';

const schema=z.object({
	watchlists:z.array(z.object({
		id:z.string().trim().min(1).max(100),
		name:z.string().trim().min(1).max(36),
		symbols:z.array(z.string().trim().min(1).max(16)).max(100),
	})).min(1).max(20),
	activeWatchlistId:z.string().trim().min(1).max(100),
	selectedSymbol:z.string().trim().min(1).max(16),
}).strict();

const writeQueues=new Map<string,Promise<unknown>>();

async function serializeUserWrite<T>(userId:string,operation:()=>Promise<T>):Promise<T>{
	const previous=writeQueues.get(userId)||Promise.resolve();
	const next=previous.catch(()=>undefined).then(operation);
	writeQueues.set(userId,next);
	try{
		return await next;
	}finally{
		if(writeQueues.get(userId)===next)writeQueues.delete(userId);
	}
}

export async function GET(){
	try{
		const user=await requireUser();
		const rows=await db.marketWatchlist.findMany({
			where:{userId:user.id},
			orderBy:[{position:'asc'},{createdAt:'asc'}],
		});
		if(!rows.length)return NextResponse.json({watchlists:[],activeWatchlistId:'',selectedSymbol:'BTC'});
		const active=rows.find(row=>row.isActive)||rows[0];
		return NextResponse.json({
			watchlists:rows.map(row=>({id:row.id,name:row.name,symbols:row.symbols.filter(symbol=>!!getMarketAsset(symbol))})),
			activeWatchlistId:active.id,
			selectedSymbol:active.selectedSymbol||rows[0].selectedSymbol||'BTC',
		},{headers:{'Cache-Control':'private, no-store'}});
	}catch(error){
		console.error('[watchlists] Read failed.',{errorName:error instanceof Error?error.name:'UnknownError',errorCode:error&&typeof error==='object'&&'code' in error?String(error.code):undefined});
		if(error instanceof Error&&error.message==='UNAUTHORIZED')return NextResponse.json({error:'Unauthorized'},{status:401});
		if(error instanceof Error&&error.message==='FORBIDDEN')return NextResponse.json({error:'Forbidden'},{status:403});
		return NextResponse.json({error:'Watchlists are unavailable.'},{status:503});
	}
}

export async function PUT(request:Request){
	try{
		const user=await requireUser();
		const input=schema.parse(await request.json());
		const watchlists=input.watchlists.map((watchlist,index)=>({
			id:watchlist.id,
			name:watchlist.name,
			symbols:[...new Set(watchlist.symbols)].filter(symbol=>!!getMarketAsset(symbol)),
			isActive:watchlist.id===input.activeWatchlistId,
			position:index,
			selectedSymbol:input.selectedSymbol,
		}));
		await serializeUserWrite(user.id,()=>db.$transaction(async tx=>{
			for(const watchlist of watchlists){
				await tx.marketWatchlist.upsert({
					where:{userId_name:{userId:user.id,name:watchlist.name}},
					create:{
						userId:user.id,
						name:watchlist.name,
						symbols:watchlist.symbols,
						isActive:watchlist.isActive,
						position:watchlist.position,
						selectedSymbol:watchlist.selectedSymbol,
					},
					update:{
						symbols:watchlist.symbols,
						isActive:watchlist.isActive,
						position:watchlist.position,
						selectedSymbol:watchlist.selectedSymbol,
					},
				});
			}
			await tx.marketWatchlist.deleteMany({
				where:{
					userId:user.id,
					name:{notIn:watchlists.map(watchlist=>watchlist.name)},
				},
			});
		}));
		return NextResponse.json({
			watchlists:watchlists.map(({id,name,symbols})=>({id,name,symbols})),
			activeWatchlistId:input.activeWatchlistId,
			selectedSymbol:input.selectedSymbol,
		},{headers:{'Cache-Control':'private, no-store'}});
	}catch(error){
		console.error('[watchlists] Save failed.',{
			errorName:error instanceof Error?error.name:'UnknownError',
			errorCode:error&&typeof error==='object'&&'code' in error?String(error.code):undefined,
			...((error&&typeof error==='object'&&'meta' in error&&error.meta&&typeof error.meta==='object')
				?{constraint:'target' in error.meta?String(error.meta.target):Object.keys(error.meta)[0]||undefined}:{}),
		});
		if(error instanceof ZodError)return NextResponse.json({error:'Invalid watchlist data.'},{status:400});
		if(error instanceof Error&&error.message==='UNAUTHORIZED')return NextResponse.json({error:'Unauthorized'},{status:401});
		if(error instanceof Error&&error.message==='FORBIDDEN')return NextResponse.json({error:'Forbidden'},{status:403});
		return NextResponse.json({error:'Unable to save watchlists.'},{status:503});
	}
}
