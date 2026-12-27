/* Standalone search, planning and interface price estimates. */
(() => {
  'use strict';
  const P = window.StoffwendePricing;
  if (!P) return;
  const read = e => ({ price:Number(e.dataset.price), stock:Number(e.dataset.stock), min:Number(e.dataset.minimum), step:Number(e.dataset.step), deliveryMinimum:Number(e.dataset.deliveryMinimum), shipping:Number(e.dataset.shipping), pickup:e.dataset.pickup==='1', delivery:e.dataset.delivery==='1' });
  const root = document.querySelector('[data-marketplace]');
  let cards = root ? [...root.querySelectorAll('[data-fabric-card]')] : [];
  const supplierView = document.body.dataset.role === 'supplier';
  const selected = new Set(); let planning = false;
  const savedFilter = root?.querySelector('[data-saved-filter]');
  const savedOnly = root?.querySelector('#saved-only');
  const bookmarkStatus = root?.querySelector('[data-bookmark-status]');
  const bookmarksPage = root?.hasAttribute('data-bookmarks-page');
  const bookmarksLoading = root?.querySelector('[data-bookmarks-loading]');
  let savedIds = null;
  let sessionVersion = 0;

  function resetSavedComparison() {
    if (!bookmarksPage) return;
    selected.clear();
    root.querySelectorAll('[data-compare-card]').forEach(input => { input.checked = false; });
    document.getElementById('compare-dialog')?.close();
  }

  window.addEventListener('pagehide', () => {
    if (!savedFilter) return;
    sessionVersion++;
    savedIds = null;
    savedOnly.checked = !!bookmarksPage;
    savedFilter.hidden = true;
    bookmarkStatus.textContent = '';
    resetSavedComparison();
    render();
  });

  function showBookmark(card) {
    if (!savedFilter) return;
    let button = card.querySelector('[data-bookmark]');
    if (!savedIds) {
      button?.remove();
      return;
    }
    if (!button) {
      button = document.createElement('button');
      button.type = 'button';
      button.className = 'bookmark-button';
      button.dataset.bookmark = '';
      button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3.5h12v17l-6-4-6 4z"></path></svg>';
      (card.querySelector('.card-actions') || card.querySelector('.card-bottom')).prepend(button);
    }
    const saved = savedIds.has(Number(card.dataset.fabricId));
    const description = saved ? `Remove ${card.dataset.name} from saved fabrics` : `Save ${card.dataset.name}`;
    button.setAttribute('aria-label', description);
    button.title = saved ? 'Remove bookmark' : 'Bookmark this fabric';
    button.setAttribute('aria-pressed', String(saved));
  }

  document.addEventListener('stoffwende:buyer-session', async event => {
    if (!savedFilter) return;
    const version = ++sessionVersion;
    savedIds = null;
    savedOnly.checked = !!bookmarksPage;
    savedFilter.hidden = true;
    bookmarkStatus.textContent = '';
    resetSavedComparison();
    if (bookmarksLoading) bookmarksLoading.hidden = !event.detail.signedIn;
    render();
    if (!event.detail.signedIn) return;
    try {
      const response = await fetch('/api/buyers/bookmarks', {cache: 'no-store'});
      if (!response.ok) throw new Error();
      const ids = await response.json();
      if (version !== sessionVersion) return;
      savedIds = new Set(ids);
      savedFilter.hidden = !!bookmarksPage;
      render();
    } catch {
      bookmarkStatus.textContent = 'Could not load saved fabrics. Refresh to try again.';
    } finally {
      if (bookmarksLoading && version === sessionVersion) bookmarksLoading.hidden = true;
    }
  });

  root?.addEventListener('click', async event => {
    const button = event.target.closest('[data-bookmark]');
    if (!button || !savedIds || button.disabled) return;
    const version = sessionVersion;
    const id = Number(button.closest('[data-fabric-card]').dataset.fabricId);
    const removing = savedIds.has(id);
    button.disabled = true;
    try {
      const response = await fetch('/api/buyers/bookmarks/' + id, {method: removing ? 'DELETE' : 'PUT'});
      if (!response.ok) throw new Error();
      if (version !== sessionVersion) return;
      if (removing) savedIds.delete(id);
      else savedIds.add(id);
      if (removing && bookmarksPage) {
        const card = button.closest('[data-fabric-card]');
        selected.delete(card);
        const compareInput = card.querySelector('[data-compare-card]');
        if (compareInput) compareInput.checked = false;
      }
      bookmarkStatus.textContent = removing ? 'Fabric removed from saved fabrics.' : 'Fabric saved.';
      render();
    } catch {
      bookmarkStatus.textContent = 'Could not update saved fabrics. Check your sign-in and try again.';
    } finally {
      button.disabled = false;
    }
  });
    const target = () => Number(document.getElementById('target-quantity')?.value || 5);
  const method = () => document.getElementById('plan-method')?.value || 'pickup';
  function estimate(card) { const f=read(card), q=P.suggestedQuantity(f,target(),method()); return {...P.quote(f,q,method()),quantity:q}; }
  const comparisonDialog = document.getElementById('compare-dialog');
  const comparisonQuantity = document.getElementById('compare-target-quantity');
  const comparisonMethod = document.getElementById('compare-plan-method');

  function chooseFabric(card, button, event) {
    if (comparisonQuantity && !comparisonQuantity.reportValidity()) {
      event.stopPropagation();
      return;
    }
    const quote = estimate(card);
    const form = document.getElementById(button.dataset.openDialog)?.querySelector('[data-purchase-form]');
    const option = form?.querySelector(`[name="fulfilment"][value="${method()}"]`);
    if (!quote.ok || !form || !option) {
      event.stopPropagation();
      return;
    }
    // Reuse the existing fabric dialog and its API-backed Add to bag form.
    form.elements.quantity.value = String(quote.quantity);
    option.checked = true;
    form.dispatchEvent(new Event('change', {bubbles: true}));
  }

  function compare() {
    const tray=document.getElementById('compare-tray'); if(!tray)return;
    tray.hidden=!planning||selected.size===0;
    document.getElementById('compare-count').textContent=`${selected.size} fabrics selected`;
    document.getElementById('compare-open').disabled=selected.size<2;
    const table=document.getElementById('comparison-table'); if(!table)return;
    if (comparisonQuantity && document.activeElement !== comparisonQuantity) comparisonQuantity.value=String(target());
    if (comparisonMethod) comparisonMethod.value=method();
    const empty=document.getElementById('compare-empty'); if(empty)empty.hidden=selected.size>=2;
    table.hidden=selected.size===0;
    table.style.setProperty('--comparison-count', String(selected.size));
    const header=table.querySelector('thead tr');header.replaceChildren();
    const corner=document.createElement('th');corner.scope='col';corner.textContent='Your shortlist';header.append(corner);
    const entries=[...selected].map(card=>({card,fabric:read(card),quote:estimate(card)}));
    entries.forEach(({card})=>{
      const cell=document.createElement('th');cell.scope='col';
      const visual=card.querySelector('.product-visual');
      const swatch=document.createElement('div');swatch.className='comparison-swatch';swatch.setAttribute('aria-hidden','true');
      if(visual){
        visual.classList.forEach(name=>{if(name!=='product-visual')swatch.classList.add(name);});
        const photo=visual.querySelector('.listing-photo');if(photo)swatch.append(photo.cloneNode(true));
      }
      const title=document.createElement('h3');title.textContent=card.dataset.name;
      cell.append(swatch,title);header.append(cell);
    });
    const tbody=table.querySelector('tbody');tbody.replaceChildren();
    function row(label, populate, className='') {
      const tr=document.createElement('tr');tr.className=className;
      const heading=document.createElement('th');heading.scope='row';heading.textContent=label;tr.append(heading);
      entries.forEach(entry=>{const cell=document.createElement('td');populate(cell,entry);tr.append(cell);});
      tbody.append(tr);
    }
    row('Price per metre',(cell,{fabric})=>{cell.textContent=P.euro(fabric.price);});
    row('Seller minimum',(cell,{fabric})=>{
      cell.textContent=P.metres(fabric.min);
      const increment=document.createElement('small');increment.textContent=`Steps of ${P.metres(fabric.step)}`;cell.append(increment);
    });
    row('Available',(cell,{fabric})=>{cell.textContent=P.metres(fabric.stock);});
    row('Your actual order',(cell,{quote})=>{
      cell.textContent=P.metres(quote.quantity);
      if(!quote.ok){const error=document.createElement('small');error.className='comparison-unavailable';error.textContent=quote.error;cell.append(error);}
    });
    row('Fabric subtotal',(cell,{quote})=>{cell.textContent=quote.ok?P.euro(quote.subtotal):'Unavailable';});
    row(method()==='pickup'?'Pickup':'Seller delivery',(cell,{card,quote})=>{
      if(!quote.ok){cell.textContent='Unavailable';return;}
      const fee=quote.shipping===0?'Free':P.euro(quote.shipping);
      const city=card.querySelector('.seller-location [data-text="city"]')?.textContent.replace(/^\s*·\s*/, '').trim();
      cell.textContent=method()==='pickup'&&city?`${fee} · ${city}`:fee;
    });
    row('Total incl. VAT',(cell,{quote})=>{cell.textContent=quote.ok?P.euro(quote.total):'Unavailable';},'comparison-total');
    row('Choose fabric',(cell,{card,quote})=>{
      const button=document.createElement('button');button.type='button';button.className='primary';
      button.textContent='Choose this fabric ↗';button.setAttribute('aria-label',`Choose ${card.dataset.name}`);
      const detailId=card.querySelector('[data-open-dialog]')?.dataset.openDialog;
      button.disabled=!quote.ok||!detailId;
      if(detailId)button.dataset.openDialog=detailId;
      button.addEventListener('click',event=>chooseFabric(card,button,event));cell.append(button);
    },'comparison-actions');
  }

  comparisonQuantity?.addEventListener('input',()=>{
    if(!comparisonQuantity.validity.valid)return;
    document.getElementById('target-quantity').value=comparisonQuantity.value;
    render();
  });
  comparisonMethod?.addEventListener('change',()=>{
    document.getElementById('plan-method').value=comparisonMethod.value;
    render();
  });
  // Closing the modal restores a valid display value if an edit was unfinished.
  comparisonDialog?.addEventListener('close',()=>{
    if(comparisonQuantity)comparisonQuantity.value=String(target());
  });

  function render() {
    if(!root)return;
    const search=(root.querySelector('#search')?.value||'').toLocaleLowerCase().trim();
    const types=supplierView?[]:[...root.querySelectorAll('[name="fabric_type"]:checked')].map(i=>i.value);
    const regions=supplierView?[]:[...root.querySelectorAll('[name="region"]:checked')].map(i=>i.value);
    const price=supplierView?Infinity:Number(root.querySelector('#max-price')?.value??Infinity);
    const small=!supplierView&&root.querySelector('#small-min')?.checked;
    const fulfilment=supplierView?'any':root.querySelector('[name="fulfilment_filter"]:checked')?.value||'any';
    const sort=supplierView?'featured':root.querySelector('#sort')?.value||'featured';
    const label=document.getElementById('price-label');if(label&&!supplierView)label.textContent=P.euro(price);
    let count=0;
    cards.forEach(card=>{
      const f=read(card);
      showBookmark(card);
      card.hidden=!( (!(bookmarksPage || savedOnly?.checked) || savedIds?.has(Number(card.dataset.fabricId))) && card.dataset.search.toLocaleLowerCase().includes(search)&&(!types.length||types.includes(card.dataset.type))&&(!regions.length||regions.includes(card.dataset.region))&&f.price<=price&&(!small||f.min<=5)&&(fulfilment==='any'||f[fulfilment]));
      if(!card.hidden)count++;
      if(planning){const q=estimate(card);card.querySelector('[data-card-quantity]').textContent=`${q.quantity} m · ${method()}`;card.querySelector('[data-card-total]').textContent=q.ok?P.euro(q.total)+' total':'Unavailable';}
    });
    const sorted=[...cards].sort((a,b)=>sort==='price'?read(a).price-read(b).price:sort==='minimum'?read(a).min-read(b).min:sort==='stock'?read(b).stock-read(a).stock:sort==='total'?(estimate(a).ok?estimate(a).total:Infinity)-(estimate(b).ok?estimate(b).total:Infinity):cards.indexOf(a)-cards.indexOf(b));
    sorted.forEach(c=>document.getElementById('products').append(c));
    document.getElementById('results-count').textContent=bookmarksPage?`${count} saved fabric${count===1?'':'s'}`:supplierView?`${count} listing${count===1?'':'s'}`:`${count} fabric${count===1?'':'s'} with a future`;
    document.getElementById('no-results').hidden=cards.length===0||count>0||(bookmarksPage && savedIds===null);
    compare();
  }
  function syncPriceRange() {
    if (!root || supplierView || !cards.length) return;
    const slider=root.querySelector('#max-price');if(!slider)return;
    const wasMaximum=Number(slider.value)>=Number(slider.max);
    const max=Math.max(1,Math.ceil(Math.max(...cards.map(card=>read(card).price))*2)/2);
    slider.max=String(max);
    if(wasMaximum||Number(slider.value)>max)slider.value=String(max);
    const end=root.querySelector('.range-ends span:last-child');if(end)end.textContent=P.euro(max);
  }
  function reset() {
    root.querySelector('#search').value='';
    root.querySelectorAll('input[type="checkbox"]').forEach(i=>{i.checked=i.id==='all-regions'||(bookmarksPage&&i.id==='saved-only');});
    const price=root.querySelector('#max-price');if(price)price.value=price.max;
    const any=root.querySelector('[name="fulfilment_filter"][value="any"]');if(any)any.checked=true;
    const sort=root.querySelector('#sort');if(sort)sort.value='featured';
    selected.clear();render();
  }
  if(root){
    root.addEventListener('input',e=>{if(e.target.matches('#search,#max-price,#target-quantity'))render();});
    root.addEventListener('change',e=>{
      if(e.target.matches('[data-compare-card]')){if(supplierView)return;const card=e.target.closest('[data-fabric-card]');if(e.target.checked&&selected.size<3)selected.add(card);else{e.target.checked=false;selected.delete(card);}compare();return;}
      if(e.target.id==='all-regions'&&e.target.checked)root.querySelectorAll('[name="region"]').forEach(i=>{i.checked=false;});
      if(e.target.name==='region')root.querySelector('#all-regions').checked=!root.querySelector('[name="region"]:checked');
      render();
    });
    root.querySelectorAll('[data-reset-filters]').forEach(b=>b.addEventListener('click',reset));
    document.getElementById('calculator-toggle')?.addEventListener('click',e=>{
      if (supplierView) return;
      planning=!planning;document.body.toggleAttribute('data-planning',planning);
      document.getElementById('purchase-planner').hidden=!planning;e.currentTarget.setAttribute('aria-expanded',String(planning));
      document.querySelectorAll('[data-planning-only]').forEach(el=>{el.hidden=!planning;if(el.tagName==='OPTION')el.disabled=!planning;});
      if(!planning&&root.querySelector('#sort')?.value==='total')root.querySelector('#sort').value='featured';
      render();
    });
    document.getElementById('clear-compare')?.addEventListener('click',()=>{selected.clear();root.querySelectorAll('[data-compare-card]').forEach(i=>{i.checked=false;});compare();});
    syncPriceRange();render();
  }
  const boundForms = new WeakSet();
  function bindPurchaseForms() {
  document.querySelectorAll('[data-purchase-form]').forEach(form=>{
    if (boundForms.has(form)) return;
    boundForms.add(form);
    if (supplierView) return;
    function update(){
      const f=read(form);f.pickup=!!form.querySelector('[value="pickup"]');f.delivery=!!form.querySelector('[value="delivery"]');
      const quantity=Number(form.elements.quantity.value),delivery=form.querySelector('[value="delivery"]');
      if(delivery){delivery.disabled=quantity<f.deliveryMinimum;if(delivery.disabled&&delivery.checked){delivery.checked=false;const pickup=form.querySelector('[value="pickup"]');if(pickup)pickup.checked=true;}}
      const chosen=form.querySelector('[name="fulfilment"]:checked')?.value;
      const q=P.quote(f,quantity,chosen);form.querySelector('[type="submit"]').disabled=!q.ok;
      form.querySelector('[data-quote-box]').hidden=!q.ok;const error=form.querySelector('[data-quote-error]');error.hidden=q.ok;error.textContent=q.ok?'':q.error;
      if(q.ok){form.querySelector('[data-quote-subtotal]').textContent=P.euro(q.subtotal);form.querySelector('[data-quote-shipping]').textContent=P.euro(q.shipping);form.querySelector('[data-quote-total]').textContent=P.euro(q.total);}
    }
    form.addEventListener('input',update);form.addEventListener('change',update);
    form.querySelectorAll('[data-quantity-adjust]').forEach(b=>b.addEventListener('click',()=>{const f=read(form),input=form.elements.quantity;const max=f.min+Math.floor((f.stock-f.min)/f.step+1e-9)*f.step;input.value=Math.max(f.min,Math.min(max,Math.round((Number(input.value)+Number(b.dataset.quantityAdjust)*f.step)*100)/100));update();}));
    update();
  });
  }
  document.addEventListener('stoffwende:listings-updated',()=>{
    if (root) {
      cards=[...root.querySelectorAll('[data-fabric-card]')];selected.clear();
      syncPriceRange();render();
    }
    bindPurchaseForms();
  });
  bindPurchaseForms();
})();
