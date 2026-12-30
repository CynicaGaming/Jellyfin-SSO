// The button on Jellyfin's sign-in page, and what follows after the provider.
(() => {
  const root = new URL('.', document.currentScript.src).href;
  const MESSAGES = {
    denied: 'You were not allowed to sign in.',
    expired: 'This sign-in has expired. Try again.',
    unreachable: "The sign-in provider can't be reached. Try again later.",
    failed: "You couldn't be signed in. Contact an administrator if it keeps happening.",
  };

  const style = document.createElement('style');
  style.textContent = `
    .signon-button { display: flex !important; align-items: center; justify-content: center; gap: .6em; box-sizing: border-box; width: 100%; margin: .35em 0 !important; padding: .95em 1em; border: 0; border-radius: .3em; font: inherit; font-weight: 600; line-height: 1.35; cursor: pointer; text-decoration: none; transition: filter .15s; }
    .signon-button:hover { filter: brightness(1.12); }
    .signon-button:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
    .visualLoginForm .signon-top { max-width: 27em; margin: 0 auto; }
    html:not(.layout-tv) .signon-only :is(.manualLoginForm, .visualLoginForm, .btnManual, .btnForgotPassword), .layout-tv .signon-top, .layout-tv .signon-password { display: none !important; }
    .signon-mine { margin: 2em auto; padding: 0 1em; }
    .signon-button[disabled] { opacity: .6; cursor: default; }
    .signon-button .material-icons { font-size: 1.4em; }
    .signon-button img { width: 1.4em; height: 1.4em; object-fit: contain; }
    .signon-note { margin: 0 0 1em; text-align: center; opacity: .8; }
    .readOnlyContent > .signon-note { margin: .7em 0; }
    .signon-note[role=alert] { padding: .8em 1em; border-radius: .3em; background: rgba(200, 60, 60, .25); opacity: 1; }
    .signon-or { display: flex; align-items: center; gap: 1em; margin: 1.6em 0; opacity: .7; }
    .signon-or::before, .signon-or::after { content: ''; flex: 1; height: 1px; background: currentColor; opacity: .35; }
    .signon-panel { box-sizing: border-box; width: 100%; max-width: 27em; margin: 0 auto; }
    /* Themes give the forms on this page a size of their own. */
    .signon-panel form, .signon-panel .inputContainer, .signon-panel button.block { box-sizing: border-box !important; width: 100% !important; max-width: none !important; margin-left: 0 !important; margin-right: 0 !important; }
    .signon-panel form { padding: 0 !important; }
    .signon-panel h1 { margin: 1em 0 .4em; text-align: center; overflow-wrap: anywhere; }
    .signon-busy .manualLoginForm, .signon-busy .visualLoginForm, .signon-busy .readOnlyContent { display: none !important; }
    .layout-tv .signon-button { display: none !important; }`;
  document.head.append(style);

  const make = (tag, more = {}, ...inside) => {
    const element = Object.assign(document.createElement(tag), more);
    element.append(...inside);
    return element;
  };
  /** Dark text on light colors. */
  const textOn = (color) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
    return r * 0.299 + g * 0.587 + b * 0.114 > 160 ? '#111' : '#fff';
  };
  const iconOf = (icon) => (/^(https?:|data:image\/)/.test(icon)
    ? make('img', { src: icon, alt: '' })
    : make('span', { className: `material-icons ${icon.replace(/[^a-z0-9_]/g, '')}`, ariaHidden: 'true' }));

  const RADIUS = { Square: '0', Rounded: '.3em', Pill: '3em' };
  function draw(look) {
    const color = /^#[0-9a-f]{6}$/i.test(look.color) ? look.color : '#5865f2';
    const button = make('a', { className: 'signon-button' }, look.icon ? iconOf(look.icon) : '', make('span', {}, look.text));
    if (look.url) button.href = look.url;
    button.style.cssText = look.fill === 'Outline' ? `color: ${color}; box-shadow: inset 0 0 0 2px ${color}` : `background: ${color}; color: ${textOn(color)}`;
    button.style.borderRadius = RADIUS[look.corners] ?? RADIUS.Rounded;
    return button;
  }
  /** Puts the button on a sign-in page: the real one, or the preview in the settings. */
  function place(page, look) {
    page.querySelectorAll('.signon-top, .signon-button, .signon-note, .signon-password').forEach((old) => old.remove());
    const content = page.querySelector('.readOnlyContent');
    page.classList.toggle('signon-only', look.hidePassword);
    if (look.hidePassword) {
      const back = make('button', { type: 'button', className: 'raised cancel block emby-button signon-password' }, 'Use a Password');
      back.addEventListener('click', () => {
        page.classList.remove('signon-only');
        back.remove();
      });
      content.prepend(draw(look), back);
    } else if (look.position === 'Above') {
      // Below the title of the form, and of the list of users that may be there instead: themes move those around.
      for (const first of ['.manualLoginForm .inputContainer', '#divUsers']) page.querySelector(first)?.before(make('div', { className: 'signon-top' }, draw(look), make('div', { className: 'signon-or' }, 'or')));
    } else {
      content.prepend(draw(look));
    }
  }
  window.JellyfinSSO = { place };

  /** Told once: what came back in the address is removed right away. */
  const outcome = () => {
    const url = new URL(location.href);
    const how = url.searchParams.get('signon');
    if (how) {
      url.searchParams.delete('signon');
      history.replaceState(history.state, '', url);
    }
    return how;
  };

  let look;
  async function show(page) {
    const how = outcome();
    look ??= await fetch(`${root}Button`).then((r) => (r.status === 200 ? r.json() : null)).catch(() => null);
    if (!look) {
      look = undefined;
      return;
    }
    if (!page.querySelector('.readOnlyContent')) return;
    place(page, look);
    if (how === 'done') return enter(page);
    if (MESSAGES[how]) tell(page, MESSAGES[how]);
  }
  const note = (text, isBad) => {
    const element = make('p', { className: 'signon-note' }, text);
    if (isBad) element.setAttribute('role', 'alert');
    return element;
  };

  const tell = (page, why) => page.querySelectorAll('.signon-button').forEach((button) => button.before(note(why, true)));

  /** Asks for the session, as this device. Jellyfin's own code then does what it does after a password. */
  async function enter(page, choice = {}) {
    page.classList.add('signon-busy');
    const panel = page.querySelector('.signon-panel') ?? page.firstElementChild.appendChild(make('div', { className: 'signon-panel' }));
    if (!panel.childElementCount) panel.append(make('h1', {}, 'Signing In'));
    const client = window.ApiClient;
    let result;
    try {
      result = await client.ajax({ type: 'POST', url: `${root}Session`, data: JSON.stringify(choice), contentType: 'application/json', dataType: 'json' });
    } catch (response) {
      const answer = await response?.json?.().catch(() => null);
      if (response?.status === 409) return ask(page, panel, answer);
      if (response?.status === 422 && panel.querySelector('form')) return complain(panel, answer?.detail);
      return leave(page, answer?.detail ?? MESSAGES.failed);
    }
    await client.onAuthenticated(client, result);
    panel.remove();
    page.classList.remove('signon-busy');
    window.Dashboard.onServerChanged(result.User.Id, result.AccessToken, client);
    window.Dashboard.navigate('home');
  }

  function leave(page, why) {
    page.classList.remove('signon-busy');
    page.querySelector('.signon-panel')?.remove();
    page.querySelectorAll('.signon-note').forEach((old) => old.remove());
    if (why) tell(page, why);
  }

  function complain(panel, why) {
    panel.querySelector('[role=alert]')?.remove();
    panel.querySelector('form').prepend(note(why ?? MESSAGES.failed, true));
    panel.querySelectorAll('button').forEach((button) => (button.disabled = false));
    const password = panel.querySelector('[type=password]');
    password.value = '';
    password.focus();
  }

  /** Only when it isn't clear which account: one with their name exists, or new ones can't be created. */
  function ask(page, panel, { name, canCreate }) {
    const go = (choice) => {
      panel.querySelectorAll('button').forEach((button) => (button.disabled = true));
      enter(page, choice);
    };
    // Jellyfin's own fields only become what they are when they come from HTML.
    panel.innerHTML = `
      <h1>Connect Your Account</h1>
      <form>
        <p class="signon-note"></p>
        <div class="inputContainer"><input is="emby-input" type="text" required label="Username" autocomplete="username" autocapitalize="off" /></div>
        <div class="inputContainer"><input is="emby-input" type="password" label="Password" autocomplete="current-password" /></div>
        <button is="emby-button" type="submit" class="raised button-submit block"><span>Connect Account</span></button>
        <div class="signon-new">
          <div class="signon-or">or</div>
          <button is="emby-button" type="button" class="raised block"><span></span></button>
        </div>
        <button is="emby-button" type="button" class="raised cancel block signon-cancel"><span>Cancel</span></button>
      </form>`;
    const fresh = panel.querySelector('.signon-new');
    const [username, password] = panel.querySelectorAll('input');
    if (canCreate) {
      // The free name is theirs with a number.
      username.value = name.replace(/-\d+$/, '');
      panel.querySelector('p').textContent = `The username ${username.value} is taken. If it's yours, enter its password this once.`;
      fresh.querySelector('span').textContent = `Create ${name} Instead`;
      fresh.querySelector('button').addEventListener('click', () => go({ Action: 'create' }));
    } else {
      panel.querySelector('p').textContent = 'Enter the username and password of your account here. You only need them this once.';
      fresh.remove();
    }
    panel.querySelector('form').addEventListener('submit', (event) => {
      event.preventDefault();
      go({ Action: 'connect', Username: username.value, Password: password.value });
    });
    panel.querySelector('.signon-cancel').addEventListener('click', () => leave(page));
  }

  /** On people's own profile: who can sign in to the account, which could be someone who once knew the password. */
  async function showConnection(page) {
    const client = window.ApiClient;
    const url = client.getUrl('SignOn/Mine');
    const whose = new URLSearchParams(location.hash.split('?')[1]).get('userId');
    if (whose && whose !== client.getCurrentUserId()) return;
    const mine = await client.ajax({ type: 'GET', url }).then((response) => (response?.status === 200 ? response.json() : null)).catch(() => null);
    page.querySelector('.signon-mine')?.remove();
    if (!mine) return;
    const button = make('button', { type: 'button', className: 'raised emby-button' }, 'Disconnect');
    const box = make('div', { className: 'readOnlyContent signon-mine' }, make('h2', { className: 'sectionTitle' }, 'Connected Account'), make('p', {}, `${mine.name} can sign in to this account with the button on the sign-in page. If that isn't you, disconnect it and change your password.`), button);
    button.addEventListener('click', () => window.Dashboard.confirm("You stay signed in here, and are signed out everywhere else. To connect again, you need this account's password. If you don't know it, ask an administrator to set one first.", 'Disconnect Account?', (isSure) => isSure && client.ajax({ type: 'DELETE', url }).then(() => box.remove(), () => window.Dashboard.alert('Not Disconnected'))));
    (page.querySelector('.padded-bottom-page') ?? page).append(box);
  }

  // In the settings, those put the button there.
  if (new URLSearchParams(location.search).has('signon-preview')) return;
  document.addEventListener('viewshow', ({ target }) => {
    if (target.id === 'loginPage') show(target);
    if (target.id === 'userProfilePage') showConnection(target);
  });
  const open = document.querySelector('#loginPage:not(.hide)');
  if (open) show(open);
})();
