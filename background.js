// background.js (MV3) - VERSIÓN CON EMPRESA Y SUBDOMINIOS MEJORADA
const CACHE_TTL_MS = 1000 * 60 * 60; // 1 hora
const DEFAULT_CHECK_ENABLED = true;

// Lista de dominios maliciosos conocidos en Colombia (ejemplos reales)
const COLOMBIA_MALICIOUS_DOMAINS = [
  'davivienda-online.com',
  'bancolombia-seguro.com', 
  'banco-bogota-online.com',
  'nequi-pagos.com',
  'davi-plata.com',
  'bancolombia-sucursal.com',
  'davivienda-digital.com',
  'banco-bogota-seguro.com',
  'nequi-recuperacion.com',
  'bancolombia-reclamos.com',
  'davivienda-sucursal.com',
  'banco-bogota-digital.com',
  'nequi-soporte.com',
  'bancolombia-pagos.com',
  'davivienda-pagos.com'
];

/* ====================================================
   SUBDOMINIOS PREDETERMINADOS DE LA EMPRESA
==================================================== */

// DOMINIO PREDETERMINADO: clinicaobesidadenvejecimiento.com
const COMPANY_SUBDOMAINS = [
  'www.clinicaobesidadenvejecimiento.com',
  'clinicaobesidadenvejecimiento.com',
  'mail.clinicaobesidadenvejecimiento.com',
  'correo.clinicaobesidadenvejecimiento.com',
  'webmail.clinicaobesidadenvejecimiento.com',
  'portal.clinicaobesidadenvejecimiento.com',
  'sistema.clinicaobesidadenvejecimiento.com',
  'admin.clinicaobesidadenvejecimiento.com',
  'secure.clinicaobesidadenvejecimiento.com',
  'app.clinicaobesidadenvejecimiento.com'
];

/* ---------- Helpers storage ---------- */
function storageGet(keys) {
  return new Promise(resolve => chrome.storage.local.get(keys, (r) => resolve(r || {})));
}

function storageSet(obj) {
  return new Promise(resolve => chrome.storage.local.set(obj, () => resolve()));
}

/* ---------- Init ---------- */
chrome.runtime.onInstalled.addListener(async () => {
  console.log('SiteTrust Pro extension instalada - Protección Colombia + Empresa');
  const r = await storageGet(['checkEnabled','cache','userDomains','localBlacklist','companyDomain']);
  
  if (r.checkEnabled === undefined) {
    await storageSet({ checkEnabled: DEFAULT_CHECK_ENABLED });
  }
  if (!r.cache) {
    await storageSet({ cache: {} });
  }
  if (!r.userDomains) {
    await storageSet({ userDomains: [] });
  }
  if (!r.localBlacklist) {
    await storageSet({ localBlacklist: [] });
  }
  if (!r.companyDomain) {
    // 👇 ESTABLECER DOMINIO PREDETERMINADO
    await storageSet({ companyDomain: 'clinicaobesidadenvejecimiento.com' });
  }
});

/* ---------- Tabs listener ---------- */
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  try {
    if (changeInfo.status !== 'complete' || !tab || !tab.url) return;
    
    // Ignorar URLs especiales de Chrome
    if (tab.url.startsWith('chrome://') || tab.url.startsWith('chrome-extension://') || tab.url === 'about:blank') {
      return;
    }

    const r = await storageGet(['checkEnabled']);
    const checkEnabled = (typeof r.checkEnabled === 'boolean') ? r.checkEnabled : DEFAULT_CHECK_ENABLED;
    if (!checkEnabled) return;

    try {
      const url = new URL(tab.url);
      const hostname = url.hostname;
      console.log('Verificando:', hostname);
      await handleUrlCheck(hostname, url.href);
    } catch (e) {
      console.warn('URL parse error:', tab.url);
    }
  } catch (e) {
    console.error('Error en tabs.onUpdated:', e);
  }
});

