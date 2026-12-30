import { drawBoard, readHex, remember } from './configurationpage?name=SingleSignOnColor.js';

const ID = '6f0f2c0e-7d0b-4b52-9a55-2d3f6c1c8a7e';

/** The open tab, for the way back from someone's page. */
let tab = 'soSettings';

export default function (view, params) {
  const $ = (id) => view.querySelector(`#${id}`);
  const api = window.ApiClient;
  const { Dashboard } = window;
  const page = (user) => `configurationpage?name=SingleSignOn${user ? `&user=${user}` : ''}`;
  const FIELDS = { soAddress: 'ServerAddress', soIssuer: 'IssuerUrl', soClient: 'ClientId', soSecret: 'ClientSecret', soText: 'ButtonText', soIcon: 'ButtonIcon', soColor: 'ButtonColor', soFill: 'ButtonFill', soCorners: 'ButtonCorners', soPosition: 'ButtonPosition' };
  // As in Jellyfin's own user settings.
  const PERMISSIONS = { EnableRemoteAccess: 'Remote Access', EnableContentDownloading: 'Downloads', EnableVideoPlaybackTranscoding: 'Video Transcoding', EnableSyncPlay: 'SyncPlay', EnableSharedDeviceControl: 'Control Shared Devices', EnableLiveTvAccess: 'Live TV', EnableLiveTvManagement: 'Manage Live TV Recordings', EnableCollectionManagement: 'Manage Collections', EnableSubtitleManagement: 'Manage Subtitles', EnableContentDeletion: 'Delete Media' };

  const address = () => $('soAddress').value.trim().replace(/\/+$/, '').replace(/\/web$/, '');
  const drawRedirect = () => {
    $('soRedirect').textContent = `${address()}/SignOn/Callback`;
    $('soLogout').textContent = `${address()}/SignOn/Logout`;
  };
  let saved = {};
  /** It is never sent back here. Another provider needs another one. */
  const drawSecret = () => {
    const isKept = saved.HasClientSecret && $('soIssuer').value.trim() === saved.IssuerUrl;
    $('soSecret').required = !isKept;
    $('soSecret').placeholder = isKept ? 'Saved. Enter a new one to replace it.' : '';
  };
  const drawNew = () => {
    $('soNew').classList.toggle('hide', !$('soCreate').checked);
  };

  // ---------- The icon ----------

  const isImage = (icon) => /^(https?:|data:image\/)/.test(icon);
  const nameOf = (icon) => icon.split('_').filter(Boolean).map((word) => word[0].toUpperCase() + word.slice(1)).join(' ');
  /** Every Material icon that this version of Jellyfin comes with, from its own styles. */
  const getIcons = () => {
    const found = new Set();
    for (const sheet of document.styleSheets) {
      try {
        for (const { selectorText } of sheet.cssRules) for (const [, name] of selectorText?.matchAll(/\.material-icons\.(\w+)::?before/g) ?? []) found.add(name);
      } catch {
        // A theme from another website, which can't be read.
      }
    }
    return [...found].sort();
  };
  const face = (icon) => {
    const element = document.createElement('span');
    element.className = `material-icons ${icon}`;
    element.setAttribute('aria-hidden', 'true');
    return element;
  };
  const label = (text) => Object.assign(document.createElement('span'), { textContent: text });
  /** The real sign-in page in the preview, with the theme of this server, once it is there. */
  const signInPage = () => {
    try {
      return $('soFrame').contentWindow.JellyfinSSO && $('soFrame').contentDocument.querySelector('#loginPage:not(.hide)');
    } catch {
      return null; // A proxy that doesn't allow frames.
    }
  };
  /** Zooms in on the form and its buttons, wherever the theme puts them. */
  function fitPreview(page) {
    const [box, frame] = [$('soFrameBox'), $('soFrame')];
    const parts = [...page.firstElementChild.querySelectorAll('*')].map((part) => part.getBoundingClientRect()).filter(({ width, height }) => width && height);
    if (!parts.length || !box.clientWidth) return;
    const margin = 32;
    const left = Math.max(0, Math.min(...parts.map((part) => part.left)) - margin);
    const top = Math.max(0, Math.min(...parts.map((part) => part.top)) - margin);
    const right = Math.min(frame.clientWidth, Math.max(...parts.map((part) => part.right)) + margin);
    const scale = Math.min(1, box.clientWidth / (right - left));
    box.style.height = `${(Math.max(...parts.map((part) => part.bottom)) + margin - top) * scale}px`;
    frame.style.transform = `translate(${(box.clientWidth - (left + right) * scale) / 2}px, ${-top * scale}px) scale(${scale})`;
    frame.style.opacity = 1;
  }
  function openPreview() {
    if ($('soFrame').src) return;
    $('soFrame').src = '?signon-preview#/login';
    let [tries, wasThere] = [0, false];
    // Goes on, because fonts, pictures and animations of the theme come later.
    const timer = setInterval(() => {
      const page = signInPage();
      if (!view.isConnected || (!page && ++tries > 100)) clearInterval(timer);
      if (page) {
        if (!wasThere) drawPreview();
        wasThere = true;
        fitPreview(page);
      } else if (tries > 100) {
        $('soFrameBox').classList.add('hide');
        $('soPreview').classList.remove('hide');
      }
    }, 150);
  }
  const drawPreview = () => {
    const look = {
      text: $('soText').value, icon: $('soIcon').value, color: $('soColor').value, fill: $('soFill').value, corners: $('soCorners').value,
      position: $('soPosition').value, hidePassword: $('soHidePassword').checked,
    };
    window.JellyfinSSO?.place($('soPreview'), look);
    const real = signInPage();
    if (real) {
      $('soFrame').contentWindow.JellyfinSSO.place(real, look);
      fitPreview(real);
    }
    $('soPositionBox').classList.toggle('hide', $('soHidePassword').checked);
  };
  /** An icon's name, a link to an image, or nothing. */
  function pick(icon, hasImage = isImage(icon)) {
    $('soIcon').value = icon;
    $('soImageBox').classList.toggle('hide', !hasImage);
    $('soImage').required = hasImage;
    if (hasImage) $('soImage').value = icon;
    $('soPick').replaceChildren(face(hasImage ? 'image' : icon || 'block'), label(hasImage ? 'Custom Image' : icon ? nameOf(icon) : 'No Icon'), face('arrow_drop_down'));
    drawPreview();
  }
  function openIcons(isOpen) {
    $('soIcons').classList.toggle('hide', !isOpen);
    $('soPick').setAttribute('aria-expanded', isOpen);
    if (!isOpen) return;
    const now = $('soImageBox').classList.contains('hide') ? $('soIcon').value : 'image:';
    if (!$('soOptions').childElementCount) {
      $('soOptions').append(...[['', 'No Icon', 'block'], ['image:', 'Custom Image', 'image'], ...getIcons().map((icon) => [icon, nameOf(icon), icon])].map(([value, name, icon]) => {
        const option = Object.assign(document.createElement('button'), { type: 'button', value });
        option.setAttribute('role', 'option');
        option.append(face(icon), label(name));
        return option;
      }));
    }
    $('soFind').value = '';
    find();
    for (const option of $('soOptions').children) option.setAttribute('aria-selected', option.value === now);
    $('soFind').focus();
    $('soOptions').querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
  }
  const find = () => {
    const words = $('soFind').value.toLowerCase().split(/[\s_]+/);
    for (const option of $('soOptions').children) option.classList.toggle('hide', !words.every((word) => option.lastChild.textContent.toLowerCase().includes(word)));
  };
  function iconKeys(event) {
    const shown = [...$('soOptions').querySelectorAll('button:not(.hide)')];
    const at = shown.indexOf(document.activeElement);
    if (event.key === 'Escape') {
      openIcons(false);
      $('soPick').focus();
    } else if (event.key === 'ArrowDown') shown[at + 1]?.focus();
    else if (event.key === 'ArrowUp') (shown[at - 1] ?? $('soFind')).focus();
    else if (event.key === 'Enter' && at < 0) shown[0]?.click();
    else return;
    event.preventDefault();
    event.stopPropagation();
  }

  // ---------- The color ----------

  function pickColor(color) {
    $('soColor').value = color;
    $('soPickColor').style.setProperty('--picked', color);
    $('soPickColor').children[1].textContent = color;
    drawPreview();
  }
  function openColor(isOpen) {
    const wasOpen = !$('soBoard').classList.contains('hide');
    $('soBoard').classList.toggle('hide', !isOpen);
    $('soPickColor').setAttribute('aria-expanded', isOpen);
    if (isOpen) drawBoard($('soBoard'), $('soColor').value, pickColor);
    else if (wasOpen) remember($('soColor').value);
  }
  function colorKeys(event) {
    if (event.key === 'Escape') {
      openColor(false);
      $('soPickColor').focus();
    } else if (event.key !== 'Enter' || event.target.tagName !== 'INPUT') return;
    event.preventDefault(); // Enter would save the whole form.
    event.stopPropagation();
  }

  // ---------- Libraries, permissions and people ----------

  /** One switch per entry of [value, name, whether it is on]. */
  const drawSwitches = (box, entries) => box.replaceChildren(...entries.map(([value, name, checked]) => {
    const row = document.createElement('label');
    row.innerHTML = '<input is="emby-checkbox" type="checkbox" /><span></span>';
    row.querySelector('span').textContent = name;
    Object.assign(row.querySelector('input'), { value, checked });
    return row;
  }));

  /** The libraries and permissions, for new accounts and for one that exists. */
  async function drawAccess(box, values) {
    const { Items } = await api.getJSON(api.getUrl('Library/MediaFolders', { IsHidden: false }));
    box.innerHTML = `<h3 class="checkboxListLabel">Library Access</h3>
      <div class="checkboxList paperList so-list"><div class="checkboxList so-all"></div><div class="checkboxList so-libraries"></div></div>
      <h3 class="checkboxListLabel">Permissions</h3>
      <div class="checkboxList paperList so-list so-permissions"></div>`;
    const [all, libraries] = ['.so-all', '.so-libraries'].map((name) => box.querySelector(name));
    const picked = values.EnabledFolders.map((id) => id.replaceAll('-', ''));
    drawSwitches(all, [['EnableAllFolders', 'All Libraries', values.EnableAllFolders]]);
    drawSwitches(libraries, Items.map(({ Id, Name }) => [Id, Name, picked.includes(Id)]));
    drawSwitches(box.querySelector('.so-permissions'), Object.entries(PERMISSIONS).map(([key, name]) => [key, name, values[key]]));
    const draw = () => libraries.classList.toggle('hide', all.querySelector('input').checked);
    all.addEventListener('change', draw);
    draw();
  }
  function readAccess(box) {
    const switches = (name) => [...box.querySelectorAll(`${name} input`)];
    return {
      ...Object.fromEntries([...switches('.so-all'), ...switches('.so-permissions')].map((one) => [one.value, one.checked])),
      EnabledFolders: switches('.so-libraries').filter((one) => one.checked).map((one) => one.value),
    };
  }

  const getPeople = () => Promise.all([api.getJSON(api.getUrl('SignOn/Accounts')), api.getUsers()]);
  /** Their picture and name, with what is worth knowing below it. */
  function drawName(row, { Name, UserId }, user, tag) {
    row.innerHTML = `<span class="so-face" aria-hidden="true"></span><div class="so-name"><${tag}></${tag}><small></small></div>`;
    const face = row.querySelector('.so-face');
    if (user.PrimaryImageTag) face.style.backgroundImage = `url("${api.getUserImageUrl(UserId, { type: 'Primary', tag: user.PrimaryImageTag, height: 160 })}")`;
    else face.innerHTML = '<span class="material-icons person"></span>';
    row.querySelector('.so-name').firstElementChild.textContent = user.Name;
    row.querySelector('small').textContent = [
      Name !== user.Name && `Signs in as ${Name}`, user.Policy.IsAdministrator && 'Administrator', user.Policy.IsDisabled && 'Disabled',
    ].filter(Boolean).join(', ');
  }

  async function drawPeople() {
    const [people, users] = await getPeople();
    if (!people.length) return void ($('soPeople').textContent = 'Nobody has signed in this way yet.');
    $('soPeople').replaceChildren(...people.map((person) => {
      const row = document.createElement('a');
      row.href = `#/${page(person.UserId)}`;
      drawName(row, person, users.find(({ Id }) => Id === person.UserId), 'span');
      row.insertAdjacentHTML('beforeend', '<span class="material-icons chevron_right" aria-hidden="true"></span>');
      return row;
    }));
  }

  async function drawPerson() {
    const [people, users] = await getPeople();
    const person = people.find(({ UserId }) => UserId === params.user);
    if (!person) return Dashboard.navigate(page());
    const user = users.find(({ Id }) => Id === params.user);
    drawName(view.querySelector('.so-head'), person, user, 'h1');
    const taken = people.map(({ UserId }) => UserId);
    $('soAccount').replaceChildren(...users.filter(({ Id }) => Id === user.Id || !taken.includes(Id)).map(({ Id, Name }) => new Option(Name, Id)));
    $('soAccount').value = user.Id;
    $('soMerge').classList.toggle('hide', user.Policy.IsAdministrator); // An administrator is never deleted here.
    $('soDisabled').checked = user.Policy.IsDisabled;
    $('soDisable').classList.toggle('hide', user.Policy.IsAdministrator); // Jellyfin refuses it.
    $('soMore').href = `#/dashboard/users/${user.Id}/profile`;
    await drawAccess($('soPerson').querySelector('.so-access'), { ...user.Policy, EnableSyncPlay: user.Policy.SyncPlayAccess !== 'None' });
  }

  const refused = () => {
    Dashboard.hideLoadingMsg();
    Dashboard.alert({ title: 'Not Saved', message: 'Jellyfin refused this change. Reload the page and try again.' });
  };
  const nameNow = () => view.querySelector('.so-head h1').textContent;
  async function send(request, next) {
    Dashboard.showLoadingMsg();
    try {
      await api.ajax({ url: api.getUrl(`SignOn/Accounts/${params.user}`), ...request });
      Dashboard.hideLoadingMsg();
      Dashboard.navigate(page(next));
    } catch {
      refused();
    }
  }
  const move = (next, merge) => send({ type: 'PUT', url: api.getUrl(`SignOn/Accounts/${params.user}`, { merge }), data: JSON.stringify(next), contentType: 'application/json' }, next);

  function changeAccount({ target }) {
    Dashboard.confirm(`They sign in to ${target.selectedOptions[0].text} from now on. The account ${nameNow()} is signed out everywhere, and stays until you delete it under Users.`, 'Change Account?', (isSure) => {
      if (isSure) move(target.value, false);
      else target.value = params.user;
    });
  }
  const drawMerge = () => {
    const name = $('soInto').value && $('soInto').selectedOptions[0].text;
    $('soMergeText').textContent = name ? `Watch history, favorites, ratings and playlists move to ${name}, which keeps its own permissions and password. ${nameNow()} is then deleted. This can't be undone.` : '';
  };
  function openMerge() {
    $('soMergeTitle').textContent = `Merge ${nameNow()}`;
    $('soInto').replaceChildren(new Option('Select an account', ''), ...[...$('soAccount').options].filter(({ value }) => value !== params.user).map(({ text, value }) => new Option(text, value)));
    drawMerge();
    $('soMergeBox').returnValue = '';
    $('soMergeBox').showModal();
  }

  async function savePerson(event) {
    event.preventDefault();
    Dashboard.showLoadingMsg();
    try {
      const { EnableSyncPlay, ...access } = readAccess($('soPerson').querySelector('.so-access'));
      // As it is now: whatever isn't on this page stays.
      const { Policy } = await api.getUser(params.user);
      const syncPlay = Policy.SyncPlayAccess === 'None' ? 'CreateAndJoinGroups' : Policy.SyncPlayAccess;
      await api.updateUserPolicy(params.user, { ...Policy, ...access, IsDisabled: $('soDisabled').checked, SyncPlayAccess: EnableSyncPlay ? syncPlay : 'None' });
      await drawPerson();
      Dashboard.processPluginConfigurationUpdateResult();
    } catch {
      refused();
    }
  }

  const TABS = ['soSettings', 'soStyle', 'soConnected'];
  const openTab = (open) => {
    tab = open;
    $('soForm').classList.toggle('hide', open === 'soConnected');
    if (open === 'soStyle') openPreview();
    for (const id of TABS) {
      $(id).classList.toggle('hide', id !== open);
      $(`${id}Tab`).setAttribute('aria-selected', id === open);
    }
  };

  async function load() {
    Dashboard.showLoadingMsg();
    try {
      $(params.user ? 'soPerson' : 'soTop').classList.remove('hide');
      if (params.user) {
        tab = 'soConnected';
        return await drawPerson();
      }
      const settings = await api.getPluginConfiguration(ID);
      openTab(tab);
      for (const [id, key] of Object.entries(FIELDS)) $(id).value = settings[key] ?? '';
      saved = settings;
      drawSecret();
      // Right for whoever opens this page the way everyone else does.
      if (!settings.ServerAddress) $('soAddress').value = location.href.split('/web/')[0];
      $('soCreate').checked = settings.CreateAccounts;
      $('soHidePassword').checked = settings.HidePassword;
      pickColor(readHex(settings.ButtonColor ?? '') ?? '#5865f2');
      pick(settings.ButtonIcon);
      drawRedirect();
      drawNew();
      await Promise.all([drawAccess($('soNew').querySelector('.so-access'), settings), drawPeople()]);
    } finally {
      Dashboard.hideLoadingMsg();
    }
  }

  async function save(event) {
    event.preventDefault();
    Dashboard.showLoadingMsg();
    const settings = await api.getPluginConfiguration(ID);
    try {
      // Only a new address: a provider that is down doesn't keep anyone from changing the style.
      if ($('soIssuer').value.trim() !== settings.IssuerUrl) await api.ajax({ type: 'POST', url: api.getUrl('SignOn/Test'), data: JSON.stringify($('soIssuer').value), contentType: 'application/json' });
    } catch (response) {
      const { message } = (await response?.json?.().catch(() => null)) ?? {};
      Dashboard.hideLoadingMsg();
      return Dashboard.alert({ title: 'Not Saved', message: message || 'No provider answered at this Issuer URL. Check the address, and that this server can reach it.' });
    }
    for (const [id, key] of Object.entries(FIELDS)) settings[key] = $(id).value.trim();
    settings.ServerAddress = address();
    settings.CreateAccounts = $('soCreate').checked;
    settings.HidePassword = $('soHidePassword').checked;
    Object.assign(settings, readAccess($('soNew').querySelector('.so-access')));
    Dashboard.processPluginConfigurationUpdateResult(await api.updatePluginConfiguration(ID, settings));
    saved = await api.getPluginConfiguration(ID);
    $('soSecret').value = '';
    drawSecret();
  }

  for (const id of TABS) $(`${id}Tab`).addEventListener('click', () => openTab(id));
  $('soForm').addEventListener('submit', save);
  // Save covers both tabs, and the browser can't point at a field on the hidden one.
  $('soForm').addEventListener('invalid', () => openTab($('soForm').querySelector('input:invalid').closest('[role=tabpanel]').id), true);
  $('soPerson').addEventListener('submit', savePerson);
  $('soAccount').addEventListener('change', changeAccount);
  $('soMerge').addEventListener('click', openMerge);
  $('soInto').addEventListener('change', drawMerge);
  $('soMergeBox').addEventListener('close', ({ target }) => target.returnValue === 'merge' && move($('soInto').value, true));
  $('soDisconnect').addEventListener('click', () => Dashboard.confirm(`${nameNow()} is signed out everywhere and keeps the account. To connect it again, they need its password, which you can set under Users.`, 'Disconnect Account?', (isSure) => isSure && send({ type: 'DELETE' })));
  $('soAddress').addEventListener('input', drawRedirect);
  $('soStyle').addEventListener('input', drawPreview);
  $('soImage').addEventListener('input', () => pick($('soImage').value.trim(), true));
  $('soPick').addEventListener('click', () => openIcons($('soIcons').classList.contains('hide')));
  $('soFind').addEventListener('input', find);
  $('soIcons').addEventListener('keydown', iconKeys);
  $('soOptions').addEventListener('click', ({ target }) => {
    const option = target.closest('button');
    if (!option) return;
    if (option.value === 'image:') pick($('soImage').value, true);
    else pick(option.value);
    openIcons(false);
    $('soPick').focus();
  });
  $('soPickColor').addEventListener('click', () => openColor($('soBoard').classList.contains('hide')));
  $('soBoard').addEventListener('keydown', colorKeys);
  for (const [button, open] of [['soPick', openIcons], ['soPickColor', openColor]]) {
    const picker = $(button).parentElement;
    // Safari doesn't focus a button that is clicked, so going nowhere isn't leaving.
    picker.addEventListener('focusout', ({ relatedTarget }) => relatedTarget && !picker.contains(relatedTarget) && open(false));
    view.addEventListener('pointerdown', ({ target }) => picker.contains(target) || open(false));
  }
  $('soCreate').addEventListener('change', drawNew);
  $('soIssuer').addEventListener('input', drawSecret);
  for (const button of view.querySelectorAll('.so-copy')) button.addEventListener('click', () => navigator.clipboard.writeText(button.previousElementSibling.textContent).then(() => Dashboard.alert('Copied')));
  view.addEventListener('viewshow', load);
}
