import {existsSync,readFileSync} from 'node:fs';
import {join} from 'node:path';

export function loadAureviaEnvFiles(startDirectory:string):void{
	for(const fileName of ['.env','.env.local','.env.development','.env.production','.env.production.local']){
		const filePath=join(startDirectory,fileName);
		if(!existsSync(filePath))continue;
		for(const raw of readFileSync(filePath,'utf8').split(/\r?\n/)){
			const match=/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/u.exec(raw);
			if(!match||process.env[match[1]]!==undefined)continue;
			process.env[match[1]]=match[2].replace(/^(['"])(.*)\1$/u,'$2');
		}
	}
}