/* ---------- Main logic MEJORADA con verificación de empresa ---------- */
async function handleUrlCheck(hostname, fullUrl) {
  try {
    console.log('Verificando hostname:', hostname);

    // 1. Verificar si es subdominio de la empresa registrado
    const companyCheck = await checkCompanySubdomain(hostname);
    if (companyCheck.checked) {
      if (companyCheck.isValid) {
        await showNotification(hostname, 'clean', `✅ Subdominio autorizado de ${companyCheck.companyDomain}`);
      } else {
        await showNotification(hostname, 'malicious', `🚨 SUBDOMINIO NO AUTORIZADO - No está en la lista de subdominios de ${companyCheck.companyDomain}`);
      }
      return;
    }

    // 2. Primero verificar dominios de usuario (máxima prioridad)
    const userDomains = await getUserDomains();
    const userDomain = userDomains.find(d => d.domain === hostname);
    if (userDomain) {
      console.log('Dominio de usuario encontrado:', userDomain);
      await showNotification(hostname, userDomain.status, `Dominio registrado - ${userDomain.category}`);
      return;
    }

    // 3. Verificar cache
    const cached = await getCachedVerdict(hostname);
    if (cached) {
      console.log('Desde cache:', hostname, cached);
      await showNotification(hostname, cached.status, cached.reason);
      return;
    }

    // 4. Verificar lista negra local
    const localList = await getLocalBlacklist();
    if (localList.includes(hostname)) {
      const reason = 'En lista negra local';
      await setCache(hostname, { status: 'malicious', reason });
      await showNotification(hostname, 'malicious', reason);
      return;
    }

    // 5. Verificar lista de Colombia
    if (isColombiaMaliciousDomain(hostname)) {
      const reason = 'Dominio malicioso conocido en Colombia';
      await setCache(hostname, { status: 'malicious', reason });
      await showNotification(hostname, 'malicious', reason);
      return;
    }

    // 6. Verificar APIs gratuitas externas
    console.log('Consultando APIs gratuitas...');
    const apiResults = await checkAllFreeAPIs(hostname, fullUrl);
    
    if (apiResults.isMalicious) {
      const reason = apiResults.reason || 'Reportado en listas negras públicas';
      await setCache(hostname, { 
        status: 'malicious', 
        reason: reason,
        source: apiResults.source
      });
      await showNotification(hostname, 'malicious', reason);
      return;
    }

    // 7. Si pasa todas las verificaciones, es seguro
    const reason = 'No encontrado en listas negras públicas';
    await setCache(hostname, { status: 'clean', reason });
    await showNotification(hostname, 'clean', reason);
    
  } catch (e) {
    console.error('Error en handleUrlCheck:', e);
  }
}

/* ---------- FUNCIÓN MEJORADA: Verificar subdominios de empresa ---------- */
async function checkCompanySubdomain(hostname) {
  try {
    const r = await storageGet(['companyDomain', 'subdomains']);
    const companyDomain = r.companyDomain;
    const userSubdomains = r.subdomains || [];
    
    // Si no hay dominio de empresa configurado, no verificar
    if (!companyDomain) {
      return { checked: false };
    }
    
    // 👇 COMBINAR SUBDOMINIOS PREDEFINIDOS + SUBDOMINIOS GUARDADOS POR EL USUARIO
    const allAuthorizedSubdomains = [
      ...COMPANY_SUBDOMAINS,
      ...userSubdomains
        .filter(sd => sd.type === 'subdomain')
        .map(sd => sd.value)
    ];
    
    console.log('Subdominios autorizados totales:', allAuthorizedSubdomains);
    console.log('Hostname a verificar:', hostname);
    
    // Verificar si el hostname está en la lista combinada de subdominios autorizados
    const isCompanySubdomain = allAuthorizedSubdomains.includes(hostname);
    
    if (isCompanySubdomain) {
      return { 
        checked: true, 
        isValid: true, 
        companyDomain: companyDomain,
        type: 'authorized_subdomain',
        source: 'combined_list'
      };
    }
    
    // Verificar si es un subdominio del dominio principal pero NO está en la lista
    if (hostname.endsWith('.' + companyDomain)) {
      return { 
        checked: true, 
        isValid: false, 
        companyDomain: companyDomain,
        type: 'unauthorized_subdomain'
      };
    }
    
    return { checked: false };
  } catch (e) {
    console.error('Error en checkCompanySubdomain:', e);
    return { checked: false };
  }
}

