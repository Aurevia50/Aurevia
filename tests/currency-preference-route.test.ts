import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';

const mocks=vi.hoisted(()=>({
	requireUser:vi.fn(),
	findUniqueOrThrow:vi.fn(),
	update:vi.fn(),
	createAudit:vi.fn(),
	detectCountry:vi.fn(),
	transaction:vi.fn(),
}));

vi.mock('@/lib/auth',()=>({
	requireUser:mocks.requireUser,
	authFailureStatus:(error:unknown)=>{
		if(!(error instanceof Error))return null;
		if(error.message==='UNAUTHORIZED')return 401;
		if(error.message==='FORBIDDEN')return 403;
		if(error.message==='AUTHENTICATION_SERVICE_UNAVAILABLE')return 503;
		return null;
	},
}));
vi.mock('@/lib/currency-location',()=>({detectRequestCountry:mocks.detectCountry}));
vi.mock('@/lib/db',()=>({db:{
	user:{findUniqueOrThrow:mocks.findUniqueOrThrow,update:mocks.update},
	auditLog:{create:mocks.createAudit},
	$transaction:mocks.transaction,
}}));

import {GET,PATCH} from '@/app/api/currency-preference/route';

beforeEach(()=>{
	mocks.requireUser.mockReset().mockResolvedValue({id:'user-1'});
	mocks.findUniqueOrThrow.mockReset().mockResolvedValue({preferredDisplayCurrency:'USD',displayCurrencyMode:'AUTO'});
	mocks.update.mockReset().mockResolvedValue({});
	mocks.createAudit.mockReset().mockResolvedValue({});
	mocks.detectCountry.mockReset().mockResolvedValue('GB');
	mocks.transaction.mockReset().mockImplementation(async callback=>callback({
		user:{findUniqueOrThrow:mocks.findUniqueOrThrow,update:mocks.update},
		auditLog:{create:mocks.createAudit},
	}));
});
afterEach(()=>vi.restoreAllMocks());

describe('display currency preference endpoint',()=>{
	it('returns the authenticated user’s automatic country currency',async()=>{
		const response=await GET(new Request('https://aurevia.example/api/currency-preference'));
		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({currency:'GBP',mode:'AUTO',country:'GB'});
		expect(response.headers.get('set-cookie')).toContain('aurevia-display-currency-mode=AUTO');
	});

	it('persists a manual display preference for the authenticated user only',async()=>{
		const response=await PATCH(new Request('https://aurevia.example/api/currency-preference',{
			method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({mode:'MANUAL',currency:'CAD'}),
		}));
		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({currency:'CAD',mode:'MANUAL'});
		expect(mocks.update).toHaveBeenCalledWith({
			where:{id:'user-1'},data:{preferredDisplayCurrency:'CAD',displayCurrencyMode:'MANUAL'},
		});
		expect(mocks.createAudit).toHaveBeenCalledWith(expect.objectContaining({
			data:expect.objectContaining({actorId:'user-1',action:'DISPLAY_CURRENCY_CHANGED'}),
		}));
	});

	it('restores automatic country detection without changing ledger data',async()=>{
		mocks.findUniqueOrThrow.mockResolvedValue({preferredDisplayCurrency:'GBP',displayCurrencyMode:'MANUAL'});
		const response=await PATCH(new Request('https://aurevia.example/api/currency-preference',{
			method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({mode:'AUTO'}),
		}));
		expect(response.status).toBe(200);
		expect(await response.json()).toMatchObject({currency:'GBP',mode:'AUTO',country:'GB'});
		expect(mocks.update).toHaveBeenCalledWith({
			where:{id:'user-1'},data:{preferredDisplayCurrency:'GBP',displayCurrencyMode:'AUTO'},
		});
		expect(mocks.createAudit).toHaveBeenCalledWith(expect.objectContaining({
			data:expect.objectContaining({metadata:expect.objectContaining({ledgerChanged:false})}),
		}));
	});

	it('rejects unauthenticated preference updates',async()=>{
		mocks.requireUser.mockRejectedValueOnce(new Error('UNAUTHORIZED'));
		const response=await PATCH(new Request('https://aurevia.example/api/currency-preference',{
			method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({mode:'MANUAL',currency:'EUR'}),
		}));
		expect(response.status).toBe(401);
		expect(mocks.transaction).not.toHaveBeenCalled();
	});

	it('returns forbidden for non-user sessions without treating the request as a service failure',async()=>{
		mocks.requireUser.mockRejectedValueOnce(new Error('FORBIDDEN'));
		const getResponse=await GET(new Request('https://aurevia.example/api/currency-preference'));
		expect(getResponse.status).toBe(403);

		mocks.requireUser.mockRejectedValueOnce(new Error('FORBIDDEN'));
		const patchResponse=await PATCH(new Request('https://aurevia.example/api/currency-preference',{
			method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({mode:'MANUAL',currency:'EUR'}),
		}));
		expect(patchResponse.status).toBe(403);
		expect(mocks.transaction).not.toHaveBeenCalled();
	});
});
