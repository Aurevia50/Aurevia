import {ClientStoryStatus,Prisma} from '@prisma/client';
import {db} from '@/lib/db';
import {isVerifiedClientWithdrawal,publicWithdrawalAmount} from '@/lib/client-stories-policy';
import {resolveClientStoryImage} from '@/lib/client-story-media';
import {createPrivateSignedUrl} from '@/lib/private-storage';

async function getStoryEngagements(storyIds:string[]){
	try{
		return await db.clientStoryEngagement.groupBy({
			by:['storyId'],
			where:{storyId:{in:storyIds}},
			_count:{_all:true},
		});
	}catch(error){
		if(!(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2021'))throw error;
		console.warn('[client-stories] Per-story view counts are unavailable because the engagement table is missing.',{errorCode:error.code});
		return [];
	}
}

/** Public list for home + /client-stories — visible to users and guests. */
export async function getPublishedClientStories(){
	const stories=await db.clientStory.findMany({
		where:{publicationStatus:ClientStoryStatus.PUBLISHED,consentConfirmed:true,deletedAt:null},
		include:{withdrawal:{select:{id:true,userId:true,type:true,accountMode:true,status:true,amount:true,currency:true,settlementReference:true,settledAt:true}}},
		orderBy:{updatedAt:'desc'},
		take:100,
	});
	const engagements=stories.length?await getStoryEngagements(stories.map(story=>story.id)):[];
	const viewCountByStory=new Map(engagements.map(item=>[item.storyId,item._count._all]));
	return Promise.all(stories.map(async story=>{
		const withdrawal=story.withdrawal;
		const verified=Boolean(withdrawal&&isVerifiedClientWithdrawal(withdrawal,story.userId)&&story.withdrawalAmount?.equals(withdrawal.amount)&&story.currency===withdrawal.currency);
		const amount=withdrawal&&verified?publicWithdrawalAmount({show:story.showWithdrawalAmount,displayCurrency:story.displayCurrency,currency:withdrawal.currency,amount:withdrawal.amount.toString(),amountMatches:Boolean(story.withdrawalAmount?.equals(withdrawal.amount))}):null;
		let imageUrl=resolveClientStoryImage(story.imageReference);
		if(story.imageReference?.startsWith('storage://client-stories/')){
			const key=story.imageReference.slice('storage://client-stories/'.length);
			imageUrl=await createPrivateSignedUrl('clientStory',story.id,key).catch(()=>null);
		}
		return {
			id:story.id,
			displayName:story.displayName,
			country:story.country,
			cityOrRegion:story.cityOrRegion,
			title:story.title,
			quote:story.quote,
			imageReference:story.imageReference,
			imageUrl,
			rating:story.rating,
			viewCount:viewCountByStory.get(story.id)??0,
			source:story.source,
			verifiedClientStory:Boolean(story.verifiedClient&&verified) as true,
			...(amount?{withdrawalAmount:amount.amount,currency:amount.currency}:{}),
		};
	}));
}
