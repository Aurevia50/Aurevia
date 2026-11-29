import {createHash,randomBytes} from 'node:crypto';
import bcrypt from 'bcryptjs';
import {verify} from 'otplib';
import {decryptWithKeyring,encryptWithKeyring,isEncryptionKeyringAvailable} from '@/lib/encryption-keyring';

const TOTP_PERIOD_SECONDS=30;

export function isTotpEncryptionAvailable(){
	return isEncryptionKeyringAvailable('TOTP_ENCRYPTION_KEY');
}

export function hashSessionId(sessionId:string){
	return createHash('sha256').update(sessionId).digest('hex');
}

export function encryptTotpSecret(secret:string){
	try{
		const envelope=encryptWithKeyring(secret,'TOTP_ENCRYPTION_KEY');
		return envelope.version===1
			?[envelope.iv,envelope.ciphertext,envelope.authTag].map(value=>Buffer.from(value,'base64').toString('base64url')).join('.')
			:`aev2.${envelope.keyId}.${envelope.iv}.${envelope.ciphertext}.${envelope.authTag}`;
	}catch(error){
		if(error instanceof Error&&error.message.startsWith('ENCRYPTION_KEY_'))throw new Error('TOTP_ENCRYPTION_KEY_MISSING');
		throw error;
	}
}

export function decryptTotpSecret(encrypted:string){
	const parts=encrypted.split('.');
	try{
		if(parts.length===5&&parts[0]==='aev2'&&/^v[1-9]\d*$/.test(parts[1])){
			return decryptWithKeyring({
				version:2,keyId:parts[1],iv:parts[2],ciphertext:parts[3],authTag:parts[4],
			},'TOTP_ENCRYPTION_KEY');
		}
		if(parts.length===3&&parts.every(Boolean)){
			const [iv,ciphertext,authTag]=parts.map(value=>Buffer.from(value,'base64url').toString('base64'));
			return decryptWithKeyring({version:1,iv,ciphertext,authTag},'TOTP_ENCRYPTION_KEY');
		}
		throw new Error('INVALID_TOTP_CIPHERTEXT');
	}catch(error){
		if(error instanceof Error&&error.message.startsWith('ENCRYPTION_KEY_'))throw new Error('TOTP_ENCRYPTION_KEY_MISSING');
		if(error instanceof Error&&error.message==='INVALID_TOTP_CIPHERTEXT')throw error;
		throw new Error('TOTP_DECRYPTION_FAILED');
	}
}

export function reencryptTotpSecret(encrypted:string){
	return encryptTotpSecret(decryptTotpSecret(encrypted));
}

export async function verifyTotp(secret:string,code:string){
	const normalized=code.replace(/\s+/g,'');
	if(!/^\d{6}$/.test(normalized))return null;
	const result=await verify({secret,token:normalized,epochTolerance:30});
	if(!result.valid)return null;
	return Math.floor(Date.now()/(TOTP_PERIOD_SECONDS*1000))+(result.delta||0);
}

export function createRecoveryCode(){
	return randomBytes(16).toString('hex').toUpperCase().match(/.{1,4}/g)!.join('-');
}

export async function verifyRecoveryCode(code:string,hash:string){
	const normalized=code.replace(/-/g,'').trim().toUpperCase();
	return /^[A-F0-9]{32}$/.test(normalized)&&bcrypt.compare(normalized,hash);
}
