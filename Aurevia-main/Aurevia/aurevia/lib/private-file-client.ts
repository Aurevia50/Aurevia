'use client';

import {
	decryptPrivateFile,
	encryptPrivateFileForRecipients,
	encryptedFileOverheadBytes,
	fileEncryptionAlgorithm,
	fileEncryptionVersion,
	type EncryptedPrivateFileArea,
	type EncryptionIdentityRecord,
	type EncryptionRecipient,
} from '@/lib/file-encryption';
import {getEncryptionPrivateKey} from '@/lib/browser-encryption-key-store';

export const encryptedPrivateFileMime='application/vnd.aurevia.encrypted-file';
export const maxPrivateEvidenceBytes=5*1024*1024;

type ActiveIdentity=EncryptionIdentityRecord&{id:string};
export type PrivateFileEncryptionContext={
	identity:ActiveIdentity;
	recipients:EncryptionRecipient[];
};
export type PrivateFileUploadMetadata={
	version:number;
	fileName:string;
	contentType:string;
	originalSize:number;
	ownerIdentityId:string;
	ownerEnvelope:string;
	adminEnvelopes:Array<{recipientIdentityId:string;wrappedFileKey:string}>;
	sha256?:string;
};
export type EncryptedPrivateFileUpload={
	ciphertext:Uint8Array;
	fileName:string;
	metadata:PrivateFileUploadMetadata;
};

function matchesFileSignature(bytes:Uint8Array,contentType:string){
	if(contentType==='application/pdf')return bytes.length>=5&&new TextDecoder().decode(bytes.subarray(0,5))==='%PDF-';
	if(contentType==='image/png')return bytes.length>=8&&bytes.subarray(0,8).every((byte,index)=>byte===[137,80,78,71,13,10,26,10][index]);
	if(contentType==='image/jpeg')return bytes.length>=3&&bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff;
	if(contentType==='image/webp')return bytes.length>=12&&new TextDecoder().decode(bytes.subarray(0,4))==='RIFF'&&new TextDecoder().decode(bytes.subarray(8,12))==='WEBP';
	return false;
}

async function responseJson(response:Response){
	try{return await response.json() as {error?:string;identity?:ActiveIdentity;recipients?:EncryptionRecipient[]}}
	catch{return {}}
}

export async function loadPrivateFileEncryptionContext(userId:string):Promise<PrivateFileEncryptionContext>{
	const identityResponse=await fetch('/api/encryption/identity',{cache:'no-store'});
	const identityResult=await responseJson(identityResponse);
	if(!identityResponse.ok||!identityResult.identity){
		throw new Error(identityResult.error||'Set up file encryption in Settings before uploading this file.');
	}
	const identity=identityResult.identity;
	if(identity.algorithm!==fileEncryptionAlgorithm||identity.version!==fileEncryptionVersion){
		throw new Error('Your file-encryption identity is not supported by this browser.');
	}
	if(!await getEncryptionPrivateKey(userId,identity.version)){
		throw new Error('Recover file encryption on this device before uploading private files.');
	}
	const recipientsResponse=await fetch('/api/encryption/admin-recipients',{cache:'no-store'});
	const recipientsResult=await responseJson(recipientsResponse);
	if(!recipientsResponse.ok||!recipientsResult.recipients){
		throw new Error(recipientsResult.error||'Unable to load authorized file reviewers.');
	}
	return {
		identity,
		recipients:[
			{identityId:identity.id,userId,version:identity.version,publicKey:identity.publicKey},
			...recipientsResult.recipients,
		],
	};
}

export async function encryptPrivateFileUpload(
	file:File,
	userId:string,
	area:EncryptedPrivateFileArea,
	context:PrivateFileEncryptionContext,
	options:{maxBytes:number;allowedMimeTypes:readonly string[];includeSha256?:boolean},
):Promise<EncryptedPrivateFileUpload>{
	if(!options.allowedMimeTypes.includes(file.type))throw new Error('This private file type is not supported.');
	if(!file.size||file.size>options.maxBytes)throw new Error(`Choose a file no larger than ${Math.floor(options.maxBytes/(1024*1024))} MB.`);
	const bytes=new Uint8Array(await file.arrayBuffer());
	try{
		const extension=file.name.slice(file.name.lastIndexOf('.')+1).toLowerCase();
		const matchesExtension=(file.type==='image/jpeg'&&['jpg','jpeg'].includes(extension))
			||(file.type==='image/png'&&extension==='png')
			||(file.type==='image/webp'&&extension==='webp')
			||(file.type==='application/pdf'&&extension==='pdf');
		if(!matchesExtension||!matchesFileSignature(bytes,file.type)){
			throw new Error('The file contents do not match its supported file type.');
		}
		const encrypted=await encryptPrivateFileForRecipients(bytes,userId,area,context.recipients);
		const ownerEnvelope=encrypted.wrappedKeys.find(envelope=>envelope.recipientIdentityId===context.identity.id);
		if(!ownerEnvelope)throw new Error('The owner encryption envelope could not be created.');
		let sha256:string|undefined;
		if(options.includeSha256){
			const digest=await crypto.subtle.digest('SHA-256',bytes);
			sha256=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
		}
		return {
			ciphertext:encrypted.ciphertext,
			fileName:file.name,
			metadata:{
				version:fileEncryptionVersion,
				fileName:file.name,
				contentType:file.type,
				originalSize:file.size,
				ownerIdentityId:context.identity.id,
				ownerEnvelope:ownerEnvelope.wrappedFileKey,
				adminEnvelopes:encrypted.wrappedKeys.filter(envelope=>envelope.recipientIdentityId!==context.identity.id),
				...(sha256?{sha256}:{}),
			},
		};
	}finally{bytes.fill(0)}
}

