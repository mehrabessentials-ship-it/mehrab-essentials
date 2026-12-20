// Cloudflare Workers Builds deploy command: node cloudflare/stage-release.mjs
import {execFileSync} from 'node:child_process';
const {WORKERS_CI_BRANCH:branch,WORKERS_CI_COMMIT_SHA:sha}=process.env;
if(branch!=='cloudflare-d1'||!/^([a-f0-9]{40}|[a-f0-9]{64})$/.test(sha||''))throw Error('Only cloudflare-d1 production builds can stage a release.');
execFileSync('npx',['--yes','wrangler@4.174.0','versions','upload','--config','cloudflare/wrangler.production.jsonc','--tag','mehrab-'+sha.slice(0,12)],{stdio:'inherit'});
console.log('Uploaded mehrab-'+sha.slice(0,12)+' for owner review at https://mehrabessentials.com/admin#releases. This build did not switch live traffic.');
