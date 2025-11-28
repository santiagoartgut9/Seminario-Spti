function storageGet(keys) {
  return new Promise(resolve => chrome.storage.local.get(keys, (r) => resolve(r || {})));
}

function storageSet(obj) {
  return new Promise(resolve => chrome.storage.local.set(obj, () => resolve()));
}

// Elementos de la UI
const loginScreen = document.getElementById('loginScreen');
const mainContent = document.getElementById('mainContent');
const loginButton = document.getElementById('loginButton');
const logoutButton = document.getElementById('logoutButton');
const loginStatus = document.getElementById('loginStatus');

// Navegación por pestañas (solo para contenido principal)
function setupTabs() {
  document.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
      
      tab.classList.add('active');
      document.getElementById(tab.dataset.tab).classList.add('active');
    });
  });
}

// Configurar acordeones
function setupAccordions() {
  document.querySelectorAll('.accordion-header').forEach(header => {
    header.addEventListener('click', () => {
      const content = header.nextElementSibling;
      const arrow = header.querySelector('.accordion-arrow');
      
      // Toggle contenido
      content.classList.toggle('open');
      arrow.classList.toggle('open');
    });
  });
}

// Verificar estado de autenticación al cargar
document.addEventListener('DOMContentLoaded', async () => {
  console.log('Inicializando protección empresarial...');
  await checkAuthStatus();
  
  // Event listeners
  loginButton.addEventListener('click', handleLogin);
  if (logoutButton) {
    logoutButton.addEventListener('click', handleLogout);
  }
});

// Manejar login
async function handleLogin() {
  try {
    loginStatus.textContent = 'Conectando con Microsoft Entra ID...';
    loginButton.disabled = true;
    
    await entraAuth.login();
    await checkAuthStatus();
    
    loginStatus.textContent = 'Autenticación exitosa';
    
  } catch (error) {
    console.error('Login error:', error);
    loginStatus.textContent = 'Error: ' + getErrorMessage(error);
    loginButton.disabled = false;
  }
}

// Manejar logout
async function handleLogout() {
  try {
    // Mostrar mensaje de confirmación
    const confirmed = confirm('¿Estás seguro de que quieres cerrar sesión? Tendrás que ingresar tus credenciales nuevamente.');
    
    if (!confirmed) {
      return;
    }

    showMessage('Cerrando sesión...', 'info');
    
    // Ejecutar logout completo
    await entraAuth.logout();
    
    // Forzar recarga completa del estado de autenticación
    await checkAuthStatus();
    
    showMessage('Sesión cerrada completamente', 'success');
    
  } catch (error) {
    console.error('Logout error:', error);
    showMessage('Error cerrando sesión: ' + error.message, 'error');
  }
}

// Verificar estado de autenticación
async function checkAuthStatus() {
  try {
    const isAuthenticated = await entraAuth.isAuthenticated();
    
    if (isAuthenticated) {
      const user = await entraAuth.getCurrentUser();
      updateUserInfo(user);
      showMainContent();
      
      // Cargar configuración solo si está autenticado
      await loadSettings();
      await loadUserDomains();
      await loadStats();
      await loadCompanyConfig();
      setupTabs();
      setupAccordions();
      
      // Configurar event listeners para empleados y subdominios
      setupEmployeeListeners();
      setupSubdomainListeners();
      
    } else {
      showLoginScreen();
    }
  } catch (error) {
    console.error('Error checking auth status:', error);
    showLoginScreen();
  }
}

// Configurar event listeners para empleados
function setupEmployeeListeners() {
  const addEmployeeBtn = document.getElementById('addEmployee');
  const verifyEmployeeBtn = document.getElementById('verifyEmployee');
  
  if (addEmployeeBtn) {
    addEmployeeBtn.addEventListener('click', addEmployee);
  }
  
  if (verifyEmployeeBtn) {
    verifyEmployeeBtn.addEventListener('click', verifyEmployee);
  }
}

// Configurar event listeners para subdominios
function setupSubdomainListeners() {
  const addSubdomainBtn = document.getElementById('addSubdomain');
  if (addSubdomainBtn) {
    addSubdomainBtn.addEventListener('click', addSubdomain);
  }
}