export async function validateKycImageForEncryption(file:File,side:'FRONT'|'BACK'|'SELFIE',maxBytes:number){
	if(!['image/jpeg','image/png','image/webp'].includes(file.type)||!matchesFileSignature(new Uint8Array(await file.slice(0,16).arrayBuffer()),file.type)){
		throw new Error('Choose a valid JPEG, PNG, or WebP identity image.');
	}
	if(!file.size||file.size>maxBytes)throw new Error(`Each identity image must be ${Math.floor(maxBytes/(1024*1024))} MB or smaller.`);
	let bitmap:ImageBitmap;
	try{bitmap=await createImageBitmap(file)}
	catch{throw new Error('The identity image is corrupt or cannot be decoded.')}
	try{
		const minimum=side==='SELFIE'?250:400;
		if(bitmap.width>8_000||bitmap.height>8_000||bitmap.width*bitmap.height>40_000_000){
			throw new Error('Identity image dimensions are too large.');
		}
		if(bitmap.width<minimum||bitmap.height<minimum){
			throw new Error('The image resolution is too low. Retake or upload a larger image.');
		}
	}finally{bitmap.close()}
}

export function appendEncryptedPrivateFile(
	form:FormData,
	fileField:string,
	metadataField:string,
	upload:EncryptedPrivateFileUpload,
){
	form.set(fileField,new File([upload.ciphertext],'encrypted.enc',{type:'application/octet-stream'}));
	form.set(metadataField,JSON.stringify(upload.metadata));
}

export async function resolvePrivateFileResponse(
	response:Response,
	ownerId:string,
	readerId:string,
	area:EncryptedPrivateFileArea,
){
	if(!response.ok){
		const result=await responseJson(response);
		throw new Error(result.error||'Private document is unavailable.');
	}
	if(response.headers.get('content-type')?.split(';')[0]!==encryptedPrivateFileMime){
		const result=await response.json() as {url?:unknown};
		if(typeof result.url!=='string')throw new Error('Private document response is invalid.');
		return {url:result.url,objectUrl:false};
	}
	const version=Number(response.headers.get('x-aurevia-file-version'));
	const contentType=response.headers.get('x-aurevia-file-content-type');
	const wrappedKey=response.headers.get('x-aurevia-file-key');
	const expectedSize=Number(response.headers.get('x-aurevia-file-size'));
	if(version!==fileEncryptionVersion||!contentType||!wrappedKey||!Number.isSafeInteger(expectedSize)||expectedSize<1){
		throw new Error('Encrypted private-file metadata is invalid.');
	}
	const privateKey=await getEncryptionPrivateKey(readerId,version);
	if(!privateKey)throw new Error('Recover file encryption in Settings to view this private document.');
	const encryptedBytes=new Uint8Array(await response.arrayBuffer());
	if(encryptedBytes.byteLength!==expectedSize+encryptedFileOverheadBytes)throw new Error('Encrypted private-file data is incomplete.');
	const plaintext=await decryptPrivateFile(encryptedBytes,ownerId,area,wrappedKey,privateKey);
	if(plaintext.byteLength!==expectedSize)throw new Error('Decrypted private-file size does not match its metadata.');
	return {url:URL.createObjectURL(new Blob([plaintext],{type:contentType})),objectUrl:true};
}

export async function openPrivateFile(
	url:string,
	ownerId:string,
	readerId:string,
	area:EncryptedPrivateFileArea,
){
	const popup=window.open('about:blank','_blank');
	if(!popup)throw new Error('Allow pop-ups to open the private document.');
	popup.opener=null;
	try{
		const response=await fetch(url,{cache:'no-store'});
		const file=await resolvePrivateFileResponse(response,ownerId,readerId,area);
		popup.location.replace(file.url);
		if(file.objectUrl)window.setTimeout(()=>URL.revokeObjectURL(file.url),300_000);
	} catch(error){
		popup.close();
		throw error;
	}
}
