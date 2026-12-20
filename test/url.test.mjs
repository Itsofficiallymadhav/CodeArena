import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';

const source=ts.transpileModule(readFileSync(new URL('../src/url.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const {cleanReferral,problemLinks}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));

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

test('problem links require validated IDs and use the generic submit fallback',()=>{
 for(const id of [null,4,'4','0/A','-1/A','4/2','4/A2345','4/A?x','4/A/','4/A\n','9007199254740992/A'])assert.equal(problemLinks(id),null);
 assert.deepEqual(problemLinks('4/A2'),{open:'https://codeforces.com/problemset/problem/4/A2',submit:'https://codeforces.com/problemset/submit'});
});
