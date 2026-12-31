/* Shared account and storefront controls. */
(() => {
  'use strict';
  const supplierPage = document.body.dataset.authRequired === 'supplier' || document.body.dataset.role === 'supplier';
  const homePage = document.body.dataset.page === 'index';
  const bagPage = document.body.dataset.page === 'bag';
  let pageRole = supplierPage ? 'supplier' : 'guest';

  function notify(message) {
    let banner = document.querySelector('[data-shop-notice]');
    if (!banner) {
      banner = document.createElement('p');
      banner.dataset.shopNotice = '';
      banner.className = 'account-panel';
      banner.setAttribute('role', 'status');
      (document.querySelector('main') || document.body).prepend(banner);
    }
    banner.textContent = message;
  }

  function signedIn(role, created) {
    sessionStorage.setItem('shopRole', role);
    if (created) sessionStorage.setItem('shopNotice', 'Account created. You are signed in as a ' + role + '.');
    location.assign(role === 'supplier' ? 'supplier-workspace.html' :
      bagPage ? 'buyer_bag.html' : 'buyer_marketplace.html?view=buyer');
  }

  const notice = sessionStorage.getItem('shopNotice');
  if (notice) {
    sessionStorage.removeItem('shopNotice');
    notify(notice);
  }
  document.body.dataset.role = pageRole;
  const boundDialogs = new WeakSet();
  const sessionActions = {};
  sessionActions.signOut = async () => {
    const response = await fetch(pageRole === 'supplier' ? '/api/suppliers/logout' : '/api/buyers/logout', {
      method: 'POST',
      credentials: 'same-origin',
    });

    if (response.status !== 204) {
      throw new Error('Sign out could not be confirmed. Please try again.');
    }
  };
  let signingOut = false;
  async function signOut(button) {
    if (signingOut) return;
    let status = button.parentElement.querySelector('[data-sign-out-status]');
    if (!status) { status = document.createElement('span'); status.className = 'hint'; status.dataset.signOutStatus = ''; status.setAttribute('role', 'status'); button.after(status); }
    if (!sessionActions.signOut && document.body.dataset.roleSource === 'server') { status.textContent = 'Sign out is not available yet. Please try again later.'; return; }
    signingOut = true; button.disabled = true; button.setAttribute('aria-busy', 'true'); status.textContent = '';
    try {
      if (sessionActions.signOut) await sessionActions.signOut();
      sessionStorage.removeItem('shopRole');
      location.assign('index.html?view=guest');
    } catch (error) { status.textContent = error.message || 'Sign out failed. Please try again.'; }
    finally { signingOut = false; button.disabled = false; button.setAttribute('aria-busy', 'false'); }
  }
  function bindContent() {
    // Shared public-page links keep their frontend layout context.
    document.querySelectorAll('a[data-role-link]').forEach(link => {
      const target = new URL(link.getAttribute('href'), location.href);
      const page = target.pathname.split('/').pop();
      if (page === 'buyer_marketplace.html' || page === 'supplier-marketplace.html') {
        target.pathname = target.pathname.replace(/[^/]+$/, pageRole === 'supplier' ? 'supplier-marketplace.html' : 'buyer_marketplace.html');
        if (pageRole === 'supplier') target.searchParams.delete('view');
        else target.searchParams.set('view', pageRole);
      } else {
        target.searchParams.set('view', pageRole);
      }
      link.setAttribute('href', target.pathname.split('/').pop() + target.search + target.hash);
    });
    document.querySelectorAll('a[data-supplier-marketplace-link]').forEach(link => { link.setAttribute('href', 'supplier-marketplace.html'); });
    document.querySelectorAll('[data-visible-roles]').forEach(element => {
      element.hidden = !element.dataset.visibleRoles.split(/\s+/).includes(pageRole);
    });
    document.querySelectorAll('[data-buyer-only]').forEach(element => {
      if (pageRole === 'supplier') element.hidden = true;
    });
    document.querySelectorAll('[data-supplier-only]').forEach(element => { element.hidden = pageRole !== 'supplier'; });

    document.querySelectorAll('dialog').forEach(dialog => {
      if (boundDialogs.has(dialog)) return;
      boundDialogs.add(dialog);
      dialog.addEventListener('click', event => {
        if (event.target !== dialog) return;
        const r = dialog.getBoundingClientRect();
        if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close();
      });
      dialog.addEventListener('close', () => {
        if (!document.querySelector('dialog[open]')) {
          document.body.classList.remove('scroll-lock');
          openers.get(dialog)?.focus();
        }
      });
    });
    document.querySelectorAll('[data-delivery-toggle]').forEach(syncDelivery);
  }
  function syncDelivery(input) {
    const fields = input.closest('form')?.querySelector('[data-delivery-fields]');
    if (!fields) return;
    fields.hidden = !input.checked;
    fields.querySelectorAll('input').forEach(field => { field.disabled = !input.checked; });
  }

  function formStatus(form) {
    let element = form.querySelector('[role="status"], #supplier-signup-status');
    if (!element) {
      element = document.createElement('p');
      element.className = 'hint span-2';
      form.append(element);
    }
    element.setAttribute('role', 'status');
    return element;
  }

  const login = document.getElementById('login-dialog');
  const supplierSignupForm = document.getElementById('supplier-signup-form');

supplierSignupForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  event.stopPropagation();

  const button = supplierSignupForm.querySelector('button[type="submit"]');
  const status = formStatus(supplierSignupForm);
  if (button.disabled) return;

  const fields = new FormData(supplierSignupForm);
  button.disabled = true;
  status.textContent = 'Creating your account…';

  try {
    const response = await fetch('/api/suppliers/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        company: fields.get('company').trim(),
        city: fields.get('city').trim(),
        bio: fields.get('bio') || '',
        website: fields.get('website') || null,
        inquiry_email: fields.get('inquiry_email') || null,
        phone: fields.get('phone') || '',
        email: fields.get('email').trim(),
        password: fields.get('password'),
      }),
    });

    if (response.status === 201) {
      signedIn('supplier', true);
    } else if (response.status === 409) {
      status.textContent =
        'This email is already registered. Use Log in → Supplier.';
    } else if (response.status === 422) {
      status.textContent =
        'Check your business name, city, email and password, then try again.';
    } else {
      status.textContent = `Registration failed (${response.status}). Please try again.`;
    }
  } catch {
    status.textContent =
      'Could not confirm registration. Try signing in with the details you entered.';
  } finally {
    button.disabled = false;
  }
});
  const loginForm = document.getElementById('login-form');
  loginForm?.addEventListener('submit', async (event) => {
  const fields = new FormData(loginForm);
  const supplierLogin = fields.get('role') === 'supplier';

  event.preventDefault();
  event.stopPropagation();

  const button = loginForm.querySelector('button[type="submit"]');
  if (button.disabled) return;

  const status = formStatus(loginForm);
  button.disabled = true;
  status.textContent = 'Signing in…';

  try {
    const response = await fetch(supplierLogin ? '/api/suppliers/login' : '/api/bag/buyers/login', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: fields.get('email').trim(),
        password: fields.get('password'),
      }),
    });

    if (response.status === 200) {
      signedIn(supplierLogin ? 'supplier' : 'buyer', false);
      return;
    }

    if (response.status === 401) {
      status.textContent = 'Incorrect email or password. Please try again.';
    } else {
      status.textContent = `Sign-in failed (${response.status}). Please try again.`;
    }
  } catch {
    status.textContent = 'Could not reach StoffWende. Check your connection and try again.';
  }

  button.disabled = false;
});
  const buyerSignup = document.getElementById('buyer-signup-form');
  buyerSignup?.addEventListener('submit', async event => {
    event.preventDefault();
    event.stopPropagation();
    const button = buyerSignup.querySelector('button[type="submit"]');
    if (button.disabled) return;
    const status = formStatus(buyerSignup);
    const fields = new FormData(buyerSignup);
    if (fields.get('password') !== fields.get('confirmation')) {
      status.textContent = 'The passwords must match.';
      return;
    }
    button.disabled = true;
    status.textContent = 'Creating your account…';
    try {
      const response = await fetch('/api/bag/buyers/register', {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({email: fields.get('email').trim(), password: fields.get('password')}),
      });
      if (response.ok) {
        signedIn('buyer', true);
        return;
      }
      const result = await response.json();
      status.textContent = typeof result.detail === 'string' ? result.detail : 'Check your email and password.';
    } catch {
      status.textContent = 'Could not confirm registration. Try signing in.';
    } finally {
      button.disabled = false;
    }
  });
  const resetForm = document.getElementById('password-reset-form');
  const roles = login?.querySelector('.login-options');
  const openers = new WeakMap();
  const previews = new WeakMap();

  function showLogin() {
    if (!login) return;
    if (loginForm) loginForm.hidden = false;
    if (resetForm) resetForm.hidden = true;
    if (roles) roles.hidden = false;
    login.querySelector('h2').textContent = 'Log in';
  }
  function selectRole(role) {
    if (!login) return;
    login.querySelectorAll('[data-login-role]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.loginRole === role)));
    login.querySelectorAll('input[name="role"]').forEach(i => { i.value = role; });
    const access = login.querySelector('.login-access');
    if (access) access.textContent = role === 'buyer' ? 'Buyer access' : 'Supplier access';
    const purpose = login.querySelector('.login-purpose');
    if (purpose) purpose.textContent = role === 'buyer' ? 'Sign in to browse fabrics and place orders.' : 'Sign in to manage your fabrics and orders.';
  }
  function open(dialog, trigger) {
    if (!dialog || dialog.open || dialog.hidden || (pageRole === 'supplier' && dialog.hasAttribute('data-buyer-only'))) return;
    document.querySelectorAll('dialog[open]').forEach(d => d.close());
    if (dialog === login) {
      showLogin();
      const supplierPage = document.body.dataset.role === 'supplier' || location.pathname.startsWith('/supplier');
      selectRole(trigger.dataset.loginRoleDefault || (supplierPage ? 'supplier' : 'buyer'));
    }
    openers.set(dialog, trigger); dialog.showModal(); document.body.classList.add('scroll-lock');
  }
  document.addEventListener('click', event => {
    const logout = event.target.closest('[data-sign-out]'); if (logout) { event.preventDefault(); signOut(logout); return; }
    const notice=event.target.closest('[data-frontend-notice]'); if(notice){let status=notice.nextElementSibling;if(!status||!status.hasAttribute('data-control-status')){status=document.createElement('p');status.className='hint';status.setAttribute('role','status');status.setAttribute('data-control-status','');notice.after(status);}status.textContent=notice.dataset.frontendNotice;return;}
    const trigger = event.target.closest('[data-open-dialog]');
    if (trigger) { event.preventDefault(); open(document.getElementById(trigger.dataset.openDialog), trigger); return; }
    const closer = event.target.closest('[data-close-dialog]');
    if (closer) { closer.closest('dialog')?.close(); return; }
    const roleButton = event.target.closest('[data-login-role]');
    if (roleButton) selectRole(roleButton.dataset.loginRole);
    if (event.target.closest('[data-password-reset]')) {
      loginForm.hidden = true; resetForm.hidden = false; roles.hidden = true;
      login.querySelector('h2').textContent = 'Forgot password';
      resetForm.querySelector('input[type="email"]').focus();
    }
    if (event.target.closest('[data-back-to-login]')) showLogin();
  });
  document.addEventListener('keydown', event => {
    if (!['Enter', ' '].includes(event.key) || event.target.matches('button,input,select,textarea,a,summary')) return;
    const trigger = event.target.closest('[data-open-dialog]');
    if (trigger) { event.preventDefault(); open(document.getElementById(trigger.dataset.openDialog), trigger); }
  });
  document.addEventListener('submit', event => {
    if (!event.target.matches('form[data-frontend-form]') || event.target.hasAttribute('data-buyer-action') || event.target.hasAttribute('data-supplier-action')) return;
    event.preventDefault();
    let status=event.target.querySelector('[data-form-preview-status]');
    if(!status){status=document.createElement('p');status.className='hint span-2';status.setAttribute('role','status');status.setAttribute('data-form-preview-status','');(event.target.querySelector('[data-form-status]') || event.target).append(status);}
    status.textContent='Frontend form only — no information was sent.';
  });
  document.querySelectorAll('[data-table-search]').forEach(input => input.addEventListener('input', () => {
    const table = document.getElementById(input.dataset.tableSearch);
    const query = input.value.trim().toLocaleLowerCase(); let matches = 0;
    table.querySelectorAll('[data-table-row]').forEach(row => { row.hidden = !row.textContent.toLocaleLowerCase().includes(query); if (!row.hidden) matches++; });
    const empty = table.querySelector('[data-table-empty]'); if (empty) empty.hidden = matches > 0 || !query;
  }));
  document.addEventListener('change', event => {
    const input = event.target;
    if (input.matches('[data-delivery-toggle]')) syncDelivery(input);
    if (!input.matches('[data-image-input]')) return;
    const image = document.getElementById(input.dataset.previewId), file = input.files[0];
    if (!image) return;
    const old = previews.get(input);
    if (old) URL.revokeObjectURL(old);
    image.hidden = !file;
    if (!file) { image.removeAttribute('src'); return; }
    const url = URL.createObjectURL(file);
    previews.set(input, url);
    image.src = url;
  });
  document.addEventListener('stoffwende:listings-updated', bindContent);
  document.addEventListener('stoffwende:content-updated', bindContent);
  window.StoffwendeUI = Object.freeze({
    openDialog(id, trigger) { open(document.getElementById(id), trigger || document.activeElement); },
    configure(options = {}) {
      if (Object.hasOwn(options, 'signOut')) {
        if (options.signOut !== null && typeof options.signOut !== 'function') throw new TypeError('signOut must be a function or null.');
        sessionActions.signOut = options.signOut;
      }
    }
  });
  async function sessionFor(role) {
    const response = await fetch('/api/' + role + 's/me', {cache: 'no-store'});
    if (response.status === 401) return null;
    if (!response.ok) throw new Error('Session temporarily unavailable');
    return response.json();
  }

  async function restoreSession() {
    try {
      let role = supplierPage || (homePage && sessionStorage.getItem('shopRole') === 'supplier')
        ? 'supplier' : 'buyer';
      let account = await sessionFor(role);
      if (homePage && !account) {
        role = role === 'buyer' ? 'supplier' : 'buyer';
        account = await sessionFor(role);
      }
      if (!account && (supplierPage || document.body.dataset.page === 'account')) {
        sessionStorage.setItem('shopNotice', 'Please log in to open your account.');
        location.replace('index.html');
        return;
      }
      pageRole = account ? role : 'guest';
      document.body.dataset.role = pageRole;
      if (pageRole === 'supplier' && supplierPage) {
        const response = await fetch('/api/suppliers/' + account.supplier_id + '/profile', {cache: 'no-store'});
        if (!response.ok) throw new Error('Business profile unavailable');
        window.StoffwendePageData?.render({business: await response.json()});
      } else {
        window.StoffwendePageData?.render({account: role === 'buyer' ? account : null});
      }
      bindContent();
      document.dispatchEvent(new CustomEvent('stoffwende:buyer-session', {detail: {signedIn: pageRole === 'buyer'}}));
    } catch {
      notify('Could not check your session. Refresh to try again.');
    }
  }

  window.addEventListener('pageshow', restoreSession);
  bindContent();
})();
