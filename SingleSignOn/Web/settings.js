const ID = '6f0f2c0e-7d0b-4b52-9a55-2d3f6c1c8a7e';

export default function (view) {
  const $ = (id) => view.querySelector(`#${id}`);
  const api = window.ApiClient;
  const { Dashboard } = window;
  const FIELDS = { soAddress: 'ServerAddress', soIssuer: 'IssuerUrl', soClient: 'ClientId', soSecret: 'ClientSecret', soText: 'ButtonText', soIcon: 'ButtonIcon', soColor: 'ButtonColor', soTemplate: 'TemplateUserId' };

  const address = () => $('soAddress').value.trim().replace(/\/+$/, '').replace(/\/web$/, '');
  const drawRedirect = () => ($('soRedirect').textContent = `${address()}/SignOn/Callback`);
  const drawTemplate = () => $('soTemplateBox').classList.toggle('hide', !$('soCreate').checked);

  async function drawPeople() {
    const list = $('soPeople');
    const people = await api.getJSON(api.getUrl('SignOn/Accounts'));
    if (!people.length) return void (list.textContent = 'Nobody has signed in this way yet.');
    list.replaceChildren(...people.map(({ Name, User, UserId }) => {
      const row = document.createElement('li');
      row.innerHTML = '<div><span></span><small></small></div><button is="emby-button" type="button" class="raised"><span>Disconnect</span></button>';
      row.querySelector('div span').textContent = User;
      row.querySelector('small').textContent = `Signs in as ${Name}`;
      row.querySelector('button').addEventListener('click', () => Dashboard.confirm(`${User} keeps their account, and has to connect it again to sign in this way.`, 'Disconnect Account?', async (isSure) => {
        if (!isSure) return;
        await api.ajax({ type: 'DELETE', url: api.getUrl(`SignOn/Accounts/${UserId}`) });
        drawPeople();
      }));
      return row;
    }));
  }

  async function load() {
    Dashboard.showLoadingMsg();
    try {
      const [settings, users] = await Promise.all([api.getPluginConfiguration(ID), api.getUsers()]);
      $('soTemplate').replaceChildren(new Option('Default', ''), ...users.map((user) => new Option(user.Name, user.Id)));
      for (const [id, key] of Object.entries(FIELDS)) $(id).value = settings[key] ?? '';
      // Right for whoever opens this page the way everyone else does.
      if (!settings.ServerAddress) $('soAddress').value = location.href.split('/web/')[0];
      $('soCreate').checked = settings.CreateAccounts;
      drawRedirect();
      drawTemplate();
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
    Dashboard.processPluginConfigurationUpdateResult(await api.updatePluginConfiguration(ID, settings));
  }

  view.querySelector('form').addEventListener('submit', save);
  $('soAddress').addEventListener('input', drawRedirect);
  $('soCreate').addEventListener('change', drawTemplate);
  $('soCopy').addEventListener('click', () => navigator.clipboard.writeText($('soRedirect').textContent).then(() => Dashboard.alert('Copied')));
  view.addEventListener('viewshow', load);
}
