import {existsSync,readFileSync,readdirSync,statSync} from 'node:fs';
import {resolve,join,relative,sep} from 'node:path';

const projectRoot=process.cwd();

function readEnvFile(fileName){
	const filePath=resolve(projectRoot,fileName);
	const source=existsSync(filePath)?readFileSync(filePath,'utf8'):'';
	const result=new Map();
	for(const raw of source.split(/\r?\n/u)){
		const match=/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/u.exec(raw);
		if(!match)continue;
		let value=match[2];
		if(value.length>=2&&/^(['"])(.*)\1$/u.test(value))value=value.slice(1,-1);
		result.set(match[1],value);
	}
	return result;
}

const envValues=new Map([
	...readEnvFile('.env'),
	...(process.env.AUREVIA_SCAN_ENV_FILE?[...readEnvFile(process.env.AUREVIA_SCAN_ENV_FILE).entries()] : []),
	...Object.entries(process.env).map(([name,value])=>[name,value||'']),
]);

const publicNames=new Set([
	'NEXT_PUBLIC_APP_URL','NEXT_PUBLIC_SUPABASE_URL','NEXT_PUBLIC_SUPABASE_ANON_KEY','NEXT_PUBLIC_VAPID_PUBLIC_KEY',
]);

function isCredentialName(name){
	if(publicNames.has(name))return false;
	return /(?:SECRET|PASSWORD|PRIVATE_KEY|API_KEY|TOKEN|DATABASE_URL|DIRECT_URL|ENCRYPTION_KEY|WEBHOOK_SECRET|CRON_SECRET|CLIENT_SECRET|SIGNING_KEY|CREDENTIAL)/u.test(name);
}

function hasPublicCredentialMarker(name,value){
	if(!name.startsWith('NEXT_PUBLIC_'))return false;
	return /(?:sb_secret_|sk_(?:live|test)_|-----BEGIN [A-Z ]*PRIVATE KEY-----|AKIA[0-9A-Z]{16})/u.test(value);
}

function walk(dir){
	if(!existsSync(dir))return [];
	const files=[];
	for(const entry of readdirSync(dir,{withFileTypes:true})){
		const path=join(dir,entry.name);
		if(entry.isDirectory())files.push(...walk(path));
		else if(entry.isFile())files.push(path);
	}
	return files;
}

const scanRoots=['.next/static','public'].map(path=>resolve(projectRoot,path));
const files=[...new Map(scanRoots.flatMap(walk).map(file=>[file,file])).values()];
const violations=[];

for(const file of files){
	if(statSync(file).size>25*1024*1024)continue;
	const data=readFileSync(file);
	for(const [name,value]of envValues){
		if(!value||value.length<8)continue;
		const credentialName=isCredentialName(name)||hasPublicCredentialMarker(name,value);
		if(credentialName&&data.includes(Buffer.from(value,'utf8')))violations.push({name,file:relative(projectRoot,file).split(sep).join('/')});
	}
}

if(violations.length){
	const unique=[...new Map(violations.map(item=>[`${item.name}:${item.file}`,item])).values()];
	console.error(`Browser bundle credential scan failed: ${unique.length} exposure(s).`);
	for(const item of unique)console.error(`- ${item.name}: ${item.file}`);
	process.exit(1);
}

console.log(`Browser bundle credential scan passed: ${files.length} files scanned.`);
