import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const source=ts.transpileModule(readFileSync(new URL('../src/story.ts',import.meta.url),'utf8'),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const {chapters,chapterAt,clamp,fightAt}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
test('story chapters cover the whole timeline with stable boundaries',()=>{
 assert.equal(chapterAt(0),0);assert.equal(chapterAt(1),chapters.length-1);assert.equal(chapters.length,9);
 for(let i=0;i<chapters.length;i++){assert.equal(chapterAt(chapters[i].start+.00001),i);assert.ok(chapters[i].end>chapters[i].start);if(i>0)assert.equal(chapters[i].start,chapters[i-1].end);}
 assert.equal(clamp(-1),0);assert.equal(clamp(5),1);
});
test('two fist exchanges have opposing punches and guards',()=>{
 assert.equal(fightAt(.255).first,2);assert.equal(fightAt(.255).second,3);
 assert.ok(fightAt(.256).warmImpact>0);
 assert.equal(fightAt(.325).second,2);assert.equal(fightAt(.325).first,3);
 assert.ok(fightAt(.325).coolImpact>0);
 assert.ok(fightAt(.747).spread<fightAt(.40).spread);
 assert.ok(fightAt(.81).spread>fightAt(.747).spread);
 for(let i=0;i<=1000;i++){const f=fightAt(i/1000);assert.ok(Number.isInteger(f.first)&&f.first>=0&&f.first<4);assert.ok(Number.isInteger(f.second)&&f.second>=0&&f.second<4);for(const k of ['portal','cross','fightOpacity','clash','charge','warmProjectile','coolProjectile','warmImpact','coolImpact','energyImpact','warmFlight','coolFlight'])assert.ok(f[k]>=0&&f[k]<=1);}
});
test('charge, opposing projectiles and final fist occur in sequence before portal',()=>{
 assert.equal(fightAt(.30).charge,0);assert.equal(fightAt(.49).charge,1);
 assert.equal(fightAt(.49).warmProjectile,0);assert.ok(fightAt(.56).warmProjectile>.9);
 assert.equal(fightAt(.56).coolProjectile,0);assert.ok(fightAt(.64).coolProjectile>.9);
 assert.equal(fightAt(.64).portal,0);assert.equal(fightAt(.747).first,2);assert.equal(fightAt(.747).second,2);assert.ok(fightAt(.75).clash>.9);
 assert.equal(fightAt(.768).portal,0);assert.equal(fightAt(.85).portal,1);
});
test('portal expands before revealing the command room and reverses deterministically',()=>{
 assert.equal(fightAt(.86).cross,0);let last=0;for(let i=860;i<=960;i++){const x=fightAt(i/1000).cross;assert.ok(x>=last);last=x;}
 assert.equal(fightAt(.96).cross,1);assert.equal(fightAt(.96).fightOpacity,0);
 const f=fightAt(.90);fightAt(.99);assert.deepEqual(fightAt(.90),f);
});
