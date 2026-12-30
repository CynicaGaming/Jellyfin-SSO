const ID = '6f0f2c0e-7d0b-4b52-9a55-2d3f6c1c8a7e';

export default function (view) {
  const $ = (id) => view.querySelector(`#${id}`);
  const api = window.ApiClient;
  const { Dashboard } = window;
  const FIELDS = { soAddress: 'ServerAddress', soIssuer: 'IssuerUrl', soClient: 'ClientId', soSecret: 'ClientSecret', soText: 'ButtonText', soIcon: 'ButtonIcon', soColor: 'ButtonColor' };
  // As in Jellyfin's own user settings.
  const PERMISSIONS = { EnableRemoteAccess: 'Remote Access', EnableContentDownloading: 'Downloads', EnableVideoPlaybackTranscoding: 'Video Transcoding', EnableSyncPlay: 'SyncPlay', EnableSharedDeviceControl: 'Control Shared Devices', EnableLiveTvAccess: 'Live TV', EnableLiveTvManagement: 'Manage Live TV Recordings', EnableCollectionManagement: 'Manage Collections', EnableSubtitleManagement: 'Manage Subtitles', EnableContentDeletion: 'Delete Media' };

  const address = () => $('soAddress').value.trim().replace(/\/+$/, '').replace(/\/web$/, '');
  const drawRedirect = () => ($('soRedirect').textContent = `${address()}/SignOn/Callback`);
  const drawNew = () => {
    $('soNew').classList.toggle('hide', !$('soCreate').checked);
    $('soLibraries').classList.toggle('hide', $('soAll').checked);
  };
  /** One switch per entry of [value, name, whether it is on]. */
  const drawSwitches = (box, entries) => box.replaceChildren(...entries.map(([value, name, checked]) => {
    const row = document.createElement('label');
    row.innerHTML = '<input is="emby-checkbox" type="checkbox" /><span></span>';
    row.querySelector('span').textContent = name;
    Object.assign(row.querySelector('input'), { value, checked });
    return row;
  }));
  const switches = (box) => [...box.querySelectorAll('input')];

  async function drawPeople() {
    const list = $('soPeople');
    const [people, users] = await Promise.all([api.getJSON(api.getUrl('SignOn/Accounts')), api.getUsers()]);
    if (!people.length) return void (list.textContent = 'Nobody has signed in this way yet.');
    const taken = new Set(people.map(({ UserId }) => UserId));
    list.replaceChildren(...people.map(({ Name, User, UserId }) => {
      const row = document.createElement('li');
      row.innerHTML = '<div></div><div class="selectContainer"><select is="emby-select" aria-label="Account"></select></div><button is="emby-button" type="button" class="raised"><span>Disconnect</span></button>';
      row.querySelector('div').textContent = Name;
      const select = row.querySelector('select');
      select.append(...users.filter(({ Id }) => Id === UserId || !taken.has(Id)).map((user) => new Option(user.Name, user.Id)));
      select.value = UserId;
      const change = (title, text, request) => Dashboard.confirm(text, title, async (isSure) => {
        if (isSure) await api.ajax({ url: api.getUrl(`SignOn/Accounts/${UserId}`), ...request });
        drawPeople();
      });
      select.addEventListener('change', () => change('Change Account?', `${Name} signs in to ${select.selectedOptions[0].text} from now on. The account ${User} stays until you delete it under Users.`, { type: 'PUT', data: JSON.stringify(select.value), contentType: 'application/json' }));
      row.querySelector('button').addEventListener('click', () => change('Disconnect Account?', `${User} keeps their account, and has to connect it again to sign in this way.`, { type: 'DELETE' }));
      return row;
    }));
  }

  async function load() {
    Dashboard.showLoadingMsg();
    try {
      const [settings, { Items }] = await Promise.all([api.getPluginConfiguration(ID), api.getJSON(api.getUrl('Library/MediaFolders', { IsHidden: false }))]);
      for (const [id, key] of Object.entries(FIELDS)) $(id).value = settings[key] ?? '';
      // Right for whoever opens this page the way everyone else does.
      if (!settings.ServerAddress) $('soAddress').value = location.href.split('/web/')[0];
      $('soCreate').checked = settings.CreateAccounts;
      $('soAll').checked = settings.EnableAllFolders;
      const picked = settings.EnabledFolders.map((id) => id.replaceAll('-', ''));
      drawSwitches($('soLibraries'), Items.map(({ Id, Name }) => [Id, Name, picked.includes(Id)]));
      drawSwitches($('soPermissions'), Object.entries(PERMISSIONS).map(([key, name]) => [key, name, settings[key]]));
      drawRedirect();
      drawNew();
      await drawPeople();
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
    settings.EnableAllFolders = $('soAll').checked;
    settings.EnabledFolders = switches($('soLibraries')).filter((box) => box.checked).map((box) => box.value);
    for (const box of switches($('soPermissions'))) settings[box.value] = box.checked;
    Dashboard.processPluginConfigurationUpdateResult(await api.updatePluginConfiguration(ID, settings));
  }

  view.querySelector('form').addEventListener('submit', save);
  $('soAddress').addEventListener('input', drawRedirect);
  $('soCreate').addEventListener('change', drawNew);
  $('soAll').addEventListener('change', drawNew);
  $('soCopy').addEventListener('click', () => navigator.clipboard.writeText($('soRedirect').textContent).then(() => Dashboard.alert('Copied')));
  view.addEventListener('viewshow', load);
}