// Mostrar pantalla de login
function showLoginScreen() {
  loginScreen.style.display = 'flex';
  mainContent.style.display = 'none';
  loginStatus.textContent = '';
  loginButton.disabled = false;
}

// Mostrar contenido principal
function showMainContent() {
  loginScreen.style.display = 'none';
  mainContent.style.display = 'block';
}

// Actualizar información del usuario
function updateUserInfo(user) {
  const displayName = document.getElementById('userDisplayName');
  const userEmail = document.getElementById('userEmail');
  
  if (displayName && userEmail && user) {
    displayName.textContent = user.userInfo.displayName || 'Usuario';
    userEmail.textContent = user.userInfo.mail || user.userInfo.userPrincipalName;
  }
}

// Obtener mensaje de error legible
function getErrorMessage(error) {
  if (typeof error === 'string') return error;
  if (error.message) return error.message;
  if (error.error) return error.error;
  return 'Error desconocido en la autenticación';
}

// ========== FUNCIONALIDADES DE EMPLEADOS ==========

// Agregar empleado - ACTUALIZADA CON CORREO
async function addEmployee() {
  const fullName = document.getElementById('employeeFullName').value.trim();
  const id = document.getElementById('employeeId').value.trim();
  const phone = document.getElementById('employeePhone').value.trim();
  const email = document.getElementById('employeeEmail').value.trim(); // 👈 NUEVO CAMPO
  const category = document.getElementById('employeeCategory').value;
  
  // 👇 VALIDACIÓN ACTUALIZADA CON CORREO
  if (!fullName || !id || !phone || !email) {
    showMessage('Por favor completa todos los campos', 'error');
    return;
  }

  // 👇 VALIDACIÓN DE FORMATO DE CORREO
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
    showMessage('Por favor ingresa un correo electrónico válido', 'error');
    return;
  }
  
  try {
    const data = await storageGet('employees');
    const employees = data.employees || [];
    
    // Verificar si el ID ya existe
    if (employees.find(emp => emp.id === id)) {
      showMessage('El ID del empleado ya existe', 'warning');
      return;
    }

    // 👇 VERIFICAR SI EL CORREO YA EXISTE
    if (employees.find(emp => emp.email === email)) {
      showMessage('El correo del empleado ya existe', 'warning');
      return;
    }
    
    const newEmployee = {
      fullName,
      id,
      phone,
      email, // 👈 NUEVO CAMPO INCLUIDO
      category,
      added: new Date().toISOString()
    };
    
    employees.push(newEmployee);
    
    await storageSet({ employees });
    
    // 👇 LIMPIAR FORMULARIO COMPLETO (INCLUYENDO CORREO)
    document.getElementById('employeeFullName').value = '';
    document.getElementById('employeeId').value = '';
    document.getElementById('employeePhone').value = '';
    document.getElementById('employeeEmail').value = '';
    
    showMessage('Empleado agregado correctamente', 'success');
    
  } catch (error) {
    showMessage('Error agregando empleado: ' + error.message, 'error');
  }
}

