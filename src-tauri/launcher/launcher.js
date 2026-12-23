(function () {
  const KEY_URL = 'revetement_server_url';
  const KEY_AUTO = 'revetement_auto_connect';
  const urlInput = document.getElementById('serverUrl');
  const autoBox = document.getElementById('autoConnect');
  const testBtn = document.getElementById('testBtn');
  const connectBtn = document.getElementById('connectBtn');
  const statusEl = document.getElementById('status');

  function isLocalHost(hostname) {
    const h = (hostname || '').toLowerCase();
    if (h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]') return true;
    if (/^10\./.test(h) || /^192\.168\./.test(h)) return true;
    const m172 = h.match(/^172\.(\d{1,3})\./);
    if (m172) {
      const octet = Number(m172[1]);
      return octet >= 16 && octet <= 31;
    }
    return false;
  }

  function normalizeUrl(raw) {
    const trimmed = (raw || '').trim().replace(/\/+$/, '');
    if (!trimmed) return null;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
      return {
        url: parsed.origin + (parsed.pathname === '/' ? '' : parsed.pathname),
        protocol: parsed.protocol,
        hostname: parsed.hostname,
      };
    } catch {
      return null;
    }
  }

  function setStatus(text, kind) {
    statusEl.textContent = text;
    statusEl.className = kind || '';
  }

  function describeProbeFailure(err, parsed) {
    if (err && err.name === 'AbortError') {
      return 'Délai dépassé : le serveur met trop de temps à répondre (vérifiez la connexion Internet ou ADSL).';
    }
    if (parsed.protocol === 'https:') {
      return 'Serveur HTTPS injoignable ou certificat invalide. Vérifiez votre réseau et le certificat TLS du serveur.';
    }
    return 'Serveur injoignable. Vérifiez le réseau local, le pare-feu Windows ou utilisez l’adresse HTTPS publique.';
  }

  async function probeServer(parsed) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(parsed.url + '/api/health', {
        signal: controller.signal,
        cache: 'no-store',
        credentials: 'omit',
      });
      if (!res.ok) return { ok: false, error: 'Réponse HTTP ' + res.status };
      const data = await res.json();
      if (data && data.service === 'revetement-erp' && data.status === 'ok') {
        return { ok: true, mode: data.mode || 'production' };
      }
      return { ok: false, error: 'Ce serveur ne correspond pas à REVÊTEMENT ERP.' };
    } catch (err) {
      return { ok: false, error: describeProbeFailure(err, parsed) };
    } finally {
      clearTimeout(timer);
    }
  }

  async function handleConnect() {
    const parsed = normalizeUrl(urlInput.value);
    if (!parsed) {
      setStatus('Veuillez saisir une adresse valide commençant par https:// (ou http:// en réseau local).', 'err');
      return;
    }
    if (parsed.protocol === 'http:' && !isLocalHost(parsed.hostname)) {
      setStatus('Par sécurité, utilisez https:// pour tout serveur accessible par Internet.', 'err');
      return;
    }

    connectBtn.disabled = true;
    testBtn.disabled = true;
    setStatus('Connexion sécurisée au serveur en cours…', '');
    const check = await probeServer(parsed);
    if (!check.ok) {
      setStatus(check.error, 'err');
      connectBtn.disabled = false;
      testBtn.disabled = false;
      return;
    }
    localStorage.setItem(KEY_URL, parsed.url);
    localStorage.setItem(KEY_AUTO, autoBox.checked ? '1' : '0');
    setStatus('Serveur joignable (' + check.mode + '). Ouverture…', 'ok');
    window.location.href = parsed.url;
  }

  testBtn.addEventListener('click', async () => {
    const parsed = normalizeUrl(urlInput.value);
    if (!parsed) {
      setStatus('Adresse invalide (utilisez https:// ou http:// en réseau local).', 'err');
      return;
    }
    if (parsed.protocol === 'http:' && !isLocalHost(parsed.hostname)) {
      setStatus('Utilisez https:// pour un serveur distant.', 'err');
      return;
    }
    testBtn.disabled = true;
    setStatus('Vérification en cours…', '');
    const check = await probeServer(parsed);
    setStatus(check.ok ? 'Connexion réussie (' + check.mode + ').' : check.error, check.ok ? 'ok' : 'err');
    testBtn.disabled = false;
  });

  connectBtn.addEventListener('click', handleConnect);
  urlInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') handleConnect();
  });

  const savedUrl = localStorage.getItem(KEY_URL);
  const savedAuto = localStorage.getItem(KEY_AUTO) !== '0';
  // Pre-fill the current production endpoint; users can still edit it if the endpoint changes.
  const DEFAULT_SERVER_URL = 'https://revetement-dz.shares.zrok.io';
  urlInput.value = savedUrl || DEFAULT_SERVER_URL;
  autoBox.checked = savedAuto;

  // Auto-reconnect gracefully if configured
  if (savedUrl && savedAuto && !window.location.search.includes('configure=1')) {
    handleConnect();
  }
})();
