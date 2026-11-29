import {db} from '@/lib/db';
import type {AiProvider} from '@/lib/ai-gateway';
import {decryptWithKeyring,encryptWithKeyring,reencryptWithKeyring} from '@/lib/encryption-keyring';

const settingPrefix='aurevia.ai.credential.';

export function encryptAiCredential(value:string){
	try{return encryptWithKeyring(value,'AI_SECRETS_ENCRYPTION_KEY')}
	catch(error){
		if(error instanceof Error&&error.message.startsWith('ENCRYPTION_KEY_'))throw new Error('AI_SECRETS_ENCRYPTION_KEY_REQUIRED');
		throw error;
	}
}

export function decryptAiCredential(record:unknown){
	if(!record||typeof record!=='object')throw new Error('AI_CREDENTIAL_RECORD_INVALID');
	try{
		return decryptWithKeyring(record,'AI_SECRETS_ENCRYPTION_KEY');
	}catch(error){
		if(error instanceof Error&&error.message.startsWith('ENCRYPTION_KEY_'))throw new Error('AI_SECRETS_ENCRYPTION_KEY_REQUIRED');
		throw new Error('AI_CREDENTIAL_DECRYPTION_FAILED');
	}
}

export function reencryptAiCredential(record:unknown){
	try{return reencryptWithKeyring(record,'AI_SECRETS_ENCRYPTION_KEY')}
	catch(error){
		if(error instanceof Error&&error.message.startsWith('ENCRYPTION_KEY_'))throw new Error('AI_SECRETS_ENCRYPTION_KEY_REQUIRED');
		if(error instanceof Error&&error.message==='ENCRYPTED_RECORD_INVALID')throw new Error('AI_CREDENTIAL_RECORD_INVALID');
		throw new Error('AI_CREDENTIAL_DECRYPTION_FAILED');
	}
}

export async function getApprovedAiCredential(provider:AiProvider){
	const setting=await db.systemSetting.findUnique({where:{key:`${settingPrefix}${provider}`},select:{value:true}});
	if(!setting)return '';
	try{return decryptAiCredential(JSON.parse(setting.value));}
	catch{return '';}
}

export function aiCredentialSettingKey(provider:AiProvider){return `${settingPrefix}${provider}`;}

export function aiCredentialProposalSettingPrefix(){return `${settingPrefix}proposal.`;}