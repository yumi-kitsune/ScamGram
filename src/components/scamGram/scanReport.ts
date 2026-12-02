import Button from '@components/button';
import {getAppWindow} from '@helpers/appWindow';
import {canWriteClipboardItem, writeClipboardItem} from '@helpers/clipboard';
import type {Middleware} from '@helpers/middleware';
import noop from '@helpers/noop';
import I18n, {i18n} from '@lib/langPack';
import type {formatMemberScanReport} from '@lib/scamGram/memberScanReport';

type ScanReport = ReturnType<typeof formatMemberScanReport>;

// Begin the write during the Scan mode tap. WebKit accepts a promised Blob while Telegram loads the roster.
async function copyOnScan(ready: Promise<ScanReport>, isCurrent: Middleware) {
  const text = ready.then((report) => {
    if(!isCurrent() || !report.flaggedCount) throw new Error('No active report to copy');
    return report.text;
  });
  if(canWriteClipboardItem('text/plain')) {
    const data = text.then((value) => new Blob([value], {type: 'text/plain'}));
    // A browser can refuse the write before consuming the promised data.
    void data.catch(noop);
    return writeClipboardItem({'text/plain': data});
  }

  const value = await text;
  if(isCurrent()) await getAppWindow().navigator.clipboard.writeText(value);
}

export default async function mountScanReport(bar: HTMLElement, result: Promise<ScanReport>, isCurrent: Middleware) {
  // Release a pending clipboard write even if the group request is still waiting for a connection.
  const cancelled = new Promise<never>((_, reject) => isCurrent.onClean(() => reject(new Error('Scan closed'))));
  const ready = Promise.race([result, cancelled]);
  const autoCopied = copyOnScan(ready, isCurrent).then(() => true, () => false);
  const report = await ready;
  if(!isCurrent()) return;

  const panel = document.createElement('div');
  panel.className = 'scamgram-scan-report';
  const copy = Button('btn-transparent', {text: 'ScamGram.CopyReport'});
  const feedback = document.createElement('span');
  feedback.setAttribute('role', 'status');
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  summary.append(i18n('ScamGram.ViewReport'), ' · ', i18n('ScamGram.ReportFlagged', [report.flaggedCount]));
  const field = document.createElement('textarea');
  field.readOnly = true;
  field.dir = 'auto';
  field.rows = 5;
  field.setAttribute('aria-label', I18n.format('ScamGram.ScanReport', true));
  field.value = report.text;
  details.append(summary, field);
  panel.append(copy, feedback, details);
  bar.append(panel);
  isCurrent.onClean(() => panel.remove());

  const showResult = (copied: boolean) => {
    feedback.replaceChildren(i18n(copied ? 'ScamGram.ReportCopied' : 'ScamGram.CopyManually'));
    if(!copied) details.open = true;
  };
  let attempt = 0;
  copy.addEventListener('click', async() => {
    const currentAttempt = ++attempt;
    try {
      await getAppWindow().navigator.clipboard.writeText(report.text);
      if(isCurrent() && currentAttempt === attempt) showResult(true);
    } catch(err) {
      if(!isCurrent() || currentAttempt !== attempt) return;
      showResult(false);
      field.focus();
      field.select();
      field.setSelectionRange(0, field.value.length);
    }
  });
  const copied = await autoCopied;
  if(isCurrent() && !attempt && report.flaggedCount) showResult(copied);
}
