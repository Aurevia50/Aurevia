import {NextResponse} from 'next/server';
import {getServerSession} from 'next-auth';
import {NotificationType,Role,UserStatus} from '@prisma/client';
import {z} from 'zod';
import {authOptions} from '@/lib/auth-options';
import {assertCurrentTermsAccepted} from '@/lib/auth';
import {db} from '@/lib/db';
import {createNotification} from '@/lib/notifications';
import {fileEncryptionAlgorithm,fileEncryptionVersion} from '@/lib/file-encryption';
import {createPrivateObjectKey,createPrivateSignedUrl,deletePrivateObject,hasMatchingFileExtension,PrivateStorageError,uploadPrivateObject} from '@/lib/private-storage';

const maxBytes=2*1024*1024;
const encryptedAvatarMime='application/vnd.aurevia.encrypted-avatar';
const noStore={'Cache-Control':'private, no-store'};
const envelopeSchema=z.object({
	recipientIdentityId:z.string().min(1).max(128),
	wrappedFileKey:z.string().min(400).max(1000).regex(/^[A-Za-z0-9_-]+$/),
}).strict();
const envelopesSchema=z.array(envelopeSchema).max(100);

async function requireAvatarOwner(){
	const session=await getServerSession(authOptions);
	if(!session?.user?.id)throw new Error('UNAUTHORIZED');
	if(session.user.role!=='USER'&&session.user.role!=='ADMIN')throw new Error('FORBIDDEN');
	await assertCurrentTermsAccepted(session.user.id);
	const user=await db.user.findUnique({where:{id:session.user.id},select:{id:true,role:true,status:true}});
	if(!user||user.status!==UserStatus.ACTIVE)throw new Error('FORBIDDEN');
	return {id:user.id,role:user.role};
}

function authError(error:unknown){
	if(error instanceof Error&&error.message==='UNAUTHORIZED')return NextResponse.json({error:'Unauthorized'},{status:401,headers:noStore});
	if(error instanceof Error&&error.message==='FORBIDDEN')return NextResponse.json({error:'Forbidden'},{status:403,headers:noStore});
	return null;
}

export async function GET(request:Request){
	try{
		const user=await requireAvatarOwner();
		const params=new URL(request.url).searchParams;
		const requestedUserId=params.get('userId');
		if(requestedUserId!==null&&user.role!=='ADMIN')return NextResponse.json({error:'Forbidden'},{status:403,headers:noStore});
		if(requestedUserId!==null&&(!requestedUserId.trim()||requestedUserId.length>128))return NextResponse.json({error:'Invalid user identifier.'},{status:400,headers:noStore});
		const targetId=requestedUserId||user.id;
		const profile=requestedUserId
			?await db.$transaction(async tx=>{
				const target=await tx.user.findUnique({where:{id:targetId,status:UserStatus.ACTIVE},select:{avatarKey:true,avatarEncryptionVersion:true}});
				if(!target)return null;
				await tx.auditLog.create({data:{actorId:user.id,action:'ADMIN_USER_AVATAR_VIEWED',entity:'USER_AVATAR',entityId:targetId,metadata:{hasAvatar:!!target.avatarKey,encryptionVersion:target.avatarEncryptionVersion}}});
				return target;
			})
			:await db.user.findUnique({where:{id:targetId,status:UserStatus.ACTIVE},select:{avatarKey:true,avatarEncryptionVersion:true}});
		if(requestedUserId&&!profile)return NextResponse.json({error:'User account not found.'},{status:404,headers:noStore});
		if(!profile?.avatarKey)return NextResponse.json({url:null},{headers:noStore});
		if(profile.avatarEncryptionVersion===null||profile.avatarEncryptionVersion===undefined){
			return NextResponse.json({url:await createPrivateSignedUrl('avatar',targetId,profile.avatarKey)},{headers:noStore});
		}
		if(profile.avatarEncryptionVersion!==fileEncryptionVersion){
			return NextResponse.json({error:'This encrypted profile photo version is not supported.'},{status:503,headers:noStore});
		}
		const recipientIdentity=await db.userEncryptionIdentity.findFirst({
			where:{userId:user.id,revokedAt:null,version:fileEncryptionVersion,algorithm:fileEncryptionAlgorithm},
			select:{id:true,version:true},
		});
		if(!recipientIdentity)return NextResponse.json({error:'Set up or recover file encryption on this device to view encrypted profile photos.'},{status:403,headers:noStore});
		const envelope=await db.privateFileKeyEnvelope.findFirst({
			where:{
				ownerId:targetId,area:'avatar',storageKey:profile.avatarKey,
				recipientIdentityId:recipientIdentity.id,revokedAt:null,
				recipientIdentity:{is:{userId:user.id,revokedAt:null}},
			},
			select:{wrappedFileKey:true},
		});
		if(!envelope)return NextResponse.json({error:'This account is not an authorized recipient for the encrypted photo.'},{status:403,headers:noStore});
		const signedUrl=await createPrivateSignedUrl('avatar',targetId,profile.avatarKey);
		const storageResponse=await fetch(signedUrl,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(8_000)});
		if(!storageResponse.ok)throw new PrivateStorageError('Encrypted profile photo is temporarily unavailable.',503);
		const ciphertext=await storageResponse.arrayBuffer();
		if(ciphertext.byteLength<28||ciphertext.byteLength>maxBytes+16)throw new PrivateStorageError('Encrypted profile photo data is invalid.',503);
		return new Response(ciphertext,{status:200,headers:{
			...noStore,
			'Content-Type':encryptedAvatarMime,
			'Content-Length':String(ciphertext.byteLength),
			'X-Aurevia-Avatar-Version':String(recipientIdentity.version),
			'X-Aurevia-Avatar-Key':envelope.wrappedFileKey,
			'X-Content-Type-Options':'nosniff',
		}});
	}catch(error){
		const auth=authError(error);
		if(auth)return auth;
		if(error instanceof PrivateStorageError)return NextResponse.json({error:error.message},{status:error.status,headers:noStore});
		console.error('[profile-avatar] Photo retrieval failed.',{errorName:error instanceof Error?error.name:'UnknownError'});
		return NextResponse.json({error:'Profile photo is temporarily unavailable.'},{status:503,headers:noStore});
	}
}

