import {beforeEach,describe,expect,it,vi} from 'vitest';

const mocks=vi.hoisted(()=>({
	requireUser:vi.fn(),
	authFailureStatus:vi.fn(),
	rateLimit:vi.fn(),
	isAllowedMutationOrigin:vi.fn(),
	findUnique:vi.fn(),
	findUniqueOrThrow:vi.fn(),
	create:vi.fn(),
	updateMany:vi.fn(),
}));

vi.mock('@/lib/auth',()=>({authFailureStatus:mocks.authFailureStatus,requireUser:mocks.requireUser}));
vi.mock('@/lib/distributed-rate-limit',()=>({distributedRateLimit:mocks.rateLimit}));
vi.mock('@/lib/request-security',()=>({isAllowedMutationOrigin:mocks.isAllowedMutationOrigin}));
vi.mock('@/lib/db',()=>({db:{workspacePreferenceSnapshot:{
	findUnique:mocks.findUnique,
	findUniqueOrThrow:mocks.findUniqueOrThrow,
	create:mocks.create,
	updateMany:mocks.updateMany,
}}}));

import {GET,PUT} from '@/app/api/account/workspace-preferences/route';

describe('workspace preference snapshot route',()=>{
	beforeEach(()=>{
		vi.clearAllMocks();
		mocks.requireUser.mockResolvedValue({id:'user-1'});
		mocks.authFailureStatus.mockReturnValue(500);
		mocks.isAllowedMutationOrigin.mockReturnValue(true);
		mocks.rateLimit.mockResolvedValue(undefined);
		mocks.findUnique.mockResolvedValue(null);
		mocks.create.mockResolvedValue({state:{version:1,synced:{tradingLayout:'chart-focus'}},revision:1});
		mocks.updateMany.mockResolvedValue({count:1});
		mocks.findUniqueOrThrow.mockResolvedValue({state:{version:1,synced:{tradingLayout:'compact'}},revision:2});
	});

	it('returns private account snapshots and rejects unauthenticated users',async()=>{
		mocks.requireUser.mockRejectedValue(new Error('UNAUTHORIZED'));
		mocks.authFailureStatus.mockReturnValue(401);
		expect((await GET()).status).toBe(401);
	});

	it('creates a revisioned snapshot only through same-origin authenticated writes',async()=>{
		const response=await PUT(new Request('https://aurevia.test/api/account/workspace-preferences',{
			method:'PUT',
			headers:{'content-type':'application/json'},
			body:JSON.stringify({revision:0,synced:{tradingLayout:'chart-focus'}}),
		}));
		expect(response.status).toBe(200);
		expect(mocks.create).toHaveBeenCalledWith(expect.objectContaining({data:expect.objectContaining({userId:'user-1',revision:1})}));
	});

	it('rejects stale revisions and cross-origin writes',async()=>{
		mocks.updateMany.mockResolvedValue({count:0});
		const stale=await PUT(new Request('https://aurevia.test/api/account/workspace-preferences',{
			method:'PUT',
			headers:{'content-type':'application/json'},
			body:JSON.stringify({revision:1,synced:{tradingLayout:'compact'}}),
		}));
		expect(stale.status).toBe(409);

		mocks.isAllowedMutationOrigin.mockReturnValue(false);
		const crossOrigin=await PUT(new Request('https://aurevia.test/api/account/workspace-preferences',{
			method:'PUT',
			headers:{'content-type':'application/json'},
			body:JSON.stringify({revision:0,synced:{tradingLayout:'standard'}}),
		}));
		expect(crossOrigin.status).toBe(403);
	});
});
