import type MTProtoMessagePort from '@lib/mainWorker/mainMessagePort';
import appManagersManager from '@appManagers/appManagersManager';
import callbackify from '@helpers/callbackify';
import {loadRuntimeApiCredentials, usePersonalApiCredentials} from '@lib/scamGram/runtimeApiCredentials';

type WorkerPort = MTProtoMessagePort<false>;
type WorkerListeners = Parameters<WorkerPort['addMultipleEventsListeners']>[0];

export default function registerWorkerListeners(port: WorkerPort, listeners: WorkerListeners & Required<Pick<WorkerListeners, 'state'>>) {
  usePersonalApiCredentials();
  const receiveState = listeners.state;
  port.addMultipleEventsListeners({
    ...listeners,
    state: async(...args) => {
      // A returning tab may have corrected its credentials. Manager startup itself waits for this state.
      if(await loadRuntimeApiCredentials() && appManagersManager.areManagersCreated) {
        callbackify(appManagersManager.getManagersByAccount(), (accounts) => {
          Object.values(accounts).forEach(({networkerFactory}) => networkerFactory.unsetConnectionInited());
        });
      }
      return receiveState(...args);
    }
  });
}