// Verificar empleado - ACTUALIZADA PARA MOSTRAR CORREO
async function verifyEmployee() {
  const employeeId = document.getElementById('verifyEmployeeId').value.trim();
  const employeeName = document.getElementById('verifyEmployeeName').value.trim();
  const employeeCategory = document.getElementById('verifyEmployeeCategory').value;
  const resultDiv = document.getElementById('employeeResult');
  
  if (!employeeId && !employeeName && !employeeCategory) {
    showMessage('Por favor ingresa al menos un criterio de búsqueda', 'error');
    return;
  }
  
  try {
    const data = await storageGet('employees');
    const employees = data.employees || [];
    
    // 👇 LÓGICA DE BÚSQUEDA EXACTA (MANTENIDA)
    const results = employees.filter(emp => {
      let matches = true;
      
      if (employeeId && emp.id !== employeeId) {
        matches = false;
      }
      
      if (employeeName && emp.fullName.toLowerCase() !== employeeName.toLowerCase()) {
        matches = false;
      }
      
      if (employeeCategory && emp.category !== employeeCategory) {
        matches = false;
      }
      
      return matches;
    });
    
    if (results.length > 0) {
      const employee = results[0];
      resultDiv.innerHTML = `
        <div style="color: #27ae60; background: rgba(39, 174, 96, 0.1); padding: 12px; border-radius: 6px;">
          <strong>EMPLEADO REGISTRADO Y VERIFICADO</strong><br>
          <small>Nombre: ${employee.fullName}</small><br>
          <small>ID: ${employee.id}</small><br>
          <small>Correo: ${employee.email}</small><br> <!-- 👈 CORREO AGREGADO -->
          <small>Cargo: ${getCategoryName(employee.category)}</small><br>
          <small>Teléfono: ${employee.phone}</small>
        </div>
      `;
      showMessage('Empleado verificado correctamente', 'success');
    } else {
      resultDiv.innerHTML = `
        <div style="color: #e74c3c; background: rgba(231, 76, 60, 0.1); padding: 12px; border-radius: 6px;">
          <strong>EMPLEADO NO REGISTRADO</strong><br>
          <small>No se encontró ningún empleado con los criterios exactos proporcionados</small>
        </div>
      `;
      showMessage('Empleado no encontrado', 'error');
    }
  } catch (error) {
    resultDiv.innerHTML = 'Error en la verificación';
    showMessage('Error verificando empleado: ' + error.message, 'error');
  }
}

// Obtener nombre de categoría
function getCategoryName(category) {
  const categories = {
    'ventas': 'Ventas',
    'marketing': 'Marketing',
    'call-center': 'Call Center',
    'diseno': 'Diseño',
    'gerencia': 'Gerencia'
  };
  
  return categories[category] || 'Desconocido';
}

// ========== FUNCIONALIDADES DE SUBDOMINIOS/CORREOS ==========

// Agregar subdominio o correo
async function addSubdomain() {
  const subdomain = document.getElementById('newSubdomain').value.trim();
  const type = document.getElementById('subdomainType').value;
  
  if (!subdomain) {
    showMessage('Por favor ingresa un subdominio o correo', 'error');
    return;
  }
  
  try {
    const data = await storageGet('subdomains');
    const subdomains = data.subdomains || [];
    
    // Verificar si el subdominio ya existe
    if (subdomains.find(sd => sd.value === subdomain)) {
      showMessage('El subdominio o correo ya existe', 'warning');
      return;
    }
    
    const newSubdomain = {
      value: subdomain,
      type: type,
      added: new Date().toISOString()
    };
    
    subdomains.push(newSubdomain);
    
    await storageSet({ subdomains });
    
    // Limpiar formulario
    document.getElementById('newSubdomain').value = '';
    
    showMessage('Subdominio/correo agregado correctamente', 'success');
    
  } catch (error) {
    showMessage('Error agregando subdominio/correo: ' + error.message, 'error');
  }
}

// ========== FUNCIONALIDADES EXISTENTES ==========

async function loadSettings() {
  const settings = await storageGet([
    'checkEnabled',
    'googleApiKey',
    'urlhausKey', 
    'phishtankKey',
    'localBlacklist'
  ]);
  
  const enabledCheckbox = document.getElementById('enabled');
  if (enabledCheckbox) {
    enabledCheckbox.checked = settings.checkEnabled !== false;
    enabledCheckbox.addEventListener('change', toggleProtection);
  }
  
  if (document.getElementById('googleApiKey')) {
    document.getElementById('googleApiKey').value = settings.googleApiKey || '';
  }
  if (document.getElementById('urlhausKey')) {
    document.getElementById('urlhausKey').value = settings.urlhausKey || '';
  }
  if (document.getElementById('phishtankKey')) {
    document.getElementById('phishtankKey').value = settings.phishtankKey || '';
  }
  if (document.getElementById('localList')) {
    document.getElementById('localList').value = (settings.localBlacklist || []).join('\n');
  }
  
  // Configurar event listeners solo si los elementos existen
  const checkDomainBtn = document.getElementById('checkDomain');
  if (checkDomainBtn) {
    checkDomainBtn.addEventListener('click', checkDomain);
  }
  
  const addDomainBtn = document.getElementById('addDomain');
  if (addDomainBtn) {
    addDomainBtn.addEventListener('click', addUserDomain);
  }
  
  const saveConfigBtn = document.getElementById('saveConfig');
  if (saveConfigBtn) {
    saveConfigBtn.addEventListener('click', saveConfig);
  }
  
  const saveCompanyBtn = document.getElementById('saveCompany');
  if (saveCompanyBtn) {
    saveCompanyBtn.addEventListener('click', saveCompanyDomain);
  }
  
  const checkSubdomainBtn = document.getElementById('checkSubdomain');
  if (checkSubdomainBtn) {
    checkSubdomainBtn.addEventListener('click', checkSubdomain);
  }
}

