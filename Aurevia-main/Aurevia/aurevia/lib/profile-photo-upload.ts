'use client';

import {encryptProfilePhotoForRecipients,type EncryptionRecipient} from '@/lib/file-encryption';
import {getEncryptionPrivateKey} from '@/lib/browser-encryption-key-store';

const maximumPhotoBytes=2*1024*1024;
const maximumPixels=16_000_000;
const maximumDimension=8_000;

async function normalizeProfilePhoto(file:File){
	if(!file.size||file.size>maximumPhotoBytes)throw new Error('Choose an image no larger than 2 MB.');
	if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw new Error('Profile photos must be PNG, JPEG, or WebP images.');
	if(typeof createImageBitmap!=='function')throw new Error('This browser cannot safely prepare profile photos. Use a current browser and try again.');
	let bitmap:ImageBitmap;
	try{bitmap=await createImageBitmap(file)}
	catch{throw new Error('Profile photo is not a valid image.')}
	try{
		if(bitmap.width>maximumDimension||bitmap.height>maximumDimension||bitmap.width*bitmap.height>maximumPixels){
			throw new Error('Profile photos must be no larger than 8,000 pixels per side or 16 megapixels.');
		}
		const scale=Math.min(1,1024/Math.max(bitmap.width,bitmap.height));
		const width=Math.max(1,Math.round(bitmap.width*scale));
		const height=Math.max(1,Math.round(bitmap.height*scale));
		const canvas=document.createElement('canvas');
		canvas.width=width;canvas.height=height;
		const context=canvas.getContext('2d',{alpha:false});
		if(!context)throw new Error('This browser could not prepare the profile photo.');
		context.drawImage(bitmap,0,0,width,height);
		const output=await new Promise<Blob>((resolve,reject)=>{
			canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('This browser could not encode the profile photo.')),'image/webp',0.82);
		});
		if(output.type!=='image/webp')throw new Error('This browser does not support secure WebP profile photos.');
		if(output.size>maximumPhotoBytes)throw new Error('Processed profile photo is too large.');
		return output;
	}finally{bitmap.close()}
}

export async function uploadEncryptedProfilePhoto(file:File,userId:string){
	const identityResponse=await fetch('/api/encryption/identity',{cache:'no-store'});
	const identityResult=await identityResponse.json();
	if(!identityResponse.ok||!identityResult.identity)throw new Error(identityResult.error||'Set up file encryption before uploading a photo.');
	const identity=identityResult.identity as {id:string;version:number;algorithm:string;publicKey:string};
	if(identity.algorithm!=='RSA-OAEP-3072-SHA256'||identity.version!==1)throw new Error('Your file-encryption identity is not supported by this browser.');
	if(!await getEncryptionPrivateKey(userId,identity.version)){
		throw new Error('Recover file encryption on this device before uploading a profile photo.');
	}
	const recipientResponse=await fetch('/api/encryption/admin-recipients',{cache:'no-store'});
	const recipientResult=await recipientResponse.json();
	if(!recipientResponse.ok)throw new Error(recipientResult.error||'Unable to load authorized photo reviewers.');
	const recipients=[{
		identityId:identity.id,userId,version:identity.version,publicKey:identity.publicKey,
	},...(recipientResult.recipients as EncryptionRecipient[])];
	const normalized=await normalizeProfilePhoto(file);
	const encrypted=await encryptProfilePhotoForRecipients(new Uint8Array(await normalized.arrayBuffer()),userId,recipients);
	const ownerEnvelope=encrypted.wrappedKeys.find(envelope=>envelope.recipientIdentityId===identity.id);
	if(!ownerEnvelope)throw new Error('The owner encryption envelope could not be created.');
	const form=new FormData();
	form.set('encryptionVersion','1');
	form.set('ownerIdentityId',identity.id);
	form.set('ownerEnvelope',ownerEnvelope.wrappedFileKey);
	form.set('adminEnvelopes',JSON.stringify(encrypted.wrappedKeys.filter(envelope=>envelope.recipientIdentityId!==identity.id)));
	form.set('file',new File([encrypted.ciphertext],'avatar.webp',{type:'image/webp'}));
	const response=await fetch('/api/profile/avatar',{method:'POST',body:form});
	const result=await response.json();
	if(!response.ok)throw new Error(result.error||'Profile photo upload failed.');
	return result;
}
