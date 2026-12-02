import {parseApiHash, parseApiId} from '@lib/scamGram/apiCredentials';
import '@components/scamGram/telegramApiSetup.scss';

export function showTelegramApiSetup(onSave: (apiId: string, apiHash: string) => void | Promise<void>): Promise<void> {
  // The setup screen runs before the client imports its styles, language pack, or Telegram workers.
  const screen = document.createElement('main');
  screen.className = 'sg-api-setup';
  screen.setAttribute('aria-labelledby', 'sg-api-title');
  screen.innerHTML = `
    <div class="sg-api-card">
      <div class="sg-api-brand"><img src="assets/img/logo.svg" alt="" width="32" height="32">ScamGram</div>
      <h1 id="sg-api-title" tabindex="-1">Set up ScamGram</h1>
      <div id="sg-api-intro">
        <p>ScamGram needs your own Telegram API ID and API hash to connect. You only need to enter them once in this browser.</p>
        <button class="sg-api-text" id="sg-api-why" type="button" aria-expanded="false" aria-controls="sg-api-about">Why do you need this?</button>
        <div class="sg-api-note" id="sg-api-about" hidden>
          <p>Our shared API credentials were abused, so each person now uses their own. Your browser connects directly to Telegram. ScamGram’s maintainers do not receive your API credentials or your Telegram account data.</p>
          <p>ScamGram is open source and runs entirely on your device. We welcome community review of the code.</p>
        </div>
        <ol>
          <li>Sign in to Telegram’s developer portal with your phone number, including the country code. Look for the sign-in code in your Telegram app.</li>
          <li>Open <strong>API development tools</strong>. If you already have an application, open it. Otherwise, enter an app title and short name, choose <strong>Web</strong> as the platform, and create the application.</li>
        </ol>
        <a class="sg-api-primary" href="https://my.telegram.org/apps" target="_blank" rel="noopener noreferrer" aria-describedby="sg-api-tab">Open Telegram developer portal</a>
        <small id="sg-api-tab">Opens in a new tab. Return here with your API ID and hash.</small>
        <button class="sg-api-secondary" id="sg-api-skip" type="button">I already have my API credentials</button>
      </div>
      <form id="sg-api-form" novalidate hidden>
        <p>In Telegram’s <strong>API development tools</strong>, open your application and copy both values from its configuration.</p>
        <label for="sg-api-id">API ID</label>
        <input id="sg-api-id" dir="ltr" type="text" inputmode="numeric" autocomplete="off" spellcheck="false" aria-describedby="sg-api-id-hint" required>
        <small id="sg-api-id-hint">The number shown as <code>App api_id</code>.</small>
        <label for="sg-api-hash">API hash</label>
        <input id="sg-api-hash" dir="ltr" type="password" autocomplete="off" autocapitalize="none" spellcheck="false" aria-describedby="sg-api-hash-hint" required>
        <small id="sg-api-hash-hint">The 32-character value shown as <code>App api_hash</code>.</small>
        <p id="sg-api-error" role="alert"></p>
        <button class="sg-api-primary" type="submit">Save and continue</button>
        <button class="sg-api-secondary" id="sg-api-back" type="button">Back</button>
      </form>
    </div>`;

  const title = screen.querySelector<HTMLElement>('h1');
  const intro = screen.querySelector<HTMLElement>('#sg-api-intro');
  const form = screen.querySelector('form');
  const id = form.querySelector<HTMLInputElement>('#sg-api-id');
  const hash = form.querySelector<HTMLInputElement>('#sg-api-hash');
  const error = form.querySelector<HTMLElement>('#sg-api-error');
  const why = intro.querySelector<HTMLButtonElement>('#sg-api-why');
  const about = intro.querySelector<HTMLElement>('#sg-api-about');
  const back = form.querySelector<HTMLButtonElement>('#sg-api-back');
  const save = form.querySelector<HTMLButtonElement>('[type=submit]');

  why.onclick = () => {
    about.hidden = !about.hidden;
    why.setAttribute('aria-expanded', String(!about.hidden));
  };

  const showForm = (show: boolean) => {
    intro.hidden = show;
    form.hidden = !show;
    title.textContent = show ? 'Enter your API credentials' : 'Set up ScamGram';
    screen.scrollTop = 0;
    title.focus({preventScroll: true});
  };
  const portal = intro.querySelector('a');
  portal.onclick = () => showForm(true);
  portal.onauxclick = (event) => { if(event.button === 1) showForm(true); };
  intro.querySelector<HTMLButtonElement>('#sg-api-skip').onclick = () => showForm(true);
  back.onclick = () => showForm(false);

  const invalid = (input: HTMLInputElement, message: string) => {
    input.setAttribute('aria-invalid', 'true');
    input.setAttribute('aria-describedby', 'sg-api-error ' + input.id + '-hint');
    error.textContent = message;
    input.focus();
  };
  form.oninput = () => {
    for(const input of [id, hash]) {
      input.removeAttribute('aria-invalid');
      input.setAttribute('aria-describedby', input.id + '-hint');
    }
    error.textContent = '';
  };

  document.body.append(screen);
  title.focus({preventScroll: true});
  return new Promise((resolve) => {
    form.onsubmit = async(event) => {
      event.preventDefault();
      if(save.disabled) return;
      if(parseApiId(id.value) === undefined) return invalid(id, 'Enter the numeric App api_id from Telegram.');
      if(parseApiHash(hash.value) === undefined) return invalid(hash, 'Enter the 32 hexadecimal characters from App api_hash.');
      back.disabled = save.disabled = true;
      try {
        await onSave(id.value, hash.value);
        form.reset();
        screen.remove();
        resolve();
      } catch(err) {
        error.textContent = 'ScamGram couldn’t save your credentials. Allow site storage in this browser, then try again.';
        back.disabled = save.disabled = false;
      }
    };
  });
}
