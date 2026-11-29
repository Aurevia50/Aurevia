import {beforeEach,describe,expect,it,vi} from 'vitest';

const mocks=vi.hoisted(()=>({
	findMany:vi.fn(),
	createPrivateSignedUrl:vi.fn(),
}));

vi.mock('@/lib/db',()=>({db:{clientStory:{findMany:mocks.findMany}}}));
vi.mock('@/lib/private-storage',()=>({createPrivateSignedUrl:mocks.createPrivateSignedUrl}));
vi.mock('@/lib/client-stories-policy',()=>({
	isVerifiedClientWithdrawal:vi.fn(()=>false),
	publicWithdrawalAmount:vi.fn(()=>null),
}));

import {getPublishedClientStories} from '@/lib/client-stories';

describe('published testimonial avatars',()=>{
	beforeEach(()=>{
		vi.clearAllMocks();
		mocks.createPrivateSignedUrl.mockResolvedValue('https://storage.example/signed-avatar');
	});

	it('uses a linked user profile avatar and does not expose private image references',async()=>{
		mocks.findMany.mockResolvedValue([{
			id:'story-1',
			displayName:'Example Client',
			country:'Nigeria',
			cityOrRegion:'Lagos',
			title:'Account experience',
			quote:'A consented example testimonial.',
			rating:5,
			imageReference:'storage://client-stories/private/key.png',
			userId:'user-1',
			user:{avatarKey:'user-1/profile.webp',name:'Example Client'},
			withdrawal:null,
			withdrawalAmount:null,
			currency:null,
			showWithdrawalAmount:false,
			displayCurrency:null,
			verifiedClient:false,
		}]);

		const stories=await getPublishedClientStories();

		expect(mocks.createPrivateSignedUrl).toHaveBeenCalledWith('avatar','user-1','user-1/profile.webp');
		expect(stories[0]).toMatchObject({
			id:'story-1',
			displayName:'Example Client',
			imageUrl:'https://storage.example/signed-avatar',
			rating:5,
		});
		expect(stories[0]).not.toHaveProperty('imageReference');
	});

	it('returns a public fallback image for an unlinked testimonial',async()=>{
		mocks.findMany.mockResolvedValue([{
			id:'story-2',
			displayName:'Published Client',
			country:null,
			cityOrRegion:null,
			title:null,
			quote:'A published story.',
			rating:null,
			imageReference:null,
			userId:null,
			user:null,
			withdrawal:null,
			withdrawalAmount:null,
			currency:null,
			showWithdrawalAmount:false,
			displayCurrency:null,
			verifiedClient:false,
		}]);

		const stories=await getPublishedClientStories();

		expect(stories[0]?.imageUrl).toBe('/client-story-avatar.svg');
		expect(stories[0]).not.toHaveProperty('imageReference');
	});
});
