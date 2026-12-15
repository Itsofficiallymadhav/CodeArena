import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const source=ts.transpileModule(readFileSync(new URL('../src/url.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const {cleanReferral}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const base='https://codearena.example/';
test('ChatGPT attribution is stripped without disturbing navigation',()=>{
 assert.equal(cleanReferral(base+'?utm_source=chatgpt.com#home'),base+'#home');
 assert.equal(cleanReferral(base+'?utm_source=ChatGPT#arena'),base+'#arena');
});
test('referral cleanup preserves OAuth callback status, spectator route and other sources',()=>{
 assert.equal(cleanReferral(base+'?utm_source=chatgpt.com&cf_auth=success#account'),base+'?cf_auth=success#account');
 assert.equal(cleanReferral(base+'?utm_source=chatgpt.com#watch=ABCDEF.1234'),base+'#watch=ABCDEF.1234');
 assert.equal(cleanReferral(base+'?utm_source=github#home'),base+'?utm_source=github#home');
});
