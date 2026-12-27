import test from 'node:test';
import assert from 'node:assert/strict';
import {outfitMoods,normalizedMood} from '../lib/outfit-moods';
test('mood preferences are bounded, multi-select, canonical and free-text without inferring an occasion',()=>{
 assert.equal(outfitMoods.length,14);
 assert.deepEqual(normalizedMood({moods:['깔끔함','가벼움'],moodNote:'  정장은 싫지만 포인트는 조금  '}),{moods:['가벼움','깔끔함'],moodNote:'정장은 싫지만 포인트는 조금'});
 assert.deepEqual(normalizedMood({}),{moods:[],moodNote:''});
 for(const invalid of [{moods:['unknown']},{moods:['가벼움','가벼움']},{moods:'가벼움'},{moodNote:1},{moodNote:'x'.repeat(501)}])assert.throws(()=>normalizedMood(invalid as never));
});