// Cargar configuración de empresa
async function loadCompanyConfig() {
  try {
    const response = await new Promise((resolve) => {
      chrome.runtime.sendMessage({
        action: 'getCompanyConfig'
      }, resolve);
    });
    
    if (response.success) {
      const config = response.config;
      const companyDomainInput = document.getElementById('companyDomain');
      const companyStatus = document.getElementById('companyStatus');
      
      if (companyDomainInput) {
        companyDomainInput.value = config.companyDomain || 'clinicaobesidadenvejecimiento.com';
      }
      
      if (companyStatus) {
        if (config.companyDomain) {
          companyStatus.innerHTML = `Empresa configurada: <strong>${config.companyDomain}</strong>`;
          companyStatus.className = 'company-status company-configured';
        } else {
          companyStatus.innerHTML = 'Empresa configurada: <strong>clinicaobesidadenvejecimiento.com</strong>';
          companyStatus.className = 'company-status company-configured';
        }
      }
    }
  } catch (error) {
    console.error('Error loading company config:', error);
  }
}

async function loadUserDomains() {
  const data = await storageGet('userDomains');
  const domains = data.userDomains || [];
  const list = document.getElementById('userDomainsList');
  
  if (!list) return;
  
  if (domains.length === 0) {
    list.innerHTML = `
      <div style="text-align: center; padding: 20px; opacity: 0.7; font-size: 12px;">
        No hay dominios registrados<br>
        <small>Agrega dominios para un control personalizado</small>
      </div>
    `;
    return;
  }
  
  list.innerHTML = domains.map(domain => `
    <div class="user-domain-item">
      <div>
        <div style="font-weight: 600; font-size: 14px;">${domain.domain}</div>
        <div style="font-size: 11px; opacity: 0.9; margin-top: 2px;">
          ${domain.category} • 
          <span class="status-indicator ${getStatusClass(domain.status)}">
            ${getStatusText(domain.status)}
          </span>
        </div>
        ${domain.notes ? `<div style="font-size: 10px; margin-top: 4px; opacity: 0.8;">${domain.notes}</div>` : ''}
        <div style="font-size: 9px; opacity: 0.6; margin-top: 3px;">
          ${new Date(domain.added).toLocaleDateString('es-CO')}
        </div>
      </div>
      <div class="domain-actions">
        <button class="icon-btn" onclick="deleteDomain('${domain.domain}')" title="Eliminar dominio">🗑️</button>
      </div>
    </div>
  `).join('');
}

function getStatusClass(status) {
  switch(status) {
    case 'clean': return 'status-safe';
    case 'suspicious': return 'status-warning';
    case 'malicious': return 'status-danger';
    default: return 'status-safe';
  }
}

function getStatusText(status) {
  switch(status) {
    case 'clean': return 'Seguro';
    case 'suspicious': return 'Sospechoso';
    case 'malicious': return 'Peligroso';
    default: return 'Desconocido';
  }
}

async function loadStats() {
  const userDomains = await storageGet('userDomains');
  const domains = userDomains.userDomains || [];
  const maliciousCount = domains.filter(d => d.status === 'malicious').length;
  
  const totalChecked = document.getElementById('totalChecked');
  const threatsBlocked = document.getElementById('threatsBlocked');
  
  if (totalChecked) totalChecked.textContent = domains.length;
  if (threatsBlocked) threatsBlocked.textContent = maliciousCount;
}

