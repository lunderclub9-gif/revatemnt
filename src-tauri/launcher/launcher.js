(function () {
  const KEY_URL = 'revetement_server_url';
  const DEFAULT_SERVER_URL = 'https://revetement-dz.shares.zrok.io';

  const loadingSection = document.getElementById('loadingSection');
  const loadingMsg = document.getElementById('loadingMsg');
  const errorSection = document.getElementById('errorSection');
  const errorMsg = document.getElementById('errorMsg');
  const retryBtn = document.getElementById('retryBtn');

  const adminPanel = document.getElementById('adminPanel');
  const urlInput = document.getElementById('serverUrl');
  const resetDefaultBtn = document.getElementById('resetDefaultBtn');
  const saveAdminBtn = document.getElementById('saveAdminBtn');
  const adminStatus = document.getElementById('adminStatus');

  const isAdminConfigMode = window.location.search.includes('configure=1');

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

  function showLoading(text) {
    loadingMsg.textContent = text || 'Ouverture sécurisée de votre espace entreprise…';
    loadingSection.classList.remove('hidden');
    errorSection.classList.add('hidden');
  }

  function showError(text) {
    errorMsg.textContent = text || 'Connexion au service indisponible. Vérifiez votre connexion Internet et réessayez.';
    loadingSection.classList.add('hidden');
    errorSection.classList.remove('hidden');
    retryBtn.disabled = false;
  }

  function setAdminStatus(text, kind) {
    adminStatus.textContent = text;
    adminStatus.className = 'message' + (kind ? ' ' + kind : '');
  }

  async function probeServer(parsed) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const res = await fetch(parsed.url + '/api/health', {
        signal: controller.signal,
        cache: 'no-store',
        credentials: 'omit',
        headers: { skip_zrok_interstitial: '1' },
      });
      if (!res.ok) {
        return {
          ok: false,
          error: 'Impossible de contacter le service pour le moment. Veuillez réessayer dans quelques instants.',
        };
      }
      const data = await res.json();
      if (data && data.service === 'revetement-erp' && data.status === 'ok') {
        return { ok: true };
      }
      return {
        ok: false,
        error: 'Le service joint ne correspond pas à votre espace REVÊTEMENT.',
      };
    } catch (err) {
      if (err && err.name === 'AbortError') {
        return {
          ok: false,
          error: 'Le service met trop de temps à répondre. Vérifiez votre connexion Internet et réessayez.',
        };
      }
      return {
        ok: false,
        error: 'Connexion au service indisponible. Vérifiez votre connexion Internet et réessayez.',
      };
    } finally {
      clearTimeout(timer);
    }
  }

  async function connectToTarget(rawUrl) {
    const parsed = normalizeUrl(rawUrl);
    if (!parsed || (parsed.protocol === 'http:' && !isLocalHost(parsed.hostname))) {
      showError('Configuration de connexion invalide. Contactez l’administrateur de votre entreprise.');
      return;
    }

    retryBtn.disabled = true;
    showLoading('Ouverture sécurisée de votre espace entreprise…');

    const check = await probeServer(parsed);
    if (!check.ok) {
      showError(check.error);
      return;
    }
    window.location.href = parsed.url;
  }

  function getActiveTargetUrl() {
    try {
      const saved = localStorage.getItem(KEY_URL);
      const parsed = normalizeUrl(saved);
      if (parsed && (parsed.protocol === 'https:' || isLocalHost(parsed.hostname))) {
        return parsed.url;
      }
    } catch {
      // Ignore storage access errors and use default production endpoint
    }
    return DEFAULT_SERVER_URL;
  }

  retryBtn.addEventListener('click', () => {
    void connectToTarget(getActiveTargetUrl());
  });

  if (isAdminConfigMode) {
    loadingSection.classList.add('hidden');
    errorSection.classList.add('hidden');
    adminPanel.classList.add('visible');
    urlInput.value = getActiveTargetUrl();

    resetDefaultBtn.addEventListener('click', () => {
      urlInput.value = DEFAULT_SERVER_URL;
      setAdminStatus('Adresse par défaut restaurée. Cliquez sur « Vérifier et enregistrer ».', '');
    });

    saveAdminBtn.addEventListener('click', async () => {
      const parsed = normalizeUrl(urlInput.value);
      if (!parsed) {
        setAdminStatus('Veuillez saisir une adresse HTTPS valide.', 'err');
        return;
      }
      if (parsed.protocol === 'http:' && !isLocalHost(parsed.hostname)) {
        setAdminStatus('Par sécurité, utilisez HTTPS pour tout accès distant.', 'err');
        return;
      }
      saveAdminBtn.disabled = true;
      setAdminStatus('Vérification de la connexion en cours…', '');
      const check = await probeServer(parsed);
      if (!check.ok) {
        setAdminStatus(check.error, 'err');
        saveAdminBtn.disabled = false;
        return;
      }
      try {
        localStorage.setItem(KEY_URL, parsed.url);
      } catch {
        // Ignore storage errors
      }
      setAdminStatus('Connexion vérifiée. Ouverture de l’application…', 'ok');
      window.location.href = parsed.url;
    });
  } else {
    // Always auto-connect on fresh installs and returning sessions without showing technical setup.
    void connectToTarget(getActiveTargetUrl());
  }
})();
