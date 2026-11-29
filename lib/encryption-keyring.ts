import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';

export type LegacyEncryptedRecord={
	version:1;
	iv:string;
	ciphertext:string;
	authTag:string;
};

export type VersionedEncryptedRecord={
	version:2;
	keyId:string;
	iv:string;
	ciphertext:string;
	authTag:string;
};

export type EncryptedRecord=LegacyEncryptedRecord|VersionedEncryptedRecord;

export type EncryptedField={
	ciphertext:string;
	iv:string;
	authTag:string;
};

type Keyring={
	activeKeyId:string;
	keys:Map<string,Buffer>;
};

type Environment=Readonly<Record<string,string|undefined>>;

function decodeKey(encoded:string){
	const key=Buffer.from(encoded,'base64');
	if(key.length!==32||key.toString('base64')!==encoded){
		throw new Error('ENCRYPTION_KEY_CONFIGURATION_INVALID');
	}
	return key;
}

function loadKeyring(name:string,source:Environment=process.env):Keyring{
	const keys=new Map<string,Buffer>();
	const legacy=source[name]?.trim();
	if(legacy)keys.set('v1',decodeKey(legacy));

	for(const [variable,rawValue] of Object.entries(source)){
		if(!variable.startsWith(`${name}_V`))continue;
		const suffix=variable.slice(name.length+2);
		if(!/^\d+$/.test(suffix))continue;
		const version=Number(suffix);
		if(!Number.isSafeInteger(version)||version<2){
			throw new Error('ENCRYPTION_KEY_CONFIGURATION_INVALID');
		}
		const encoded=rawValue?.trim();
		if(!encoded)continue;
		const keyId=`v${version}`;
		if(keys.has(keyId))throw new Error('ENCRYPTION_KEY_CONFIGURATION_INVALID');
		keys.set(keyId,decodeKey(encoded));
	}

	if(keys.size===0)throw new Error('ENCRYPTION_KEY_REQUIRED');
	const activeKeyId=[...keys.keys()].sort((left,right)=>
		Number(right.slice(1))-Number(left.slice(1)),
	)[0];
	return {activeKeyId,keys};
}

export function getActiveEncryptionKey(name:string,source:Environment=process.env){
	const ring=loadKeyring(name,source);
	const key=ring.keys.get(ring.activeKeyId);
	if(!key)throw new Error('ENCRYPTION_KEY_REQUIRED');
	return Buffer.from(key);
}

export function isEncryptionKeyringAvailable(name:string,source:Environment=process.env){
	try{
		loadKeyring(name,source);
		return true;
	}catch{
		return false;
	}
}

export function encryptWithKeyring(plaintext:string,name:string,source:Environment=process.env):EncryptedRecord{
	const ring=loadKeyring(name,source);
	const key=ring.keys.get(ring.activeKeyId);
	if(!key)throw new Error('ENCRYPTION_KEY_REQUIRED');
	const iv=randomBytes(12);
	const cipher=createCipheriv('aes-256-gcm',key,iv);
	const ciphertext=Buffer.concat([cipher.update(plaintext,'utf8'),cipher.final()]);
	const envelope:VersionedEncryptedRecord={
		version:2,
		keyId:ring.activeKeyId,
		iv:iv.toString('base64'),
		ciphertext:ciphertext.toString('base64'),
		authTag:cipher.getAuthTag().toString('base64'),
	};
	if(ring.activeKeyId==='v1'){
		return {version:1,iv:envelope.iv,ciphertext:envelope.ciphertext,authTag:envelope.authTag};
	}
	return envelope;
}

export function decryptWithKeyring(record:unknown,name:string,source:Environment=process.env){
	if(!record||typeof record!=='object')throw new Error('ENCRYPTED_RECORD_INVALID');
	const value=record as Record<string,unknown>;
	let keyId:string;
	if(value.version===1){
		keyId='v1';
	}else if(value.version===2&&typeof value.keyId==='string'&&/^v[1-9]\d*$/.test(value.keyId)){
		keyId=value.keyId;
	}else{
		throw new Error('ENCRYPTED_RECORD_INVALID');
	}
	if(typeof value.iv!=='string'||typeof value.ciphertext!=='string'||typeof value.authTag!=='string'){
		throw new Error('ENCRYPTED_RECORD_INVALID');
	}

	const ring=loadKeyring(name,source);
	const key=ring.keys.get(keyId);
	if(!key)throw new Error('ENCRYPTION_KEY_VERSION_UNAVAILABLE');
	try{
		const decipher=createDecipheriv('aes-256-gcm',key,Buffer.from(value.iv,'base64'));
		decipher.setAuthTag(Buffer.from(value.authTag,'base64'));
		return Buffer.concat([
			decipher.update(Buffer.from(value.ciphertext,'base64')),
			decipher.final(),
		]).toString('utf8');
	}catch{
		throw new Error('ENCRYPTED_VALUE_DECRYPTION_FAILED');
	}
}

export function reencryptWithKeyring(record:unknown,name:string,source:Environment=process.env){
	return encryptWithKeyring(decryptWithKeyring(record,name,source),name,source);
}

export function encryptFieldWithKeyring(plaintext:string,name:string,source:Environment=process.env):EncryptedField{
	const envelope=encryptWithKeyring(plaintext,name,source);
	return {
		ciphertext:envelope.version===1?envelope.ciphertext:`aev2.${envelope.keyId}.${envelope.ciphertext}`,
		iv:envelope.iv,
		authTag:envelope.authTag,
	};
}

export function decryptFieldWithKeyring(field:EncryptedField,name:string,source:Environment=process.env){
	const versioned=/^aev2\.(v[1-9]\d*)\.(.*)$/.exec(field.ciphertext);
	return decryptWithKeyring({
		version:versioned?2:1,
		...(versioned?{keyId:versioned[1]}:{}),
		iv:field.iv,
		ciphertext:versioned?versioned[2]:field.ciphertext,
		authTag:field.authTag,
	},name,source);
}

export function reencryptFieldWithKeyring(field:EncryptedField,name:string,source:Environment=process.env){
	return encryptFieldWithKeyring(decryptFieldWithKeyring(field,name,source),name,source);
}
