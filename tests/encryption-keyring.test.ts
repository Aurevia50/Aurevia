import {createCipheriv,randomBytes} from 'node:crypto';
import {describe,expect,it} from 'vitest';
import {
	decryptFieldWithKeyring,
	decryptWithKeyring,
	encryptFieldWithKeyring,
	encryptWithKeyring,
	reencryptFieldWithKeyring,
	reencryptWithKeyring,
} from '@/lib/encryption-keyring';

const keyName='TEST_ENCRYPTION_KEY';
const legacyKey=Buffer.alloc(32,11).toString('base64');
const nextKey=Buffer.alloc(32,12).toString('base64');

function legacyRecord(plaintext:string){
	const iv=randomBytes(12);
	const cipher=createCipheriv('aes-256-gcm',Buffer.from(legacyKey,'base64'),iv);
	const ciphertext=Buffer.concat([cipher.update(plaintext,'utf8'),cipher.final()]);
	return {
		version:1 as const,
		iv:iv.toString('base64'),
		ciphertext:ciphertext.toString('base64'),
		authTag:cipher.getAuthTag().toString('base64'),
	};
}

describe('versioned encryption keyring',()=>{
	it('decrypts legacy values and re-encrypts with the configured active key',()=>{
		const keys={ [keyName]:legacyKey,[`${keyName}_V2`]:nextKey };
		const legacy=legacyRecord('preserve existing private data');

		expect(decryptWithKeyring(legacy,keyName,keys)).toBe('preserve existing private data');
		const migrated=reencryptWithKeyring(legacy,keyName,keys);
		expect(migrated).toMatchObject({version:2,keyId:'v2'});
		expect(decryptWithKeyring(migrated,keyName,keys)).toBe('preserve existing private data');
	});

	it('keeps key identifiers in database-field ciphertext and supports gradual re-encryption',()=>{
		const legacy=legacyRecord('private field');
		const oldField={ciphertext:legacy.ciphertext,iv:legacy.iv,authTag:legacy.authTag};
		const keys={ [keyName]:legacyKey,[`${keyName}_V2`]:nextKey };

		expect(decryptFieldWithKeyring(oldField,keyName,keys)).toBe('private field');
		const rewritten=reencryptFieldWithKeyring(oldField,keyName,keys);
		expect(rewritten.ciphertext).toMatch(/^aev2\.v2\./);
		expect(decryptFieldWithKeyring(rewritten,keyName,keys)).toBe('private field');
		expect(encryptFieldWithKeyring('new field',keyName,keys).ciphertext).toMatch(/^aev2\.v2\./);
	});

	it('requires the matching retained key version instead of silently trying another key',()=>{
		const encrypted=encryptWithKeyring('key-versioned',keyName,{[`${keyName}_V2`]:nextKey});
		expect(()=>decryptWithKeyring(encrypted,keyName,{[keyName]:legacyKey})).toThrow('ENCRYPTION_KEY_VERSION_UNAVAILABLE');
	});

	it('rejects malformed or absent key material',()=>{
		expect(()=>encryptWithKeyring('private',keyName,{})).toThrow('ENCRYPTION_KEY_REQUIRED');
		expect(()=>encryptWithKeyring('private',keyName,{[`${keyName}_V2`]:'not-a-key'})).toThrow('ENCRYPTION_KEY_CONFIGURATION_INVALID');
	});
});
