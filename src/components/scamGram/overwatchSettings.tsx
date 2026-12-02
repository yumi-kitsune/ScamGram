import {createSignal, onCleanup} from 'solid-js';
import Button from '@components/buttonTsx';
import CheckboxFieldTsx from '@components/checkboxFieldTsx';
import Row from '@components/rowTsx';
import Section from '@components/section';
import {toastNew} from '@components/toast';
import {i18n, type LangPackKey} from '@lib/langPack';
import {getOverwatchSettings, resetOverwatchSeen, setOverwatchEnabled, subscribeOverwatch} from '@lib/scamGram/overwatch';

export default function OverwatchSettings(props: {title: LangPackKey, resetTitle: LangPackKey}) {
  const enabled = createSignal(getOverwatchSettings()?.enabled);
  const refresh = () => enabled[1](getOverwatchSettings()?.enabled);
  const [busy, setBusy] = createSignal(false);
  const unsubscribe = subscribeOverwatch(refresh);
  let active = true;
  onCleanup(() => {
    active = false;
    unsubscribe();
  });

  const save = async(action: () => Promise<void>, reset = false) => {
    if(busy()) return;
    setBusy(true);
    try {
      await action();
      if(active && reset) toastNew({langPackKey: 'ScamGram.Overwatch.ResetDone'});
    } catch(err) {
      if(active) toastNew({langPackKey: 'Error.AnError'});
    } finally {
      if(active) {
        refresh();
        setBusy(false);
      }
    }
  };

  return (
    <Section caption="ScamGram.Overwatch.Info">
      <Row>
        <Row.CheckboxFieldToggle>
          <CheckboxFieldTsx
            toggle
            signal={enabled}
            disabled={enabled[0]() === undefined || busy()}
            onChange={(checked) => save(() => setOverwatchEnabled(checked))}
          />
        </Row.CheckboxFieldToggle>
        <Row.Title>{i18n(props.title)}</Row.Title>
      </Row>
      <Button
        primaryTransparent
        text={props.resetTitle}
        disabled={enabled[0]() === undefined || busy()}
        onClick={() => save(resetOverwatchSeen, true)}
      />
    </Section>
  );
}
