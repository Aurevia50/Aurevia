import {decryptFieldWithKeyring,encryptFieldWithKeyring} from '@/lib/encryption-keyring';

export type KycIdentityInformation={
	legalName:string;
	dateOfBirth:string;
	documentExpiryDate:string|null;
};

export type EncryptedKycIdentityInformation={
	identityDataCiphertext:string;
	identityDataIv:string;
	identityDataAuthTag:string;
};

export function encryptKycIdentityInformation(value:KycIdentityInformation):EncryptedKycIdentityInformation{
	try{
		const encrypted=encryptFieldWithKeyring(JSON.stringify(value),'KYC_ENCRYPTION_KEY');
		return {
			identityDataCiphertext:encrypted.ciphertext,
			identityDataIv:encrypted.iv,
			identityDataAuthTag:encrypted.authTag,
		};
	}catch(error){
		if(error instanceof Error&&error.message.startsWith('ENCRYPTION_KEY_'))throw new Error('KYC_ENCRYPTION_KEY_REQUIRED');
		throw error;
	}
}

export function decryptKycIdentityInformation(record:EncryptedKycIdentityInformation):KycIdentityInformation{
	try{
		const plaintext=decryptFieldWithKeyring({
			ciphertext:record.identityDataCiphertext,
			iv:record.identityDataIv,
			authTag:record.identityDataAuthTag,
		},'KYC_ENCRYPTION_KEY');
		const parsed:unknown=JSON.parse(plaintext);
		if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw new Error('KYC_IDENTITY_PAYLOAD_INVALID');
		const information=parsed as Partial<KycIdentityInformation>;
		if(typeof information.legalName!=='string'||typeof information.dateOfBirth!=='string'
			||!(information.documentExpiryDate===null||typeof information.documentExpiryDate==='string')){
			throw new Error('KYC_IDENTITY_PAYLOAD_INVALID');
		}
		return {
			legalName:information.legalName,
			dateOfBirth:information.dateOfBirth,
			documentExpiryDate:information.documentExpiryDate,
		};
	}catch(error){
		if(error instanceof Error&&error.message.startsWith('ENCRYPTION_KEY_'))throw new Error('KYC_ENCRYPTION_KEY_REQUIRED');
		throw new Error('KYC_IDENTITY_DECRYPTION_FAILED');
	}
}

export function reencryptKycIdentityInformation(record:EncryptedKycIdentityInformation):EncryptedKycIdentityInformation{
	const information=decryptKycIdentityInformation(record);
	return encryptKycIdentityInformation(information);
}

export function parseKycIdentityInformation(input:{
	legalName:unknown;
	dateOfBirth:unknown;
	documentExpiryDate:unknown;
	expiryRequired:boolean;
	now?:Date;
}):KycIdentityInformation{
	const legalName=typeof input.legalName==='string'?input.legalName.trim().replace(/\s+/g,' '):'';
	const dateOfBirth=typeof input.dateOfBirth==='string'?input.dateOfBirth.trim():'';
	const documentExpiryDate=typeof input.documentExpiryDate==='string'?input.documentExpiryDate.trim():'';
	const validDate=(value:string)=>{
		if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
		const parsed=new Date(`${value}T00:00:00.000Z`);
		return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===value;
	};
	if(legalName.length<2||legalName.length>120||/[\u0000-\u001f\u007f]/.test(legalName))throw new Error('KYC_LEGAL_NAME_INVALID');
	if(!validDate(dateOfBirth)||new Date(`${dateOfBirth}T00:00:00.000Z`).getTime()>=(input.now??new Date()).getTime())throw new Error('KYC_DATE_OF_BIRTH_INVALID');
	if(input.expiryRequired&&!documentExpiryDate)throw new Error('KYC_DOCUMENT_EXPIRY_REQUIRED');
	if(documentExpiryDate&&(!validDate(documentExpiryDate)||new Date(`${documentExpiryDate}T23:59:59.999Z`).getTime()<=(input.now??new Date()).getTime()))throw new Error('KYC_DOCUMENT_EXPIRED');
	return {legalName,dateOfBirth,documentExpiryDate:documentExpiryDate||null};
}
