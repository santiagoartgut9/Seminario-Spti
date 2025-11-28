// auth.js - Manejo de autenticación Microsoft Entra ID (ACTUALIZADO)

// Helpers storage
function storageGet(keys) {
  return new Promise(resolve => chrome.storage.local.get(keys, (r) => resolve(r || {})));
}

function storageSet(obj) {
  return new Promise(resolve => chrome.storage.local.set(obj, () => resolve()));
}

class EntraIDAuth {
  constructor() {
    this.clientId = '85245105-a359-49cc-81da-78928ee8b027';
    this.tenantId = 'common';
    this.scopes = ['openid', 'profile', 'email', 'User.Read'];
  }

  // Iniciar flujo de autenticación
  async login() {
    try {
      console.log('=== AUTH DEBUG START ===');
      console.log('Client ID:', this.clientId);
      console.log('Tenant ID:', this.tenantId);
      console.log('Scopes:', this.scopes);
      
      const redirectUri = this.getRedirectUrl();
      console.log('Redirect URI:', redirectUri);
      console.log('Full Extension ID:', chrome.runtime.id);

      const authUrl = `https://login.microsoftonline.com/${this.tenantId}/oauth2/v2.0/authorize?` +
        `client_id=${this.clientId}` +
        `&response_type=token` +
        `&redirect_uri=${encodeURIComponent(redirectUri)}` +
        `&scope=${encodeURIComponent(this.scopes.join(' '))}` +
        `&response_mode=fragment` +
        `&prompt=select_account`; // 👈 FORZAR SELECCIÓN DE CUENTA

      console.log('Generated Auth URL (first 200 chars):', authUrl.substring(0, 200) + '...');
      console.log('=== AUTH DEBUG END ===');

      return new Promise((resolve, reject) => {
        console.log('Launching auth flow...');
        
        chrome.identity.launchWebAuthFlow({
          url: authUrl,
          interactive: true
        }, (responseUrl) => {
          console.log('Auth flow response received');
          
          if (chrome.runtime.lastError) {
            console.error('Chrome runtime error:', chrome.runtime.lastError);
            const error = new Error(`Chrome Auth Error: ${chrome.runtime.lastError.message}`);
            reject(error);
            return;
          }

          console.log('Response URL:', responseUrl);

          if (!responseUrl) {
            const error = new Error('No response URL - user may have cancelled or popup was blocked');
            console.error('No response URL error:', error);
            reject(error);
            return;
          }

          try {
            // Check for error in response
            if (responseUrl.includes('error=')) {
              const errorParams = new URLSearchParams(responseUrl.split('#')[1] || responseUrl.split('?')[1]);
              const errorCode = errorParams.get('error');
              const errorDesc = errorParams.get('error_description');
              const errorMsg = `Azure AD Error: ${errorCode} - ${errorDesc}`;
              console.error('Azure AD error in response:', errorMsg);
              reject(new Error(errorMsg));
              return;
            }

            const hashParams = responseUrl.split('#')[1];
            if (!hashParams) {
              const error = new Error('No hash parameters in response URL');
              console.error('Hash params error:', error, 'Full URL:', responseUrl);
              reject(error);
              return;
            }

            const params = new URLSearchParams(hashParams);
            const accessToken = params.get('access_token');
            
            if (accessToken) {
              console.log('Access token successfully received');
              this.handleAuthSuccess(accessToken).then(resolve).catch(reject);
            } else {
              const error = new Error('No access token in response');
              console.error('No access token error. Response params:', Object.fromEntries(params));
              reject(error);
            }
          } catch (error) {
            console.error('Error processing auth response:', error);
            reject(error);
          }
        });
      });
    } catch (error) {
      console.error('Login method error:', error);
      throw error;
    }
  }

  // Manejar éxito de autenticación
  async handleAuthSuccess(accessToken) {
    // Obtener información del usuario
    const userInfo = await this.getUserInfo(accessToken);
    
    // Guardar en storage
    await storageSet({
      entraIdUser: {
        accessToken,
        userInfo,
        loginTime: Date.now()
      }
    });

    // Configurar automáticamente el dominio de empresa
    await this.autoConfigureCompanyDomain(userInfo);

    return userInfo;
  }

  // Obtener información del usuario desde Microsoft Graph
  async getUserInfo(accessToken) {
    const response = await fetch('https://graph.microsoft.com/v1.0/me', {
      headers: {
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      }
    });

    if (!response.ok) {
      throw new Error('Error obteniendo información del usuario');
    }

    return await response.json();
  }

  // Configurar automáticamente dominio de empresa
  async autoConfigureCompanyDomain(userInfo) {
    const email = userInfo.mail || userInfo.userPrincipalName;
    if (email && email.includes('@')) {
      const domain = email.split('@')[1];
      await storageSet({ companyDomain: domain });
      console.log('Dominio de empresa configurado automáticamente:', domain);
      
      // Enviar mensaje para actualizar la UI
      chrome.runtime.sendMessage({
        action: 'companyDomainAutoConfigured',
        domain: domain
      });
    }
  }

  // 👇 NUEVO: Cerrar sesión COMPLETO que fuerza nuevo login
  async logout() {
    try {
      // 1. Limpiar todo el almacenamiento local relacionado con la autenticación
      await storageSet({ 
        entraIdUser: null,
        companyDomain: null // También limpiamos el dominio para forzar reconfiguración
      });

      // 2. Forzar limpieza de caché del navegador para esta extensión
      await this.clearBrowserAuthCache();

      console.log('✅ Sesión cerrada completamente - almacenamiento limpiado');

    } catch (error) {
      console.error('Error en logout completo:', error);
      throw error;
    }
  }

  // 👇 NUEVO: Limpiar caché de autenticación del navegador
  async clearBrowserAuthCache() {
    return new Promise((resolve) => {
      // Limpiar caché y cookies relacionadas con Microsoft
      chrome.browsingData.remove({
        origins: [
          'https://login.microsoftonline.com/',
          'https://graph.microsoft.com/'
        ]
      }, {
        cookies: true,
        cache: true,
        localStorage: true,
        sessionStorage: true
      }, () => {
        console.log('✅ Caché de autenticación limpiado');
        resolve();
      });
    });
  }

  // Verificar si está autenticado
  async isAuthenticated() {
    const data = await storageGet('entraIdUser');
    if (!data.entraIdUser) return false;
    
    // Verificar si el token ha expirado (opcional - 1 hora)
    const loginTime = data.entraIdUser.loginTime;
    const now = Date.now();
    const oneHour = 60 * 60 * 1000;
    
    if (now - loginTime > oneHour) {
      // Token expirado, hacer logout automático
      await this.logout();
      return false;
    }
    
    return true;
  }

  // Obtener usuario actual
  async getCurrentUser() {
    const data = await storageGet('entraIdUser');
    return data.entraIdUser;
  }

  // Verificar si necesita autenticación automática
  async shouldAutoAuthenticate() {
    const data = await storageGet(['entraIdUser', 'companyDomain', 'autoAuthEnabled']);
    const autoAuthEnabled = data.autoAuthEnabled !== false; // Por defecto true
    
    // Auto-autenticar si no hay usuario Y no hay dominio configurado Y auto-auth está habilitado
    return !data.entraIdUser && !data.companyDomain && autoAuthEnabled;
  }

  getRedirectUrl() {
    return `https://${chrome.runtime.id}.chromiumapp.org/`;
  }
}

// Instancia global
const entraAuth = new EntraIDAuth();