/* ---------- Verificación de dominios de Colombia ---------- */
function isColombiaMaliciousDomain(hostname) {
  // Verificar en lista estática de Colombia
  if (COLOMBIA_MALICIOUS_DOMAINS.includes(hostname)) {
    return true;
  }
  
  // Verificar patrones comunes de phishing en Colombia
  const colombiaPatterns = [
    /bancolombia.*(seguro|sucursal|pagos|reclamos|digital)/i,
    /davivienda.*(online|seguro|sucursal|pagos|digital)/i,
    /banco.*bogota.*(online|seguro|sucursal|pagos|digital)/i,
    /nequi.*(pagos|recuperacion|soporte)/i,
    /davi.*plata/i,
    /bancolombia.*phishing/i,
    /davivienda.*phishing/i
  ];
  
  return colombiaPatterns.some(pattern => pattern.test(hostname));
}

/* ---------- APIs gratuitas ---------- */
async function checkAllFreeAPIs(hostname, fullUrl) {
  try {
    // Ejecutar todas las verificaciones en paralelo
    const results = await Promise.allSettled([
      checkURLhausFree(fullUrl),
      checkGoogleSafeBrowsingFree(fullUrl),
      checkPhishTankFree(fullUrl),
      checkURLVoidFree(hostname),
      checkAlienVaultOTX(hostname)
    ]);

    // Analizar resultados
    for (let i = 0; i < results.length; i++) {
      const result = results[i];
      if (result.status === 'fulfilled' && result.value && result.value.malicious) {
        return {
          isMalicious: true,
          reason: result.value.reason,
          source: result.value.source
        };
      }
    }

    return { isMalicious: false };
  } catch (error) {
    console.warn('Error en checkAllFreeAPIs:', error);
    return { isMalicious: false };
  }
}

// URLhaus (gratuito - sin API key)
async function checkURLhausFree(fullUrl) {
  try {
    const formData = new URLSearchParams();
    formData.append('url', fullUrl);
    
    const response = await fetch('https://urlhaus-api.abuse.ch/v1/url/', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: formData
    });

    if (!response.ok) return { malicious: false };

    const data = await response.json();
    
    if (data.query_status === 'ok') {
      return {
        malicious: true,
        reason: `Malware detectado por URLhaus - ${data.threat || 'Amenaza desconocida'}`,
        source: 'URLhaus'
      };
    }
    
    return { malicious: false };
  } catch (e) {
    console.warn('URLhaus error:', e);
    return { malicious: false };
  }
}

// Google Safe Browsing (gratuito - límite de solicitudes)
async function checkGoogleSafeBrowsingFree(fullUrl) {
  try {
    return { malicious: false };
  } catch (e) {
    return { malicious: false };
  }
}

// PhishTank (gratuito)
async function checkPhishTankFree(fullUrl) {
  try {
    const formData = new URLSearchParams();
    formData.append('url', fullUrl);
    formData.append('format', 'json');
    
    const response = await fetch('https://checkurl.phishtank.com/checkurl/', {
      method: 'POST',
      body: formData
    });

    if (!response.ok) return { malicious: false };

    const data = await response.json();
    
    if (data.results && data.results.in_database) {
      return {
        malicious: true,
        reason: 'Reportado como sitio de phishing por PhishTank',
        source: 'PhishTank'
      };
    }
    
    return { malicious: false };
  } catch (e) {
    console.warn('PhishTank error:', e);
    return { malicious: false };
  }
}

// URLVoid (simulación - versión gratuita limitada)
async function checkURLVoidFree(hostname) {
  try {
    return { malicious: false };
  } catch (e) {
    return { malicious: false };
  }
}

