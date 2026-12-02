import {beforeEach,describe,expect,it,vi} from 'vitest';
import {Prisma} from '@prisma/client';

const mocks=vi.hoisted(()=>({
	findMany:vi.fn(),
	groupBy:vi.fn(),
}));

vi.mock('@/lib/db',()=>({db:{
	clientStory:{findMany:mocks.findMany},
	clientStoryEngagement:{groupBy:mocks.groupBy},
}}));
vi.mock('@/lib/private-storage',()=>({createPrivateSignedUrl:vi.fn()}));

import {getPublishedClientStories} from '../lib/client-stories';

describe('published client stories',()=>{
	beforeEach(()=>{
		vi.clearAllMocks();
		mocks.findMany.mockResolvedValue([{
			id:'story-1',
			displayName:'Client One',
			country:null,
			cityOrRegion:null,
			title:null,
			quote:'A published testimonial.',
			imageReference:null,
			rating:5,
			source:'admin',
			userId:null,
			verifiedClient:false,
			withdrawal:null,
			withdrawalAmount:null,
			currency:null,
			showWithdrawalAmount:false,
			displayCurrency:null,
		}]);
		mocks.groupBy.mockResolvedValue([{storyId:'story-1',_count:{_all:12}}]);
	});

	it('returns database-counted views for published testimonials',async()=>{
		const stories=await getPublishedClientStories();

		expect(stories[0].viewCount).toBe(12);
		expect(mocks.groupBy).toHaveBeenCalledWith(expect.objectContaining({
			by:['storyId'],
			where:{storyId:{in:['story-1']}},
		}));
	});

	it('returns zero views when the published story has no recorded views',async()=>{
		mocks.groupBy.mockResolvedValue([]);

		const stories=await getPublishedClientStories();

		expect(stories[0].viewCount).toBe(0);
	});

	it('still returns published testimonials and their ratings when the engagement table is missing',async()=>{
		const warning=vi.spyOn(console,'warn').mockImplementation(()=>{});
		mocks.groupBy.mockRejectedValue(new Prisma.PrismaClientKnownRequestError('Engagement table is missing.',{
			code:'P2021',
			clientVersion:'test',
		}));

		const stories=await getPublishedClientStories();

		expect(stories[0]).toMatchObject({
			quote:'A published testimonial.',
			rating:5,
			viewCount:0,
		});
		expect(warning).toHaveBeenCalledWith(
			'[client-stories] Per-story view counts are unavailable because the engagement table is missing.',
			{errorCode:'P2021'},
		);
	});

	it('does not hide other engagement query errors',async()=>{
		const error=new Error('Database connection failed.');
		mocks.groupBy.mockRejectedValue(error);

		await expect(getPublishedClientStories()).rejects.toBe(error);
	});
});
