import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {createPrivateObjectKey,createPrivateSignedUrl,deletePrivateObject,hasMatchingFileExtension,isPrivateObjectKeyOwnedBy,PrivateStorageError,uploadPrivateObject} from '../lib/private-storage';

vi.mock('server-only',()=>({}));

const owner='user_123';
const key='user_123/123e4567-e89b-42d3-a456-426614174000.pdf';

afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals()});
beforeEach(()=>{
	vi.stubEnv('SUPABASE_SECRET_KEY','');
	vi.stubEnv('KYC_SUPABASE_SECRET_KEY','');
});

describe('private Storage ownership and upload validation',()=>{
	it('generates user-namespaced opaque keys with a normalized extension',()=>{
		const generated=createPrivateObjectKey('kyc',owner,'image/jpeg');
		expect(generated).toMatch(/^kyc-evidence\/user_123\/[0-9a-f-]{36}\.jpg$/);
		expect(isPrivateObjectKeyOwnedBy('kyc',owner,generated)).toBe(true);
		expect(isPrivateObjectKeyOwnedBy('kyc','other_user',generated)).toBe(false);
	});

	it('supports opaque video keys in the private stories bucket',()=>{
		const generated=createPrivateObjectKey('story',owner,'video/mp4');
		expect(generated).toMatch(/^user_123\/[0-9a-f-]{36}\.mp4$/);
		expect(isPrivateObjectKeyOwnedBy('story',owner,generated)).toBe(true);
		expect(isPrivateObjectKeyOwnedBy('clientStory',owner,generated)).toBe(false);
	});

	it('uploads stories media only through the private Storage bucket',async()=>{
		vi.stubEnv('SUPABASE_URL','https://story-storage.example.test');
		vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY','server-only-test-key');
		const fetchMock=vi.fn(async(input:RequestInfo|URL)=>{
			const url=String(input);
			if(url.endsWith('/storage/v1/bucket/stories'))return new Response(JSON.stringify({id:'stories',public:false}),{status:200});
			return new Response('{}',{status:200});
		});
		vi.stubGlobal('fetch',fetchMock);
		const videoKey=createPrivateObjectKey('story',owner,'video/mp4');
		await uploadPrivateObject('story',owner,videoKey,Buffer.from('0000ftyp'),'video/mp4');
		expect(fetchMock).toHaveBeenCalledTimes(2);
		expect(String(fetchMock.mock.calls[1][0])).toContain('/storage/v1/object/stories/user_123/');
	});

	it('sends a new Supabase secret key only in the apikey header',async()=>{
		vi.stubEnv('SUPABASE_URL','https://secret-key-storage.example.test');
		vi.stubEnv('SUPABASE_SECRET_KEY','sb_secret_storage-key');
		const fetchMock=vi.fn(async(_input:RequestInfo|URL,_init?:RequestInit)=>new Response(JSON.stringify({id:'profile-avatars',public:false}),{status:200}));
		vi.stubGlobal('fetch',fetchMock);
		const avatarKey=createPrivateObjectKey('avatar',owner,'image/webp');

		await uploadPrivateObject('avatar',owner,avatarKey,Buffer.from('webp'),'image/webp');

		const headers=new Headers(fetchMock.mock.calls[0][1]?.headers);
		expect(headers.get('apikey')).toBe('sb_secret_storage-key');
		expect(headers.has('authorization')).toBe(false);
	});

	it('creates a missing avatar bucket as private before uploading',async()=>{
		vi.stubEnv('SUPABASE_URL','https://avatar-storage.example.test');
		vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY','server-only-test-key');
		let bucketExists=false;
		const fetchMock=vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
			const url=String(input);
			if(url.endsWith('/storage/v1/bucket/profile-avatars')){
				return bucketExists
					?new Response(JSON.stringify({id:'profile-avatars',public:false}),{status:200})
					:new Response(JSON.stringify({message:'Bucket not found'}),{status:404});
			}
			if(url.endsWith('/storage/v1/bucket')&&init?.method==='POST'){
				const body=JSON.parse(String(init.body));
				expect(body).toEqual({id:'profile-avatars',name:'profile-avatars',public:false,file_size_limit:5*1024*1024});
				const headers=new Headers(init.headers);
				expect(headers.get('authorization')).toBe('Bearer server-only-test-key');
				bucketExists=true;
				return new Response(JSON.stringify({id:'profile-avatars',public:false}),{status:200});
			}
			return new Response('{}',{status:200});
		});
		vi.stubGlobal('fetch',fetchMock);
		const avatarKey=createPrivateObjectKey('avatar',owner,'image/webp');

		await uploadPrivateObject('avatar',owner,avatarKey,Buffer.from('webp'),'image/webp');

		expect(fetchMock).toHaveBeenCalledTimes(4);
		expect(fetchMock.mock.calls[1][1]?.method).toBe('POST');
		expect(String(fetchMock.mock.calls[3][0])).toContain('/storage/v1/object/profile-avatars/user_123/');
	});

	it('never changes an existing public bucket to private',async()=>{
		vi.stubEnv('SUPABASE_URL','https://public-avatar-storage.example.test');
		vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY','server-only-test-key');
		const fetchMock=vi.fn(async()=>new Response(JSON.stringify({id:'profile-avatars',public:true}),{status:200}));
		vi.stubGlobal('fetch',fetchMock);
		const avatarKey=createPrivateObjectKey('avatar',owner,'image/webp');

		await expect(uploadPrivateObject('avatar',owner,avatarKey,Buffer.from('webp'),'image/webp'))
			.rejects.toMatchObject({status:503,message:'Configured file storage bucket must exist and be private.'});
		expect(fetchMock).toHaveBeenCalledOnce();
	});

	it('uploads new KYC evidence only to the dedicated private project and bucket',async()=>{
		vi.stubEnv('SUPABASE_URL','https://aurevia-main.example.test');
		vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY','main-service-key');
		vi.stubEnv('KYC_SUPABASE_URL','https://kyc-upload.example.test');
		vi.stubEnv('KYC_SUPABASE_SECRET_KEY','sb_secret_kyc-key');
		const fetchMock=vi.fn(async(input:RequestInfo|URL,_init?:RequestInit)=>{
			const url=String(input);
			if(url.endsWith('/storage/v1/bucket/kyc-evidence'))return new Response(JSON.stringify({id:'kyc-evidence',public:false}),{status:200});
			return new Response('{}',{status:200});
		});
		vi.stubGlobal('fetch',fetchMock);
		const kycKey=createPrivateObjectKey('kyc',owner,'application/pdf');

		await uploadPrivateObject('kyc',owner,kycKey,Buffer.from('%PDF-'),'application/pdf');

		expect(kycKey).toMatch(/^kyc-evidence\/user_123\//);
		expect(String(fetchMock.mock.calls[0][0])).toBe('https://kyc-upload.example.test/storage/v1/bucket/kyc-evidence');
		expect(String(fetchMock.mock.calls[1][0])).toContain('https://kyc-upload.example.test/storage/v1/object/kyc-evidence/kyc-evidence/user_123/');
		const requestHeaders=new Headers(fetchMock.mock.calls[0][1]?.headers);
		expect(requestHeaders.get('authorization')).toBeNull();
		expect(requestHeaders.get('apikey')).toBe('sb_secret_kyc-key');
		expect(JSON.stringify(fetchMock.mock.calls)).not.toContain('main-service-key');
	});

	it('creates a missing KYC evidence bucket as private with the configured file-size limit',async()=>{
		vi.stubEnv('KYC_SUPABASE_URL','https://kyc-create.example.test');
		vi.stubEnv('KYC_SUPABASE_SERVICE_ROLE_KEY','kyc-service-key');
		let bucketExists=false;
		const fetchMock=vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
			const url=String(input);
			if(url.endsWith('/storage/v1/bucket/kyc-evidence')){
				return bucketExists
					?new Response(JSON.stringify({id:'kyc-evidence',public:false,file_size_limit:15*1024*1024}),{status:200})
					:new Response(JSON.stringify({message:'Bucket not found'}),{status:404});
			}
			if(url.endsWith('/storage/v1/bucket')&&init?.method==='POST'){
				expect(JSON.parse(String(init.body))).toEqual({
					id:'kyc-evidence',
					name:'kyc-evidence',
					public:false,
					file_size_limit:15*1024*1024,
				});
				bucketExists=true;
				return new Response('{}',{status:200});
			}
			return new Response('{}',{status:200});
		});
		vi.stubGlobal('fetch',fetchMock);
		const kycKey=createPrivateObjectKey('kyc',owner,'application/pdf');

		await uploadPrivateObject('kyc',owner,kycKey,Buffer.from('%PDF-'),'application/pdf');

		expect(fetchMock).toHaveBeenCalledTimes(4);
		expect(String(fetchMock.mock.calls[3][0])).toContain('/storage/v1/object/kyc-evidence/');
	});

	it('upgrades an undersized private KYC evidence bucket before uploading',async()=>{
		vi.stubEnv('KYC_SUPABASE_URL','https://kyc-upgrade.example.test');
		vi.stubEnv('KYC_SUPABASE_SERVICE_ROLE_KEY','kyc-service-key');
		let fileSizeLimit=10*1024*1024;
		const fetchMock=vi.fn(async(input:RequestInfo|URL,init?:RequestInit)=>{
			const url=String(input);
			if(url.endsWith('/storage/v1/bucket/kyc-evidence')&&init?.method!=='PATCH'){
				return new Response(JSON.stringify({id:'kyc-evidence',public:false,file_size_limit:fileSizeLimit}),{status:200});
			}
			if(url.endsWith('/storage/v1/bucket/kyc-evidence')&&init?.method==='PATCH'){
				expect(JSON.parse(String(init.body))).toEqual({file_size_limit:15*1024*1024});
				fileSizeLimit=15*1024*1024;
				return new Response('{}',{status:200});
			}
			return new Response('{}',{status:200});
		});
		vi.stubGlobal('fetch',fetchMock);
		const kycKey=createPrivateObjectKey('kyc',owner,'application/pdf');

		await uploadPrivateObject('kyc',owner,kycKey,Buffer.from('%PDF-'),'application/pdf');

		expect(fetchMock.mock.calls[1][1]?.method).toBe('PATCH');
		expect(fetchMock).toHaveBeenCalledTimes(4);
		expect(String(fetchMock.mock.calls[3][0])).toContain('/storage/v1/object/kyc-evidence/');
	});

	it('retrieves new evidence with a short-lived URL from the dedicated project',async()=>{
		vi.stubEnv('SUPABASE_URL','https://aurevia-main.example.test');
		vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY','main-service-key');
		vi.stubEnv('KYC_SUPABASE_URL','https://aurevia-kyc.example.test');
		vi.stubEnv('KYC_SUPABASE_SERVICE_ROLE_KEY','kyc-service-key');
		const generated=createPrivateObjectKey('kyc',owner,'application/pdf');
		const fetchMock=vi.fn(async(input:RequestInfo|URL)=>{
			const url=String(input);
			if(url.endsWith('/storage/v1/bucket/kyc-evidence'))return new Response(JSON.stringify({id:'kyc-evidence',public:false}),{status:200});
			return new Response(JSON.stringify({signedURL:`/object/sign/kyc-evidence/${generated}?token=short-lived`}),{status:200});
		});
		vi.stubGlobal('fetch',fetchMock);

		const signedUrl=await createPrivateSignedUrl('kyc',owner,generated,120);

		expect(String(fetchMock.mock.calls[1][0])).toContain('https://aurevia-kyc.example.test/storage/v1/object/sign/kyc-evidence/kyc-evidence/user_123/');
		expect(signedUrl).toContain('https://aurevia-kyc.example.test/storage/v1/object/sign/kyc-evidence/kyc-evidence/user_123/');
		expect(signedUrl).toContain('token=short-lived');
	});

	it('refuses to upload KYC evidence when the dedicated bucket is public',async()=>{
		vi.stubEnv('KYC_SUPABASE_URL','https://kyc-public.example.test');
		vi.stubEnv('KYC_SUPABASE_SERVICE_ROLE_KEY','kyc-service-key');
		const fetchMock=vi.fn(async()=>new Response(JSON.stringify({id:'kyc-evidence',public:true}),{status:200}));
		vi.stubGlobal('fetch',fetchMock);
		const generated=createPrivateObjectKey('kyc',owner,'application/pdf');

		await expect(uploadPrivateObject('kyc',owner,generated,Buffer.from('%PDF-'),'application/pdf'))
			.rejects.toMatchObject({status:503});
		expect(fetchMock).toHaveBeenCalledOnce();
	});

	it('deletes new evidence from the dedicated project while preserving legacy routing',async()=>{
		vi.stubEnv('SUPABASE_URL','https://aurevia-main.example.test');
		vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY','main-service-key');
		vi.stubEnv('KYC_SUPABASE_URL','https://kyc-delete.example.test');
		vi.stubEnv('KYC_SUPABASE_SERVICE_ROLE_KEY','kyc-service-key');
		const generated=createPrivateObjectKey('kyc',owner,'application/pdf');
		const fetchMock=vi.fn(async(input:RequestInfo|URL)=>{
			const url=String(input);
			if(url.endsWith('/storage/v1/bucket/kyc-evidence'))return new Response(JSON.stringify({id:'kyc-evidence',public:false}),{status:200});
			return new Response(null,{status:204});
		});
		vi.stubGlobal('fetch',fetchMock);

		await expect(deletePrivateObject('kyc',owner,generated)).resolves.toBe(true);

		expect(String(fetchMock.mock.calls[1][0])).toContain('https://kyc-delete.example.test/storage/v1/object/kyc-evidence/kyc-evidence/user_123/');
	});

	it('accepts a key only for its recorded owner and expected Storage area',()=>{
		expect(isPrivateObjectKeyOwnedBy('kyc',owner,key)).toBe(true);
		expect(isPrivateObjectKeyOwnedBy('kyc','other_user',key)).toBe(false);
		expect(isPrivateObjectKeyOwnedBy('avatar',owner,key)).toBe(false);
		expect(isPrivateObjectKeyOwnedBy('kyc',owner,'user_123/../other/document.pdf')).toBe(false);
	});

	it('rejects cross-owner uploads and deletions before contacting Storage',async()=>{
		await expect(uploadPrivateObject('kyc','other_user',key,Buffer.from('%PDF-'),'application/pdf'))
			.rejects.toMatchObject({status:403});
		await expect(deletePrivateObject('kyc','other_user',key)).rejects.toMatchObject({status:403});
	});

	it('treats a missing private object as an idempotent deletion success',async()=>{
		vi.stubEnv('SUPABASE_URL','https://retention-storage.example.test');
		vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY','server-only-test-key');
		const fetchMock=vi.fn(async(input:RequestInfo|URL)=>{
			if(String(input).endsWith('/storage/v1/bucket/kyc-documents'))return new Response(JSON.stringify({id:'kyc-documents',public:false}),{status:200});
			return new Response(null,{status:404});
		});
		vi.stubGlobal('fetch',fetchMock);
		await expect(deletePrivateObject('kyc',owner,key)).resolves.toBe(true);
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it('recognizes only MIME-matching filename extensions',()=>{
		expect(hasMatchingFileExtension('proof.jpeg','image/jpeg')).toBe(true);
		expect(hasMatchingFileExtension('proof.png','image/jpeg')).toBe(false);
		expect(hasMatchingFileExtension('proof.pdf.exe','application/pdf')).toBe(false);
	});

	it('refuses signed URLs longer than five minutes',async()=>{
		await expect(createPrivateSignedUrl('kyc',owner,key,301)).rejects.toMatchObject({status:400});
	});

	it('fails closed without server credentials instead of using a public URL',async()=>{
		vi.stubEnv('SUPABASE_URL','');
		vi.stubEnv('SUPABASE_SECRET_KEY','');
		vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY','');
		vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL','https://public.example.invalid');
		await expect(uploadPrivateObject('kyc',owner,key,Buffer.from('%PDF-'), 'application/pdf'))
			.rejects.toMatchObject({
				status:503,
				message:expect.stringContaining('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SECRET_KEY) in Render'),
			} satisfies Partial<PrivateStorageError>);
	});

	it('does not fall back to the main project when the dedicated KYC configuration is missing',async()=>{
		vi.stubEnv('SUPABASE_URL','https://aurevia-main.example.test');
		vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY','main-service-key');
		vi.stubEnv('KYC_SUPABASE_URL','');
		vi.stubEnv('KYC_SUPABASE_SECRET_KEY','');
		vi.stubEnv('KYC_SUPABASE_SERVICE_ROLE_KEY','');
		const fetchMock=vi.fn();
		vi.stubGlobal('fetch',fetchMock);
		const newKycKey=createPrivateObjectKey('kyc',owner,'application/pdf');

		await expect(uploadPrivateObject('kyc',owner,newKycKey,Buffer.from('%PDF-'),'application/pdf'))
			.rejects.toMatchObject({
				status:503,
				message:expect.stringContaining('KYC_SUPABASE_URL and KYC_SUPABASE_SERVICE_ROLE_KEY'),
			});
		expect(fetchMock).not.toHaveBeenCalled();
	});
});