async function toggleProtection() {
  const enabled = document.getElementById('enabled').checked;
  await storageSet({ checkEnabled: enabled });
  showMessage(`Protección en tiempo real ${enabled ? 'activada' : 'desactivada'}`, enabled ? 'success' : 'warning');
}

async function checkDomain() {
  const domainInput = document.getElementById('domainInput');
  const domain = domainInput.value.trim();
  
  if (!domain) {
    showMessage('Por favor ingresa un dominio', 'error');
    return;
  }
  
  if (!/^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z]{2,})+$/.test(domain)) {
    showMessage('Formato de dominio inválido', 'error');
    return;
  }
  
  try {
    showMessage('Consultando múltiples fuentes de seguridad...', 'info');
    
    const response = await new Promise((resolve) => {
      chrome.runtime.sendMessage({
        action: 'checkDomain',
        domain: domain
      }, resolve);
    });
    
    if (response.success) {
      showMessage('Verificación completada', 'success');
      await loadStats();
    } else {
      showMessage('Error en la verificación: ' + response.error, 'error');
    }
  } catch (error) {
    showMessage('Error: ' + error.message, 'error');
  }
}

async function checkSubdomain() {
  const subdomainInput = document.getElementById('subdomainInput');
  const subdomain = subdomainInput.value.trim();
  const resultDiv = document.getElementById('subdomainResult');
  
  if (!subdomain) {
    showMessage('Por favor ingresa un subdominio', 'error');
    return;
  }
  
  try {
    showMessage('Verificando subdominio...', 'info');
    
    const response = await new Promise((resolve) => {
      chrome.runtime.sendMessage({
        action: 'checkSubdomain',
        subdomain: subdomain
      }, resolve);
    });
    
    if (response.success) {
      const result = response.result;
      
      if (!result.checked) {
        resultDiv.innerHTML = '<strong>NO PERTENECE A LA EMPRESA</strong><br><small>Este dominio no está asociado a tu empresa configurada</small>';
        resultDiv.style.color = '#e74c3c';
        resultDiv.style.background = 'rgba(231, 76, 60, 0.1)';
        resultDiv.style.padding = '12px';
        resultDiv.style.borderRadius = '6px';
        showMessage('Dominio no pertenece a la empresa', 'error');
      } else if (result.isValid) {
        resultDiv.innerHTML = `<strong>SUBDOMINIO AUTORIZADO</strong><br><small>Este subdominio está en la lista de permitidos</small>`;
        resultDiv.style.color = '#27ae60';
        resultDiv.style.background = 'rgba(39, 174, 96, 0.1)';
        resultDiv.style.padding = '12px';
        resultDiv.style.borderRadius = '6px';
        showMessage('Subdominio autorizado', 'success');
      } else {
        resultDiv.innerHTML = `<strong>SUBDOMINIO NO AUTORIZADO</strong><br><small>¡POSIBLE AMENAZA DE SEGURIDAD!</small><br><small>Este subdominio no está en la lista de permitidos</small>`;
        resultDiv.style.color = '#e74c3c';
        resultDiv.style.background = 'rgba(231, 76, 60, 0.1)';
        resultDiv.style.padding = '12px';
        resultDiv.style.borderRadius = '6px';
        showMessage('Subdominio no autorizado - Posible amenaza', 'error');
      }
    } else {
      resultDiv.innerHTML = 'Error en la verificación';
      resultDiv.style.color = '#e74c3c';
      showMessage('Error verificando subdominio', 'error');
    }
  } catch (error) {
    resultDiv.innerHTML = 'Error en la verificación';
    resultDiv.style.color = '#e74c3c';
    showMessage('Error: ' + error.message, 'error');
  }
}

