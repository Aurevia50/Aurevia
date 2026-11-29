import {NextResponse} from 'next/server';
import {z,ZodError} from 'zod';
import {authFailureStatus,requireUser} from '@/lib/auth';
import {db} from '@/lib/db';
import {DISPLAY_CURRENCIES,isDisplayCurrencyMode,currencyForCountry} from '@/lib/display-currency';
import {detectRequestCountry} from '@/lib/currency-location';

const schema=z.discriminatedUnion('mode',[
	z.object({mode:z.literal('AUTO')}),
	z.object({mode:z.literal('MANUAL'),currency:z.enum(DISPLAY_CURRENCIES)}),
]).or(z.object({currency:z.enum(DISPLAY_CURRENCIES)}));
const privateHeaders={'Cache-Control':'private, no-store'};

function preferenceCookies(response:NextResponse,mode:'AUTO'|'MANUAL',currency:string){
	response.cookies.set('aurevia-display-currency-mode',mode,{path:'/',maxAge:60*60*24*365,sameSite:'lax',httpOnly:false,secure:process.env.NODE_ENV==='production'});
	response.cookies.set('aurevia-display-currency',currency,{path:'/',maxAge:60*60*24*365,sameSite:'lax',httpOnly:false,secure:process.env.NODE_ENV==='production'});
	return response;
}

export async function GET(request:Request){
	let stage='authentication';
	try{
		const user=await requireUser();
		const preferencePromise=db.user.findUniqueOrThrow({where:{id:user.id},select:{preferredDisplayCurrency:true,displayCurrencyMode:true}}).catch(error=>{
			const errorCode=typeof error==='object'&&error!==null&&'code' in error&&typeof error.code==='string'?error.code:undefined;
			console.warn('Unable to read display currency preference from storage.',{errorName:error instanceof Error?error.name:'UnknownError',errorCode});
			throw error;
		});
		stage='resolving preference';
		const [preference,country]=await Promise.all([
			preferencePromise,
			detectRequestCountry(request),
		]);
		const mode=isDisplayCurrencyMode(preference.displayCurrencyMode)?preference.displayCurrencyMode:'AUTO';
		const currency=mode==='AUTO'?currencyForCountry(country):preference.preferredDisplayCurrency;
		stage='building response';
		return preferenceCookies(NextResponse.json({currency,mode,country},{headers:{'Cache-Control':'private, no-store'}}),mode,currency);
	}catch(error){
		const authStatus=authFailureStatus(error);
		if(authStatus===401||authStatus===403)return NextResponse.json({error:authStatus===401?'Unauthorized':'Forbidden'},{status:authStatus,headers:privateHeaders});
		console.warn('Unable to load display currency preference.',{stage,errorName:error instanceof Error?error.name:'UnknownError'});
		return NextResponse.json({error:'Display currency preference is unavailable.'},{status:503});
	}
}

export async function PATCH(request:Request){
	try{
		const user=await requireUser();
		const input=schema.parse(await request.json());
		const mode='mode' in input?input.mode:'MANUAL';
		const currency=mode==='AUTO'?null:('currency' in input?input.currency:undefined);
		if(mode==='MANUAL'&&!currency)return NextResponse.json({error:'Choose a supported display currency.'},{status:400});
		const country=mode==='AUTO'?await detectRequestCountry(request):null;
		const effectiveCurrency=currency??currencyForCountry(country);
		await db.$transaction(async tx=>{
			const current=await tx.user.findUniqueOrThrow({where:{id:user.id},select:{preferredDisplayCurrency:true,displayCurrencyMode:true}});
			if(current.preferredDisplayCurrency===effectiveCurrency&&current.displayCurrencyMode===mode)return;
			await tx.user.update({where:{id:user.id},data:{preferredDisplayCurrency:effectiveCurrency,displayCurrencyMode:mode}});
			await tx.auditLog.create({data:{actorId:user.id,action:'DISPLAY_CURRENCY_CHANGED',entity:'USER',entityId:user.id,metadata:{previousCurrency:current.preferredDisplayCurrency,newCurrency:effectiveCurrency,previousMode:current.displayCurrencyMode,newMode:mode,ledgerChanged:false}}});
		});
		return preferenceCookies(NextResponse.json({currency:effectiveCurrency,mode,country},{headers:{'Cache-Control':'private, no-store'}}),mode,effectiveCurrency);
	}catch(error){
		if(error instanceof ZodError)return NextResponse.json({error:'Choose one of the supported display currencies.'},{status:400});
		const authStatus=authFailureStatus(error);
		if(authStatus===401||authStatus===403)return NextResponse.json({error:authStatus===401?'Unauthorized':'Forbidden'},{status:authStatus,headers:privateHeaders});
		console.warn('Unable to save display currency preference.',{errorName:error instanceof Error?error.name:'UnknownError'});
		return NextResponse.json({error:'Unable to save display currency preference.'},{status:503});
	}
}
