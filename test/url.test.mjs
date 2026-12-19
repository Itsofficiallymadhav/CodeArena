import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';

const source=ts.transpileModule(readFileSync(new URL('../src/url.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const {cleanReferral}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));

const base='https://codearena.example/';

test('referral parameters are stripped without disturbing navigation',()=>{
 assert.equal(cleanReferral(base+'?utm_source=external#home'),base+'#home');
 assert.equal(cleanReferral(base+'?utm_source=github#arena'),base+'#arena');
});

test('referral cleanup preserves OAuth callback status and spectator routes',()=>{
 assert.equal(cleanReferral(base+'?utm_source=external&cf_auth=success#account'),base+'?cf_auth=success#account');
 assert.equal(cleanReferral(base+'?utm_source=external#watch=ABCDEF.1234'),base+'#watch=ABCDEF.1234');
 assert.equal(cleanReferral(base+'#home'),base+'#home');
});
