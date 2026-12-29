import type {ActiveAccountNumber} from '@lib/accounts/types';
import type AppStateManager from '@appManagers/appStateManager';
import type {OverwatchEvent} from '@lib/scamGram/overwatchEvents';

export type OverwatchAlert = OverwatchEvent & {topicId: number};
export type OverwatchState = {
  since: number, // When this account last enabled Overwatch, in milliseconds.
  revision: number,
  pending: OverwatchAlert[],
  seen: Record<string, true>
};

export const emptyOverwatch: OverwatchState = {since: 0, revision: 0, pending: [], seen: {}};

export type OverwatchAction = {type: 'read' | 'reset'} | {type: 'enable', enabled: boolean} |
  {type: 'enqueue', since: number, alert: OverwatchAlert} | {type: 'finish', since: number, alert: OverwatchAlert};

const pair = ({peerId, userId}: OverwatchEvent) => peerId + ':' + userId;
export function hasOverwatchPair(state: OverwatchState, event: OverwatchEvent) {
  const key = pair(event);
  return !!state.seen[key] || state.pending.some((item) => pair(item) === key);
}

export function sameOverwatchAlert(a: OverwatchAlert | undefined, b: OverwatchAlert | undefined) {
  return !!a && !!b && a.peerId === b.peerId && a.userId === b.userId && a.mid === b.mid;
}

export function nextOverwatchState(state: OverwatchState, action: OverwatchAction): OverwatchState {
  const revision = state.revision + 1;
  switch(action.type) {
    case 'read': return state;
    case 'enable':
      if(!!state.since === action.enabled) return state;
      return {...state, revision, since: action.enabled ? Date.now() : 0};
    case 'reset':
      if(!Object.keys(state.seen).length) return state;
      return {...state, revision, seen: {}};
    case 'enqueue': {
      const {alert} = action;
      if(!state.since || action.since !== state.since || alert.date < Math.floor(state.since / 1000) ||
        hasOverwatchPair(state, alert)) return state;
      return {...state, revision, pending: [...state.pending, alert]};
    }
    case 'finish':
      if(!state.since || action.since !== state.since || !sameOverwatchAlert(state.pending[0], action.alert)) return state;
      return {...state, revision, pending: state.pending.slice(1), seen: {...state.seen, [pair(action.alert)]: true}};
  }
}

// Keep the queue in Web K's normal account storage, including when a passcode protects it.
// Dedicated workers may overlap, so read the persisted value inside the same lock as the write.
function updateOverwatchState(manager: AppStateManager, account: ActiveAccountNumber, action: OverwatchAction): Promise<OverwatchState> {
  const apply = async(state: OverwatchState = emptyOverwatch) => {
    const next = nextOverwatchState(state, action);
    if(next !== state) await manager.pushToState('scamGramOverwatch', next);
    return next;
  };
  if(navigator.locks) {
    return navigator.locks.request('scamgram-overwatch-store-' + account, async() => {
      const stored = await manager.storage.get('scamGramOverwatch', false);
      const local = (await manager.getState()).scamGramOverwatch;
      // AppStorage may still be flushing this worker's latest revision.
      return apply(stored && stored.revision >= (local?.revision ?? 0) ? stored : local);
    });
  }
  return manager.getState().then((state) => apply(state.scamGramOverwatch));
}

export function createOverwatchManager(manager: AppStateManager, account: ActiveAccountNumber) {
  return {update: (action: OverwatchAction) => updateOverwatchState(manager, account, action)};
}
