'use strict';

// Translate the website's forms to the group's API. Only unfinished work is
// stored in the browser. Stock, roles and history always come from the server.
const InventoryAPI = (() => {
  let api = new IslandAPI();
  let account = null;
  let state = null;
  let lastRefresh = 0;
  let warning = '';
  const map = IslandMapping;
  const routes = { RECEIVE: 'receipts', ISSUE: 'issues', ADJUSTMENT: 'adjustments' };
  const storageKey = (kind, owner = account) => 'island-group-v1:' + owner.id + ':' + owner.username + ':' + kind;
  const readSaved = (storage, key) => JSON.parse(storage.getItem(key) || 'null');

  function clear() {
    api = new IslandAPI();
    account = null;
    state = null;
    warning = '';
  }
  async function request(call) {
    const session = api;
    try {
      const result = await call(session);
      if (session !== api) throw Error('The signed-in account changed.');
      return result;
    } catch (error) {
      if (session === api && account && error.status === 401) {
        clear();
        window.dispatchEvent(new Event('inventory-session-ended'));
      }
      throw error;
    }
  }
  async function refresh() {
    const sequence = ++lastRefresh;
    const [products, suppliers, movements] = await request(client =>
      Promise.all([client.products(), client.suppliers(), client.history()]));
    if (sequence !== lastRefresh) return;
    // A concurrent product creation between the three reads can leave an
    // incomplete snapshot. Keep the prior view until the next refresh.
    const catalog = new Set(products.map(p => p.id));
    if (movements.some(t => !catalog.has(t.productId))) throw Error('Inventory changed while loading. Refresh inventory to try again.');
    const draft = readSaved(localStorage, storageKey('draft'));
    state = { products: products.map(map.product), suppliers: suppliers.map(s => ({...s, id: String(s.id)})),
      transactions: movements.map(map.transaction), receiptDrafts: draft ? {[account.id]: draft} : {} };
    warning = '';
  }
  async function login(username, password) {
    clear();
    const user = await request(client => client.login(username.trim(), password));
    account = map.user(user);
    try { await refresh(); }
    catch (error) { clear(); throw error; }
    return account;
  }
  async function logout() {
    await request(client => client.logout());
    clear();
  }
  async function refreshAfterSave() {
    try { await refresh(); }
    catch (error) {
      if (!account) throw error;
      warning = 'Your change was saved. The displayed inventory is out of date. Select Refresh inventory.';
    }
  }
  function requireFresh() {
    if (warning) throw Error(warning);
  }
  async function saveProduct(form) {
    requireFresh();
    const {id, supplierId, code, name, category, unit, location, reorder} = form;
    const body = {code, name, category, unit, location, reorder: Number(reorder)};
    const old = state.products.find(p => p.id === id);
    if (!old || old.supplierId !== supplierId) {
      // The group API exposes the lowest linked ID as the primary supplier.
      if (old && old.supplierIds.length > 1) throw Error('This product has multiple suppliers. Keep its existing links when editing here.');
      body.supplierIds = supplierId ? [Number(supplierId)] : [];
    }
    const record = await request(client => client.saveProduct(body, id));
    await refreshAfterSave();
    return map.product(record);
  }
  async function saveSupplier({id, name, contact, address}) {
    requireFresh();
    const record = await request(client => client.saveSupplier({name, contact, address}, id));
    await refreshAfterSave();
    return record;
  }
  async function setActive(kind, id, active) {
    requireFresh();
    await request(client => kind === 'products' ? client.setProductActive(id, active) : client.setSupplierActive(id, active));
    await refreshAfterSave();
  }
  function saveReceiptDraft(fields) {
    const draft = {...fields, id: crypto.randomUUID()};
    localStorage.setItem(storageKey('draft'), JSON.stringify(draft));
    state.receiptDrafts[account.id] = draft;
  }
  function discardReceiptDraft() {
    localStorage.removeItem(storageKey('draft'));
    delete state.receiptDrafts[account.id];
  }
  function pending() {
    return readSaved(sessionStorage, storageKey('pending'));
  }
  async function sendPending(saved) {
    const owner = account;
    const key = storageKey('pending', owner);
    let result;
    try { result = await request(client => client.postMovement(saved.request)); }
    catch (error) {
      // An authentication failure during a replay cannot settle an earlier
      // ambiguous attempt. Keep its exact body/key through reauthentication.
      // With the same account and unchanged payload, the transaction endpoint
      // returns the original success before checking today's stock. A confirmed
      // validation or stock conflict settles this attempt.
      if ([400,404,409,422].includes(error.status) || (error.status === 403 && !saved.uncertain)) sessionStorage.removeItem(key);
      else if (!error.status || error.status >= 500) sessionStorage.setItem(key, JSON.stringify({...saved, uncertain:true}));
      throw error;
    }
    sessionStorage.removeItem(key);
    if (saved.draftId && readSaved(localStorage, storageKey('draft', owner))?.id === saved.draftId) discardReceiptDraft();
    await refreshAfterSave();
    return map.transaction(result.transaction);
  }
  async function postMovement(form) {
    requireFresh();
    if (pending()) throw Error('Use Retry pending movement to confirm the earlier request first.');
    const body = {itemId: Number(form.productId), reference: form.reference || ''};
    const amount = Number(form.quantity);
    if (!Number.isSafeInteger(amount) || amount < 1) throw Error('Enter a positive whole number.');
    if (form.type === 'ADJUSTMENT') {
      body.quantityChanged = form.direction === 'DECREASE' ? -amount : amount;
      body.adjustmentReason = form.reason;
    } else {
      body.quantity = amount;
      if (form.type === 'RECEIVE' && form.supplierId) body.supplierId = Number(form.supplierId);
    }
    const saved = {request: api.newMovement(routes[form.type], body), draftId: form.draftId};
    sessionStorage.setItem(storageKey('pending'), JSON.stringify(saved));
    return sendPending(saved);
  }
  async function retryPending() {
    const saved = pending();
    if (!saved) throw Error('There is no pending movement in this tab.');
    return sendPending(saved);
  }
  return {login, logout, refresh, saveProduct, saveSupplier, setActive,
    saveReceiptDraft, discardReceiptDraft, postMovement, retryPending, pending,
    snapshot: () => state, warning: () => warning,
    markStale: () => { if (account) warning = 'Inventory could not be refreshed. Select Refresh inventory before posting changes.'; }};
})();
