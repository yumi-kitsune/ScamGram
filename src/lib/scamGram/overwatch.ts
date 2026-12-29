import {bindManagersToSession} from '@lib/accounts/bindManagersToAccount';
import {getAccountSession, isSessionLeaving, type AccountSession} from '@lib/accounts/getCurrentAccount';
import type {AppManagers} from '@lib/managers';
import rootScope from '@lib/rootScope';
import {mountOverwatchAlert} from '@components/scamGram/overwatchAlert';
// Keep Address available in open tabs after Pages replaces the previous build's files.
import {addressOverwatchAlert, type OverwatchReplyError} from '@components/scamGram/overwatchReply';
import {getScamTopicId, isScamIndexLive, loadScamIndex} from '@lib/scamGram/index';
import {subscribeOverwatchEvents, type OverwatchEvent} from '@lib/scamGram/overwatchEvents';
import {hasOverwatchPair, sameOverwatchAlert, type OverwatchAction, type OverwatchAlert, type OverwatchState} from '@lib/scamGram/overwatchState';

type AccountWatch = {
  session: AccountSession,
  managers: AppManagers,
  state?: OverwatchState,
  ready?: Promise<void>,
  stopEvents?: () => void,
  panel?: ReturnType<typeof mountOverwatchAlert>,
  busy?: boolean,
  error?: OverwatchReplyError
};

let active: AccountWatch | undefined;
let changes: BroadcastChannel | undefined;
const listeners = new Set<() => void>();
const current = (watch?: AccountWatch): watch is AccountWatch => !!watch && active === watch && !isSessionLeaving(watch.session);

export function getOverwatchSettings() {
  return active?.state && {enabled: !!active.state.since};
}

export function subscribeOverwatch(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function present(watch: AccountWatch) {
  if(!current(watch)) return;
  const {state} = watch;
  const alert = state?.since && state.pending[0];
  if(!alert) {
    watch.panel?.destroy();
    watch.panel = undefined;
    return;
  }
  (watch.panel ??= mountOverwatchAlert()).show(alert, state.pending.length, !!watch.busy, watch.error,
    () => void handle(watch, alert, true), () => void handle(watch, alert, false));
}

async function apply(watch: AccountWatch | undefined, action: OverwatchAction) {
  if(!current(watch)) return;
  const state = await watch.managers.scamGramOverwatch.update(action);
  if(!current(watch) || state.revision <= (watch.state?.revision ?? -1)) return;
  if(watch.state?.since !== state.since || !sameOverwatchAlert(state.pending[0], watch.state?.pending[0])) {
    watch.busy = false;
    watch.error = undefined;
  }
  watch.state = state;
  if(state.since && !watch.stopEvents) listen(watch);
  if(!state.since && watch.stopEvents) {
    watch.stopEvents();
    watch.stopEvents = undefined;
  }
  if(action.type !== 'read') changes?.postMessage(watch.session.accountNumber);
  present(watch);
  listeners.forEach((listener) => listener());
}

export function setOverwatchEnabled(enabled: boolean) {
  return apply(active, {type: 'enable', enabled});
}

export function resetOverwatchSeen() {
  return apply(active, {type: 'reset'});
}

async function receive(watch: AccountWatch, event: OverwatchEvent) {
  if(!watch.state) await watch.ready;
  const {state} = watch;
  if(!current(watch) || !state?.since || event.date < Math.floor(state.since / 1000) || hasOverwatchPair(state, event)) return;
  const {since} = state;
  if(!isScamIndexLive()) await loadScamIndex();
  const topicId = getScamTopicId(event.userId);
  if(current(watch) && watch.state?.since === since && topicId) {
    await apply(watch, {type: 'enqueue', since, alert: {...event, topicId}});
  }
}

function listen(watch: AccountWatch) {
  watch.stopEvents = subscribeOverwatchEvents((event) => { void receive(watch, event).catch(console.warn); });
}

async function handle(watch: AccountWatch, alert: OverwatchAlert, address: boolean) {
  const since = watch.state?.since;
  if(!since) return;
  const pending = () => current(watch) && watch.state?.since === since && sameOverwatchAlert(watch.state.pending[0], alert);
  if(watch.busy || !pending()) return;
  watch.busy = true;
  watch.error = undefined;
  present(watch);
  const act = async() => {
    await apply(watch, {type: 'read'});
    if(!pending()) return;
    if(address) {
      await loadScamIndex();
      if(!pending()) return;
      const topicId = getScamTopicId(alert.userId);
      const result = topicId ? await addressOverwatchAlert({...alert, topicId}, pending) : 'unavailable';
      if(!pending()) return;
      if(result !== 'ready') {
        watch.error = result;
        return;
      }
    }
    await apply(watch, {type: 'finish', since, alert});
  };
  try {
    // Two tabs may display the same alert. Recheck it inside the lock before touching either composer.
    if(navigator.locks) await navigator.locks.request('scamgram-overwatch-action-' + watch.session.accountNumber, act);
    else await act();
  } catch(err) {
    if(pending()) watch.error = 'unavailable';
  } finally {
    if(pending()) {
      watch.busy = false;
      present(watch);
    }
  }
}

export function startOverwatch() {
  const clear = () => {
    active?.stopEvents?.();
    active?.panel?.destroy();
    active = undefined;
    listeners.forEach((listener) => listener());
  };
  const open = () => {
    clear();
    // Locking also fires account_switched, with the session ended until unlock.
    const session = getAccountSession();
    if(isSessionLeaving(session)) return;
    const watch: AccountWatch = {session, managers: bindManagersToSession(rootScope.managers)};
    active = watch;
    listen(watch);
    watch.ready = apply(watch, {type: 'read'}).catch(console.warn);
  };
  const refresh = () => {
    if(active) void apply(active, {type: 'read'}).catch(console.warn);
  };
  const logout = ({accountNumber}: {accountNumber?: number}) => {
    if(!accountNumber || active?.session.accountNumber === accountNumber) clear();
  };
  if(typeof BroadcastChannel !== 'undefined') {
    changes = new BroadcastChannel('scamgram-overwatch');
    changes.onmessage = ({data}) => { if(active?.session.accountNumber === data) refresh(); };
  }
  window.addEventListener('focus', refresh);
  rootScope.addEventListener('account_switched', open);
  rootScope.addEventListener('logging_out', logout);
  open();
  const stop = () => {
    clear();
    changes?.close();
    changes = undefined;
    window.removeEventListener('focus', refresh);
    rootScope.removeEventListener('account_switched', open);
    rootScope.removeEventListener('logging_out', logout);
  };
  if(import.meta.hot) import.meta.hot.dispose(stop);
  return stop;
}
