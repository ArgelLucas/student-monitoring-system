import test from 'node:test';
import assert from 'node:assert/strict';
import {runId,validateEvents,missionState,canReview,isOfficeRun,missionProfile} from '../supabase/functions/nexus-api/contract.mjs';
const event=(state,agent='orchestrator')=>({at:'2026-11-30T09:00:00Z',agent,state,detail:'synthetic'});
const success={status:'completed',conclusion:'success'};
test('invalid IDs cannot enter GitHub paths',()=>{for(const x of ['1/../../x','1',0,-1,1.2,null,Infinity])assert.throws(()=>runId(x));assert.equal(runId(46393963744),46393963744);});
test('only exact trial workflow and branch',()=>{assert.equal(isOfficeRun({path:'.github/workflows/nexus-office.yml',head_branch:'main'}),true);assert.equal(isOfficeRun({path:'.github/workflows/other.yml',head_branch:'main'}),false);assert.equal(isOfficeRun({path:'.github/workflows/nexus-office.yml',head_branch:'feature'}),false);});
test('event validation rejects malformed data',()=>{assert.deepEqual(validateEvents([event('running')]),[event('running')]);for(const x of [[],[event('running','fake')],[event('unknown')],[{...event('running'),at:'bad'}],[{...event('running'),detail:'x'.repeat(5001)}]])assert.throws(()=>validateEvents(x));});
test('green CI is not an approved remediation',()=>{const blocked=[event('running'),event('blocked')];assert.equal(missionState(blocked),'blocked');assert.equal(canReview(success,blocked,'acknowledge'),false);assert.equal(canReview(success,blocked,'reject'),true);assert.equal(canReview(success,[event('awaiting_human_review')],'acknowledge'),true);assert.equal(canReview({status:'in_progress'},[event('awaiting_human_review')],'acknowledge'),false);assert.equal(canReview({...success,conclusion:'failure'},[event('awaiting_human_review')],'acknowledge'),false);});

test('mission catalog rejects arbitrary inputs',()=>{for(const id of ['overnight','hardened','audit'])assert.equal(missionProfile(id),id);assert.equal(missionProfile(),'overnight');for(const bad of ['shell','../','',null,{},1])assert.throws(()=>missionProfile(bad));});
