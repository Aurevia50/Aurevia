import {ClientStoryStatus} from '@prisma/client';
import {db} from '@/lib/db';
import {isVerifiedClientWithdrawal,publicWithdrawalAmount} from '@/lib/client-stories-policy';
import {resolveClientStoryImage} from '@/lib/client-story-media';
import {createPrivateSignedUrl} from '@/lib/private-storage';

/** Public list for home + /client-stories — visible to users and guests. */
export async function getPublishedClientStories(){
	const stories=await db.clientStory.findMany({
		where:{publicationStatus:ClientStoryStatus.PUBLISHED,consentConfirmed:true,deletedAt:null},
		include:{
			user:{select:{avatarKey:true,name:true}},
			withdrawal:{select:{id:true,userId:true,type:true,accountMode:true,status:true,amount:true,currency:true,settlementReference:true,settledAt:true}},
		},
		orderBy:{updatedAt:'desc'},
		take:100,
	});
	return Promise.all(stories.map(async story=>{
		const withdrawal=story.withdrawal;
		const verified=Boolean(withdrawal&&isVerifiedClientWithdrawal(withdrawal,story.userId)&&story.withdrawalAmount?.equals(withdrawal.amount)&&story.currency===withdrawal.currency);
		const amount=withdrawal&&verified?publicWithdrawalAmount({show:story.showWithdrawalAmount,displayCurrency:story.displayCurrency,currency:withdrawal.currency,amount:withdrawal.amount.toString(),amountMatches:Boolean(story.withdrawalAmount?.equals(withdrawal.amount))}):null;
		let imageUrl=resolveClientStoryImage(story.imageReference)||'/client-story-avatar.svg';
		if(story.user?.avatarKey&&story.userId){
			imageUrl=await createPrivateSignedUrl('avatar',story.userId,story.user.avatarKey).catch(()=>imageUrl);
		}
		if(!story.user?.avatarKey&&story.imageReference?.startsWith('storage://client-stories/')){
			const key=story.imageReference.slice('storage://client-stories/'.length);
			imageUrl=await createPrivateSignedUrl('clientStory',story.id,key).catch(()=>'/client-story-avatar.svg');
		}
		return {
			id:story.id,
			displayName:story.displayName,
			country:story.country,
			cityOrRegion:story.cityOrRegion,
			title:story.title,
			quote:story.quote,
			imageUrl,
			rating:story.rating,
			source:story.source,
			verifiedClientStory:Boolean(story.verifiedClient&&verified) as true,
			...(amount?{withdrawalAmount:amount.amount,currency:amount.currency}:{}),
		};
	}));
}