async function saveCompanyDomain() {
  const companyDomain = document.getElementById('companyDomain').value.trim();
  
  if (!companyDomain) {
    showMessage('Por favor ingresa el dominio de la empresa', 'error');
    return;
  }
  
  if (!/^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z]{2,})+$/.test(companyDomain)) {
    showMessage('Formato de dominio inválido', 'error');
    return;
  }
  
  try {
    const response = await new Promise((resolve) => {
      chrome.runtime.sendMessage({
        action: 'saveCompanyDomain',
        domain: companyDomain
      }, resolve);
    });
    
    if (response.success) {
      await loadCompanyConfig();
      showMessage('Dominio de empresa guardado correctamente', 'success');
    } else {
      showMessage('Error guardando dominio: ' + response.error, 'error');
    }
  } catch (error) {
    showMessage('Error guardando dominio: ' + error.message, 'error');
  }
}

async function addUserDomain() {
  const domain = document.getElementById('newDomain').value.trim();
  const category = document.getElementById('domainCategory').value;
  const status = document.getElementById('domainStatus').value;
  const notes = document.getElementById('domainNotes').value.trim();
  
  if (!domain) {
    showMessage('Por favor ingresa un dominio', 'error');
    return;
  }
  
  if (!/^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(\.[a-zA-Z]{2,})+$/.test(domain)) {
    showMessage('Formato de dominio inválido', 'error');
    return;
  }
  
  try {
    const data = await storageGet('userDomains');
    const domains = data.userDomains || [];
    
    if (domains.find(d => d.domain === domain)) {
      showMessage('El dominio ya está registrado', 'warning');
      return;
    }
    
    domains.push({
      domain,
      category,
      status,
      notes,
      added: new Date().toISOString()
    });
    
    await storageSet({ userDomains: domains });
    
    document.getElementById('newDomain').value = '';
    document.getElementById('domainNotes').value = '';
    
    await loadUserDomains();
    await loadStats();
    showMessage('Dominio agregado correctamente', 'success');
    
  } catch (error) {
    showMessage('Error agregando dominio: ' + error.message, 'error');
  }
}

async function deleteDomain(domain) {
  if (!confirm(`¿Estás seguro de que quieres eliminar "${domain}"?`)) {
    return;
  }
  
  try {
    const data = await storageGet('userDomains');
    const domains = data.userDomains || [];
    const filtered = domains.filter(d => d.domain !== domain);
    
    await storageSet({ userDomains: filtered });
    await loadUserDomains();
    await loadStats();
    showMessage('Dominio eliminado', 'success');
  } catch (error) {
    showMessage('Error eliminando dominio', 'error');
  }
}

async function saveConfig() {
  try {
    const localList = document.getElementById('localList').value.split('\n').map(s => s.trim()).filter(Boolean);
    
    const settings = {
      googleApiKey: document.getElementById('googleApiKey').value.trim(),
      urlhausKey: document.getElementById('urlhausKey').value.trim(),
      phishtankKey: document.getElementById('phishtankKey').value.trim(),
      localBlacklist: localList
    };
    
    await storageSet(settings);
    showMessage('Configuración guardada correctamente', 'success');
  } catch (error) {
    showMessage('Error guardando configuración: ' + error.message, 'error');
  }
}

function showMessage(message, type = 'info') {
  const messageEl = document.createElement('div');
  messageEl.textContent = message;
  messageEl.style.cssText = `
    position: fixed;
    top: 15px;
    right: 15px;
    background: ${type === 'success' ? '#27ae60' : type === 'error' ? '#e74c3c' : type === 'warning' ? '#f39c12' : '#2980b9'};
    color: white;
    padding: 12px 16px;
    border-radius: 8px;
    font-size: 13px;
    font-weight: 600;
    z-index: 10000;
    box-shadow: 0 6px 20px rgba(0,0,0,0.3);
    max-width: 280px;
    word-wrap: break-word;
    border-left: 4px solid ${type === 'success' ? '#219653' : type === 'error' ? '#c0392b' : type === 'warning' ? '#e67e22' : '#1c6ea4'};
  `;
  
  document.body.appendChild(messageEl);
  
  setTimeout(() => {
    if (messageEl.parentNode) {
      messageEl.style.opacity = '0';
      messageEl.style.transition = 'opacity 0.5s ease';
      setTimeout(() => {
        if (messageEl.parentNode) {
          messageEl.parentNode.removeChild(messageEl);
        }
      }, 500);
    }
  }, 4000);
}

// Hacer funciones globales
window.deleteDomain = deleteDomain;