export async function POST(request:Request){
	let newKey:string|undefined;
	let ownerId:string|undefined;
	let committed=false;
	try{
		const user=await requireAvatarOwner();
		ownerId=user.id;
		const contentLength=Number(request.headers.get('content-length')||0);
		if(contentLength>maxBytes+64*1024)return NextResponse.json({error:'Profile photo must be 2 MB or smaller.'},{status:413,headers:noStore});
		const form=await request.formData();
		const file=form.get('file');
		if(form.get('encryptionVersion')!==String(fileEncryptionVersion)){
			return NextResponse.json({error:'Profile photos must be encrypted in your browser before upload.'},{status:415,headers:noStore});
		}
		if(!(file instanceof File)||file.size<28||file.size>maxBytes+16){
			return NextResponse.json({error:'Choose a profile photo no larger than 2 MB.'},{status:400,headers:noStore});
		}
		if(file.type!=='image/webp'||!hasMatchingFileExtension(file.name,'image/webp')){
			return NextResponse.json({error:'Encrypted profile photo payload must use the WebP transport type.'},{status:415,headers:noStore});
		}
		const ownerEnvelopeParsed=envelopeSchema.safeParse({
			recipientIdentityId:form.get('ownerIdentityId'),
			wrappedFileKey:form.get('ownerEnvelope'),
		});
		if(!ownerEnvelopeParsed.success)return NextResponse.json({error:'Owner encryption envelope is invalid.'},{status:400,headers:noStore});
		let adminEnvelopesInput:unknown;
		try{adminEnvelopesInput=JSON.parse(String(form.get('adminEnvelopes')||''))}
		catch{return NextResponse.json({error:'Administrator encryption envelopes are invalid.'},{status:400,headers:noStore})}
		const adminEnvelopesParsed=envelopesSchema.safeParse(adminEnvelopesInput);
		if(!adminEnvelopesParsed.success)return NextResponse.json({error:'Administrator encryption envelopes are invalid.'},{status:400,headers:noStore});
		const ownerIdentity=await db.userEncryptionIdentity.findFirst({
			where:{
				id:ownerEnvelopeParsed.data.recipientIdentityId,userId:user.id,revokedAt:null,
				version:fileEncryptionVersion,algorithm:fileEncryptionAlgorithm,
			},
			select:{id:true},
		});
		if(!ownerIdentity)return NextResponse.json({error:'Set up or recover file encryption before uploading a photo.'},{status:409,headers:noStore});
		const [activeAdminIdentities,activeAdminCount]=await Promise.all([
			db.userEncryptionIdentity.findMany({
				where:{
					revokedAt:null,version:fileEncryptionVersion,algorithm:fileEncryptionAlgorithm,
					user:{role:Role.ADMIN,status:UserStatus.ACTIVE},userId:{not:user.id},
				},
				select:{id:true},
			}),
			db.user.count({where:{role:Role.ADMIN,status:UserStatus.ACTIVE,id:{not:user.id}}}),
		]);
		if(activeAdminIdentities.length!==activeAdminCount){
			return NextResponse.json({error:'All active administrators must enroll in file encryption before encrypted profile photos can be uploaded.'},{status:409,headers:noStore});
		}
		const submittedAdminIds=adminEnvelopesParsed.data.map(envelope=>envelope.recipientIdentityId);
		const currentAdminIds=activeAdminIdentities.map(identity=>identity.id);
		if(new Set(submittedAdminIds).size!==submittedAdminIds.length
			||submittedAdminIds.length!==currentAdminIds.length
			||currentAdminIds.some(id=>!submittedAdminIds.includes(id))){
			return NextResponse.json({error:'Administrator encryption recipients changed. Refresh and retry the upload.'},{status:409,headers:noStore});
		}
		const bytes=Buffer.from(await file.arrayBuffer());
		const avatarKey=createPrivateObjectKey('avatar',user.id,'image/webp');
		newKey=avatarKey;
		const previous=await db.user.findUnique({
			where:{id:user.id},
			select:{avatarKey:true,avatarEncryptionVersion:true},
		});
		await uploadPrivateObject('avatar',user.id,avatarKey,bytes,'image/webp');
		const envelopes=[
			{ownerId:user.id,area:'avatar',storageKey:avatarKey,recipientIdentityId:ownerIdentity.id,wrappedFileKey:ownerEnvelopeParsed.data.wrappedFileKey},
			...adminEnvelopesParsed.data.map(envelope=>({
				ownerId:user.id,area:'avatar',storageKey:avatarKey,
				recipientIdentityId:envelope.recipientIdentityId,wrappedFileKey:envelope.wrappedFileKey,
			})),
		];
		await db.$transaction(async tx=>{
			await tx.user.findUniqueOrThrow({where:{id:user.id},select:{id:true}});
			const saved=await tx.user.updateMany({
				where:{
					id:user.id,
					avatarKey:previous?.avatarKey??null,
					avatarEncryptionVersion:previous?.avatarEncryptionVersion??null,
				},
				data:{avatarKey,avatarEncryptionVersion:fileEncryptionVersion},
			});
			if(saved.count!==1)throw new Error('AVATAR_CHANGED');
			await tx.privateFileKeyEnvelope.createMany({data:envelopes});
			await tx.auditLog.create({
				data:{
					actorId:user.id,action:'PROFILE_AVATAR_UPDATED',entity:'USER',entityId:user.id,
					metadata:{contentType:'image/webp',size:bytes.length,encryptionVersion:fileEncryptionVersion,recipientCount:envelopes.length},
				},
			});
			if(user.role==='USER')await createNotification(tx,{
				userId:user.id,type:NotificationType.SECURITY,title:'Profile photo updated',
				message:'Your profile photo was updated.',dedupeKey:`security:${user.id}:avatar:${avatarKey.split('/').at(-1)}`,actionUrl:'/settings',
			});
		});
		committed=true;
		if(previous?.avatarKey){
			try{
				await db.privateFileKeyEnvelope.deleteMany({where:{area:'avatar',storageKey:previous.avatarKey}});
				await deletePrivateObject('avatar',user.id,previous.avatarKey);
			}catch(error){
				console.error('[profile-avatar] Previous photo cleanup failed.',{errorName:error instanceof Error?error.name:'UnknownError'});
			}
		}
		return NextResponse.json({ok:true,encryptionVersion:fileEncryptionVersion},{status:201,headers:noStore});
	}catch(error){
		if(!committed&&newKey&&ownerId){
			try{await deletePrivateObject('avatar',ownerId,newKey)}
			catch(cleanupError){
				console.error('[profile-avatar] Failed upload cleanup failed.',{errorName:cleanupError instanceof Error?cleanupError.name:'UnknownError'});
			}
		}
		const auth=authError(error);
		if(auth)return auth;
		if(error instanceof Error&&error.message==='AVATAR_CHANGED'){
			return NextResponse.json({error:'The profile photo changed. Please retry.'},{status:409,headers:noStore});
		}
		if(error instanceof PrivateStorageError)return NextResponse.json({error:error.message},{status:error.status,headers:noStore});
		console.error('[profile-avatar] Encrypted upload failed.',{errorName:error instanceof Error?error.name:'UnknownError'});
		return NextResponse.json({error:'Profile photo upload is temporarily unavailable.'},{status:503,headers:noStore});
	}
}