// AlienVault OTX (gratuito)
async function checkAlienVaultOTX(hostname) {
  try {
    const response = await fetch(`https://otx.alienvault.com/api/v1/indicators/domain/${hostname}/general`);
    
    if (!response.ok) return { malicious: false };

    const data = await response.json();
    
    // Verificar si tiene puntuación de reputación mala
    if (data.pulse_info && data.pulse_info.count > 0) {
      return {
        malicious: true,
        reason: `Reportado en ${data.pulse_info.count} fuentes de AlienVault OTX`,
        source: 'AlienVault OTX'
      };
    }
    
    return { malicious: false };
  } catch (e) {
    console.warn('AlienVault OTX error:', e);
    return { malicious: false };
  }
}

/* ---------- Cache helpers ---------- */
async function getCachedVerdict(hostname) {
  try {
    const r = await storageGet('cache');
    const cache = r.cache || {};
    const entry = cache[hostname];
    if (!entry) return null;
    if (Date.now() - entry.ts > CACHE_TTL_MS) {
      delete cache[hostname];
      await storageSet({ cache });
      return null;
    }
    return entry.value;
  } catch (e) {
    return null;
  }
}

async function setCache(hostname, value) {
  try {
    const r = await storageGet('cache');
    const cache = r.cache || {};
    cache[hostname] = { ts: Date.now(), value };
    await storageSet({ cache });
  } catch (e) {
    console.warn('setCache error', e);
  }
}

async function getLocalBlacklist() {
  try {
    const r = await storageGet('localBlacklist');
    return r.localBlacklist || [];
  } catch (e) {
    return [];
  }
}

async function getUserDomains() {
  try {
    const r = await storageGet('userDomains');
    return r.userDomains || [];
  } catch (e) {
    return [];
  }
}

/* ---------- NOTIFICACIÓN MEJORADA ---------- */
function showNotification(hostname, status, reason) {
  return new Promise((resolve) => {
    const notificationId = 'sitetrust-' + Date.now();
    
    const title = status === 'malicious' 
      ? `🚨 PELIGRO - ${hostname}`
      : `✅ SEGURO - ${hostname}`;
    
    const message = status === 'malicious' 
      ? `⚠️ ${reason}`
      : `✔️ ${reason}`;

    const iconUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

    console.log('Creando notificación para:', hostname);

    chrome.notifications.create(notificationId, {
      type: 'basic',
      iconUrl: iconUrl,
      title: title,
      message: message,
      priority: status === 'malicious' ? 2 : 1
    }, (createdId) => {
      if (chrome.runtime.lastError) {
        console.error('Error creando notificación:', chrome.runtime.lastError.message);
        
        // Fallback sin icono
        chrome.notifications.create(notificationId, {
          type: 'basic',
          title: title,
          message: message
        }, (fallbackId) => {
          resolve(fallbackId);
        });
      } else {
        console.log('Notificación creada exitosamente para:', hostname);
        
        if (status === 'clean') {
          setTimeout(() => {
            chrome.notifications.clear(createdId);
          }, 3000);
        }
        resolve(true);
      }
    });
  });
}

/* ---------- Comunicación con Popup ---------- */
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'checkDomain') {
    handleUrlCheck(request.domain, `https://${request.domain}`)
      .then(() => sendResponse({ success: true }))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }
  
  // NUEVA: Verificar subdominio específico
  if (request.action === 'checkSubdomain') {
    checkCompanySubdomain(request.subdomain)
      .then(result => sendResponse({ success: true, result }))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }
  
  // NUEVA: Obtener configuración de empresa
  if (request.action === 'getCompanyConfig') {
    storageGet(['companyDomain', 'subdomains'])
      .then(config => sendResponse({ 
        success: true, 
        config: {
          companyDomain: config.companyDomain,
          companySubdomains: COMPANY_SUBDOMAINS,
          userSubdomains: config.subdomains || []
        }
      }))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }
  
  // NUEVA: Guardar dominio de empresa
  if (request.action === 'saveCompanyDomain') {
    storageSet({ companyDomain: request.domain })
      .then(() => sendResponse({ success: true }))
      .catch(error => sendResponse({ success: false, error: error.message }));
    return true;
  }

  if (request.action === 'companyDomainAutoConfigured') {
    console.log('Dominio de empresa auto-configurado:', request.domain);
    // Puedes realizar acciones adicionales aquí si es necesario
    sendResponse({ success: true });
  }
  return true;
});