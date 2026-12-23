// Foreground-only synchronization. Never open an OAuth popup automatically.
export function autoSyncDecision({enabled,configured,visible,busy,demo,hasToken,hasAccount,expiresAt,lastAttempt=0,now=Date.now()}){
 if(!enabled)return 'disabled';
 if(!configured)return 'unconfigured';
 if(!visible||busy||demo)return 'wait';
 if(!hasToken||!hasAccount||expiresAt<=now)return 'authorize';
 if(lastAttempt&&now-lastAttempt<15000)return 'wait';
 return 'sync';
}
