import {spawnSync} from 'node:child_process';
import {chmodSync,mkdirSync,rmSync,statSync} from 'node:fs';
import {basename,resolve} from 'node:path';

const databaseUrl=process.env.DIRECT_URL||process.env.DATABASE_URL;
if(!databaseUrl){
	console.error(JSON.stringify({event:'DATABASE_BACKUP_FAILED',reason:'DATABASE_URL_NOT_CONFIGURED'}));
	process.exit(1);
}

let pgDumpUrl;
let pgUser;
let pgPassword;
try{
	const parsedDatabaseUrl=new URL(databaseUrl);
	pgUser=decodeURIComponent(parsedDatabaseUrl.username);
	pgPassword=decodeURIComponent(parsedDatabaseUrl.password);
	parsedDatabaseUrl.username='';
	parsedDatabaseUrl.password='';
	pgDumpUrl=parsedDatabaseUrl.toString();
}catch{
	console.error(JSON.stringify({event:'DATABASE_BACKUP_FAILED',reason:'DATABASE_URL_INVALID'}));
	process.exit(1);
}

const directory=resolve(process.env.AUREVIA_BACKUP_DIR||'backups');
mkdirSync(directory,{recursive:true,mode:0o700});
chmodSync(directory,0o700);
const timestamp=new Date().toISOString().replace(/[:.]/g,'-');
const output=resolve(directory,`aurevia-${timestamp}.dump`);
const dockerImage=process.env.AUREVIA_PG_DUMP_DOCKER_IMAGE;
const database=new URL(databaseUrl);
const command=dockerImage?'docker':'pg_dump';
const args=dockerImage
	?[
		'run','--rm','--user',`${process.getuid?.()??0}:${process.getgid?.()??0}`,
		'--volume',`${directory}:/backups`,
		'--env','PGHOST','--env','PGPORT','--env','PGDATABASE','--env','PGUSER','--env','PGPASSWORD','--env','PGSSLMODE',
		dockerImage,'pg_dump','--format=custom','--no-owner','--no-acl','--file',`/backups/${basename(output)}`,'--dbname',pgDumpUrl,
	]
	:['--format=custom','--no-owner','--no-acl','--file',output,pgDumpUrl];
const result=spawnSync(command,args,{
	stdio:['ignore','ignore','pipe'],
	env:{
		...process.env,
		PGHOST:database.hostname,
		PGPORT:database.port||'5432',
		PGDATABASE:decodeURIComponent(database.pathname.slice(1)),
		PGUSER:pgUser,
		PGPASSWORD:pgPassword,
		PGSSLMODE:database.searchParams.get('sslmode')||'prefer',
	},
});
if(result.status!==0){
	rmSync(output,{force:true});
	const diagnostic=result.stderr?.toString()||'';
	const reason=result.error?.code
		||(/server version mismatch|pg_dump version/i.test(diagnostic)?'CLIENT_VERSION_MISMATCH'
			:/password authentication failed|no password supplied|role .* does not exist/i.test(diagnostic)?'AUTHENTICATION_FAILED'
				:/permission denied|must be owner|insufficient privilege/i.test(diagnostic)?'INSUFFICIENT_PRIVILEGES'
					:/timed out|could not connect|connection refused|no route to host/i.test(diagnostic)?'CONNECTION_FAILED'
						:'PG_DUMP_FAILED');
	console.error(JSON.stringify({
		event:'DATABASE_BACKUP_FAILED',
		reason,
	}));
	process.exit(result.status||1);
}
chmodSync(output,0o600);
const sizeBytes=statSync(output).size;
if(sizeBytes===0){
	rmSync(output,{force:true});
	console.error(JSON.stringify({event:'DATABASE_BACKUP_FAILED',reason:'EMPTY_BACKUP'}));
	process.exit(1);
}
console.log(JSON.stringify({event:'DATABASE_BACKUP_CREATED',path:output,sizeBytes}));
