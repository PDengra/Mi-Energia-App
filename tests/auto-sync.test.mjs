import {test} from 'node:test';import assert from 'node:assert/strict';import {autoSyncDecision} from '../docs/auto-sync-v7.js';
const base={enabled:true,configured:true,visible:true,busy:false,demo:false,hasToken:true,hasAccount:true,expiresAt:900000,now:100000,lastAttempt:0};
test('foreground with authorized session syncs automatically',()=>assert.equal(autoSyncDecision(base),'sync'));
test('missing or expired authorization requires user gesture, never background popup',()=>{assert.equal(autoSyncDecision({...base,hasToken:false}),'authorize');assert.equal(autoSyncDecision({...base,expiresAt:99999}),'authorize');assert.equal(autoSyncDecision({...base,hasAccount:false}),'authorize')});
test('not in background or demo, while busy or with duplicate immediate event',()=>{for(const opts of [{visible:false},{busy:true},{demo:true},{lastAttempt:99999}])assert.equal(autoSyncDecision({...base,...opts}),'wait')});
test('respects disabled settings and incomplete setup',()=>{assert.equal(autoSyncDecision({...base,enabled:false}),'disabled');assert.equal(autoSyncDecision({...base,configured:false}),'unconfigured')});
