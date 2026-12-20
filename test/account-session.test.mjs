import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';

const source=ts.transpileModule(readFileSync(new URL('../src/client.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const {refreshAccount,roomCodePattern,watchPattern}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));

for(const status of [429,500,401,null]){
 test('account refresh '+(status??'network failure')+(status===401?' signs out':' preserves session'),async t=>{
   const fetch=t.mock.method(globalThis,'fetch',async()=>{
     if(status===null)throw Error('offline');
     return Response.json({error:'Request failed'},{status});
   });
   const original={token:'test',account:{handle:'Alice'}};
   let session=original;
   await refreshAccount(original,value=>{session=value;});
   assert.equal(session,status===401?null:original);
   assert.equal(fetch.mock.calls[0].arguments[0],'/api/account');
 });
}

test('lobby and spectator links accept both code formats and require exact token length',()=>{
 const pattern=new RegExp('^(?:'+roomCodePattern+')$','v'),token='a'.repeat(48);
 for(const code of ['AB01EF','ZJ5R8W9N']){
   assert.match(code,pattern);
   assert.deepEqual(('#watch='+code+'.'+token).match(watchPattern).slice(1),[code,token]);
   assert.doesNotMatch('#watch='+code+'.'+token+'a',watchPattern);
 }
 for(const code of ['ABC1234','ABCDEFGHI','ABC0EFGH','AIOB2345','ZJ5R8W']){
   assert.doesNotMatch(code,pattern);assert.doesNotMatch('#watch='+code+'.'+token,watchPattern);
 }
});
