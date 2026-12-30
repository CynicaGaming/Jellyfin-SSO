const ID = '6f0f2c0e-7d0b-4b52-9a55-2d3f6c1c8a7e';

export default function (view, params) {
  const $ = (id) => view.querySelector(`#${id}`);
  const api = window.ApiClient;
  const { Dashboard } = window;
  const page = (user) => `configurationpage?name=SingleSignOn${user ? `&user=${user}` : ''}`;
  const FIELDS = { soAddress: 'ServerAddress', soIssuer: 'IssuerUrl', soClient: 'ClientId', soSecret: 'ClientSecret', soText: 'ButtonText', soIcon: 'ButtonIcon', soColor: 'ButtonColor' };
  // As in Jellyfin's own user settings.
  const PERMISSIONS = { EnableRemoteAccess: 'Remote Access', EnableContentDownloading: 'Downloads', EnableVideoPlaybackTranscoding: 'Video Transcoding', EnableSyncPlay: 'SyncPlay', EnableSharedDeviceControl: 'Control Shared Devices', EnableLiveTvAccess: 'Live TV', EnableLiveTvManagement: 'Manage Live TV Recordings', EnableCollectionManagement: 'Manage Collections', EnableSubtitleManagement: 'Manage Subtitles', EnableContentDeletion: 'Delete Media' };

  const address = () => $('soAddress').value.trim().replace(/\/+$/, '').replace(/\/web$/, '');
  const drawRedirect = () => ($('soRedirect').textContent = `${address()}/SignOn/Callback`);
  const drawNew = () => {
    $('soNew').classList.toggle('hide', !$('soCreate').checked);
  };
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
  const change = (title, text, request, next) => Dashboard.confirm(text, title, async (isSure) => {
    if (!isSure) return void ($('soAccount').value = params.user);
    try {
      await api.ajax({ url: api.getUrl(`SignOn/Accounts/${params.user}`), ...request });
      Dashboard.navigate(page(next));
    } catch {
      refused();
    }
  });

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

  async function load() {
    Dashboard.showLoadingMsg();
    try {
      for (const id of params.user ? ['soPerson'] : ['soSettings', 'soConnected']) $(id).classList.remove('hide');
      if (params.user) return await drawPerson();
      const settings = await api.getPluginConfiguration(ID);
      for (const [id, key] of Object.entries(FIELDS)) $(id).value = settings[key] ?? '';
      // Right for whoever opens this page the way everyone else does.
      if (!settings.ServerAddress) $('soAddress').value = location.href.split('/web/')[0];
      $('soCreate').checked = settings.CreateAccounts;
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
    try {
      // Everything stays filled in, so a wrong address can be corrected.
      await api.ajax({ type: 'POST', url: api.getUrl('SignOn/Test'), data: JSON.stringify($('soIssuer').value), contentType: 'application/json' });
    } catch {
      Dashboard.hideLoadingMsg();
      return Dashboard.alert({ title: 'Not Saved', message: 'No provider answered at this Issuer URL. Check the address, and that this server can reach it.' });
    }
    const settings = await api.getPluginConfiguration(ID);
    for (const [id, key] of Object.entries(FIELDS)) settings[key] = $(id).value.trim();
    settings.ServerAddress = address();
    settings.CreateAccounts = $('soCreate').checked;
    Object.assign(settings, readAccess($('soNew').querySelector('.so-access')));
    Dashboard.processPluginConfigurationUpdateResult(await api.updatePluginConfiguration(ID, settings));
  }

  $('soSettings').addEventListener('submit', save);
  $('soPerson').addEventListener('submit', savePerson);
  $('soAccount').addEventListener('change', ({ target }) => change('Change Account?', `They sign in to ${target.selectedOptions[0].text} from now on. The account ${nameNow()} stays until you delete it under Users.`, { type: 'PUT', data: JSON.stringify(target.value), contentType: 'application/json' }, target.value));
  $('soDisconnect').addEventListener('click', () => change('Disconnect Account?', `${nameNow()} keeps their account. To connect it again, they need its password, which you can set under Users.`, { type: 'DELETE' }));
  $('soAddress').addEventListener('input', drawRedirect);
  $('soCreate').addEventListener('change', drawNew);
  $('soCopy').addEventListener('click', () => navigator.clipboard.writeText($('soRedirect').textContent).then(() => Dashboard.alert('Copied')));
  view.addEventListener('viewshow', load);
}
