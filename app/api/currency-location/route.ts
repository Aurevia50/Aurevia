import {NextResponse} from 'next/server';
import {currencyForCountry} from '@/lib/display-currency';
import {detectRequestCountry} from '@/lib/currency-location';

export async function GET(request:Request){
	const country=await detectRequestCountry(request);
	return NextResponse.json({country,currency:currencyForCountry(country)},{headers:{'Cache-Control':'private, no-store'}});
}
